import { expect, test, type APIRequestContext } from '@playwright/test';
import { seoulDate } from '../shared/catalog';
import type { Bootstrap, RecordInput } from '../shared/types';

const owner = '/api/owner';
const headers = { Origin: 'http://127.0.0.1:3310' };
const legacy = 'beeffeed-0000-4000-8000-000000000027';

async function boot(request: APIRequestContext): Promise<Bootstrap> {
  return (await request.get(owner + '/bootstrap')).json();
}

test('keeps the original and historical snapshot while blocking all public paths', async ({ request }) => {
  const settings = (await boot(request)).settings;
  expect((await request.put(owner + '/settings', { headers, data: { ...settings, publicEnabled: true } })).ok()).toBe(true);
  for (const path of ['/public/', '/api/public/']) expect((await request.get(path + legacy)).status()).toBe(404);
  for (const suffix of ['/image', '/image/0']) expect((await request.get('/api/public/' + legacy + suffix)).status()).toBe(404);
  for (const kind of ['goal', 'space_entry', 'memo', 'calendar']) {
    expect((await (await request.get('/api/public?kind=' + kind)).json()).items).toEqual([]);
  }
  const exported = await request.get('/api/backup/index', {
    headers: { Authorization: 'Bearer fixture-only-cw-backup-token-46c9a9d0' },
  });
  expect(exported.ok(), await exported.text()).toBeTruthy();
  const { data: { records, publications } } = await exported.json();
  const snapshot = publications.find((row: { slug: string }) => row.slug === legacy);
  expect(snapshot).toMatchObject({ title: '비공개 전환 QA', body: '보존할 스냅샷 본문', restricted_at: expect.any(String) });
  expect(records).toContainEqual(expect.objectContaining({ id: snapshot.record_id, kind: 'goal', year: 2027 }));
  const original = await (await request.get(owner + '/records/' + snapshot.record_id)).json();
  expect(original.publication).toBeFalsy();
  expect((await request.post(owner + '/records/' + snapshot.record_id + '/publication', {
    headers, multipart: { visibility: 'public', version: String(original.version) },
  })).status()).toBe(403);
});

test('configures public categories independently of a post, leaving share URLs intact', async ({ page, request }) => {
  const settings = (await boot(request)).settings;
  await page.goto('/app/settings#public-site');
  const controls = page.getByRole('group', { name: '공개 홈페이지 표시' });
  await controls.getByLabel('소개 문구').fill('사진과 읽은 책을 모았습니다.');
  await controls.getByRole('checkbox', { name: '음악', exact: true }).uncheck();
  await controls.getByRole('button', { name: '책 위로' }).click();
  await controls.getByLabel('공개 기록이 없는 분류도 표시').check();
  await page.getByRole('button', { name: '사이트 설정 저장' }).click();
  await expect(page.getByText('사이트 설정을 저장했습니다.')).toBeVisible();
  await page.goto('/');
  const tabs = page.getByRole('group', { name: '공개 기록 유형' });
  await expect(tabs.getByRole('button', { name: '음악', exact: true })).toHaveCount(0);
  await expect(tabs.getByRole('button', { name: '연간 목표', exact: true })).toHaveCount(0);
  await expect(tabs.getByRole('button', { name: '책', exact: true })).toBeVisible();
  await expect(page.getByText('사진과 읽은 책을 모았습니다.', { exact: true })).toBeVisible();
  const list = (await (await request.get('/api/public')).json());
  expect(list.categories.indexOf('book')).toBeLessThan(list.categories.indexOf('film'));
  expect(list.items.every((item: { category: string }) => item.category !== 'music')).toBe(true);
  const before = await (await request.get('/api/public?kind=film')).json();
  const item = before.items.find((row: { category: string }) => row.category === 'film');
  expect(item).toBeDefined();
  await page.goto('/app/settings#public-site');
  await controls.getByRole('checkbox', { name: '영화', exact: true }).uncheck();
  await controls.getByLabel('공개 기록이 없는 분류도 표시').uncheck();
  await page.getByRole('button', { name: '사이트 설정 저장' }).click();
  await expect(page.getByText('사이트 설정을 저장했습니다.')).toBeVisible();
  expect((await (await request.get('/api/public?kind=film')).json()).items).toHaveLength(0);
  expect((await request.get('/api/public/' + item.slug)).status()).toBe(200);
  expect((await request.put(owner + '/settings', { headers, data: settings })).ok()).toBe(true);
});

test('renders one attached and inline photo only once, and preserves deliberate inline repetition', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/app/new?kind=photo');
  await page.getByLabel('제목', { exact: true }).fill('본문 사진 중복 회귀');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 24; canvas.height = 18;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#294366'; ctx.fillRect(0, 0, 24, 18);
    return canvas.toDataURL().split(',')[1];
  });
  await page.getByLabel('사진 추가').setInputFiles({ name: '회귀.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: '본문에 삽입' }).click();
  const body = page.getByLabel('본문', { exact: true });
  const inline = await body.inputValue();
  expect(inline).toContain('![');
  await page.getByLabel('공개 범위').selectOption('public');
  await page.getByRole('button', { name: '저장 및 게시' }).click();
  await expect(page.getByText('공개본 저장 완료')).toBeVisible();
  const path = (await page.getByRole('link', { name: '게시물 열기' }).getAttribute('href'))!;
  const detail = await page.context().newPage();
  await detail.setViewportSize({ width: 375, height: 812 });
  await detail.goto(path);
  await expect(detail.locator('.public-article img')).toHaveCount(1);
  await expect(detail.locator('.feed-gallery')).toHaveCount(0);
  const slug = path.split('/').at(-1)!;
  expect((await request.get('/api/public/' + slug + '/image/0')).ok()).toBe(true);
  await body.fill(inline + '\n\n' + inline);
  await page.getByRole('button', { name: '저장 및 공개본 갱신' }).click();
  await expect(page.getByText('공개본 저장 완료')).toBeVisible();
  await detail.reload();
  await expect(detail.locator('.public-article img')).toHaveCount(2);
  await expect(detail.locator('.feed-gallery')).toHaveCount(0);
  await detail.close();
});

test('uses the home calendar at 320 px and keeps goal year and calendar layout on reload', async ({ page, request }) => {
  expect((await request.put(owner + '/settings/home', { headers,
    data: { sections: ['calendar_mini','yearly','calendar_today','calendar_upcoming'] } })).ok()).toBe(true);
  await page.setViewportSize({ width: 320, height: 790 });
  await page.goto('/app');
  const calendar = page.locator('.calendar-widget');
  await expect(calendar.getByRole('heading', { name: '미니 캘린더' })).toBeVisible();
  const initial = await calendar.locator('.calendar-month h2').innerText();
  await calendar.getByRole('button', { name: '다음 달' }).click();
  await expect(calendar.locator('.calendar-month h2')).not.toHaveText(initial);
  await calendar.getByRole('button', { name: '이전 달' }).click();
  await expect(calendar.locator('.calendar-month h2')).toHaveText(initial);
  const selected = calendar.locator('.month-grid button[data-weekend=saturday]:not(.other-month)').first();
  await selected.click();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  await calendar.getByRole('button', { name: '일정 추가' }).click();
  const date = await calendar.getByLabel('날짜').inputValue();
  await calendar.getByLabel('일정명').fill('홈에서만 추가한 일정');
  await calendar.getByRole('button', { name: '일정 저장' }).click();
  await calendar.getByRole('button', { name: '홈에서만 추가한 일정' }).click();
  const detail = calendar.getByLabel('일정 상세');
  await expect(detail.getByRole('heading', { name: '홈에서만 추가한 일정' })).toBeVisible();
  await detail.getByRole('button', { name: '일정 수정' }).click();
  await calendar.getByLabel('일정명').fill('홈에서 수정한 일정');
  await calendar.getByRole('button', { name: '일정 저장' }).click();
  await expect(calendar.getByRole('button', { name: '홈에서 수정한 일정' })).toBeVisible();
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  expect(page.url()).toMatch(/\/app$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect((await (await request.get(owner + '/calendar?from=' + date + '&to=' + date)).json()).items).toContainEqual(
    expect.objectContaining({ title: '홈에서 수정한 일정', start_on: date, version: 2 }));
  await calendar.getByRole('button', { name: '오늘', exact: true }).click();
  await expect(calendar.locator('[aria-current=date]')).toHaveAttribute('aria-pressed', 'true');
  await expect(calendar.getByRole('link', { name: '전체 보기' })).toHaveAttribute('href', '/app/calendar?date=' + seoulDate());
  expect((await boot(request)).goalYears).toContain(2027);
  await page.getByLabel('홈 목표 연도').selectOption('2027');
  await expect(page.getByRole('heading', { name: '2027년 목표' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('홈 목표 연도')).toHaveValue('2027');
  await expect(page.locator('.home-grid > section').first()).toHaveClass(/calendar-widget/);
  const goal = page.locator('.year-status li a').first();
  await goal.click();
  await expect(page.getByRole('link', { name: '2027년 전체 기록' })).toBeVisible();
  await page.getByRole('link', { name: '연결된 일정' }).click();
  await expect(page.getByRole('heading', { name: '연결된 일정', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '일정 목록' })).toBeVisible();
});


test('finds date-based culture entries from a goal and creates a schedule linked to that goal', async ({ page, request }) => {
  const setup = await boot(request);
  const culture = setup.categories.find(category => category.space === 'yearly' && category.name.includes('문화'))!;
  const goals = await (await request.get(owner + '/records?kind=goal&year=2027&category=' + culture.id)).json();
  const work = { id: crypto.randomUUID(), kind: 'work', title: '연도 연결 QA 작품', body: '',
    year: null, happened_on: null, category_id: null, pinned: false, favorite: false,
    details: {}, tags: [], links: [], files: [], album: [] } satisfies RecordInput;
  expect((await request.put(owner + '/records/' + work.id, { headers, data: { expected: null, record: work } })).ok()).toBe(true);
  for (const year of [2027, 2028]) {
    const record = { ...work, id: crypto.randomUUID(), kind: 'review', title: year + '년 QA 감상',
      happened_on: year + '-03-10', details: { work_id: work.id } };
    expect((await request.put(owner + '/records/' + record.id, { headers, data: { expected: null, record } })).ok()).toBe(true);
  }
  const id = goals.items[0].id;
  await page.goto('/app/record/' + id);
  await page.getByRole('link', { name: '감상 기록', exact: true }).click();
  await expect(page.getByRole('link', { name: '2027년 QA 감상' })).toBeVisible();
  await expect(page.getByRole('link', { name: '2028년 QA 감상' })).toHaveCount(0);
  await page.goBack();
  await page.getByRole('link', { name: '연결된 일정', exact: true }).click();
  await page.getByRole('button', { name: '일정 추가' }).click();
  await page.getByLabel('일정명').fill('목표에 연결한 일정');
  await page.getByRole('button', { name: '일정 저장' }).click();
  await expect(page.getByRole('button', { name: '목표에 연결한 일정' })).toBeVisible();
  const schedules = await (await request.get(owner + '/calendar?related=' + id)).json();
  expect(schedules.items).toContainEqual(expect.objectContaining({ title: '목표에 연결한 일정', related_id: id }));
  const after = await (await request.get(owner + '/records/' + id)).json();
  expect(after.details.status).toBe(goals.items[0].details.status);
});
