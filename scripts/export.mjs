import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const [base, destination] = process.argv.slice(2);
const token = process.env.CW_BACKUP_TOKEN;
if (!base || !destination || !token || token.length < 32) {
  console.error('사용법: CW_BACKUP_TOKEN=… npm run backup -- https://사이트 새-디렉터리');
  process.exit(2);
}
const origin = new URL(base);
if (origin.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(origin.hostname)) throw new Error('HTTPS가 필요합니다.');
const root = resolve(destination);
const manifest = { format: 'cw_b_site', version: 1, createdAt: '', files: {} };
const headers = { Authorization: 'Bearer ' + token };
const known = /^(private|thumb|published)\/[\da-f-]{36}$/i;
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

try {
  const { data, objects, createdAt } = await (await get('/api/backup/index')).json();
  await mkdir(root, { mode: 0o700 });
  manifest.createdAt = createdAt;
  await store('database/records.json', [Buffer.from(JSON.stringify(data))]);
  async function* dump() {
    yield Buffer.from('PRAGMA defer_foreign_keys=ON;\nDELETE FROM settings;\n');
    for (const [table, rows] of Object.entries(data)) {
      for (const row of rows) yield Buffer.from(`INSERT INTO ${identifier(table)} (${Object.keys(row).map(identifier).join(',')}) VALUES (${Object.values(row).map(value).join(',')});\n`);
    }
  }
  await store('database/database.sql', dump());
  const originals = new Map(data.assets.map(asset => ['private/' + asset.id, asset]));
  for (const object of objects) {
    if (!known.test(object)) throw new Error('잘못된 객체 경로입니다.');
    const response = await get('/api/backup/object?key=' + encodeURIComponent(object));
    const path = 'assets/' + object;
    await store(path, Readable.fromWeb(response.body));
    const expected = originals.get(object);
    if (expected && (manifest.files[path].sha256 !== expected.digest || manifest.files[path].bytes !== expected.size)) {
      throw new Error('DB와 원본 파일의 해시 또는 바이트 수가 다릅니다.');
    }
  }
  for (const record of data.records) {
    if (!rooms[record.kind] || !/^[\da-f-]{36}$/i.test(record.id)) throw new Error('기록 식별자 또는 유형을 확인해 주세요.');
    await store(`${rooms[record.kind]}/${record.id}.md`, [Buffer.from('# ' + (record.title || '제목 없음') + '\n\n' + record.body + '\n')]);
  }
  await store('README.txt', [await readFile(new URL('../BACKUP_RESTORE.md', import.meta.url))]);
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });
  console.log(`검증 완료: ${Object.keys(manifest.files).length}개 파일`);
} catch (error) {
  console.error('백업 실패. manifest.json이 없는 작업 디렉터리는 완전한 백업이 아닙니다.', error.message);
  process.exitCode = 1;
}
