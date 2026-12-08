import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import tables from '../shared/backup-tables.json' with { type: 'json' };

const [base, destination, sqlPath, previousRoot] = process.argv.slice(2);
const token = process.env.CW_BACKUP_TOKEN;
if (!base || !destination || !token || token.length < 32) {
  console.error('사용법: CW_BACKUP_TOKEN=… npm run backup -- https://사이트 새-디렉터리 [신뢰할-D1-SQL] [이전-백업-디렉터리]');
  process.exit(2);
}
const origin = new URL(base);
if (origin.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(origin.hostname)) throw new Error('HTTPS가 필요합니다.');
const root = resolve(destination);
const manifest = { format: 'cw_b_site', version: 1, createdAt: '', files: {} };
const headers = { Authorization: 'Bearer ' + token };
const known = /^(private|thumb|published|reader)\/[\da-f-]{36}$/i;
const rooms = {
  memo: 'memo', writing: 'writing', study_project: 'study', study_note: 'study', source: 'study',
  work: 'culture', review: 'culture', photo: 'photography', album: 'photography', goal: 'yearly', goal_log: 'yearly',
  reflection: 'yearly', tracker: 'personal', entry: 'personal', project: 'personal', scripture: 'personal', space: 'spaces', space_entry: 'spaces',
};
async function get(path) {
  const response = await fetch(new URL(path, origin), { headers, redirect: 'error', signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`백업 API 응답 HTTP ${response.status}`);
  return response;
}
async function store(file, contents) {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  const hash = createHash('sha256');
  let bytes = 0;
  const verify = new Transform({ transform(chunk, _encoding, done) {
    bytes += chunk.length;
    hash.update(chunk);
    done(null, chunk);
  } });
  await pipeline(contents, verify, createWriteStream(path, { flags: 'wx', mode: 0o600 }));
  manifest.files[file] = { bytes, sha256: hash.digest('hex') };
}
const identifier = key => {
  if (!/^[\w]+$/.test(key)) throw new Error('Unexpected schema identifier');
  return '"' + key + '"';
};
const value = input => input === null ? 'NULL' : typeof input === 'number' ? String(input) :
  "CAST(X'" + Buffer.from(input, 'utf8').toString('hex') + "' AS TEXT)";


const selects = {
  assets: 'SELECT * FROM assets WHERE gc_at IS NULL',
  backup_logs: 'SELECT * FROM backup_logs ORDER BY created_at DESC LIMIT 365',
};

function nativeSnapshot(text) {
  const db = new DatabaseSync(':memory:');
  try {
    try { db.exec(text); }
    catch { throw new Error('Cloudflare SQL 덤프를 열지 못했습니다.'); }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('D1 스냅샷 관계 검증 실패');
    for (const table of tables) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
        throw new Error('D1 스냅샷에 필요한 테이블이 없습니다: ' + table);
      }
    }
    return db;
  } catch (error) { db.close(); throw error; }
}

async function reuseOriginal(object, expected) {
  if (!previousRoot || !expected) return false;
  const path = resolve(previousRoot, 'assets', object);
  const hash = createHash('sha256');
  let bytes = 0;
  try {
    for await (const chunk of createReadStream(path)) { hash.update(chunk); bytes += chunk.length; }
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (hash.digest('hex') !== expected.digest || bytes !== expected.size) return false;
  await store('assets/' + object, createReadStream(path));
  return true;
}

let db;
try {
  let data;
  if (sqlPath) {
    db = nativeSnapshot(await readFile(sqlPath, 'utf8'));
    manifest.createdAt = new Date().toISOString();
  } else {
    const exported = await (await get('/api/backup/index')).json();
    data = exported.data;
    manifest.createdAt = exported.createdAt;
  }
  const rows = table => db ? db.prepare(selects[table] ?? 'SELECT * FROM ' + identifier(table)).iterate() : data[table];
  await mkdir(root, { mode: 0o700 });
  async function* recordsJson() {
    yield Buffer.from('{');
    for (const [index, table] of tables.entries()) {
      yield Buffer.from((index ? ',' : '') + JSON.stringify(table) + ':[');
      let first = true;
      for (const row of rows(table)) {
        yield Buffer.from((first ? '' : ',') + JSON.stringify(row));
        first = false;
      }
      yield Buffer.from(']');
    }
    yield Buffer.from('}');
  }
  await store('database/records.json', recordsJson());
  async function* dump() {
    yield Buffer.from('PRAGMA defer_foreign_keys=ON;\nDELETE FROM settings;\n');
    for (const table of tables) {
      for (const row of rows(table)) yield Buffer.from(`INSERT INTO ${identifier(table)} (${Object.keys(row).map(identifier).join(',')}) VALUES (${Object.values(row).map(value).join(',')});\n`);
    }
  }
  await store('database/database.sql', dump());
  function* objects() {
    for (const asset of rows('assets')) {
      yield ['private/' + asset.id, asset];
      if (asset.thumbnail) yield ['thumb/' + asset.id, null];
    }
    for (const publication of rows('publications')) if (publication.image_key) yield [publication.image_key, null];
    for (const image of rows('publication_images')) yield [image.image_key, null];
    for (const edition of rows('reader_editions')) yield ['reader/' + edition.id, { digest: edition.digest, size: edition.byte_size }];
  }
  for (const [object, original] of objects()) {
    if (!known.test(object)) throw new Error('잘못된 객체 경로입니다.');
    const path = 'assets/' + object;
    if (!await reuseOriginal(object, original)) {
      const response = await get('/api/backup/object?key=' + encodeURIComponent(object));
      await store(path, Readable.fromWeb(response.body));
    }
    if (original && (manifest.files[path].sha256 !== original.digest || manifest.files[path].bytes !== original.size)) {
      throw new Error('DB와 원본 파일의 해시 또는 바이트 수가 다릅니다.');
    }
  }
  for (const record of rows('records')) {
    if (!rooms[record.kind] || !/^[\da-f-]{36}$/i.test(record.id)) throw new Error('기록 식별자 또는 유형을 확인해 주세요.');
    await store(`${rooms[record.kind]}/${record.id}.md`, [Buffer.from('# ' + (record.title || '제목 없음') + '\n\n' + record.body + '\n')]);
  }
  await store('README.txt', [await readFile(new URL('../BACKUP_RESTORE.md', import.meta.url))]);
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
  console.log(`검증 완료: ${Object.keys(manifest.files).length}개 파일`);
} catch (error) {
  console.error('백업 실패. manifest.json이 없는 작업 디렉터리는 완전한 백업이 아닙니다.', error.message);
  process.exitCode = 1;
} finally {
  db?.close();
}
