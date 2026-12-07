import { publicMediaGroups } from '../shared/public-feed';
import { catalog } from '../shared/catalog';
import type { PhotoFile, PublicKind, SiteRecord, Visibility } from '../shared/types';
import type { Env } from './auth';
import { publicImageLimit, stripPng } from './files';
import { changed, getRecord, runGuarded } from './records';
import { withStorageWrite } from './storage';
import { InputError, revision, uniqueIds, visibility } from './validation';

export const publicationLimit = 10 * 1024 * 1024 + 32768;
const snapshotQuery = `SELECT p.slug,coalesce(d.kind,p.kind) AS kind,p.visibility,p.title,p.body,
  p.published_at,p.image_key,d.work_title,d.work_type,d.creator,
  (SELECT count(*) FROM publication_images WHERE slug=p.slug) AS image_count
  FROM publications p LEFT JOIN publication_details d ON d.slug=p.slug`;
const enabled = '(SELECT public_enabled FROM settings WHERE singleton=1)=1';
type Snapshot = {
  slug: string; kind: PublicKind; visibility: Visibility; title: string; body: string;
  published_at: string; image_key: string | null; work_title: string | null; work_type: string | null; creator: string | null; image_count: number;
};

export function publicItem(db: D1Database, slug: string) {
  return db.prepare(`${snapshotQuery} WHERE p.slug=? AND ${enabled}`).bind(slug).first<Snapshot>();
}

export function serializeSnapshot({ image_key, image_count, ...snapshot }: Snapshot, full: boolean) {
  return { ...snapshot, body: full ? snapshot.body : snapshot.body.slice(0, 650),
    image: Boolean(image_count || image_key), images: Array.from({ length: image_count || Number(Boolean(image_key)) }, (_, index) => index) };
}

export async function listPublications(db: D1Database, query: URLSearchParams) {
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(query.get('offset')) || 0)));
  const kind = query.get('kind') ?? '';
  const group = Object.hasOwn(publicMediaGroups, kind) ? publicMediaGroups[kind as keyof typeof publicMediaGroups] : [];
  const queryKind = group.length ? 'review' : kind;
  const workType = (query.get('type') ?? '').slice(0, 60);
  const { results } = await db.prepare(`${snapshotQuery} WHERE p.visibility='public' AND ${enabled}
    AND (?='' OR coalesce(d.kind,p.kind)=? OR (?='photo' AND d.kind='album') OR (?='study' AND d.kind IN ('study_project','study_note')))
    AND (?='' OR d.work_type=?)
    AND (?=0 OR EXISTS (SELECT 1 FROM json_each(?) AS term WHERE instr(lower(d.work_type),term.value)>0))
    ORDER BY p.published_at DESC,p.slug LIMIT 25 OFFSET ?`)
    .bind(queryKind, queryKind, queryKind, queryKind, workType, workType, group.length, JSON.stringify(group), offset).all<Snapshot>();
  const types = await db.prepare(`SELECT DISTINCT d.work_type FROM publications p JOIN publication_details d USING(slug)
    WHERE p.visibility='public' AND d.work_type IS NOT NULL AND ${enabled} ORDER BY d.work_type`).all<{ work_type: string }>();
  return { items: results.slice(0, 24).map(item => serializeSnapshot(item, false)), types: types.results.map(row => row.work_type),
    next: results.length > 24 ? offset + 24 : null };
}

export async function publicImage(env: Env, slug: string, position: number) {
  const record = await publicItem(env.DB, slug);
  if (!record) return null;
  const key = record.image_count
    ? await env.DB.prepare(`SELECT i.image_key FROM publication_images i WHERE i.slug=? AND position=? AND ${enabled}`)
      .bind(slug, position).first<string>('image_key')
    : position === 0 ? record.image_key : null;
  return key && /^published\/[\da-f-]{36}$/i.test(key) ? env.FILES.get(key) : null;
}

export async function editorPhotos(db: D1Database, album: string[], assets: string[]) {
  const { results } = await db.prepare(`WITH choices AS (
    SELECT attachment.asset_id AS id, members.key AS photo_order, attachment.position AS image_order
    FROM json_each(?) AS members JOIN records r ON r.id=members.value
    JOIN record_assets attachment ON attachment.record_id=r.id
    WHERE r.kind='photo' AND r.deleted_at IS NULL
    UNION ALL SELECT value,-1,key FROM json_each(?)
  ) SELECT a.id,a.name,a.mime,a.size,a.thumbnail
    FROM choices JOIN assets a USING(id) WHERE a.gc_at IS NULL AND a.mime LIKE 'image/%'
    ORDER BY choices.photo_order,choices.image_order LIMIT 1500`)
    .bind(JSON.stringify(album), JSON.stringify(assets)).all<PhotoFile>();
  return [...new Map(results.map(item => [item.id, item])).values()];
}

export async function publicationSources(db: D1Database, record: SiteRecord) {
  const workId = record.kind === 'review' ? record.details.work_id : null;
  const work = typeof workId === 'string' ? await getRecord(db, workId) : null;
  const activeWork = work && !work.deleted_at ? work : null;
  const images = await db.prepare(`SELECT a.id,a.name,a.mime,a.size,a.thumbnail FROM record_assets ra
    JOIN assets a ON a.id=ra.asset_id JOIN records r ON r.id=ra.record_id
    WHERE r.deleted_at IS NULL AND a.gc_at IS NULL AND a.mime LIKE 'image/%'
    AND (r.id=?1 OR r.id=?2 OR EXISTS (SELECT 1 FROM album_items ai WHERE ai.album_id=?1 AND ai.photo_id=r.id))
    ORDER BY CASE WHEN r.id=?1 THEN -2 WHEN r.id=?2 THEN -1 ELSE
      (SELECT ai.position FROM album_items ai WHERE ai.album_id=?1 AND ai.photo_id=r.id) END, ra.position LIMIT 1500`)
    .bind(record.id, activeWork?.id ?? null).all<PhotoFile>();
  const type = activeWork?.category_id
    ? await db.prepare('SELECT name FROM categories WHERE id=?').bind(activeWork.category_id).first<string>('name') : null;
  return { images: [...new Map(images.results.map(image => [image.id, image])).values()], work: activeWork
    ? { title: activeWork.title, creator: String(activeWork.details.creator ?? ''), type } : null };
}

function publicText(text: string, slug: string, images: string[]) {
  const attachment = /(?:https?:\/\/[^/\s<>()\]]+)?\/api\/owner\/files\/([\da-f-]{36})(?:\?[^\s<>()\]]*)?/gi;
  return text.replace(attachment, (_, id: string) => {
    const position = images.indexOf(id);
    return position === -1 ? '[비공개 첨부]' : `/api/public/${slug}/image/${position}`;
  }).replace(/(?:https?:\/\/[^/\s<>()\]]+)?\/(?:api\/owner|app)(?=\/|[?#\s<>()\]]|$)[^\s<>()\]]*/gi, '[비공개 주소]');
}

export async function publish(env: Env, recordId: string, form: FormData) {
  const access = visibility.parse(form.get('visibility'));
  const expected = revision.parse(Number(form.get('version')));
  const record = await getRecord(env.DB, recordId);
  if (!catalog[record.kind].publish || record.deleted_at) throw new InputError('이 기록 유형은 공개할 수 없습니다.', 403);
  if (record.version !== expected) throw new InputError('최신 기록을 확인한 뒤 공개해 주세요.', 409);
  if (!await env.DB.prepare(`SELECT ${enabled} AS enabled`).first<number>('enabled')) throw new InputError('설정에서 공개 기능을 켜 주세요.', 403);
  const slug = record.publication?.slug ?? crypto.randomUUID();
  const sources = await publicationSources(env.DB, record);
  const previous = await env.DB.prepare('SELECT asset_id,image_key FROM publication_images WHERE slug=?')
    .bind(slug).all<{ asset_id: string; image_key: string }>();
  const existing = new Map(previous.results.map(image => [image.asset_id, image.image_key]));
  const legacyImage = form.get('image');
  // Keep the original single-image editor/API compatible during migration.
  const legacyAsset = form.get('images') === null && legacyImage instanceof File && record.kind === 'photo' ? sources.images[0]?.id : undefined;
  let selected: string[];
  try { selected = uniqueIds(20).parse(JSON.parse(String(form.get('images') ?? JSON.stringify(legacyAsset ? [legacyAsset] : [])))); }
  catch { throw new InputError('공개 이미지 목록을 확인해 주세요.'); }
  const current = await env.DB.prepare('SELECT image_key FROM publications WHERE slug=?').bind(slug).first<string>('image_key');
  const keepLegacy = !selected.length && current && form.get('keepLegacy') === '1';
  if (record.kind === 'photo' && !selected.length && !keepLegacy) throw new InputError('공개할 사진을 선택해 주세요.');
  const allowed = new Set(sources.images.map(image => image.id));
  const slots: { asset: string; key: string; bytes?: Uint8Array<ArrayBuffer> }[] = [];
  for (const asset of selected) {
    const reused = existing.get(asset);
    if (reused) { slots.push({ asset, key: reused }); continue; }
    const file = asset === legacyAsset ? legacyImage : form.get('image:' + asset);
    if (!allowed.has(asset) || !(file instanceof File) || file.size > publicImageLimit) throw new InputError('기록에 연결된 공개 이미지를 확인해 주세요.');
    slots.push({ asset, key: 'published/' + crypto.randomUUID(), bytes: stripPng(new Uint8Array(await file.arrayBuffer())) });
  }
  const newSlots = slots.filter(slot => slot.bytes);
  const written: string[] = [];
  let committing = false;
  try {
    if (newSlots.length) await withStorageWrite(env, newSlots.reduce((sum, slot) => sum + slot.bytes!.length, 0), newSlots.length, true, async () => {
      for (const slot of newSlots) {
        await env.FILES.put(slot.key, slot.bytes!, { httpMetadata: { contentType: 'image/png' } });
        written.push(slot.key);
      }
    });
    const legacyKind = record.kind === 'album' ? 'photo' : record.kind === 'photo' || record.kind === 'review' ? record.kind : 'writing';
    const title = publicText(record.title || sources.work?.title || String(record.details.topic ?? ''), slug, selected);
    const text = publicText(record.body, slug, selected);
    // Keep the same address on update, and fail if a concurrent request published first.
    const writes = [env.DB.prepare(`INSERT INTO publications(slug,record_id,kind,visibility,title,body,image_key,published_at)
      SELECT ?1,id,?2,?3,?4,?5,?6,?7 FROM records WHERE id=?8 AND version=?9 AND deleted_at IS NULL AND ${enabled}
      AND (SELECT slug FROM publications WHERE record_id=?8) IS ?10
      ON CONFLICT(record_id) DO UPDATE SET visibility=excluded.visibility,title=excluded.title,body=excluded.body,image_key=excluded.image_key`)
      .bind(slug, legacyKind, access, title, text, keepLegacy ? current : null, new Date().toISOString(), record.id, expected, record.publication?.slug ?? null)];
    writes.push(...changed(env.DB), env.DB.prepare(`INSERT INTO publication_details VALUES (?,?,?,?,?)
      ON CONFLICT(slug) DO UPDATE SET kind=excluded.kind,work_title=excluded.work_title,work_type=excluded.work_type,creator=excluded.creator`)
      .bind(slug, record.kind, sources.work?.title ? publicText(sources.work.title, slug, []) : null, sources.work?.type ? publicText(sources.work.type, slug, []) : null, sources.work?.creator ? publicText(sources.work.creator, slug, []) : null));
    writes.push(env.DB.prepare('DELETE FROM publication_images WHERE slug=?').bind(slug));
    for (const [position, slot] of slots.entries()) {
      writes.push(env.DB.prepare('INSERT INTO publication_images VALUES (?,?,?,?)').bind(slug, position, slot.key, slot.asset));
      writes.push(env.DB.prepare('DELETE FROM publication_cleanup WHERE image_key=?').bind(slot.key));
    }
    committing = true;
    await runGuarded(env.DB, writes);
  } catch (error) {
    if (written.length && (!committing || error instanceof InputError)) await env.FILES.delete(written).catch(() => undefined);
    throw error;
  }
  return getRecord(env.DB, recordId);
}
