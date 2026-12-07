import { imageCapacity, measureStorage, storageWarning, withStorageWrite } from './storage';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { authenticationOptions, logoutPasskey, passkeyState, registerPasskey, registrationOptions, verifyPasskey } from './passkeys';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ZodError, z } from 'zod';
import { catalog, homeSections, spaces } from '../shared/catalog';
import type { RecordInput } from '../shared/types';
import { backupAuthorized, isOwner, sameOrigin, type Env } from './auth';
import { backupBundle, backupLog, backupObject, dailyBackup, exportIndex, restoreBundle } from './backup';
import { assetResponse, originalLimit, publicImageLimit, stripPng, thumbnailLimit, upload } from './files';
import { bootstrap, changed, getRecord, listRecords, publicItem, runGuarded, saveRecord, setDeleted } from './records';
import { id, InputError, revision, tag, validateRecord, visibility, year } from './validation';

const app = new Hono<{ Bindings: Env }>();
type C = Context<{ Bindings: Env }>;
const json = async (c: C) => {
  if (!c.req.header('content-type')?.startsWith('application/json')) throw new InputError('JSON 요청이 필요합니다.', 415);
  try { return await c.req.json(); }
  catch { throw new InputError('요청을 읽을 수 없습니다.'); }
};
const pathId = (c: C) => id.parse(c.req.param('id'));
const noCache = 'private, no-store, max-age=0';
const bounded = (maxSize: number) => bodyLimit({ maxSize, onError: c => c.json({ error: '요청 크기 한도를 초과했습니다.' }, 413) });
app.onError((error, c) => {
  if (error instanceof InputError) return c.json({ error: error.message }, error.status as 400);
  if (error instanceof ZodError) return c.json({ error: '입력값의 형식이나 길이를 확인해 주세요.' }, 400);
  console.error('cw_b_site request failed', { method: c.req.method, errorType: error.name });
  return c.json({ error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500);
});

app.use('/api/passkey/*', async (c, next) => {
  if (c.env.AUTH_MODE !== 'passkey') throw new InputError('패스키 모드를 사용하지 않습니다.', 404);
  if (!sameOrigin(c.req.raw)) throw new InputError('다른 사이트에서 보낸 요청입니다.', 403);
  await next();
});
app.get('/api/passkey/state', passkeyState);
app.post('/api/passkey/enroll/options', bounded(400), async c => {
  const { code } = z.object({ code: z.string().regex(/^[0-9a-f]{64}$/).optional() }).parse(await json(c));
  return registrationOptions(c, code);
});
const credentialId = z.string().regex(/^[A-Za-z0-9_-]+$/).max(1400);
const base64 = z.string().regex(/^[A-Za-z0-9_-]+$/);
const credentialResponse = z.object({
  id: credentialId, rawId: credentialId, type: z.literal('public-key'), clientExtensionResults: z.object({}),
});
app.post('/api/passkey/enroll', bounded(30_000), async c => {
  const response = credentialResponse.extend({ response: z.object({
    clientDataJSON: base64, attestationObject: base64,
    transports: z.array(z.enum(['ble','cable','hybrid','internal','nfc','smart-card','usb'])).max(8).optional(),
  }) }).parse(await json(c));
  return registerPasskey(c, response as RegistrationResponseJSON);
});
app.post('/api/passkey/login/options', bounded(200), authenticationOptions);
app.post('/api/passkey/login', bounded(30_000), async c => {
  const response = credentialResponse.extend({ response: z.object({
    clientDataJSON: base64, signature: base64, authenticatorData: base64, userHandle: base64.optional(),
  }) }).parse(await json(c));
  return verifyPasskey(c, response as AuthenticationResponseJSON);
});
app.post('/api/passkey/logout', bounded(200), logoutPasskey);

app.use('/api/owner/*', async (c, next) => {
  if (!(await isOwner(c.req.raw, c.env))) return c.json({ error: '소유자 인증이 필요합니다.' }, 401);
  if (!sameOrigin(c.req.raw)) return c.json({ error: '다른 사이트에서 보낸 요청을 처리할 수 없습니다.' }, 403);
  await next();
});
app.get('/api/owner/bootstrap', async c => c.json({ ...await bootstrap(c.env.DB), authMode: c.env.AUTH_MODE === 'passkey' ? 'passkey' : 'access' }));
app.get('/api/owner/records', async c => c.json(await listRecords(c.env.DB, new URL(c.req.url).searchParams)));
app.get('/api/owner/records/:id', async c => c.json(await getRecord(c.env.DB, pathId(c))));
app.put('/api/owner/records/:id', bounded(1_200_000), async c => {
  const { expected, record } = z.object({ expected: revision.nullable(), record: z.unknown() }).parse(await json(c));
  const input = validateRecord(record);
  if (input.id !== pathId(c)) throw new InputError('기록 식별자가 일치하지 않습니다.');
  return c.json(await saveRecord(c.env.DB, input, expected));
});
app.post('/api/owner/records/:id/deletion', bounded(2000), async c => {
  const { version, action } = z.object({ version: revision, action: z.enum(['trash','restore','purge']) }).parse(await json(c));
  await setDeleted(c.env.DB, pathId(c), version, action);
  return c.json({ ok: true });
});
app.get('/api/owner/records/:id/history', async c => {
  const { results } = await c.env.DB.prepare('SELECT version,created_at FROM record_versions WHERE record_id=? ORDER BY version DESC LIMIT 100')
    .bind(pathId(c)).all();
  return c.json(results);
});
app.get('/api/owner/records/:id/history/:version', async c => {
  const version = revision.parse(Number(c.req.param('version')));
  const row = await c.env.DB.prepare('SELECT snapshot FROM record_versions WHERE record_id=? AND version=?')
    .bind(pathId(c), version).first<string>('snapshot');
  if (!row) throw new InputError('이전 버전을 찾을 수 없습니다.', 404);
  return c.json(JSON.parse(row));
});
app.post('/api/owner/records/:id/history/:version/restore', bounded(2000), async c => {
  const version = revision.parse(Number(c.req.param('version')));
  const recordId = pathId(c);
  const { expected } = z.object({ expected: revision }).parse(await json(c));
  const [current, row] = await Promise.all([getRecord(c.env.DB, recordId),
    c.env.DB.prepare('SELECT snapshot FROM record_versions WHERE record_id=? AND version=?').bind(recordId, version).first<string>('snapshot')]);
  if (!row) throw new InputError('이전 버전을 찾을 수 없습니다.', 404);
  const previous = JSON.parse(row) as RecordInput;
  // Restore content and common metadata while keeping a newer type conversion intact.
  const record = { ...previous, kind: current.kind, details: current.kind === previous.kind ? previous.details : current.details,
    category_id: current.kind === previous.kind ? previous.category_id : current.category_id };
  return c.json(await saveRecord(c.env.DB, record, expected));
});
app.post('/api/owner/years', bounded(2000), async c => {
  const value = z.object({ year }).parse(await json(c));
  await c.env.DB.prepare('INSERT OR IGNORE INTO years VALUES (?)').bind(value.year).run();
  return c.json({ ok: true });
});
app.put('/api/owner/settings', bounded(7000), async c => {
  const value = z.object({ sections: z.array(z.enum(homeSections)).max(homeSections.length), publicEnabled: z.boolean() }).parse(await json(c));
  await c.env.DB.prepare('UPDATE settings SET sections=?,public_enabled=? WHERE singleton=1')
    .bind(JSON.stringify([...new Set(value.sections)]), Number(value.publicEnabled)).run();
  return c.json({ ok: true });
});
app.post('/api/owner/categories', bounded(3000), async c => {
  const value = z.object({ id: id.optional(), space: z.enum(Object.keys(spaces)), name: z.string().trim().normalize().min(1).max(60) }).parse(await json(c));
  try {
    if (value.id) await c.env.DB.prepare('UPDATE categories SET name=? WHERE id=? AND space=?').bind(value.name, value.id, value.space).run();
    else await c.env.DB.prepare('INSERT INTO categories VALUES (?,?,?)').bind(crypto.randomUUID(), value.space, value.name).run();
  } catch (error) {
    if (String(error).includes('UNIQUE')) throw new InputError('이미 있는 분류 이름입니다.', 409);
    throw error;
  }
  return c.json({ ok: true });
});
app.post('/api/owner/tags', bounded(3000), async c => {
  const value = z.object({ from: tag.optional(), to: tag.nullable() }).parse(await json(c));
  const writes: D1PreparedStatement[] = [];
  if (value.from && value.from === value.to) return c.json({ ok: true });
  if (value.to) writes.push(c.env.DB.prepare('INSERT OR IGNORE INTO tags VALUES (?)').bind(value.to));
  if (value.from) {
    writes.push(c.env.DB.prepare('UPDATE records SET version=version+1,updated_at=? WHERE id IN (SELECT record_id FROM record_tags WHERE tag=?)')
      .bind(new Date().toISOString(), value.from));
    if (value.to) writes.push(c.env.DB.prepare('INSERT OR IGNORE INTO record_tags SELECT record_id,? FROM record_tags WHERE tag=?').bind(value.to, value.from));
    writes.push(c.env.DB.prepare('DELETE FROM tags WHERE name=?').bind(value.from));
  }
  if (writes.length) await c.env.DB.batch(writes);
  return c.json({ ok: true });
});

app.post('/api/owner/files', bounded(originalLimit + thumbnailLimit + 32_768), async c => c.json(await upload(c.env, await c.req.formData()), 201));
app.get('/api/owner/files/:id', c => assetResponse(c.env, pathId(c), c.req.query('thumb') === '1'));
app.get('/api/owner/metrics', async c => {
  const selected = c.req.query('year') || null;
  const [goals, scripture] = await Promise.all([
    c.env.DB.prepare(`SELECT count(*) AS total,
      coalesce(sum(status IS NULL OR status NOT IN ('보류','취소')),0) AS active,
      coalesce(sum(status='완료'),0) AS complete,
      coalesce(round(avg(CASE WHEN status IN ('보류','취소') THEN NULL WHEN status='완료' THEN 100
        WHEN method='수치' AND target > 0 THEN min(100,max(0,coalesce(current,0)/target*100))
        ELSE coalesce(progress,0) END)),0) AS progress
      FROM goals g JOIN records r ON r.id=g.record_id WHERE r.deleted_at IS NULL AND (? IS NULL OR r.year=?)`)
      .bind(selected, selected).first(),
    c.env.DB.prepare(`SELECT count(*) AS count FROM (SELECT DISTINCT book,chapter FROM scripture_progress sp
      JOIN records r ON r.id=sp.record_id WHERE r.deleted_at IS NULL AND (? IS NULL OR r.year=?))`)
      .bind(selected, selected).first<number>('count'),
  ]);
  return c.json({ goals, scripture });
});
app.get('/api/owner/trends', async c => {
  const selected = c.req.query('year') || null;
  const from = c.req.query('from') || null, to = c.req.query('to') || null;
  const { results } = await c.env.DB.prepare(`SELECT id,title,target,unit,
    (SELECT json_group_array(json_object('date',day,'value',value)) FROM
      (SELECT coalesce(er.happened_on,substr(er.created_at,1,10)) AS day, e.value FROM tracker_entries e
        JOIN records er ON er.id=e.record_id WHERE e.tracker_id=r.id AND er.deleted_at IS NULL
        AND (? IS NULL OR er.year=?) AND (? IS NULL OR coalesce(er.happened_on,substr(er.created_at,1,10))>=?)
        AND (? IS NULL OR coalesce(er.happened_on,substr(er.created_at,1,10))<=?) ORDER BY day DESC LIMIT 30)) AS points
    FROM trackers t JOIN records r ON r.id=t.record_id WHERE r.deleted_at IS NULL ORDER BY r.updated_at DESC LIMIT 30`)
    .bind(selected, selected, from, from, to, to).all<{ points: string }>();
  return c.json(results.map(row => ({ ...row, points: JSON.parse(row.points).reverse() })).filter(row => row.points.length));
});
app.get('/api/owner/storage', async c => {
  const row = await measureStorage(c.env, c.req.query('refresh') === '1');
  return c.json({ files: row.objects, bytes: row.bytes, measuredAt: row.measured_at,
    warningBytes: storageWarning, limitBytes: imageCapacity });
});

function publicText(text: string) {
  const privatePath = /(?:https?:\/\/[^/\s<>()\]]+)?\/(?:api\/owner\/[^\s<>()\]]+|app\/record\/[\da-f-]{36})(?:\?[^\s<>()\]]*)?/gi;
  return text.replace(privatePath, '[비공개 주소]');
}

app.post('/api/owner/records/:id/publication', bounded(publicImageLimit + 32_768), async c => {
  const form = await c.req.formData();
  const access = visibility.parse(form.get('visibility'));
  const expected = revision.parse(Number(form.get('version')));
  const record = await getRecord(c.env.DB, pathId(c));
  if (!catalog[record.kind].publish || record.deleted_at) throw new InputError('이 기록 유형은 공개할 수 없습니다.', 403);
  if (record.version !== expected) throw new InputError('최신 기록을 확인한 뒤 공개해 주세요.', 409);
  const enabled = await c.env.DB.prepare('SELECT public_enabled FROM settings WHERE singleton=1').first<number>('public_enabled');
  if (!enabled) throw new InputError('설정에서 공개 기능을 켜 주세요.', 403);
  const file = form.get('image');
  if (record.kind === 'photo' && !(file instanceof File)) throw new InputError('공개할 사진을 선택해 주세요.');
  if (file instanceof File && record.kind !== 'photo') throw new InputError('공개 사진 기록에만 이미지를 추가할 수 있습니다.');
  const slug = record.publication?.slug ?? crypto.randomUUID();
  let imageKey: string | null = null;
  let writingSnapshot = false;
  try {
    if (file instanceof File) {
      const bytes = stripPng(new Uint8Array(await file.arrayBuffer()));
      const key = 'published/' + crypto.randomUUID();
      await withStorageWrite(c.env, bytes.byteLength, 1, true,
        () => c.env.FILES.put(key, bytes, { httpMetadata: { contentType: 'image/png' } }));
      imageKey = key;
    }
    writingSnapshot = true;
    await runGuarded(c.env.DB, [
      c.env.DB.prepare(`INSERT INTO publications(slug,record_id,kind,visibility,title,body,image_key,published_at)
        SELECT ?,id,kind,?,?,?, ?,? FROM records WHERE id=? AND version=? AND deleted_at IS NULL
        AND (SELECT public_enabled FROM settings WHERE singleton=1)=1
        ON CONFLICT(record_id) DO UPDATE SET visibility=excluded.visibility,title=excluded.title,body=excluded.body,
          image_key=excluded.image_key,published_at=excluded.published_at`)
        .bind(slug, access, publicText(record.title), publicText(record.body), imageKey, new Date().toISOString(), record.id, expected),
      ...changed(c.env.DB),
    ]);
  } catch (error) {
    if (imageKey) {
      const referenced = writingSnapshot ? await c.env.DB.prepare('SELECT 1 FROM publications WHERE image_key=?').bind(imageKey)
        .first().then(Boolean).catch(() => true) : false;
      if (!referenced && (!writingSnapshot || error instanceof InputError)) await c.env.FILES.delete(imageKey).catch(() => undefined);
    }
    throw error;
  }
  return c.json(await getRecord(c.env.DB, record.id));
});
app.delete('/api/owner/records/:id/publication', async c => {
  await c.env.DB.prepare('DELETE FROM publications WHERE record_id=?').bind(pathId(c)).run();
  return c.json({ ok: true });
});
app.get('/api/public', async c => {
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(c.req.query('offset')) || 0)));
  const kind = c.req.query('kind') ?? '';
  const { results } = await c.env.DB.prepare(`SELECT slug,kind,title,published_at,substr(body,1,180) AS body,image_key IS NOT NULL AS image
    FROM publications WHERE visibility='public' AND (SELECT public_enabled FROM settings WHERE singleton=1)=1
    AND (?='' OR kind=?) ORDER BY published_at DESC,slug LIMIT 25 OFFSET ?`).bind(kind, kind, offset).all();
  return c.json({ items: results.slice(0, 24), next: results.length > 24 ? offset + 24 : null });
});
app.get('/api/public/:slug', async c => {
  const record = await publicItem(c.env.DB, id.parse(c.req.param('slug')));
  if (!record) throw new InputError('공개 기록을 찾을 수 없습니다.', 404);
  const { image_key, ...snapshot } = record;
  return c.json({ ...snapshot, image: Boolean(image_key) });
});
app.get('/api/public/:slug/image', async c => {
  const record = await publicItem(c.env.DB, id.parse(c.req.param('slug')));
  const image = record?.image_key ? await c.env.FILES.get(record.image_key) : null;
  if (!image) throw new InputError('공개 사진을 찾을 수 없습니다.', 404);
  return new Response(image.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': noCache } });
});
app.get('/api/owner/backup', async c => {
  try {
    const bytes = await backupBundle(c.env, true);
    await backupLog(c.env.DB, 'manual', 'success', '전체 백업을 생성했습니다.');
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="cw_b_site-backup.zip"' },
    });
  } catch (error) {
    await backupLog(c.env.DB, 'manual', 'failure', '전체 백업을 생성하지 못했습니다.');
    throw error;
  }
});
app.post('/api/owner/backup/database', bounded(1000), async c => {
  if (!await dailyBackup(c.env)) throw new InputError('DB 백업을 생성하거나 검증하지 못했습니다.', 503);
  return c.json({ ok: true });
});
app.post('/api/owner/restore', bounded(19 * 1024 * 1024), async c => {
  const confirm = c.req.header('X-Restore-Confirm') === 'restore-empty';
  try { return c.json(await restoreBundle(c.env, new Uint8Array(await c.req.arrayBuffer()), confirm)); }
  catch (error) {
    if (confirm) await backupLog(c.env.DB, 'restore', 'failure', '복원 검증 또는 저장에 실패했습니다.');
    throw error;
  }
});
app.get('/api/owner/backup-status', async c => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM (
    SELECT *, row_number() OVER (PARTITION BY channel,status ORDER BY created_at DESC) AS ordinal FROM backup_logs
  ) WHERE ordinal=1 ORDER BY created_at DESC`).all();
  return c.json(results);
});

app.use('/api/backup/*', async (c, next) => {
  if (!(await backupAuthorized(c.req.raw, c.env))) return c.json({ error: '백업 인증이 필요합니다.' }, 401);
  await next();
});
app.get('/api/backup/index', async c => c.json(await exportIndex(c.env)));
app.get('/api/backup/object', c => backupObject(c.env, c.req.query('key') ?? ''));
app.post('/api/backup/status', bounded(1000), async c => {
  const { status } = z.object({ status: z.enum(['success','failure']) }).parse(await json(c));
  await backupLog(c.env.DB, 'external', status, status === 'success' ? '암호화된 주간 백업을 외부 저장소에 검증했습니다.' : '외부 백업 작업이 실패했습니다.');
  return c.json({ ok: true });
});

app.all('/api/*', c => c.json({ error: '요청 경로를 찾을 수 없습니다.' }, 404));
app.get('/login', async c => {
  if (c.env.AUTH_MODE !== 'passkey' || await isOwner(c.req.raw, c.env)) return c.redirect('/app');
  return c.env.WEB.fetch(new URL('/index.html', c.req.url));
});
app.get('*', async c => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith('/assets/') || url.pathname === '/forest.webp') return c.env.WEB.fetch(c.req.raw);
  const publicRoute = url.pathname === '/' || url.pathname === '/public' || /^\/public\/[\da-f-]{36}$/i.test(url.pathname);
  if (!publicRoute && !(await isOwner(c.req.raw, c.env))) {
    if (c.env.AUTH_MODE === 'passkey' && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) {
      return c.redirect('/login?next=' + encodeURIComponent(url.pathname + url.search));
    }
    return c.html('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>cw_b_site</title><main><h1>cw_b_site</h1><p>이 공간에 들어가려면 소유자 인증이 필요합니다.</p><a href="/public">공개 기록</a></main></html>', 401);
  }
  const slug = publicRoute ? url.pathname.split('/')[2] : undefined;
  const snapshot = slug ? await publicItem(c.env.DB, slug) : null;
  url.pathname = '/index.html';
  const entry = await c.env.WEB.fetch(new Request(url, { method: c.req.method }));
  if (!snapshot) return new Response(entry.body, { status: slug ? 404 : entry.status, headers: entry.headers });
  const title = (snapshot.title || '공개 기록') + ' · cw_b_site';
  return new HTMLRewriter()
    .on('title', { element: element => { element.setInnerContent(title); } })
    .on('head', { element: element => {
      const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      element.append(`<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(snapshot.body.slice(0, 150))}">`, { html: true });
      if (snapshot.image_key) element.append(`<meta property="og:image" content="${escape(url.origin + '/api/public/' + snapshot.slug + '/image')}">`, { html: true });
      if (snapshot.visibility === 'unlisted') element.append('<meta name="robots" content="noindex, nofollow">', { html: true });
    } }).transform(entry);
});

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const response = await app.fetch(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
    }
    headers.set('Cache-Control', noCache);
    // Asset service validators must not elicit a stale authenticated HTML response.
    if (!new URL(request.url).pathname.startsWith('/assets/')) headers.delete('ETag');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(dailyBackup(env));
  },
};
