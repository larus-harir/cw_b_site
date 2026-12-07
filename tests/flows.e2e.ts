import { expect, test, type APIRequestContext } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { unzipSync, zipSync } from 'fflate';
import type { Kind } from '../shared/catalog';
import type { RecordInput, SiteRecord } from '../shared/types';

const origin = 'http://127.0.0.1:3310';
const denied = 'http://127.0.0.1:3311';
const target = 'http://127.0.0.1:3312';
const owner = '/api/owner';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGPU8rRgYGBgYmBgYGBgAAAIIACvGSzcbwAAAABJRU5ErkJggg==', 'base64');
const token = 'fixture-only-cw-backup-token-46c9a9d0';
const originHeaders = { Origin: origin };
const record = (kind: Kind, title: string, props: Partial<RecordInput> = {}): RecordInput => ({
  id: crypto.randomUUID(), kind, title, body: '', year: null, happened_on: null, category_id: null,
  pinned: false, favorite: false, details: {}, tags: [], links: [], files: [], album: [], ...props,
});
async function save(api: APIRequestContext, value: RecordInput, expected: number | null = null): Promise<SiteRecord> {
  const response = await api.put(owner + '/records/' + value.id, { headers: originHeaders, data: { expected, record: value } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
const ignoreDialog = (dialog: import('@playwright/test').Dialog) => dialog.accept();

test('desktop and 320px navigation, memo and long Korean Markdown autosave', async ({ page }) => {
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'cw_b_site.' })).toBeVisible();
  await page.getByRole('link', { name: '빠른 메모' }).click();
  await page.getByRole('textbox', { name: '본문' }).fill('아침에 적은 메모와 체크리스트\n\n- [x] 읽기\n- [ ] 쓰기');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: '본문' })).toHaveValue(/아침에 적은 메모/);
  await page.getByRole('button', { name: '미리보기', exact: true }).click();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
  await page.goto('/app/new?kind=writing');
  const text = '## 긴 글\n\n' + '한국어 장문 입력과 데이터 보존을 확인합니다. '.repeat(650);
  await page.getByRole('textbox', { name: '제목' }).fill('내 글의 첫 버전');
  await page.getByRole('textbox', { name: '본문' }).fill(text);
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  await page.getByRole('textbox', { name: '본문' }).fill('두 번째 내용');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
  await page.getByRole('button', { name: '수정 이력' }).click();
  await page.getByRole('button', { name: /버전 1/ }).click();
  page.once('dialog', ignoreDialog);
  await page.getByRole('button', { name: '이 버전 복원' }).click();
  await expect(page.getByRole('textbox', { name: '본문' })).toHaveValue(text);
  page.once('dialog', ignoreDialog);
  await page.getByRole('button', { name: '휴지통으로' }).click();
  await expect(page.getByRole('heading', { name: '휴지통' })).toBeVisible();
  await page.getByRole('link', { name: /내 글의 첫 버전/ }).click();
  await page.getByRole('button', { name: '기록 복원' }).click();
  await expect(page.getByRole('textbox', { name: '본문' })).toHaveValue(text);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/app');
  await page.getByRole('button', { name: '탐색 열기' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Photography' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'cw_b_site.' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('Korean search, data relationships, year progress and conflict guards', async ({ request: api }) => {
  const seed = await (await api.get(owner + '/records?kind=goal&year=2027')).json();
  expect(seed.items).toHaveLength(14);
  const studies = await (await api.get(owner + '/records?kind=study_project&year=2027')).json();
  expect(studies.items).toHaveLength(3);
  expect(studies.items.every((item: SiteRecord) => item.details.goal_id && item.details.pages === null)).toBe(true);
  expect((await api.post(owner + '/years', { headers: originHeaders, data: { year: 2028 } })).ok()).toBe(true);
  const goal = record('goal', '연구 목표', { year: 2028, tags: ['탐구'], details: { method: '수치', current: 8, target: 10, status: '진행 중' } });
  await save(api, goal);
  await save(api, { ...goal, title: '연구 목표 수정' }, 1);
  const conflict = await api.put(owner + '/records/' + goal.id, { headers: originHeaders, data: { expected: 1, record: goal } });
  expect(conflict.status()).toBe(409);
  const result = await (await api.get(owner + '/records?' + new URLSearchParams({ year: '2028', q: '연구', tag: '탐구' }))).json();
  expect(result.items).toHaveLength(1);
  expect(result.items[0].title).toBe('연구 목표 수정');
  expect((await (await api.get(owner + '/metrics?year=2028')).json()).goals.progress).toBe(80);
  const work = await save(api, record('work', '고전 영화'));
  await save(api, record('review', '첫 감상', { details: { work_id: work.id } }));
  await save(api, record('review', '다시 감상', { details: { work_id: work.id, repeat_view: '재감상' } }));
  expect((await (await api.get(owner + '/records?parent=' + work.id)).json()).items).toHaveLength(2);
  const project = await save(api, record('study_project', '현대 철학', { details: { goal_id: goal.id } }));
  const source = await save(api, record('source', '참고문헌', { details: { project_id: project.id, author: '저자' } }));
  await save(api, record('study_note', '개념에 관한 노트', { details: { project_id: project.id, source_id: source.id }, links: [work.id] }));
  expect((await (await api.get(owner + '/records?parent=' + project.id)).json()).items).toHaveLength(2);
  const space = await save(api, record('space', '여행', { details: { icon: '🧳', show_home: '표시' } }));
  await save(api, record('space_entry', '제주 여행', { details: { space_id: space.id } }));
  expect((await (await api.get(owner + '/records?parent=' + space.id)).json()).items).toHaveLength(1);
  for (const type of ['건강','재정']) {
    const tracker = await save(api, record('tracker', type, { details: { tracker_type: type, target: 100 } }));
    await save(api, record('entry', type + ' 측정', { details: { tracker_id: tracker.id, value: 95 }, happened_on: '2028-01-01' }));
  }
  expect((await (await api.get(owner + '/trends')).json())).toHaveLength(2);
  await save(api, record('scripture', '룻기 읽기', { details: { book: '룻기', chapter: 1 } }));
  expect((await (await api.get(owner + '/metrics')).json()).scripture).toBe(1);
});

test('public routes read only snapshots, unlisted is absent, revocation and file guards work', async ({ request: api, page }) => {
  expect((await api.get(denied + '/app')).status()).toBe(401);
  expect((await api.get(denied + owner + '/bootstrap', { headers: { 'Cf-Access-Jwt-Assertion': 'invalid' } })).status()).toBe(401);
  expect((await api.get(denied + owner + '/files/' + crypto.randomUUID())).status()).toBe(401);
  expect((await api.post(owner + '/years', { headers: { Origin: 'https://other.invalid' }, data: { year: 2040 } })).status()).toBe(403);
  const badFile = await api.post(owner + '/files', { headers: originHeaders, multipart: {
    original: { name: 'invalid.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') },
  } });
  expect(badFile.status()).toBe(415);
  const input = record('writing', '공개 초판', { body: '# 공개 본문\n\n<script>window.injected = true</script>' });
  const privateNote = await save(api, record('memo', '비공개 내용'));
  input.links = [privateNote.id];
  const item = await save(api, input);
  const publicationPath = owner + '/records/' + item.id + '/publication';
  expect((await api.post(publicationPath, { headers: originHeaders, multipart: { visibility: 'public', version: '1' } })).status()).toBe(403);
  const settings = await (await api.get(owner + '/bootstrap')).json();
  expect((await api.put(owner + '/settings', { headers: originHeaders, data: { ...settings.settings, publicEnabled: true } })).ok()).toBe(true);
  const result = await api.post(publicationPath, { headers: originHeaders, multipart: { visibility: 'unlisted', version: '1' } });
  expect(result.ok(), await result.text()).toBeTruthy();
  const { slug } = (await result.json()).publication;
  expect((await (await api.get('/api/public')).json()).items).toHaveLength(0);
  await save(api, { ...input, title: '미게시 수정본' }, 1);
  const publicResponse = await api.get('/api/public/' + slug);
  expect(await publicResponse.text()).not.toContain(privateNote.id);
  expect((await publicResponse.json()).title).toBe('공개 초판');
  const source = await api.get('/public/' + slug);
  expect(source.headers()['cache-control']).toContain('no-store');
  expect(await source.text()).toContain('noindex');
  await page.goto('/public/' + slug);
  await expect(page.getByRole('heading', { name: '공개 초판' })).toBeVisible();
  expect(await page.evaluate(() => 'injected' in window)).toBe(false);
  expect((await api.delete(publicationPath, { headers: originHeaders })).ok()).toBe(true);
  expect((await api.get('/api/public/' + slug)).status()).toBe(404);
  expect((await api.get('/public/' + slug)).status()).toBe(404);
});

test('multi-photo, ordered album, checked ZIP, split backup and fresh D1/R2 restore', async ({ page, request: api }) => {
  await page.goto('/app/photography');
  await page.getByLabel('여러 사진 등록').setInputFiles([
    { name: '숲.png', mimeType: 'image/png', buffer: png },
    { name: '산.png', mimeType: 'image/png', buffer: png },
  ]);
  await expect(page.getByText('2장의 사진을 추가했습니다.')).toBeVisible();
  const photos = (await (await api.get(owner + '/records?kind=photo')).json()).items as SiteRecord[];
  expect(photos).toHaveLength(2);
  expect(photos[0].assets[0].id).toBe(photos[1].assets[0].id);
  const album = await save(api, record('album', '사진집', { album: photos.map(photo => photo.id), details: { cover_id: photos[1].id, album_type: '사진집' } }));
  const restoredOrder = [...album.album].reverse();
  const albumInput = record('album', album.title, { id: album.id, album: restoredOrder, details: album.details });
  expect((await save(api, albumInput, album.version)).album).toEqual(restoredOrder);
  const boot = await (await api.get(owner + '/bootstrap')).json();
  expect((await api.put(owner + '/settings', { headers: originHeaders, data: { ...boot.settings, publicEnabled: true } })).ok()).toBe(true);
  const publishedPhoto = await api.post(owner + '/records/' + photos[0].id + '/publication', {
    headers: originHeaders, multipart: { visibility: 'public', version: String(photos[0].version), image: { name: 'photo.png', mimeType: 'image/png', buffer: png } },
  });
  expect(publishedPhoto.ok(), await publishedPhoto.text()).toBeTruthy();
  const slug = (await publishedPhoto.json()).publication.slug;
  expect((await api.get('/api/public/' + slug + '/image')).headers()['content-type']).toBe('image/png');
  const archive = await api.get(owner + '/backup');
  expect(archive.ok(), await archive.text()).toBeTruthy();
  const bytes = await archive.body();
  const files = unzipSync(bytes);
  expect(files['manifest.json']).toBeDefined();
  expect(Buffer.from(files['assets/private/' + photos[0].assets[0].id])).toEqual(png);
  const restorePath = target + owner + '/restore';
  const requestRestore = (data: Buffer, confirm = false) => api.post(restorePath, {
    headers: { Origin: target, 'Content-Type': 'application/zip', ...(confirm ? { 'X-Restore-Confirm': 'restore-empty' } : {}) }, data,
  });
  const preview = await requestRestore(bytes);
  expect(preview.ok(), await preview.text()).toBeTruthy();
  expect((await preview.json()).files).toBeGreaterThan(0);
  files['README.txt'][0] ^= 1;
  expect((await requestRestore(Buffer.from(zipSync(files, { level: 0 })))).status()).toBe(400);
  const restored = await requestRestore(bytes, true);
  expect(restored.ok(), await restored.text()).toBeTruthy();
  expect((await requestRestore(bytes, true)).status()).toBe(409);
  const restoredAlbum = await (await api.get(target + owner + '/records/' + album.id)).json();
  expect(restoredAlbum.album).toEqual(restoredOrder);
  expect(await (await api.get(target + owner + '/files/' + photos[0].assets[0].id)).body()).toEqual(png);
  expect((await api.get(target + '/api/public/' + slug)).status()).toBe(404);

  const dir = mkdtempSync(join(tmpdir(), 'cw-export-test-'));
  try {
    const backedUp = spawnSync(process.execPath, ['scripts/export.mjs', origin, join(dir, 'export')],
      { encoding: 'utf8', env: { ...process.env, CW_BACKUP_TOKEN: token } });
    expect(backedUp.status, backedUp.stderr).toBe(0);
    const unpacked = spawnSync('python3', ['scripts/restore-local.py', join(dir, 'export'), join(dir, 'restored')], { encoding: 'utf8' });
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(readFileSync(join(dir, 'restored', 'objects/private', photos[0].assets[0].id))).toEqual(png);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('failed autosave keeps a browser draft and manual retry saves it', async ({ page }) => {
  let unavailable = true;
  await page.route('**/api/owner/records/*', async route => {
    if (unavailable && route.request().method() === 'PUT') await route.fulfill({ status: 503, json: { error: '임시 네트워크 오류' } });
    else await route.continue();
  });
  await page.goto('/app/new?kind=memo');
  await page.getByRole('textbox', { name: '본문' }).fill('연결이 끊겨도 남겨 둔 초안');
  await expect(page.getByRole('status').filter({ hasText: '저장 실패' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('임시 네트워크 오류');
  page.once('dialog', ignoreDialog);
  await page.reload();
  await expect(page.getByRole('textbox', { name: '본문' })).toHaveValue('연결이 끊겨도 남겨 둔 초안');
  unavailable = false;
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible();
});
