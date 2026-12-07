import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { RecordInput, SiteRecord } from '../shared/types';

const owner = '/api/owner';
const origin = 'http://127.0.0.1:3310';
const headers = { Origin: origin };
const categories = [
  ['음악','00000000-0000-4000-8000-000000000111'],
  ['영화','00000000-0000-4000-8000-000000000112'],
  ['책','00000000-0000-4000-8000-000000000113'],
] as const;

async function publishing(api: APIRequestContext, enabled: boolean) {
  const { settings } = await (await api.get(owner + '/bootstrap')).json();
  expect((await api.put(owner + '/settings', { headers, data: { ...settings, publicEnabled: enabled } })).ok()).toBe(true);
}
async function png(page: Page, label: string, color: string, width: number, height: number) {
  const data = await page.evaluate(({ color, width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color; context.fillRect(0, 0, width, height);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { color, width, height });
  return { name: label + '.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}
async function record(api: APIRequestContext, kind: RecordInput['kind'], title: string, options: Partial<RecordInput> = {}) {
  const data: RecordInput = { id: crypto.randomUUID(), kind, title, body: '', year: null, happened_on: '2028-03-02',
    category_id: null, pinned: false, favorite: false, details: {}, tags: [], links: [], files: [], album: [], ...options };
  const res = await api.put(owner + '/records/' + data.id, { headers, data: { expected: null, record: data } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return await res.json() as SiteRecord;
}
async function publish(api: APIRequestContext, item: SiteRecord) {
  const res = await api.post(owner + '/records/' + item.id + '/publication', {
    headers, multipart: { version: String(item.version), visibility: 'public' },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return await res.json() as SiteRecord;
}
const currentId = (page: Page) => new URL(page.url()).pathname.split('/').at(-1)!;

test('photos can be posted on mobile with automatic selection and an explicit cover and exclusion', async ({ page, request }) => {
  await publishing(request, true);
  await page.setViewportSize({ width: 320, height: 750 });
  await page.goto('/app/new?kind=photo');
  const scope = page.getByLabel('공개 범위');
  await scope.selectOption('public');
  const prep = page.getByRole('region', { name: '게시 준비' });
  const upload = prep.getByLabel('사진 추가');
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('게시할 사진을 먼저 첨부해 주세요.');
  await expect(upload).toBeFocused();
  const a = await png(page, '첫 번째 사진', '#aa4422', 60, 135);
  const b = await png(page, '두 번째 사진', '#365d7a', 160, 70);
  const c = await png(page, '개인용 사진', '#663777', 90, 90);
  await upload.setInputFiles(a);
  await expect(prep.getByRole('checkbox', { name: a.name })).toBeChecked();
  await expect(prep.getByText('대표 이미지', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '원본만 저장' }).click();
  await expect(page).toHaveURL(/\/app\/record\/[^?]+$/);
  const one = await (await request.get(owner + '/records/' + currentId(page))).json();
  expect(one.publication).toBeNull();
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  const first = await (await request.get(owner + '/records/' + currentId(page))).json();
  expect(first.publication.images).toEqual(first.files);

  await page.goto('/app/new?kind=photo');
  await page.getByLabel('제목', { exact: true }).fill('한 기록에 담은 가로, 세로 사진');
  await page.getByLabel('본문', { exact: true }).fill('여러 장의 사진을 다른 순서로 공개합니다.');
  await page.getByLabel('사진 추가').setInputFiles([a, b, c]);
  await expect(page.getByText(c.name, { exact: true })).toBeVisible();
  await scope.selectOption('public');
  for (const file of [a, b, c]) await expect(prep.getByRole('checkbox', { name: file.name })).toBeChecked();
  await prep.getByRole('checkbox', { name: c.name }).uncheck();
  await prep.getByRole('button', { name: b.name + ' 대표 이미지로 지정' }).click();
  await expect(prep.locator('li').first()).toContainText('대표 이미지');
  await expect(prep.locator('li').first()).toContainText(b.name);
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  const updated: SiteRecord = await (await request.get(owner + '/records/' + currentId(page))).json();
  expect(updated.files).toHaveLength(3);
  expect(updated.publication?.images).toEqual([updated.files[1], updated.files[0]]);
  const slug = updated.publication!.slug;
  expect((await request.get('/api/public/' + slug + '/image/2')).status()).toBe(404);
  expect((await request.get('http://127.0.0.1:3311' + owner + '/files/' + updated.files[2])).status()).toBe(401);
  await page.goto('/app/photography');
  await expect(page.getByRole('link', { name: /한 기록에 담은 가로/ }).locator('.record-visibility')).toHaveText('공개');
  await page.getByRole('link', { name: /한 기록에 담은 가로/ }).click();
  await scope.selectOption('unlisted');
  await page.getByRole('button', { name: '저장 및 공개본 갱신' }).click();
  await expect(page.locator('.visibility-now')).toContainText('링크 공개');
  expect((await request.get('/api/public/' + slug)).status()).toBe(200);
  expect((await (await request.get('/api/public?kind=photo')).json()).items.some((post: { slug: string }) => post.slug === slug)).toBe(false);
  await scope.selectOption('private');
  await page.getByRole('button', { name: '저장 및 공개 취소' }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개 취소 완료' })).toBeVisible();
  expect((await request.get('/api/public/' + slug)).status()).toBe(404);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('album can pick linked photos before its first save and required record fields are focused', async ({ page, request }) => {
  await publishing(request, true);
  await page.goto('/app/new?kind=study_note');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('탐구 주제를 입력하거나 학습 프로젝트를 선택해 주세요.');
  await expect(page.getByLabel('탐구 주제')).toBeFocused();
  await page.getByLabel('탐구 주제').fill('공개 전 작성하는 탐구 주제');
  await page.getByRole('textbox', { name: '본문' }).fill('학습 프로젝트 없이도 쓸 수 있는 노트');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();

  await page.goto('/app/new?kind=album');
  await page.getByLabel('제목', { exact: true }).fill('바로 공개할 앨범');
  await page.getByRole('button', { name: '사진 추가 선택' }).click();
  await page.getByRole('textbox', { name: '사진 추가 검색' }).fill('한 기록에 담은 가로');
  await page.getByRole('button', { name: /한 기록에 담은 가로/ }).click();
  await page.getByLabel('공개 범위').selectOption('public');
  const prep = page.getByRole('region', { name: '게시 준비' });
  await prep.getByRole('checkbox', { name: '첫 번째 사진.png' }).check();
  await expect(prep.getByRole('checkbox', { name: '개인용 사진.png' })).not.toBeChecked();
  await page.getByRole('button', { name: '저장 및 게시', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '공개본 저장 완료' })).toBeVisible();
  const album = await (await request.get(owner + '/records/' + currentId(page))).json() as SiteRecord;
  expect(album.album).toHaveLength(1);
  expect(album.publication?.images).toHaveLength(1);

  await publishing(request, false);
  await page.goto('/app/new?kind=photo');
  await page.getByLabel('공개 범위').selectOption('public');
  await expect(page.getByRole('link', { name: '설정에서 공개 기능' })).toBeVisible();
  await expect(page.getByRole('button', { name: '저장 및 게시', exact: true })).toBeDisabled();
  await page.goto('/app/settings');
  await expect(page.getByRole('navigation').getByRole('link', { name: '휴지통' })).toHaveCount(0);
  await page.getByRole('link', { name: '휴지통' }).click();
  await expect(page.getByRole('heading', { name: '휴지통' })).toBeVisible();
  await publishing(request, true);
});

test('populated public grid is dense at desktop and mobile and restores the scroll position', async ({ page, request }) => {
  await publishing(request, true);
  const privateNote = await record(request, 'memo', '공개할 수 없는 첨부 메모', { body: '개인 기록' });
  for (const [label, category_id] of categories) {
    const work = await record(request, 'work', label + ' 격자 사례', { category_id, details: { creator: '창작자 ' + label } });
    await publish(request, await record(request, 'review', label + ' 격자 사례', {
      category_id, body: '생생한 감상이 담긴 기록입니다.', details: { work_id: work.id }, links: [privateNote.id],
    }));
  }
  for (let index = 0; index < 26; index++) {
    await publish(request, await record(request, 'writing', '격자 글 ' + index + ' 긴 제목을 반복합니다. '.repeat(6), {
      body: '본문 일부를 확인하는 긴 문장입니다. '.repeat(35),
    }));
  }
  // Put real thumbnails and a text tile together at the top of the first page.
  const image = await png(page, '격자 가로 사진', '#7fb0af', 210, 85);
  const upload = await request.post(owner + '/files', { headers, multipart: { original: image } });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  const assetId = (await upload.json()).id;
  const photo = await record(request, 'photo', '격자 가로 사진', { files: [assetId] });
  const result = await request.post(owner + '/records/' + photo.id + '/publication', { headers, multipart: {
    version: String(photo.version), visibility: 'public', images: JSON.stringify([assetId]), ['image:' + assetId]: image,
  } });
  expect(result.ok(), await result.text()).toBeTruthy();
  for (const [width, columns] of [[1440,4],[900,3],[390,3],[320,2]] as const) {
    await page.setViewportSize({ width, height: 840 });
    await page.goto('/');
    const tiles = page.locator('.public-feed article');
    await expect(tiles).toHaveCount(24);
    expect(await page.locator('.public-feed').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(columns);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('link', { name: '격자 가로 사진', exact: true }).locator('img')).toHaveCount(1);
    await expect(tiles.filter({ hasText: /격자 글/ }).first().locator('img')).toHaveCount(0);
    expect((await tiles.first().boundingBox())!.height).toBeLessThan(335);
  }
  const tabs = page.getByRole('group', { name: '공개 기록 유형' });
  for (const [label] of categories) {
    await tabs.getByRole('button', { name: label, exact: true }).click();
    await expect(page.getByRole('link', { name: label + ' 격자 사례', exact: true })).toBeVisible();
    await expect(page.locator('.feed-tile').filter({ hasText: '공개할 수 없는 첨부 메모' })).toHaveCount(0);
  }
  await tabs.getByRole('button', { name: '글', exact: true }).click();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await expect(page).toHaveURL(/kind=writing&offset=24/);
  await page.locator('.feed-tile').first().getByRole('link').click();
  await page.getByRole('link', { name: '공개 기록', exact: true }).click();
  await expect(page).toHaveURL(/kind=writing&offset=24/);
  await tabs.getByRole('button', { name: '전체', exact: true }).click();
  const tile = page.locator('.feed-tile').nth(14);
  await tile.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(400);
  await tile.getByRole('link').click();
  await page.getByRole('link', { name: '공개 기록', exact: true }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, -1);
});
