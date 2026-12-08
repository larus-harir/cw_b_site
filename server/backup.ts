import { withStorageWrite } from './storage';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { z } from 'zod';
import { catalog } from '../shared/catalog';
import tables from '../shared/backup-tables.json';
import type { Env } from './auth';
import { digest, fileMime, privateKey, stripPng, thumbKey } from './files';
import { InputError } from './validation';

type Row = Record<string, string | number | null>;
type Data = Record<string, Row[]>;
const LIMIT = 18 * 1024 * 1024;
const created = () => new Date().toISOString();
const sqlValue = (value: Row[string]) => value === null ? 'NULL' : typeof value === 'number'
  ? String(value) : "CAST(X'" + Array.from(strToU8(value), byte => byte.toString(16).padStart(2, '0')).join('') + "' AS TEXT)";
const identifier = (name: string) => '"' + name.replaceAll('"', '""') + '"';
const addedTables = ['publication_details', 'publication_images', 'calendar_events'];
const readerTables = tables.filter(table => table.startsWith('reader_'));
const publishedPaths = (data: Data) => [
  ...data.publications.flatMap(row => row.image_key ? [String(row.image_key)] : []),
  ...data.publication_images.map(row => String(row.image_key)),
];
const filePaths = (data: Data) => [
  ...data.assets.flatMap(row => [privateKey(String(row.id)), ...(row.thumbnail ? [thumbKey(String(row.id))] : [])]),
  ...publishedPaths(data),
  ...data.reader_editions.map(row => 'reader/' + row.id),
];
const validKey = /^(private|thumb|published|reader)\/[\da-f-]{36}$/i;
const manifestSchema = z.object({
  format: z.literal('cw_b_site'), version: z.literal(1), createdAt: z.iso.datetime(),
  files: z.record(z.string(), z.object({ sha256: z.string().regex(/^[\da-f]{64}$/), bytes: z.number().int().nonnegative() })),
});
const textSchema = z.union([z.string(), z.number(), z.null()]);
const dataSchema = z.record(z.string(), z.array(z.record(z.string(), textSchema)));

export async function snapshot(db: D1Database) {
  const results = await db.batch<Row>(tables.map(table => db.prepare(
    table === 'assets' ? 'SELECT * FROM assets WHERE gc_at IS NULL' :
    table === 'backup_logs' ? 'SELECT * FROM backup_logs ORDER BY created_at DESC LIMIT 365' : `SELECT * FROM ${table}`)));
  return Object.fromEntries(tables.map((table, index) => [table, results[index].results])) as Data;
}

export function sqlDump(data: Data) {
  return ['PRAGMA defer_foreign_keys=ON;', 'DELETE FROM settings;',
    ...tables.flatMap(table => data[table].map(row => `INSERT INTO ${identifier(table)} (${Object.keys(row).map(identifier).join(',')}) VALUES (${Object.values(row).map(sqlValue).join(',')});`))].join('\n');
}

export function portableData(data: Data) {
  const files: Record<string, Uint8Array> = {
    'database/records.json': strToU8(JSON.stringify(data)),
    'database/database.sql': strToU8(sqlDump(data)),
    'README.txt': strToU8('cw_b_site · UTF-8\nmanifest.json: 파일의 바이트 수와 SHA-256\ndatabase: 데이터 복원을 위한 관계형 테이블\nassets: 첨부 원본, 썸네일, 공개 스냅샷\n'),
  };
  for (const record of data.records) {
    const definition = catalog[record.kind as keyof typeof catalog];
    files[`${definition.space}/${record.id}.md`] = strToU8(`# ${record.title || definition.label}\n\n${record.body}\n`);
  }
  return files;
}

export async function backupBundle(env: Env, includeFiles: boolean) {
  const data = await snapshot(env.DB);
  const files = portableData(data);
  let total = Object.values(files).reduce((sum, bytes) => sum + bytes.length, 0);
  for (const key of includeFiles ? filePaths(data) : []) {
    const obj = await env.FILES.get(key);
    if (!obj) throw new InputError('백업에 필요한 파일이 누락되었습니다.', 409);
    total += obj.size;
    if (total > LIMIT) throw new InputError('전체 백업이 웹 한도를 초과했습니다. 운영 스크립트를 사용해 주세요.', 413);
    files[`assets/${key}`] = new Uint8Array(await obj.arrayBuffer());
  }
  if (total > LIMIT) throw new InputError('문서가 웹 백업 크기 한도를 초과했습니다.', 413);
  const entries = [];
  for (const [path, bytes] of Object.entries(files)) {
    entries.push([path, { sha256: await digest(new Uint8Array(bytes)), bytes: bytes.length }]);
  }
  files['manifest.json'] = strToU8(JSON.stringify({ format: 'cw_b_site', version: 1, createdAt: created(), files: Object.fromEntries(entries) }, null, 2));
  return zipSync(files, { level: 0 });
}

export async function backupLog(db: D1Database, channel: string, status: string, message: string) {
  await db.prepare('INSERT INTO backup_logs VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), channel, status, message, created()).run();
}

export async function decodeBundle(env: Env, bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.length > LIMIT + 1024 * 1024) throw new InputError('웹 복원은 최대 19 MiB ZIP을 지원합니다.', 413);
  let total = 0;
  let files;
  try {
    files = unzipSync(bytes, { filter: entry => {
      total += entry.originalSize;
      // This format only accepts uncompressed members, avoiding decompression bombs.
      if (entry.compression !== 0 || entry.size !== entry.originalSize || total > LIMIT + 1024 * 1024 ||
          !/^[\w.\-/]+$/.test(entry.name) || entry.name.split('/').some(part => part === '.' || part === '..' || !part)) {
        throw new Error();
      }
      return true;
    } });
  } catch { throw new InputError('백업 ZIP 구조가 올바르지 않습니다.'); }
  if (!files['manifest.json'] || !files['database/records.json']) throw new InputError('백업 필수 파일이 없습니다.');
  const manifest = manifestSchema.parse(readJson(files['manifest.json']));
  if (Object.keys(files).length !== Object.keys(manifest.files).length + 1) throw new InputError('백업 파일 목록이 일치하지 않습니다.');
  for (const [path, entry] of Object.entries(manifest.files)) {
    const content = files[path];
    if (!content || content.length !== entry.bytes || await digest(new Uint8Array(content)) !== entry.sha256) {
      throw new InputError('백업 파일 체크섬이 일치하지 않습니다.');
    }
  }
  const data = dataSchema.parse(readJson(files['database/records.json']));
  // Version 1 exports from before the feed/calendar migration lack these additive tables.
  if (addedTables.every(table => !Object.hasOwn(data, table))) for (const table of addedTables) data[table] = [];
  if (readerTables.every(table => !Object.hasOwn(data, table))) for (const table of readerTables) data[table] = [];
  if (Object.keys(data).length !== tables.length || tables.some(table => !Object.hasOwn(data, table))) throw new InputError('백업 스키마 버전을 확인해 주세요.');
  // These nullable columns were added after the original ZIP format was released.
  for (const row of data.settings) {
    if (!Object.hasOwn(row, 'public_home')) row.public_home = null;
    if (!Object.hasOwn(row, 'focus_year')) row.focus_year = null;
  }
  for (const row of data.publications) {
    if (!Object.hasOwn(row, 'restricted_at')) row.restricted_at = null;
  }
  const schema = await env.DB.batch<{ name: string }>(tables.map(table => env.DB.prepare(`PRAGMA table_info(${table})`)));
  const columns = schema.map(result => result.results.map(column => column.name));
  tables.forEach((table, index) => {
    const allowed = columns[index];
    if (data[table].some(row => Object.keys(row).length !== allowed.length || allowed.some(key => !Object.hasOwn(row, key)))) {
      throw new InputError('백업 테이블 열이 일치하지 않습니다.');
    }
  });
  if (data.settings.length !== 1 || data.settings[0].singleton !== 1) throw new InputError('백업 설정을 확인해 주세요.');
  const paths = filePaths(data);
  for (const key of paths) {
    if (!validKey.test(key) || !files['assets/' + key]) throw new InputError('복원할 첨부파일이 누락되었습니다.');
  }
  for (const entry of data.assets) {
    const original = new Uint8Array(files['assets/' + privateKey(String(entry.id))]);
    if (fileMime(original) !== entry.mime || original.length !== entry.size ||
        await digest(original) !== entry.digest) throw new InputError('원본 파일 검증에 실패했습니다.');
    if (entry.thumbnail && fileMime(files['assets/' + thumbKey(String(entry.id))]) !== 'image/webp') throw new InputError('썸네일 형식이 올바르지 않습니다.');
  }
  for (const row of data.reader_editions) {
    const content = files['assets/reader/' + row.id];
    if (content.length !== row.byte_size || await digest(new Uint8Array(content)) !== row.digest) {
      throw new InputError('판본 원본 및 본문 데이터 체크섬이 일치하지 않습니다.');
    }
  }
  for (const key of publishedPaths(data)) {
    const content = files['assets/' + key];
    if (!key.startsWith('published/') || stripPng(new Uint8Array(content)).length !== content.length) {
      throw new InputError('공개 사진에 제거할 메타데이터가 있습니다.');
    }
  }
  return { data, files, paths, columns, manifest };
}

function readJson(bytes: Uint8Array) {
  try { return JSON.parse(strFromU8(bytes)); }
  catch { throw new InputError('백업 JSON을 읽을 수 없습니다.'); }
}

export async function restoreBundle(env: Env, bytes: Uint8Array<ArrayBuffer>, confirm: boolean) {
  const bundle = await decodeBundle(env, bytes);
  const preview = { createdAt: bundle.manifest.createdAt, records: bundle.data.records.length, events: bundle.data.calendar_events.length, files: bundle.paths.length };
  if (!confirm) return preview;
  // Only an empty target is accepted. Build a pre-restore copy before any write.
  const occupied = await env.DB.prepare("SELECT EXISTS(SELECT 1 FROM records) OR EXISTS(SELECT 1 FROM assets) OR EXISTS(SELECT 1 FROM calendar_events) OR EXISTS(SELECT 1 FROM reader_editions) OR EXISTS(SELECT 1 FROM reader_marks) AS occupied").first<number>('occupied');
  if (occupied) throw new InputError('기록 또는 파일이 있는 환경에는 가져올 수 없습니다. 별도 복원 환경을 사용해 주세요.', 409);
  const before = await backupBundle(env, true);
  await withStorageWrite(env, before.byteLength, 1, false, () => env.FILES.put('backups/pre-restore-' + crypto.randomUUID() + '.zip', before));
  const written: string[] = [];
  let committing = false;
  try {
    const restoredBytes = bundle.paths.reduce((sum, key) => sum + bundle.files['assets/' + key].byteLength, 0);
    await withStorageWrite(env, restoredBytes, bundle.paths.length, false, async () => {
      for (const key of bundle.paths) {
        const content = bundle.files['assets/' + key];
        const put = await env.FILES.put(key, content, { onlyIf: { etagDoesNotMatch: '*' },
          httpMetadata: { contentType: fileMime(content) ?? 'application/octet-stream' } });
        if (!put) throw new InputError('복원할 객체 키가 이미 존재합니다.', 409);
        written.push(key);
      }
    });
    const statements = [
      env.DB.prepare(`INSERT INTO write_guard VALUES (CASE WHEN NOT EXISTS(SELECT 1 FROM records)
        AND NOT EXISTS(SELECT 1 FROM assets) AND NOT EXISTS(SELECT 1 FROM calendar_events)
        AND NOT EXISTS(SELECT 1 FROM reader_editions) AND NOT EXISTS(SELECT 1 FROM reader_marks) THEN 1 ELSE 0 END)`),
      env.DB.prepare('DELETE FROM write_guard'),
      ...['years','categories','tags','settings','reader_preferences','reader_positions','backup_logs'].map(table => env.DB.prepare(`DELETE FROM ${table}`)),
    ];
    tables.forEach((table, index) => {
      const names = bundle.columns[index];
      const query = `INSERT INTO ${table} (${names.map(identifier).join(',')}) SELECT ${names.map(name => `json_extract(value,'$.${name}')`).join(',')} FROM json_each(?)`;
      let rows: string[] = [], size = 0;
      for (const row of bundle.data[table]) {
        const serialized = JSON.stringify(table === 'settings' ? { ...row, public_enabled: 0 } : row);
        if (size + serialized.length > 350_000 && rows.length) {
          statements.push(env.DB.prepare(query).bind('[' + rows.join(',') + ']'));
          rows = []; size = 0;
        }
        rows.push(serialized);
        size += serialized.length;
      }
      if (rows.length) statements.push(env.DB.prepare(query).bind('[' + rows.join(',') + ']'));
    });
    statements.push(env.DB.prepare(`UPDATE publications SET restricted_at=? WHERE restricted_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM records r LEFT JOIN publication_details d ON d.slug=publications.slug
      WHERE r.id=publications.record_id AND r.deleted_at IS NULL
        AND r.kind IN ('writing','review','photo','album','study_project','study_note')
        AND r.kind=coalesce(d.kind,publications.kind))`).bind(created()));
    // Restore already carries the initial data. Adopt its migration on a schema-only target.
    statements.push(
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`),
      env.DB.prepare(`INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0001_records.sql'),('0002_initial_data.sql'),('0007_public_boundary_and_dashboard.sql'),('0008_reader.sql')`),
      env.DB.prepare(`INSERT OR IGNORE INTO d1_migrations(name)
        SELECT '0003_passkeys.sql' WHERE EXISTS (SELECT 1 FROM sqlite_schema WHERE name='owner_passkeys')
        UNION ALL SELECT '0004_publication_cleanup.sql' WHERE EXISTS (SELECT 1 FROM sqlite_schema WHERE name='publication_cleanup')
        UNION ALL SELECT '0005_r2_usage.sql' WHERE EXISTS (SELECT 1 FROM sqlite_schema WHERE name='r2_usage')
        UNION ALL SELECT '0006_feed_calendar.sql' WHERE EXISTS (SELECT 1 FROM sqlite_schema WHERE name='calendar_events')`),
    );
    statements.push(env.DB.prepare('INSERT INTO backup_logs VALUES (?,?,?,?,?)')
      .bind(crypto.randomUUID(), 'restore', 'success', '분리된 환경에 백업을 복원했습니다.', created()));
    committing = true;
    await env.DB.batch(statements);
  } catch (error) {
    if (written.length && !committing) await env.FILES.delete(written).catch(() => undefined);
    if (error instanceof InputError) throw error;
    throw new InputError('관계형 데이터 검증 또는 DB 복원에 실패했습니다.', 409);
  }
  return preview;
}

export async function dailyBackup(env: Env) {
  const key = 'backups/daily/' + created().replaceAll(':','-') + '.json';
  try {
    const data = JSON.stringify(await snapshot(env.DB));
    const bytes = strToU8(data);
    const sha256 = await digest(bytes);
    const object = await withStorageWrite(env, bytes.byteLength, 1, false,
      () => env.FILES.put(key, data, { sha256, httpMetadata: { contentType: 'application/json' },
        customMetadata: { sha256, format: 'cw_b_site', version: '1' } }));
    const stored = await env.FILES.head(key);
    if (!stored || stored.version !== object.version || stored.customMetadata?.sha256 !== sha256) {
      throw new Error('Daily backup verification failed');
    }
    await backupLog(env.DB, 'daily', 'success', 'DB 백업을 저장했습니다.');
    return true;
  } catch {
    await backupLog(env.DB, 'daily', 'failure', 'DB 백업을 생성하거나 저장하지 못했습니다.');
    return false;
  }
}

export const exportIndex = async (env: Env) => {
  const data = await snapshot(env.DB);
  return { data, objects: filePaths(data), createdAt: created() };
};

export async function backupObject(env: Env, key: string) {
  if (!validKey.test(key)) throw new InputError('잘못된 첨부파일 키입니다.');
  const object = await env.FILES.get(key);
  if (!object) throw new InputError('백업에 필요한 파일이 누락되었습니다.', 404);
  return new Response(object.body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size) } });
}
