import { expect, test, type APIRequestContext } from '@playwright/test';
import type { RecordInput } from '../shared/types';

const origin = 'http://127.0.0.1:3310';
const owner = '/api/owner';
const headers = { Origin: origin };

async function fixture(api: APIRequestContext, kind: RecordInput['kind'], title: string, body: string, links: string[] = []) {
  const record: RecordInput = { id: crypto.randomUUID(), kind, title, body, links, year: null, happened_on: '2026-11-07',
    category_id: null, pinned: false, favorite: false, details: {}, tags: ['작업실'], files: [], album: [] };
  const response = await api.put(owner + '/records/' + record.id, { data: { expected: null, record }, headers });
  expect(response.ok(), await response.text()).toBeTruthy();
  return record;
}

test('quick capture on mobile and two distinct drafts recover without cross-tab overwrites', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/app');
  await page.getByRole('button', { name: '새 기록', exact: true }).click();
  const capture = page.getByRole('dialog', { name: '새 기록' });
  await expect(capture.getByRole('link', { name: '감상 쓰기' })).toHaveAttribute('href', '/app/new?kind=review');
  await expect(capture.getByRole('link', { name: '탐구 노트' })).toHaveAttribute('href', '/app/new?kind=study_note');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.keyboard.press('Escape');
  await expect(capture).toBeHidden();
  await page.getByRole('button', { name: '새 기록', exact: true }).click();
  await capture.getByRole('link', { name: '빠른 메모' }).click();

  await page.route('**/api/owner/records/*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 503, json: { error: '네트워크 테스트' } }) : route.continue());
  await page.getByRole('textbox', { name: '본문' }).fill('첫 번째 생각을 안전하게 남겨 둡니다.');
  await expect(page).toHaveURL(/draft=/);
  const first = page.url();
  const second = await page.context().newPage();
  await second.route('**/api/owner/records/*', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 503, json: { error: '네트워크 테스트' } }) : route.continue());
  await second.goto('/app/new?kind=memo');
  await expect(second.getByRole('textbox', { name: '본문' })).toHaveValue('');
  await second.getByRole('textbox', { name: '본문' }).fill('별도로 남겨 둔 두 번째 생각입니다.');
  await expect(second).toHaveURL(/draft=/);
  expect(second.url()).not.toBe(first);
  await second.goto('/app');
  await expect(second.getByRole('link', { name: /첫 번째 생각/ })).toBeVisible();
  await expect(second.getByRole('link', { name: /두 번째 생각/ })).toBeVisible();
  await second.getByRole('link', { name: /첫 번째 생각/ }).click();
  await expect(second.getByRole('textbox', { name: '본문' })).toHaveValue('첫 번째 생각을 안전하게 남겨 둡니다.');
  await second.unroute('**/api/owner/records/*');
  await second.getByRole('button', { name: '저장', exact: true }).click();
  await expect(second.getByText('저장 완료', { exact: true })).toBeVisible();
  await expect(second).toHaveURL(/\/app\/record\/[^?]+$/);
  await second.goto('/app');
  await expect(second.locator('.device-drafts').getByRole('link', { name: /첫 번째 생각/ })).toHaveCount(0);
  await expect(second.locator('.device-drafts').getByRole('link', { name: /두 번째 생각/ })).toBeVisible();
});

test('calendar weekend colors and navy selection are consistent with saved dashboard order', async ({ page, request }) => {
  await page.goto('/app/calendar?date=2028-03-03');
  const sat = page.getByRole('button', { name: '2028년 3월 4일', exact: true });
  const sun = page.getByRole('button', { name: '2028년 3월 5일', exact: true });
  await expect(sat).toHaveAttribute('data-weekend', 'saturday');
  await expect(sun).toHaveAttribute('data-weekend', 'sunday');
  const color = (selector: typeof sat) => selector.evaluate(el => getComputedStyle(el).color);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '다크 모드' }).click();
    const weekday = page.getByRole('button', { name: '2028년 3월 6일', exact: true });
    expect(await color(sat)).not.toBe(await color(weekday));
    expect(await color(sun)).not.toBe(await color(sat));
    await sat.click();
    await expect(sat).toHaveAttribute('aria-pressed', 'true');
    await expect(sat).toHaveCSS('background-color', 'rgb(37, 52, 73)');
    await expect(sat).toHaveCSS('color', 'rgb(255, 255, 255)');
    await page.reload();
    await expect(sat).toHaveAttribute('aria-pressed', 'true');
    await weekday.click();
  }
  const before = await (await request.get(owner + '/bootstrap')).json();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/app');
  await page.getByRole('button', { name: '홈 배치', exact: true }).click();
  await page.getByRole('button', { name: '캘린더 맨 위로' }).click();
  await page.getByRole('button', { name: '배치 저장' }).click();
  await expect(page.getByRole('status').filter({ hasText: '홈 배치를 저장했습니다.' })).toBeVisible();
  await expect(page.locator('.home-grid > section').first().locator('.mini-month')).toBeVisible();
  const boot = await (await request.get(owner + '/bootstrap')).json();
  expect(boot.settings.sections.slice(0, 3)).toEqual(['calendar_mini','calendar_today','calendar_upcoming']);
  expect(boot.settings.publicEnabled).toBe(before.settings.publicEnabled);
  await page.reload();
  await expect(page.locator('.home-grid > section').first().locator('.mini-month')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('finding a Korean passage and returning from a public post retain the browsing context', async ({ page, request }) => {
  const writing = await fixture(request, 'writing', '테스트 작업실의 기록', '처음에 읽은 글입니다. '.repeat(30) + '유리잔으로 듣는 고요한 새벽에 관한 문장입니다.');
  await fixture(request, 'memo', '공개하지 않을 연결 메모', '고요한 유리잔이 언급된 메모', [writing.id]);
  await page.goto('/app/search');
  await page.getByLabel('검색할 공간').selectOption('writing');
  await page.getByRole('searchbox', { name: '기록 검색' }).fill('유리잔 새벽');
  await expect(page.locator('.record-excerpt')).toContainText('유리잔으로 듣는 고요한 새벽');
  await page.reload();
  await expect(page.getByLabel('검색할 공간')).toHaveValue('writing');
  await expect(page.getByRole('searchbox', { name: '기록 검색' })).toHaveValue('유리잔 새벽');
  await page.getByRole('link', { name: /테스트 작업실의 기록/ }).click();
  await expect(page.getByRole('heading', { name: '이어진 기록' })).toBeVisible();
  await expect(page.getByRole('link', { name: /공개하지 않을 연결 메모/ })).toBeVisible();

  const boot = await (await request.get(owner + '/bootstrap')).json();
  expect((await request.put(owner + '/settings', { data: { ...boot.settings, publicEnabled: true }, headers })).ok()).toBeTruthy();
  const saved = await request.post(owner + '/records/' + writing.id + '/publication', { multipart: { version: '1', visibility: 'public' }, headers });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const { publication } = await saved.json();
  await page.goto('/');
  await page.getByRole('button', { name: '글', exact: true }).click();
  await expect(page).toHaveURL(/\?kind=writing$/);
  await page.getByRole('link', { name: '테스트 작업실의 기록', exact: true }).click();
  await expect(page).toHaveURL('/public/' + publication.slug + '?kind=writing');
  await expect(page.getByText('공개하지 않을 연결 메모')).toHaveCount(0);
  await page.getByRole('link', { name: '공개 기록', exact: true }).click();
  await expect(page.getByRole('button', { name: '글', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: '테스트 작업실의 기록', exact: true })).toBeVisible();
});
