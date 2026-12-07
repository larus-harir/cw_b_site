import { expect, test } from '@playwright/test';

const site = 'http://127.0.0.1:3314';
const owner = site + '/api/owner';

test('R2 warning and quota reject a new image before storage, while attachments remain readable', async ({ page, request }) => {
  const headers = { Origin: site };
  await page.goto(site + '/app/settings');
  await expect(page.getByText('R2 사용량이 8GB에 도달했습니다.')).toBeVisible();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGPU8rRgYGBgYmBgYGBgAAAIIACvGSzcbwAAAABJRU5ErkJggg==', 'base64');
  const upload = (name: string, mimeType: string, buffer: Buffer) =>
    request.post(owner + '/files', { headers, multipart: { original: { name, mimeType, buffer } } });
  const blocked = await upload('image.png', 'image/png', png);
  expect(blocked.status()).toBe(413);
  expect((await blocked.json()).error).toContain('9GB');
  expect((await (await request.get(owner + '/storage')).json()).bytes).toBe(8_999_999_960);
  const pdf = Buffer.alloc(40, 32);
  pdf.write('%PDF-1.4');
  const uploaded = await upload('sample.pdf', 'application/pdf', pdf);
  expect(uploaded.status()).toBe(201);
  const { id } = await uploaded.json();
  await page.reload();
  await expect(page.getByText('R2 사용량이 9GB에 도달했습니다.', { exact: false })).toBeVisible();
  expect((await request.get(owner + '/files/' + id)).ok()).toBeTruthy();
  expect((await upload('image.png', 'image/png', png)).status()).toBe(413);
});

test('anonymous visitors can read the root and cannot write or reach the workspace', async ({ page, request }) => {
  const publicSite = 'http://localhost:3313';
  await page.goto(publicSite + '/');
  await expect(page.getByRole('heading', { name: '공개 기록' })).toBeVisible();
  await expect(page.getByRole('link', { name: '새 기록' })).toHaveCount(0);
  expect((await request.get(publicSite + '/api/owner/storage')).status()).toBe(401);
  expect((await request.post(publicSite + '/api/public', { data: {} })).status()).toBe(404);
  await page.goto(publicSite + '/app');
  await expect(page).toHaveURL(/\/login\?next=/);
});
