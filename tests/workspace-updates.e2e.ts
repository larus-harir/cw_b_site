import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { recordInput } from '../src/client';
import type { SiteRecord } from '../shared/types';

const owner = '/api/owner';
const origin = 'http://127.0.0.1:3310';
const headers = { Origin: origin };
const denied = 'http://127.0.0.1:3311';
const details = (page: Page) => page.getByText('세부 설정', { exact: true });
const scope = (page: Page) => page.getByLabel('공개 범위');

async function enablePublishing(request: APIRequestContext) {
  const boot = await (await request.get(owner + '/bootstrap')).json();
  expect((await request.put(owner + '/settings', { headers, data: { ...boot.settings, publicEnabled: true, publicHome: { ...boot.settings.publicHome,
    categories: [...new Set([...boot.settings.publicHome.categories, 'study'])] } } })).ok()).toBe(true);
}

test('a calendar event spans days, persists in the workspace, and protects owner access', async ({ page, request }) => {
  const boot = await (await request.get(owner + '/bootstrap')).json();
  const sections = [...new Set([...boot.settings.sections, 'calendar_today', 'calendar_upcoming', 'calendar_mini'])];
  expect((await request.put(owner + '/settings', { headers, data: { ...boot.settings, sections } })).ok()).toBe(true);
  expect((await request.get(denied + owner + '/calendar')).status()).toBe(401);
  expect((await request.get(denied + owner + '/calendar/days?from=2028-03-01&to=2028-03-31')).status()).toBe(401);
  await page.goto('/app/calendar?date=2028-03-01');
  await expect(page.getByRole('heading', { name: '2028년 3월', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '일정 추가' }).click();
  await page.getByLabel('일정명').fill('사흘간 작업실 일정');
  await page.getByLabel('종일').uncheck();
  await page.getByLabel('시작 시간').fill('18:30');
  await page.getByText('세부 설정', { exact: true }).click();
  await page.getByLabel('종료일').fill('2028-03-03');
  await page.getByLabel('종료 시간').fill('08:00');
  await page.getByLabel('장소').fill('서재');
  await page.getByRole('button', { name: '일정 저장' }).click();
  const eventButton = page.getByRole('button', { name: '사흘간 작업실 일정' });
  await expect(eventButton).toBeVisible();
  await page.getByRole('button', { name: /2028년 3월 3일, 일정/ }).click();
  await expect(eventButton).toBeVisible();
  await page.getByRole('button', { name: '다음 달' }).click();
  await expect(page.getByRole('heading', { name: '2028년 4월', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '이전 달' }).click();
  await page.getByLabel('일정 검색').fill('서재');
  await eventButton.click();
  await page.getByLabel('일정명').fill('수정한 작업실 일정');
  await page.getByRole('button', { name: '일정 저장' }).click();
  await expect(page.getByRole('button', { name: '수정한 작업실 일정' })).toBeVisible();
  await page.reload();
  const saved = await (await request.get(owner + '/calendar?q=수정한')).json();
  expect(saved.items[0]).toMatchObject({ title: '수정한 작업실 일정', start_on: '2028-03-01', end_on: '2028-03-03', start_time: '18:30', end_time: '08:00', version: 2 });
  await page.getByRole('button', { name: '집중 보기', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '작업실 탐색', includeHidden: true })).toBeHidden();
  await page.getByRole('button', { name: '집중 보기 닫기' }).click();
  await page.getByRole('button', { name: '오늘', exact: true }).click();
  await page.getByRole('button', { name: '일정 추가' }).click();
  await page.getByLabel('일정명').fill('오늘 일정 확인');
  await page.getByRole('button', { name: '일정 저장' }).click();
  await expect(page.getByRole('button', { name: '오늘 일정 확인' })).toBeVisible();
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: '오늘 일정' })).toBeVisible();
  await expect(page.getByRole('link', { name: '오늘 일정 확인' })).toBeVisible();
  await expect(page.getByRole('link', { name: '개인 관리', exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/app/calendar?date=2028-03-03');
  await page.getByRole('button', { name: '수정한 작업실 일정' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: '일정 삭제' }).click();
  await expect(page.getByRole('button', { name: '수정한 작업실 일정' })).toHaveCount(0);
});

test('write and publish a selected, ordered gallery, keep a snapshot, and revoke it', async ({ page, request }) => {
  await enablePublishing(request);
  await page.goto('/app/new?kind=writing');
  await expect(scope(page)).toHaveValue('private');
  await page.getByLabel('제목', { exact: true }).fill('사진과 함께 쓰는 공개 글');
  await page.getByLabel('본문', { exact: true }).fill('공개한 글의 첫 번째 본문');
  const images = await page.evaluate(() => ['#294366', '#8d5345', '#ff8000'].map(color => {
    const canvas = document.createElement('canvas');
    canvas.width = 24; canvas.height = 18;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = color; ctx.fillRect(0, 0, 24, 18);
    return canvas.toDataURL().split(',')[1];
  }));
  await page.getByLabel('사진 및 첨부파일').setInputFiles(images.map((image, index) => ({
    name: '사진-' + (index + 1) + '.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
  })));
  await expect(page.getByRole('button', { name: '본문에 삽입' })).toHaveCount(3);
  await scope(page).selectOption('public');
  await page.getByRole('checkbox', { name: '사진-1.png' }).check();
  await page.getByRole('checkbox', { name: '사진-2.png' }).check();
  await page.getByRole('button', { name: '사진-2.png 순서 위로' }).click();
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  const url = await page.getByRole('link', { name: '게시물 열기' }).getAttribute('href');
  const slug = url!.split('/').at(-1)!;
  const id = page.url().split('/').at(-1)!;
  const original: SiteRecord = await (await request.get(owner + '/records/' + id)).json();
  expect(original.publication?.images).toEqual([original.files[1], original.files[0]]);
  expect((await request.get('/api/public/' + slug + '/image/2')).status()).toBe(404);
  expect((await request.get(denied + owner + '/files/' + original.files[2])).status()).toBe(401);
  await page.getByLabel('본문', { exact: true }).fill('개인 초안에만 남는 문장');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  const detail = await (await request.get('/api/public/' + slug)).json();
  expect(detail).toMatchObject({ body: '공개한 글의 첫 번째 본문', images: [0, 1] });
  expect(JSON.stringify(detail)).not.toContain(original.files[2]);
  const guest = await page.context().newPage();
  await guest.setViewportSize({ width: 320, height: 740 });
  await guest.goto('/');
  const card = guest.getByRole('article').filter({ hasText: '사진과 함께 쓰는 공개 글' });
  await expect(card).toBeVisible();
  await expect(card.locator('img')).toHaveCount(1);
  await card.getByRole('link', { name: '사진과 함께 쓰는 공개 글', exact: true }).click();
  await expect(guest.getByRole('heading', { name: '사진과 함께 쓰는 공개 글' })).toBeVisible();
  await guest.getByRole('button', { name: '다음 이미지' }).click();
  await expect(guest.getByRole('status')).toHaveText('2 / 2');
  expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await guest.close();
  await scope(page).selectOption('unlisted');
  await page.getByRole('button', { name: '저장 및 공개본 갱신' }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  expect((await (await request.get('/api/public')).json()).items.some((item: { slug: string }) => item.slug === slug)).toBe(false);
  expect((await request.get('/api/public/' + slug)).headers()['x-robots-tag']).toBe('noindex, nofollow');
  await scope(page).selectOption('private');
  await page.getByRole('button', { name: '저장 및 공개 취소' }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개 취소 완료' })).toBeVisible();
  expect((await request.get('/api/public/' + slug + '/image')).status()).toBe(404);
  expect((await request.get(url!)).status()).toBe(404);
});

test('review a new album, film or book in one editor and keep memos out of public routes', async ({ page, request }) => {
  await enablePublishing(request);
  for (const [type, label, title] of [
    ['음악 및 앨범','아티스트','새 음반'], ['영화 및 드라마','감독','새 영화'], ['책 및 문학','저자','새 책'],
  ]) {
    await page.goto('/app/culture');
    await page.getByRole('link', { name: '감상 쓰기' }).click();
    await page.getByLabel('작품 유형').selectOption({ label: type });
    await page.getByLabel('작품명').fill(title);
    await page.getByLabel(label, { exact: true }).fill('창작자 ' + title);
    await page.getByLabel('감상평').fill('작품을 다시 보고 싶다.');
    await expect(page.getByLabel('평점 (0~5)')).toBeHidden();
    await scope(page).selectOption('public');
    await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
    const item: SiteRecord = await (await request.get(owner + '/records/' + page.url().split('/').at(-1))).json();
    const work: SiteRecord = await (await request.get(owner + '/records/' + item.details.work_id)).json();
    expect(work).toMatchObject({ title, details: { creator: '창작자 ' + title } });
    const feed = await (await request.get('/api/public?kind=review&type=' + encodeURIComponent(type))).json();
    expect(feed.items).toContainEqual(expect.objectContaining({ work_title: title, work_type: type, creator: '창작자 ' + title }));
  }

  await page.goto('/app/new?kind=study_note');
  await page.getByLabel('탐구 주제').fill('독립 탐구 주제');
  await page.getByLabel('본문', { exact: true }).fill('탐구 정리');
  await scope(page).selectOption('public');
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  expect((await (await request.get('/api/public?kind=study')).json()).items).toContainEqual(expect.objectContaining({ title: '독립 탐구 주제' }));

  await page.goto('/app/new?kind=memo');
  await expect(scope(page)).toHaveCount(0);
  await page.getByLabel('본문', { exact: true }).fill('비공개로만 쓴 메모');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  const memo = page.url().split('/').at(-1)!;
  expect((await request.post(owner + '/records/' + memo + '/publication', { headers, multipart: { version: '1', visibility: 'public' } })).status()).toBe(403);
  expect((await request.get('/api/public/' + memo)).status()).toBe(404);
});

test('simple goals record completion and list order while preserving optional fields', async ({ page, request }) => {
  await page.goto('/app/new?kind=goal&year=2033');
  await page.getByLabel('목표명').fill('첫 목표');
  await expect(page.getByLabel('현재 수치')).toHaveCount(0);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  const first = page.url().split('/').at(-1)!;
  const saved: SiteRecord = await (await request.get(owner + '/records/' + first)).json();
  expect(saved.details.method).toBe('체크');
  const second = { ...recordInput(saved), id: crypto.randomUUID(), title: '둘째 목표' };
  expect((await request.put(owner + '/records/' + second.id, { headers, data: { expected: null, record: second } })).ok()).toBe(true);
  await details(page).click();
  await page.getByLabel('측정 방식').selectOption('수치');
  await page.getByLabel('현재 수치').fill('3');
  await page.getByLabel('목표 수치').fill('5');
  await details(page).click();
  await page.getByLabel('상태', { exact: true }).selectOption('완료');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  const complete: SiteRecord = await (await request.get(owner + '/records/' + first)).json();
  expect(complete.details).toMatchObject({ status: '완료', current: 3, target: 5, completed_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  await page.goto('/app/yearly?year=2033');
  await page.getByRole('button', { name: '둘째 목표 위로' }).click();
  await expect(page.locator('.goal-row').first()).toContainText('둘째 목표');
});
