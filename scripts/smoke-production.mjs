import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

const host = process.env.CW_HOST;
const auth = process.env.CW_AUTH_MODE || 'passkey';
if (!/^[a-z0-9.-]+$/.test(host ?? '')) throw new Error('운영 주소가 없습니다.');
const base = 'https://' + host;
const request = (path, method = 'GET') => fetch(base + path, { method, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
let ready;
let home;
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    [ready, home] = await Promise.all([request('/api/public'), request('/')]);
    if (ready.ok && home.ok) break;
  } catch { /* Custom hostname provisioning and deployments may take time. */ }
  await setTimeout(5000);
}
assert.equal(ready?.status, 200, '공개 API가 응답하지 않습니다.');
const feed = await ready.json();
assert.ok(Array.isArray(feed.items) && Array.isArray(feed.types), '공개 피드 API가 예상한 형식을 반환하지 않았습니다.');
for (const post of feed.items) assert.ok(post.visibility === 'public' && Array.isArray(post.images));
assert.equal(home?.status, 200, '공개 홈페이지에서 로그인을 요청합니다.');
assert.match(await home.text(), /<title>cw_b_site<\/title>/);
assert.equal((await request('/api/public', 'POST')).status, 404, '공개 API에서 쓰기 요청을 처리합니다.');
for (const path of ['/app', '/api/owner/storage', '/api/owner/reader', '/api/owner/reader/edition/kant-a/chapter/2', '/api/owner/bootstrap', '/app/calendar', '/api/owner/calendar', '/api/owner/calendar/days?from=2028-03-01&to=2028-03-31', '/api/owner/files/00000000-0000-4000-8000-000000000000']) {
  const response = await request(path);
  assert.ok([302,401,403].includes(response.status), path + ': 익명 접근이 차단되지 않았습니다.');
}
assert.ok([401,403,404].includes((await request('/reader-corpus/kant-a/2.json')).status), '익명 요청이 원전 본문 파일을 읽습니다.');
assert.equal((await request('/api/owner/reader/edition/kant-ko-b/chapter/6/source?paragraph=1')).status, 401);
assert.ok([401,403,404].includes((await request('/reader-corpus/kant-ko-b/6.json')).status), '익명 요청이 한국어 번역 파일을 읽습니다.');
assert.equal((await request('/api/backup/index')).status, 401, '백업 API가 인증을 요구하지 않습니다.');
if (auth === 'passkey') {
  const workspace = await request('/app');
  assert.equal(workspace.status, 302);
  assert.equal(new URL(workspace.headers.get('location'), base).pathname, '/login');
  const login = await request('/login');
  assert.equal(login.status, 200);
  const state = await request('/api/passkey/state');
  assert.equal(state.status, 200, '패스키 설정, Worker 시크릿 또는 D1 마이그레이션을 확인해 주세요.');
  assert.equal(typeof (await state.json()).enrolled, 'boolean');
}
console.log('공개 홈페이지와 읽기 전용 API, 패스키 화면, 익명 작업실·캘린더·첨부·백업 차단을 확인했습니다.');
