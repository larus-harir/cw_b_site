import { expect, test } from '@playwright/test';

const origin = 'http://localhost:3313';
const validCode = 'a'.repeat(64);
test('owner passkey enrollment, persistent login, and server-side logout', async ({ page, context, request }) => {
  const api = origin + '/api/passkey';
  expect((await request.get(origin + '/api/owner/bootstrap')).status()).toBe(401);
  expect((await request.get(origin + '/api/owner/files/00000000-0000-4000-8000-000000000000')).status()).toBe(401);
  expect((await request.get(origin + '/api/public')).ok()).toBe(true);
  expect((await request.post(api + '/enroll/options', { headers: { Origin: 'https://other.test' }, data: { code: validCode } })).status()).toBe(403);
  expect((await request.post(api + '/enroll/options', { headers: { Origin: origin }, data: { code: 'b'.repeat(64) } })).status()).toBe(401);

  const devtools = await context.newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
    automaticPresenceSimulation: true,
  } });
  await page.goto(origin + '/app/writing');
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel('등록 코드').fill(validCode);
  await page.getByRole('button', { name: '첫 패스키 등록' }).click();
  await expect(page.getByRole('heading', { name: '글쓰기' })).toBeVisible();
  const firstCookie = (await context.cookies()).find(cookie => cookie.name === '__Host-cw_session');
  expect(firstCookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict', path: '/' });
  expect((await request.post(api + '/enroll/options', { headers: { Origin: origin }, data: { code: validCode } })).status()).toBe(403);
  await page.reload();
  await expect(page.getByRole('heading', { name: '글쓰기' })).toBeVisible();

  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '작업실 로그인' })).toBeVisible();
  const old = await request.get(origin + '/api/owner/bootstrap', { headers: { Cookie: `${firstCookie!.name}=${firstCookie!.value}` } });
  expect(old.status()).toBe(401);
  await page.getByRole('button', { name: '패스키로 로그인' }).click();
  await expect(page.getByRole('heading', { name: 'cw_b_site', exact: true })).toBeVisible();
  expect((await page.request.get(origin + '/api/owner/bootstrap')).ok()).toBe(true);
});
