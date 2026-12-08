import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { strToU8, zipSync } from 'fflate';
import type { Edition, Mark, ShelfBook } from '../shared/reader';

const site = 'http://127.0.0.1:3315';
const library = site + '/app/study/library';
const api = site + '/api/owner/reader';
const headers = { Origin: site };

async function selectPassage(page: Page, index = 0) {
  const passage = page.locator('[data-reader-paragraph]').nth(index);
  await passage.scrollIntoViewIfNeeded();
  return passage.evaluate(node => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let text = walker.nextNode();
    while (text && (text.parentElement?.closest('[data-reader-marker]') || (text as CharacterData).length < 12)) text = walker.nextNode();
    if (!text) throw new Error('본문에서 구절을 찾을 수 없습니다.');
    const range = document.createRange();
    range.setStart(text, 0); range.setEnd(text, Math.min((text as CharacterData).length, 19));
    const sel = window.getSelection()!;
    sel.removeAllRanges(); sel.addRange(range);
    return range.toString();
  });
}

async function currentMarks(request: APIRequestContext, book: string) {
  const result = await request.get(api + '/marks?book=' + book);
  expect(result.ok(), await result.text()).toBeTruthy();
  return (await result.json()).items as Mark[];
}

test('opens full editions and handles table of contents, passage notes, settings, comparison and search', async ({ page, request, browser }) => {
  await page.goto(site + '/app/study');
  await page.getByRole('link', { name: '원전 서재' }).click();
  await expect(page.getByRole('heading', { name: '원전 서재' })).toBeVisible();
  const endpoint = await request.get(api + '/edition/montaigne-fr/chapter/1');
  expect(endpoint.ok()).toBe(true);
  const english = await request.get(api + '/edition/montaigne-en/chapter/12');
  expect(english.ok()).toBe(true);
  await expect(page.locator('.library-book')).toHaveCount(3);
  await page.getByRole('link', { name: '독일어 원전 · A판' }).click();
  await page.getByRole('button', { name: '목차', exact: true }).click();
  await page.locator('.reader-toc').getByRole('button', { name: 'Vorrede', exact: true }).click();
  await expect(page.locator('.reader-text h2')).toHaveText('Vorrede');
  await expect(page.locator('[data-reader-paragraph]').first()).toBeVisible();
  const quote = await selectPassage(page);
  await page.getByRole('button', { name: '하이라이트', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('주석을 저장');
  await expect(page.locator('.reader-highlight')).toHaveCount(1);
  await selectPassage(page);
  await page.getByRole('button', { name: '주석 작성' }).click();
  await page.getByRole('dialog').getByLabel('개인 주석').fill('선험적 조건에 대한 독립 해석');
  await page.getByRole('dialog').getByLabel('유형').selectOption('나의 해석');
  await page.getByRole('button', { name: '주석 저장' }).click();
  await expect.poll(async () => (await currentMarks(request,'kant')).length).toBe(2);
  const [firstMark, secondMark] = await currentMarks(request, 'kant');
  expect(firstMark.quote).toBe(quote);
  expect(secondMark.quote).toBe(quote);
  expect(firstMark.version).toHaveLength(64);
  await page.getByRole('button', { name: '개인 주석 1' }).click();
  const active = page.locator('.reader-active-mark');
  await active.getByRole('button', { name: '주석 수정' }).click();
  await active.getByLabel('개인 주석').fill('수정한 비공개 주석');
  await active.getByRole('button', { name: '주석 저장' }).click();
  await expect(active.getByText('수정한 비공개 주석')).toBeVisible();
  await active.getByRole('button', { name: '닫기' }).click();
  await page.getByRole('button', { name: '읽기 설정' }).click();
  await page.getByLabel('글자 크기').fill('24');
  await page.getByLabel('읽기 색상').selectOption('paper');
  await page.getByRole('button', { name: '읽기 설정 저장' }).click();
  await expect(page.locator('.reader-screen')).toHaveAttribute('data-paper', 'paper');
  await expect(page.locator('.reader-note-number')).toHaveCount(2);
  await page.getByRole('button', { name: '본문의 개인 표시 숨기기' }).click();
  await expect(page.locator('.reader-note-number')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.reader-note-number')).toHaveCount(2);
  await expect(page.locator('.reader-screen')).toHaveAttribute('data-paper', 'paper');

  const mobile = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
  await mobile.goto(library + '/kant-a');
  await expect(mobile.locator('.reader-text h2')).toHaveText('Vorrede');
  await expect(mobile.locator('.reader-note-number')).toHaveCount(2);
  await expect(mobile.locator('.reader-screen')).toHaveAttribute('data-paper', 'paper');
  expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await selectPassage(mobile);
  await mobile.getByRole('button', { name: '밑줄', exact: true }).click();
  await expect(mobile.locator('.reader-underline')).toHaveCount(1);
  await mobile.getByRole('button', { name: '책갈피', exact: true }).click();
  await expect.poll(async () => (await currentMarks(request,'kant')).some(mark => mark.style === 'bookmark')).toBe(true);
  await mobile.close();

  await page.getByLabel('판본', { exact: true }).selectOption('kant-b');
  await expect(page).toHaveURL(/kant-b$/);
  await page.getByRole('button', { name: '본문 검색', exact: true }).click();
  await page.getByLabel('검색어').fill('Vernunft');
  await page.getByRole('button', { name: '찾기' }).click();
  await expect(page.locator('.reader-results li').first()).toBeVisible();
  await page.locator('.reader-results li').first().getByRole('button').click();
  await expect(page.locator('.reader-results')).toHaveCount(0);

  await page.goto(library + '/nietzsche-de');
  await page.getByRole('button', { name: '목차', exact: true }).click();
  await page.locator('.reader-toc').getByRole('button', { name: /Zarathustra’s Vorrede/ }).click();
  await page.getByLabel('병렬 보기', { exact: true }).selectOption('nietzsche-en');
  await expect(page.locator('.reader-translation p').filter({ hasText: '같은 장을 표시합니다.' })).toBeVisible();
  await expect(page.locator('.reader-translation').getByText(/When Zarathustra was thirty years old/)).toBeVisible();
});

test('finds notes, creates a linked research note, exports citations and links the original yearly goal', async ({ page, request }) => {
  await page.goto(library + '/kant-a?panel=notes');
  await page.getByLabel('주석 검색').fill('수정한 비공개 주석');
  const card = page.locator('.reader-selectable-mark');
  await expect(card).toHaveCount(1);
  await card.getByRole('checkbox').check();
  await page.getByLabel('새 탐구 주제').fill('선험적 인식 원전 탐구');
  await page.getByRole('button', { name: '새 탐구 노트 만들기' }).click();
  await expect(page).toHaveURL(/\/app\/record\//);
  await expect(page.getByRole('region', { name: '연결된 원전' })).toBeVisible();
  const noteId = page.url().split('/').at(-1)!;
  const linked = await (await request.get(api + '/note/' + noteId)).json();
  expect(linked).toHaveLength(1);
  await page.getByRole('region', { name: '연결된 원전' }).getByRole('link').click();
  await expect(page.locator('.reader-text h2')).toHaveText('Vorrede');
  const exported = await (await request.get(api + '/export/kant')).json();
  expect(exported.marks).toContainEqual(expect.objectContaining({ body: '수정한 비공개 주석', chapterTitle: 'Vorrede' }));
  expect(exported.records).toContainEqual(expect.objectContaining({ id: noteId, kind: 'study_note' }));
  expect(exported.links).toContainEqual(expect.objectContaining({ note_id: noteId }));
  await page.goto(site + '/app/record/00000000-0000-4000-8000-000000000006');
  await expect(page.getByRole('link', { name: /순수이성비판 한국어 읽기/ })).toBeVisible();
  const goal = await (await request.get(site + '/api/owner/records/00000000-0000-4000-8000-000000000006')).json();
  expect(goal.details.status).toBe('예정');
  const books: ShelfBook[] = await (await request.get(api)).json();
  expect(books.find(book => book.id === 'kant')?.projectId).toBe('00000000-0000-4000-8000-000000000036');
  await page.goto(library + '/kant-a?panel=notes');
  await page.getByRole('combobox', { name: '주석 유형 필터' }).selectOption('underline');
  const underline = page.locator('.reader-selectable-mark');
  await expect(underline).toHaveCount(1);
  page.once('dialog', dialog => void dialog.accept());
  await underline.getByRole('button', { name: '삭제', exact: true }).click();
  await expect(underline).toHaveCount(0);
});

test('imports private EPUB and HTML editions, retains earlier anchors and restores the portable export', async ({ page, request }) => {
  const original = Buffer.from(zipSync({
    'mimetype': strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>'),
    'OPS/package.opf': strToU8('<package xmlns="http://www.idpf.org/2007/opf"><manifest><item id="a" href="chapter.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),
    'OPS/chapter.xhtml': strToU8('<html><body><h1>첫 한국어 절</h1><p>익명은 접근할 수 없는 개인 탐구 문장입니다.</p><script>window.__readerScript=true</script><img src="https://invalid.test/reader.png"></body></html>'),
  }, { level: 0 }));
  await page.goto(library);
  let remote = 0;
  page.on('request', request => { if (request.url().startsWith('https://invalid.test')) remote++; });
  await page.getByRole('button', { name: '전자책 추가' }).click();
  await page.getByLabel('작품명').fill('개인 자료 판본 검증');
  await page.getByLabel('원본 파일').setInputFiles({ name: 'reader-test.epub', mimeType: 'application/epub+zip', buffer: original });
  await page.getByRole('button', { name: '서재에 추가' }).click();
  await expect(page.locator('.reader-text h2')).toHaveText('첫 한국어 절');
  expect(remote).toBe(0);
  expect(await page.evaluate(() => Boolean((window as Window & { __readerScript?: boolean }).__readerScript))).toBe(false);
  const editionId = page.url().split('/').at(-1)!;
  const imported: { edition: Edition } = await (await request.get(api + '/edition/' + editionId)).json();
  expect(imported.edition.language).toBe('ko');
  expect((await (await request.get(api + '/edition/' + editionId + '/original')).body()).equals(original)).toBe(true);
  await selectPassage(page);
  await page.getByRole('button', { name: '하이라이트', exact: true }).click();
  await expect(page.locator('.reader-highlight')).toHaveCount(1);
  expect((await request.get('http://127.0.0.1:3311/api/owner/reader/edition/' + editionId + '/chapter/1')).status()).toBe(401);
  expect((await request.get('http://127.0.0.1:3311/api/owner/reader/marks?book=' + imported.edition.bookId)).status()).toBe(401);
  expect([401,404]).toContain((await request.get('http://127.0.0.1:3311/reader-corpus/kant-a/2.json')).status());
  await page.goto(library);
  await page.getByRole('button', { name: '전자책 추가' }).click();
  await page.getByRole('combobox', { name: '작품', exact: true }).selectOption(imported.edition.bookId);
  await page.getByLabel('원본 파일').setInputFiles({ name: 'reader-edition-two.html', mimeType: 'text/html', buffer: Buffer.from('<h1>다른 판본의 절</h1><p>새 판본의 문장입니다.</p>') });
  await page.getByRole('button', { name: '서재에 추가' }).click();
  await expect(page.locator('.reader-text h2')).toHaveText('다른 판본의 절');
  const revisionId = page.url().split('/').at(-1)!;
  expect(revisionId).not.toBe(editionId);
  expect(await currentMarks(request, imported.edition.bookId)).toContainEqual(expect.objectContaining({ edition_id: editionId, version: imported.edition.version }));
  await page.getByLabel('판본', { exact: true }).selectOption(editionId);
  await expect(page.locator('.reader-highlight')).toHaveCount(1);
  const backup = await request.get(site + '/api/owner/backup', { headers });
  expect(backup.ok(), await backup.text()).toBe(true);
  const tmp = mkdtempSync(join(tmpdir(), 'cw-reader-restore-'));
  try {
    const directory = join(tmp, 'export');
    const prepared = spawnSync(process.execPath, ['scripts/export.mjs', site, directory], {
      encoding: 'utf8', env: { ...process.env, CW_BACKUP_TOKEN: 'fixture-only-cw-backup-token-46c9a9d0' },
    });
    expect(prepared.status, prepared.stderr).toBe(0);
    const restored = join(tmp, 'restored');
    const verified = spawnSync('python3', ['scripts/restore-local.py', directory, restored], { encoding: 'utf8' });
    expect(verified.status, verified.stderr).toBe(0);
    const db = new DatabaseSync(join(restored, 'database.sqlite'));
    try {
      expect(db.prepare('SELECT count(*) AS total FROM reader_editions').get()?.total).toBe(2);
      expect(db.prepare('SELECT count(*) AS total FROM reader_links').get()?.total).toBeGreaterThan(0);
      expect(db.prepare('SELECT version FROM reader_marks WHERE edition_id=?').get(editionId)?.version).toBe(imported.edition.version);
      expect(db.prepare('SELECT count(*) AS total FROM reader_positions').get()?.total).toBeGreaterThan(0);
      expect(db.prepare('SELECT value FROM reader_preferences').get()?.value).toContain('"palette":"paper"');
      expect(readFileSync(join(restored, 'objects/reader', editionId)).subarray(-original.length)).toEqual(original);
    } finally { db.close(); }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('defaults to Korean while retaining foreign progress and opens the exact source paragraph with private annotations', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto(library);
  const works = [
    { name: '순수이성비판', ko: 'kant-ko-b', original: 'kant-b', paragraph: 0 },
    { name: '차라투스트라는 이렇게 말했다', ko: 'nietzsche-ko', original: 'nietzsche-de', paragraph: 1 },
    { name: '수상록', ko: 'montaigne-ko', original: 'montaigne-fr', paragraph: 0 },
  ];
  for (const work of works) {
    await page.goto(library);
    const card = page.locator('.library-book').filter({ has: page.getByRole('heading', { name: work.name, exact: true }) });
    await card.getByRole('link', { name: '한국어 읽기', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/' + work.ko + '$'));
    await expect(page.locator('.reader-text').first()).toHaveAttribute('lang', 'ko');
    await expect(page.locator('.reader-reference-status')).toContainText('나머지 절 번역 대기');
    const { edition } = await (await request.get(api + '/edition/' + work.ko)).json() as { edition: Edition };
    const chapter = edition.chapters[0].id;
    const sourceBody = await (await request.get(api + '/edition/' + work.original + '/chapter/' + chapter)).json();
    await selectPassage(page, work.paragraph);
    await page.getByRole('button', { name: '대응 원문 보기' }).click();
    const dialog = page.getByRole('dialog', { name: '대응 원문' });
    await expect(dialog.locator('.reader-original-text')).toHaveText(sourceBody.paragraphs[work.paragraph]);
    await expect(dialog.getByRole('link', { name: '원전에서 열기' })).toHaveAttribute('href',
      '/app/study/library/' + work.original + '?chapter=' + chapter + '&paragraph=' + work.paragraph);
    await dialog.getByRole('button', { name: '닫기' }).click();
    await page.getByRole('button', { name: '하이라이트', exact: true }).click();
    await expect(page.locator('.reader-highlight')).toHaveCount(1);
    await selectPassage(page, work.paragraph);
    await page.getByRole('button', { name: '주석 작성' }).click();
    await page.getByRole('dialog').getByLabel('개인 주석').fill('한국어 본문에서 읽고 남긴 해석');
    await page.getByRole('dialog').getByLabel('유형').selectOption('나의 해석');
    await page.getByRole('button', { name: '주석 저장' }).click();
    await expect(page.locator('.reader-note-number')).toHaveCount(2);
    await page.reload();
    await expect(page.locator('.reader-note-number')).toHaveCount(2);
    const marks = await currentMarks(request, edition.bookId);
    expect(marks).toContainEqual(expect.objectContaining({ edition_id: work.ko, version: edition.chapters[0].anchorVersion,
      type: '나의 해석', body: '한국어 본문에서 읽고 남긴 해석' }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
  await page.goto(library + '/montaigne-ko?chapter=9');
  await selectPassage(page, 1);
  await page.getByRole('button', { name: '대응 원문 보기' }).click();
  const verse = page.getByRole('dialog', { name: '대응 원문' });
  await expect(verse.locator('.reader-original-text')).toContainText('Sicut aquae tremulum');
  await expect(verse.getByRole('link', { name: '출처 원문 열기' })).toHaveAttribute('href', /oldid=1875557$/);
  await verse.getByRole('button', { name: '닫기' }).click();
  await page.getByRole('button', { name: '닫기', exact: true }).click();
  await page.getByLabel('병렬 보기', { exact: true }).selectOption('montaigne-fr');
  await expect(page.locator('.reader-translation')).toContainText('Sicut aquae tremulum');
  const foreign = await (await request.get(api + '/edition/kant-a')).json();
  expect(foreign.position?.chapter).toBe('5');
  const blocked = await request.get('http://127.0.0.1:3311/api/owner/reader/edition/kant-ko-b/chapter/4/source?paragraph=0');
  expect(blocked.status()).toBe(401);
});
