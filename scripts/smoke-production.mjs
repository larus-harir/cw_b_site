import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

const host = process.env.CW_HOST;
const auth = process.env.CW_AUTH_MODE || 'passkey';
if (!/^[a-z0-9.-]+$/.test(host ?? '')) throw new Error('운영 주소가 없습니다.');
const base = 'https://' + host;
const request = path => fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
let ready;
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    ready = await request('/api/public');
    if (ready.ok) break;
  } catch { /* Custom hostname provisioning and deployments may take time. */ }
  await setTimeout(5000);
}
assert.equal(ready?.status, 200, '공개 API가 응답하지 않습니다.');
assert.ok(Array.isArray((await ready.json()).items), '공개 API가 예상한 형식을 반환하지 않았습니다.');
for (const path of ['/app', '/api/owner/bootstrap', '/api/owner/files/00000000-0000-4000-8000-000000000000']) {
  const response = await request(path);
  assert.ok([302,401,403].includes(response.status), path + ': 익명 접근이 차단되지 않았습니다.');
}
assert.equal((await request('/api/backup/index')).status, 401, '백업 API가 인증을 요구하지 않습니다.');
if (auth === 'passkey') {
  const state = await request('/api/passkey/state');
  assert.equal(state.status, 200, '패스키 설정, Worker 시크릿 또는 D1 마이그레이션을 확인해 주세요.');
  assert.equal(typeof (await state.json()).enrolled, 'boolean');
}
console.log('공개 API, 익명 개인 HTML/API/첨부 차단, 백업 인증을 확인했습니다.');
