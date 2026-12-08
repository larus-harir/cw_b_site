import { expect, test, type APIRequestContext } from '@playwright/test';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
  await expect(page.getByRole('heading', { name: 'cw_b_site', exact: true })).toBeVisible();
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
  await page.getByText('더보기').click();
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
  await expect(page.getByRole('navigation').getByRole('link', { name: '사진', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '탐색 열기' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'cw_b_site', exact: true })).toBeVisible();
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
  await page.getByLabel('사진마다 따로 등록').setInputFiles([
    { name: '숲.png', mimeType: 'image/png', buffer: png },
    { name: '산.png', mimeType: 'image/png', buffer: png },
  ]);
  await expect(page.getByText('2장의 사진을 추가했습니다.')).toBeVisible();
  const photos = (await (await api.get(owner + '/records?kind=photo')).json()).items as SiteRecord[];
  expect(photos).toHaveLength(2);
  expect(photos[0].assets[0].id).toBe(photos[1].assets[0].id);
  const memo = await save(api, record('memo', '백업 메모', { body: '백업한 메모 문장', tags: ['보존'] }));
  const writing = await save(api, record('writing', '백업 글', { body: '# 복원한 글', links: [memo.id] }));
  const work = await save(api, record('work', '백업 작품', { details: { creator: '창작자' } }));
  const review = await save(api, record('review', '백업 감상', { details: { work_id: work.id, rating: 5 } }));
  const goal = await save(api, record('goal', '시험용 백업 목표', { year: 2027, details: { status: '진행 중' } }));
  const project = await save(api, record('study_project', '백업 탐구', { details: { goal_id: goal.id } }));
  const note = await save(api, record('study_note', '백업 탐구 노트', { details: { project_id: project.id }, links: [review.id] }));
  const album = await save(api, record('album', '사진집', { album: photos.map(photo => photo.id), details: { cover_id: photos[1].id, album_type: '사진집' } }));
  const restoredOrder = [...album.album].reverse();
  const albumInput = record('album', album.title, { id: album.id, album: restoredOrder, details: album.details });
  expect((await save(api, albumInput, album.version)).album).toEqual(restoredOrder);
  const calendarEvent = { id: crypto.randomUUID(), title: '백업 일정', start_on: '2028-02-28', end_on: '2028-03-02',
    start_time: '08:00', end_time: '19:00', location: '서재', notes: '여러 날 일정', category: '탐구', related_id: project.id };
  expect((await api.put(owner + '/calendar/' + calendarEvent.id, { headers: originHeaders, data: { event: calendarEvent, expected: null } })).ok()).toBe(true);
  const sections = ['photography','yearly','recent','calendar_today'];
  expect((await api.put(owner + '/settings', { headers: originHeaders, data: { sections, publicEnabled: true } })).ok()).toBe(true);
  const publishedPhoto = await api.post(owner + '/records/' + photos[0].id + '/publication', {
    headers: originHeaders, multipart: { visibility: 'public', version: String(photos[0].version), image: { name: 'photo.png', mimeType: 'image/png', buffer: png } },
  });
  expect(publishedPhoto.ok(), await publishedPhoto.text()).toBeTruthy();
  const slug = (await publishedPhoto.json()).publication.slug;
  const publishedStudy = await api.post(owner + '/records/' + note.id + '/publication', {
    headers: originHeaders, multipart: { visibility: 'public', version: String(note.version) },
  });
  expect(publishedStudy.ok(), await publishedStudy.text()).toBeTruthy();
  const studySlug = (await publishedStudy.json()).publication.slug;
  expect((await api.get('/api/public/' + slug + '/image')).headers()['content-type']).toBe('image/png');
  expect((await api.post(owner + '/backup/database', { headers: originHeaders, data: {} })).ok()).toBe(true);
  const events = await (await api.get(owner + '/backup-status')).json();
  expect(events).toContainEqual(expect.objectContaining({ channel: 'daily', status: 'success' }));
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
  const restorePreview = await preview.json();
  expect(restorePreview.files).toBeGreaterThan(0);
  expect(restorePreview.events).toBe(1);
  const legacy = unzipSync(bytes);
  const legacyData = JSON.parse(Buffer.from(legacy['database/records.json']).toString());
  legacyData.publications.find((entry: { slug: string }) => entry.slug === slug).image_key =
    legacyData.publication_images.find((entry: { slug: string }) => entry.slug === slug).image_key;
  for (const row of legacyData.publications) delete row.restricted_at;
  for (const row of legacyData.settings) { delete row.public_home; delete row.focus_year; }
  for (const table of ['publication_details','publication_images','calendar_events']) delete legacyData[table];
  legacy['database/records.json'] = Buffer.from(JSON.stringify(legacyData));
  const manifest = JSON.parse(Buffer.from(legacy['manifest.json']).toString());
  manifest.files['database/records.json'] = { bytes: legacy['database/records.json'].length,
    sha256: createHash('sha256').update(legacy['database/records.json']).digest('hex') };
  legacy['manifest.json'] = Buffer.from(JSON.stringify(manifest));
  const legacyPreview = await requestRestore(Buffer.from(zipSync(legacy, { level: 0 })));
  expect(legacyPreview.ok(), await legacyPreview.text()).toBeTruthy();
  expect((await legacyPreview.json()).events).toBe(0);
  files['README.txt'][0] ^= 1;
  expect((await requestRestore(Buffer.from(zipSync(files, { level: 0 })))).status()).toBe(400);
  const restored = await requestRestore(bytes, true);
  expect(restored.ok(), await restored.text()).toBeTruthy();
  expect((await requestRestore(bytes, true)).status()).toBe(409);
  const restoredCalendar = await (await api.get(target + owner + '/calendar?from=2028-03-01&to=2028-03-01')).json();
  expect(restoredCalendar.items).toEqual([expect.objectContaining(calendarEvent)]);
  const restoredAlbum = await (await api.get(target + owner + '/records/' + album.id)).json();
  expect(restoredAlbum.album).toEqual(restoredOrder);
  expect(await (await api.get(target + owner + '/files/' + photos[0].assets[0].id)).body()).toEqual(png);
  expect((await api.get(target + '/api/public/' + slug)).status()).toBe(404);

  for (const expected of [memo, writing, work, review, goal, project, note]) {
    const response = await api.get(target + owner + '/records/' + expected.id);
    expect(response.ok()).toBeTruthy();
    const restored = await response.json();
    expect(restored).toMatchObject({ title: expected.title, body: expected.body, details: expected.details, links: expected.links, tags: expected.tags });
  }
  const legacyGoalSlug = 'beeffeed-0000-4000-8000-000000000027';
  const restoredExport = await (await api.get(target + '/api/backup/index', { headers: { Authorization: 'Bearer ' + token } })).json();
  expect(restoredExport.data.publications).toContainEqual(expect.objectContaining({
    slug: legacyGoalSlug, restricted_at: expect.any(String), body: '보존할 스냅샷 본문',
  }));
  const restoredSettings = await (await api.get(target + owner + '/bootstrap')).json();
  expect(restoredSettings.settings).toMatchObject({ sections, publicEnabled: false });
  expect((await api.put(target + owner + '/settings', { headers: { Origin: target }, data: { sections, publicEnabled: true } })).ok()).toBe(true);
  expect((await api.get(target + '/api/public/' + slug)).ok()).toBe(true);
  expect((await api.get(target + '/api/public/' + legacyGoalSlug)).status()).toBe(404);
  expect(await (await api.get(target + '/api/public/' + slug + '/image')).body()).toEqual(png);

  expect((await (await api.get(target + '/api/public/' + studySlug)).json()).kind).toBe('study_note');

  const dir = mkdtempSync(join(tmpdir(), 'cw-export-test-'));
  try {
    const backedUp = spawnSync(process.execPath, ['scripts/export.mjs', origin, join(dir, 'export')],
      { encoding: 'utf8', env: { ...process.env, CW_BACKUP_TOKEN: token } });
    expect(backedUp.status, backedUp.stderr).toBe(0);
    const inputSQL = join(dir, 'native.sql');
    const schema = readFileSync('migrations/0001_records.sql', 'utf8');
    const auth = ['0003_passkeys', '0004_publication_cleanup', '0006_feed_calendar', '0007_public_boundary_and_dashboard', '0008_reader']
      .map(name => readFileSync('migrations/' + name + '.sql', 'utf8')).join('\n');
    writeFileSync(inputSQL, schema + auth + readFileSync(join(dir, 'export', 'database/database.sql'), 'utf8') +
      "INSERT INTO owner_sessions VALUES ('excluded-test-session', 42);");
    const native = spawnSync(process.execPath, ['scripts/export.mjs', origin, join(dir, 'native'), inputSQL, join(dir, 'export')],
      { encoding: 'utf8', env: { ...process.env, CW_BACKUP_TOKEN: token } });
    expect(native.status, native.stderr).toBe(0);
    expect(readFileSync(join(dir, 'native', 'database/records.json'), 'utf8')).not.toContain('excluded-test-session');
    const unpacked = spawnSync('python3', ['scripts/restore-local.py', join(dir, 'native'), join(dir, 'restored')], { encoding: 'utf8' });
    expect(unpacked.status, unpacked.stderr).toBe(0);
    expect(readFileSync(join(dir, 'restored', 'objects/private', photos[0].assets[0].id))).toEqual(png);
    const stagingDB = new DatabaseSync(':memory:');
    try {
      const normalized = readFileSync(join(dir, 'restored', 'cloudflare-import.sql'), 'utf8');
      stagingDB.exec('BEGIN;\n' + normalized + '\nCOMMIT;');
      expect(stagingDB.prepare('SELECT public_enabled FROM settings').get()?.public_enabled).toBe(0);
      expect(stagingDB.prepare('SELECT related_id FROM calendar_events').get()?.related_id).toBe(project.id);
      expect(stagingDB.prepare('SELECT kind FROM publication_details WHERE slug=?').get(studySlug)?.kind).toBe('study_note');
      expect(stagingDB.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(stagingDB.prepare("SELECT name FROM d1_migrations WHERE name='0002_initial_data.sql'").get()).toBeDefined();
      expect(() => stagingDB.exec(normalized)).toThrow();
    } finally { stagingDB.close(); }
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

test('all workspace entries remain usable at 320px in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await page.goto('/app');
  await page.getByRole('button', { name: '다크 모드' }).click();
  const rooms = [
    ['memo','메모'], ['writing','글쓰기'], ['study','학습'], ['culture','문화'], ['photography','사진'],
    ['yearly','연간 목표'], ['calendar','캘린더'], ['personal','보관된 개인 관리'], ['spaces','기타'], ['search','통합 검색'],
    ['settings','설정'], ['trash','휴지통'],
  ];
  for (const [path, heading] of rooms) {
    await page.goto('/app/' + path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.evaluate(() => document.fonts.ready);
    if (path === 'photography') {
      await page.getByText('세부 필터').click();
      await expect(page.getByRole('searchbox', { name: '장비 필터' })).toBeVisible();
      const bounds = await page.getByRole('searchbox', { name: '장비 필터' }).boundingBox();
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320);
  }
});

test('a lost response after a committed autosave does not create a false conflict', async ({ page }) => {
  let savedOnce = false;
  await page.route('**/api/owner/records/*', async route => {
    if (!savedOnce && route.request().method() === 'PUT') {
      const committed = await route.fetch();
      expect(committed.ok()).toBeTruthy();
      savedOnce = true;
      await route.abort();
    } else await route.continue();
  });
  await page.goto('/app/new?kind=memo');
  await page.getByRole('textbox', { name: '본문' }).fill('응답 유실 뒤에도 한 번만 저장할 메모');
  await expect(page.getByRole('status').filter({ hasText: '저장 완료' })).toBeVisible({ timeout: 10_000 });
  expect(savedOnce).toBe(true);
  await page.reload();
  await expect(page.getByRole('textbox', { name: '본문' })).toHaveValue('응답 유실 뒤에도 한 번만 저장할 메모');
});

test('split export handles a photo library above the web ZIP limit', async ({ request: api }) => {
  const contents = Array.from({ length: 3 }, (_, index) => {
    const bytes = Buffer.alloc(6_600_000, 32);
    bytes.write('%PDF-1.4\n% test fixture ' + index);
    return bytes;
  });
  const originals = [];
  for (const [index, buffer] of contents.entries()) {
    const response = await api.post(owner + '/files', { headers: originHeaders, multipart: {
      original: { name: 'test-' + index + '.pdf', mimeType: 'application/pdf', buffer },
    } });
    expect(response.ok(), await response.text()).toBeTruthy();
    originals.push(await response.json());
  }
  expect((await api.get(owner + '/backup')).status()).toBe(413);
  const dir = mkdtempSync(join(tmpdir(), 'cw-large-backup-'));
  try {
    const result = spawnSync(process.execPath, ['scripts/export.mjs', origin, join(dir, 'export')], {
      encoding: 'utf8', env: { ...process.env, CW_BACKUP_TOKEN: token },
    });
    expect(result.status, result.stderr).toBe(0);
    const verify = spawnSync('python3', ['scripts/restore-local.py', join(dir, 'export'), join(dir, 'restored')], { encoding: 'utf8' });
    expect(verify.status, verify.stderr).toBe(0);
    for (const [index, file] of originals.entries()) {
      expect(readFileSync(join(dir, 'restored/objects/private', file.id)).equals(contents[index])).toBe(true);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
