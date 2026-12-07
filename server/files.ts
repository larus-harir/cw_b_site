import type { Env } from './auth';
import { InputError } from './validation';

export const originalLimit = 8 * 1024 * 1024;
export const thumbnailLimit = 512 * 1024;
export const publicImageLimit = 2 * 1024 * 1024;
export const privateKey = (id: string) => 'private/' + id;
export const thumbKey = (id: string) => 'thumb/' + id;
const starts = (bytes: Uint8Array, marker: number[]) => marker.every((value, i) => bytes[i] === value);
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

export function fileMime(bytes: Uint8Array) {
  if (starts(bytes, [255, 216, 255]) && bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'image/jpeg';
  if (starts(bytes, pngSignature) && ascii(bytes, 12, 16) === 'IHDR') return 'image/png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('');
}

export async function upload(env: Env, form: FormData) {
  const file = form.get('original');
  const thumb = form.get('thumbnail');
  if (!(file instanceof File) || file.size < 1 || file.size > originalLimit) throw new InputError('파일 크기는 최대 8 MiB입니다.', 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = fileMime(bytes);
  if (!mime || file.type !== mime) throw new InputError('JPEG, PNG, WebP, PDF 파일만 지원합니다.', 415);
  let thumbnail: ArrayBuffer | undefined;
  if (thumb instanceof File) {
    if (thumb.size > thumbnailLimit || !mime.startsWith('image/')) throw new InputError('미리보기 파일이 너무 큽니다.', 413);
    thumbnail = await thumb.arrayBuffer();
    if (fileMime(new Uint8Array(thumbnail)) !== 'image/webp') throw new InputError('미리보기 형식을 확인해 주세요.', 415);
  }
  const hash = await digest(bytes);
  const contentType: string = mime;
  const size = bytes.length;
  const select = 'SELECT id,name,mime,size,thumbnail FROM assets WHERE digest=? AND gc_at IS NULL';
  type StoredAsset = { id: string; name: string; mime: string; size: number; thumbnail: number };
  async function reuse(existing: StoredAsset) {
    const original = await env.FILES.head(privateKey(existing.id));
    if (!original) {
      // The digest was verified against the incoming bytes. Re-create only a missing immutable object.
      await env.FILES.put(privateKey(existing.id), bytes, { sha256: hash, onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType } });
    } else if (original.size !== size) {
      throw new InputError('저장된 원본의 크기가 다릅니다. 백업에서 원본을 확인해 주세요.', 409);
    }
    if (existing.thumbnail && thumbnail && !await env.FILES.head(thumbKey(existing.id))) {
      await env.FILES.put(thumbKey(existing.id), thumbnail, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'image/webp' } });
    }
    return { ...existing, thumbnail: Boolean(existing.thumbnail) };
  }
  const existing = await env.DB.prepare(select).bind(hash).first<StoredAsset>();
  if (existing) return reuse(existing);
  const id = crypto.randomUUID();
  const name = file.name.replace(/[\x00-\x1F\x7F/\\]/g, '_').slice(0, 200) || '첨부파일';
  try {
    await env.FILES.put(privateKey(id), bytes, { sha256: hash, httpMetadata: { contentType } });
    if (thumbnail) await env.FILES.put(thumbKey(id), thumbnail, { httpMetadata: { contentType: 'image/webp' } });
  } catch (error) {
    await env.FILES.delete([privateKey(id), thumbKey(id)]).catch(() => undefined);
    throw error;
  }
  // Once the DB request has been sent, its response could be lost after commit.
  // Retain the objects unless D1 explicitly reports that this ID was not inserted.
  const result = await env.DB.prepare('INSERT OR IGNORE INTO assets(id,name,mime,size,digest,thumbnail,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(id, name, mime, file.size, hash, Number(Boolean(thumbnail)), new Date().toISOString()).run();
  if (!result.meta.changes) {
    await env.FILES.delete([privateKey(id), thumbKey(id)]);
    const winner = await env.DB.prepare(select).bind(hash).first<StoredAsset>();
    if (winner) return reuse(winner);
    throw new InputError('첨부파일 정리 중입니다. 다시 시도해 주세요.', 409);
  }
  return { id, name, mime, size: file.size, thumbnail: Boolean(thumbnail) };
}

// Keep only PNG chunks needed to decode pixels. GPS, text and other metadata are discarded.
export function stripPng(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.length > publicImageLimit || fileMime(bytes) !== 'image/png') throw new InputError('공개 사진은 2 MiB 이하 PNG여야 합니다.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height || width > 1600 || height > 1600) throw new InputError('공개 이미지 크기를 확인해 주세요.');
  const result = new Uint8Array(bytes.length);
  result.set(pngSignature);
  let written = 8;
  let sawPixels = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset);
    const end = offset + size + 12;
    if (end > bytes.length) break;
    const type = ascii(bytes, offset + 4, offset + 8);
    if (type === 'IHDR' && (offset !== 8 || size !== 13)) break;
    if (type === 'IEND' && (size || end !== bytes.length || !sawPixels)) break;
    if (['IHDR','PLTE','tRNS','IDAT','IEND'].includes(type)) {
      result.set(bytes.subarray(offset, end), written);
      written += end - offset;
    }
    if (type === 'IDAT') sawPixels = true;
    if (type === 'IEND') return result.slice(0, written);
    offset = end;
  }
  throw new InputError('손상된 PNG입니다.', 415);
}

export async function assetResponse(env: Env, id: string, thumbnail: boolean) {
  const asset = await env.DB.prepare('SELECT name,mime,thumbnail FROM assets WHERE id=? AND gc_at IS NULL')
    .bind(id).first<{ name: string; mime: string; thumbnail: number }>();
  const preview = asset && thumbnail && asset.thumbnail ? await env.FILES.get(thumbKey(id)) : null;
  const object = preview || (asset && await env.FILES.get(privateKey(id)));
  if (!asset || !object) throw new InputError('첨부파일을 찾을 수 없습니다.', 404);
  const headers = new Headers({ 'Content-Type': preview ? 'image/webp' : asset.mime,
    'Content-Length': String(object.size) });
  if (!asset.mime.startsWith('image/')) {
    headers.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(asset.name));
    headers.set('Content-Security-Policy', "sandbox; default-src 'none'");
  }
  return new Response(object.body, { headers });
}

export async function collectUnattached(env: Env) {
  const cutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
  const now = new Date().toISOString();
  const { results } = await env.DB.prepare(`UPDATE assets SET gc_at=?
    WHERE id IN (SELECT a.id FROM assets a WHERE a.created_at<? AND NOT EXISTS(SELECT 1 FROM record_assets ra WHERE ra.asset_id=a.id)
      AND NOT EXISTS(SELECT 1 FROM record_versions rv JOIN json_each(rv.snapshot,'$.files') j ON j.value=a.id) LIMIT 40)
    RETURNING id`).bind(now, cutoff).all<{ id: string }>();
  if (results.length) {
    await env.FILES.delete(results.flatMap(({ id }) => [privateKey(id), thumbKey(id)]));
    await env.DB.prepare('DELETE FROM assets WHERE gc_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(results.map(({ id }) => id))).run();
  }
  const { results: expired } = await env.DB.prepare(`SELECT image_key FROM publication_cleanup q WHERE queued_at < ?
    AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.image_key = q.image_key)
    ORDER BY queued_at LIMIT 100`).bind(cutoff).all<{ image_key: string }>();
  const keys = expired.map(item => item.image_key).filter(key => /^published\/[\da-f-]{36}$/i.test(key));
  if (keys.length) {
    await env.FILES.delete(keys);
    await env.DB.prepare('DELETE FROM publication_cleanup WHERE image_key IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(keys)).run();
  }
}
