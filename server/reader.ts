import { Hono } from 'hono';
import { z } from 'zod';
import catalog from '../library/catalog.json';
import {
  isKorean, markTypes, mightContain, normalizedSearch, readerAnchorVersion, readerDefaults, readingProgress, signatureBytes, trigramBits,
  type Book, type Chapter, type Edition, type EditionInfo, type Mark, type Position, type ShelfBook,
} from '../shared/reader';
import type { Env } from './auth';
import { digest } from './files';
import { withStorageWrite } from './storage';
import { id, InputError } from './validation';
import { saveRecord } from './records';

export const importLimit = 10 * 1024 * 1024;
type Span = { offset: number; length: number };
type Layout = { edition: Edition; chapters: Record<string, Span>; search: Span; original: Span };
const editionId = z.string().regex(/^[a-z0-9-]{1,60}$/);
const chapterId = z.string().regex(/^[1-9][0-9]{0,3}$/);
const scalar = (length: number) => z.string().trim().max(length);
const title = scalar(300).min(1);
const page = z.coerce.number().int().min(0).max(10_000).catch(0);
const reader = new Hono<{ Bindings: Env }>();
const metadata = z.object({
  bookId: editionId.nullable(), title, author: scalar(300), projectId: id.nullable(),
  label: title, language: z.string().regex(/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})?$/), translator: scalar(300), year: scalar(40),
  source: scalar(900), license: scalar(300), coverage: scalar(300),
  chapters: z.array(z.object({ title, paragraphs: z.array(z.string().min(1).max(90_000)).min(1).max(3_000) })).min(1).max(260),
});
const preferences = z.object({
  size: z.number().int().min(14).max(32), line: z.number().min(1.3).max(2.4), width: z.number().int().min(42).max(90),
  palette: z.enum(['auto','light','dark','paper']), serif: z.boolean(),
});
const styles = z.enum(['highlight','underline','note','bookmark']);
const noteFields = z.object({ type: z.enum(markTypes), body: z.string().max(16_000) });
const originalNames = /\.(?:epub|txt|md|markdown|html|htm)$/i;
const bytes = new TextEncoder();
const now = () => new Date().toISOString();
const editionOrder = (item: EditionInfo) => isKorean(item) ? item.reference ? 1 : 0 : item.translator ? 3 : 2;
export const readerKey = (edition: string) => 'reader/' + edition;

async function source(env: Env, url: string, route: string) {
  const res = await env.WEB.fetch(new URL('/reader-corpus/' + route, url));
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new InputError('본문 파일을 불러올 수 없습니다.', 503);
  return res;
}

async function customLayout(env: Env, edition: string) {
  const row = await env.DB.prepare('SELECT layout FROM reader_editions WHERE id=?').bind(edition).first<string>('layout');
  return row ? JSON.parse(row) as Layout : null;
}

async function loadEdition(env: Env, url: string, edition: string): Promise<{ edition: Edition; layout?: Layout }> {
  if (catalog.editions.some(item => item.id === edition)) {
    const asset = await source(env, url, edition + '/edition.json');
    return { edition: await asset.json<Edition>() };
  }
  const layout = await customLayout(env, edition);
  if (!layout) throw new InputError('판본을 찾을 수 없습니다.', 404);
  return { edition: layout.edition, layout };
}

async function packed(env: Env, edition: string, span: Span) {
  const object = await env.FILES.get(readerKey(edition), { range: span });
  if (!object) throw new InputError('보관된 판본 파일을 찾을 수 없습니다.', 404);
  return object;
}

async function loadChapter(env: Env, url: string, edition: Edition, chapter: string, layout?: Layout) {
  if (!edition.chapters.some(item => item.id === chapter)) throw new InputError('본문 위치를 찾을 수 없습니다.', 404);
  if (layout) return (await packed(env, edition.id, layout.chapters[chapter])).json<Chapter>();
  return (await source(env, url, edition.id + '/' + chapter + '.json')).json<Chapter>();
}

async function bookExists(db: D1Database, book: string) {
  return catalog.books.some(item => item.id === book) || Boolean(await db.prepare('SELECT 1 FROM reader_books WHERE id=?').bind(book).first());
}

reader.get('/', async c => {
  const { DB } = c.env;
  const [custom, editions, positions, marks, goals] = await DB.batch<Record<string, unknown>>([
    DB.prepare('SELECT id,title,author,project_id AS projectId FROM reader_books ORDER BY created_at DESC'),
    DB.prepare('SELECT metadata FROM reader_editions ORDER BY created_at DESC'),
    DB.prepare('SELECT * FROM reader_positions ORDER BY updated_at DESC'),
    DB.prepare('SELECT book_id,count(*) AS total FROM reader_marks GROUP BY book_id'),
    DB.prepare('SELECT record_id,goal_id FROM study_projects JOIN records ON id=record_id WHERE records.deleted_at IS NULL'),
  ]);
  const books = [...catalog.books, ...custom.results as unknown as Book[]];
  const options: EditionInfo[] = [...catalog.editions, ...editions.results.map(row => JSON.parse(String(row.metadata)) as EditionInfo)];
  const allPositions = positions.results as unknown as Position[];
  const result: ShelfBook[] = await Promise.all(books.map(async book => {
    const bookEditions = options.filter(edition => edition.bookId === book.id).sort((a, b) => editionOrder(a) - editionOrder(b));
    const preferred = bookEditions.some(isKorean) ? bookEditions.filter(isKorean) : bookEditions;
    const recent = allPositions.find(row => row.book_id === book.id && preferred.some(edition => edition.id === row.edition_id));
    const goalId = goals.results.find(row => row.record_id === book.projectId)?.goal_id as string | null | undefined;
    const latest = recent ? (await loadEdition(c.env, c.req.url, recent.edition_id)).edition : undefined;
    const position = recent && latest && readerAnchorVersion(latest, recent.chapter) === recent.version ? recent : undefined;
    return { ...book, goalId, editions: bookEditions, position,
      progress: latest ? readingProgress(latest.chapters, position) : 0,
      marks: Number(marks.results.find(row => row.book_id === book.id)?.total ?? 0) };
  }));
  return c.json(result);
}).get('/preferences', async c => {
  const value = await c.env.DB.prepare('SELECT value FROM reader_preferences WHERE singleton=1').first<string>('value');
  return c.json(value ? preferences.parse(JSON.parse(value)) : readerDefaults);
}).put('/preferences', async c => {
  const value = preferences.parse(await c.req.json());
  await c.env.DB.prepare('INSERT INTO reader_preferences VALUES (1,?) ON CONFLICT(singleton) DO UPDATE SET value=excluded.value')
    .bind(JSON.stringify(value)).run();
  return c.json(value);
}).get('/edition/:edition', async c => {
  const { edition } = await loadEdition(c.env, c.req.url, editionId.parse(c.req.param('edition')));
  const position = await c.env.DB.prepare('SELECT * FROM reader_positions WHERE edition_id=?').bind(edition.id).first<Position>();
  return c.json({ edition, position: position && readerAnchorVersion(edition, position.chapter) === position.version ? position : null });
}).get('/edition/:edition/original', async c => {
  const key = editionId.parse(c.req.param('edition'));
  const layout = await customLayout(c.env, key);
  if (!layout?.original || !layout.edition.originalName) throw new InputError('보관된 원본 파일이 없습니다.', 404);
  const object = await packed(c.env, key, layout.original);
  return new Response(object.body, { headers: { 'Content-Type': 'application/octet-stream',
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(layout.edition.originalName) } });
}).get('/edition/:edition/chapter/:chapter', async c => {
  const { edition, layout } = await loadEdition(c.env, c.req.url, editionId.parse(c.req.param('edition')));
  return c.json(await loadChapter(c.env, c.req.url, edition, chapterId.parse(c.req.param('chapter')), layout));
}).get('/edition/:edition/chapter/:chapter/source', async c => {
  const key = editionId.parse(c.req.param('edition'));
  const chapterIdValue = chapterId.parse(c.req.param('chapter'));
  const paragraph = z.coerce.number().int().min(0).max(3000).parse(c.req.query('paragraph'));
  const { edition } = await loadEdition(c.env, c.req.url, key);
  const reference = edition.reference;
  const local = edition.chapters.find(item => item.id === chapterIdValue);
  if (!reference || !local || paragraph >= local.paragraphCount) throw new InputError('대응하는 원전 문단을 찾을 수 없습니다.', 404);
  const { edition: original, layout } = await loadEdition(c.env, c.req.url, reference.editionId);
  const originalChapter = original.chapters.find(item => item.id === chapterIdValue);
  if (original.version !== reference.version || !originalChapter) {
    throw new InputError('이 판본에서 원전 문단의 대응 관계를 확인할 수 없습니다.', 409);
  }
  const translation = await loadChapter(c.env, c.req.url, edition, chapterIdValue);
  const supplement = translation.referenceText;
  const document = supplement ? undefined : await loadChapter(c.env, c.req.url, original, chapterIdValue, layout);
  const passages = supplement?.paragraphs ?? document?.paragraphs;
  if (passages?.length !== local.paragraphCount) throw new InputError('이 판본에서 원전 문단의 대응 관계를 확인할 수 없습니다.', 409);
  return c.json({ edition: original.id, label: original.label, language: original.language, chapter: originalChapter.id,
    title: originalChapter.title, paragraph, text: passages[paragraph], citation: document?.citations?.[paragraph],
    source: supplement?.source ?? originalChapter.source ?? original.source, restoredSource: Boolean(supplement) });
}).put('/edition/:edition/position', async c => {
  const { edition } = await loadEdition(c.env, c.req.url, editionId.parse(c.req.param('edition')));
  const position = z.object({ chapter: chapterId, paragraph: z.number().int().min(0).max(3000),
    version: z.string().length(64) }).parse(await c.req.json());
  if (position.version !== readerAnchorVersion(edition, position.chapter) || !edition.chapters.some(item => item.id === position.chapter && position.paragraph < item.paragraphCount)) {
    throw new InputError('판본 위치를 다시 확인해 주세요.', 409);
  }
  await c.env.DB.prepare(`INSERT INTO reader_positions VALUES (?,?,?,?,?,?) ON CONFLICT(edition_id)
    DO UPDATE SET version=excluded.version, chapter=excluded.chapter, paragraph=excluded.paragraph, updated_at=excluded.updated_at`)
    .bind(edition.id, edition.bookId, position.version, position.chapter, position.paragraph, now()).run();
  return c.json({ ok: true });
}).get('/edition/:edition/search', async c => {
  const { edition, layout } = await loadEdition(c.env, c.req.url, editionId.parse(c.req.param('edition')));
  const query = normalizedSearch(scalar(140).parse(c.req.query('q') ?? ''));
  if (Array.from(query).length < 2) throw new InputError('검색어를 두 글자 이상 입력해 주세요.');
  const raw = layout ? await packed(c.env, edition.id, layout.search) : await source(c.env, c.req.url, edition.id + '/search.bin');
  const signatureIndex = new Uint8Array(await raw.arrayBuffer());
  const bits = trigramBits(query);
  const cursor = page.parse(c.req.query('offset') ?? '0');
  const results: { chapter: string; title: string; paragraph: number; excerpt: string }[] = [];
  let loaded = 0;
  let index = cursor;
  for (; index < edition.chapters.length && loaded < 6; index++) {
    const chapter = edition.chapters[index];
    if (!mightContain(bits, signatureIndex, index * signatureBytes)) continue;
    const content = await loadChapter(c.env, c.req.url, edition, chapter.id, layout);
    loaded++;
    for (const [paragraph, text] of content.paragraphs.entries()) {
      const start = normalizedSearch(text).indexOf(query);
      if (start >= 0) results.push({ chapter: chapter.id, title: chapter.title, paragraph, excerpt: text.slice(Math.max(0, start - 45), start + query.length + 65) });
    }
  }
  return c.json({ results, next: index < edition.chapters.length ? index : null });
}).post('/import', async c => {
  const form = await c.req.formData();
  const raw = form.get('original');
  let decoded: unknown;
  try { decoded = JSON.parse(String(form.get('edition') ?? '{}')); }
  catch { throw new InputError('판본 정보를 읽을 수 없습니다.'); }
  const input = metadata.parse(decoded);
  const searchFile = form.get('search');
  if (!(raw instanceof File) || !originalNames.test(raw.name) || raw.size > 4 * 1024 * 1024) throw new InputError('지원하는 원본 파일을 4 MiB 이하로 선택해 주세요.');
  const { DB } = c.env;
  if (input.bookId && !await bookExists(DB, input.bookId)) throw new InputError('작품을 찾을 수 없습니다.', 404);
  if (input.projectId && !await DB.prepare("SELECT 1 FROM records WHERE id=? AND kind='study_project' AND deleted_at IS NULL").bind(input.projectId).first()) {
    throw new InputError('학습 프로젝트를 확인해 주세요.');
  }
  const bookId = input.bookId ?? crypto.randomUUID();
  const newId = crypto.randomUUID();
  const created = now();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const chapters: Edition['chapters'] = [];
  const ranges: Layout['chapters'] = {};
  if (!(searchFile instanceof File) || searchFile.size !== signatureBytes * input.chapters.length) {
    throw new InputError('본문 검색 정보를 확인해 주세요.');
  }
  const index = new Uint8Array(await searchFile.arrayBuffer());
  let offset = 0;
  for (const [i, chapter] of input.chapters.entries()) {
    const encoded = bytes.encode(JSON.stringify({ paragraphs: chapter.paragraphs }));
    if (encoded.length > 350_000) throw new InputError('한 장의 본문이 너무 큽니다.');
    const part = String(i + 1);
    ranges[part] = { offset, length: encoded.length };
    offset += encoded.length;
    chapters.push({ id: part, title: chapter.title, paragraphCount: chapter.paragraphs.length, characters: chapter.paragraphs.reduce((sum, paragraph) => sum + paragraph.length, 0) });
    chunks.push(encoded);
  }
  if (offset > 4 * 1024 * 1024) throw new InputError('추출한 본문이 4 MiB를 초과합니다.');
  const search = { offset, length: index.length };
  const content = new Blob(chunks);
  const version = await digest(new Uint8Array(await content.arrayBuffer()));
  const combined = new Uint8Array(await new Blob([content, index, raw]).arrayBuffer());
  const sha = await digest(combined);
  const { label, language, translator, year, source, license, coverage } = input;
  const info: EditionInfo = { id: newId, bookId, label, language, translator, year, source,
    license: license || '개인 열람용 · 이용 조건 미입력', coverage: coverage || '업로드 파일에서 추출',
    acquired: created.slice(0, 10), version, originalName: raw.name.slice(0, 250) };
  const layout: Layout = { edition: { ...info, chapters }, chapters: ranges, search,
    original: { offset: offset + index.length, length: raw.size } };
  await withStorageWrite(c.env, combined.byteLength, 1, false, () =>
    c.env.FILES.put(readerKey(newId), combined, { sha256: sha, httpMetadata: { contentType: 'application/octet-stream' } }));
  const writes = [];
  if (!input.bookId) writes.push(DB.prepare('INSERT INTO reader_books VALUES (?,?,?,?,?)')
    .bind(bookId, input.title, input.author, input.projectId, created));
  writes.push(DB.prepare('INSERT INTO reader_editions VALUES (?,?,?,?,?,?,?,?)')
    .bind(newId, bookId, JSON.stringify(info), version, JSON.stringify(layout), combined.byteLength, sha, created));
  await DB.batch(writes);
  return c.json(info, 201);
});

reader.get('/marks', async c => {
  const book = editionId.parse(c.req.query('book'));
  const edition = c.req.query('edition') ? editionId.parse(c.req.query('edition')) : '';
  const chapter = c.req.query('chapter') ? chapterId.parse(c.req.query('chapter')) : '';
  const type = c.req.query('type') ?? '';
  const query = scalar(120).parse(c.req.query('q') ?? '');
  const cursor = page.parse(c.req.query('offset') ?? '0');
  const limit = chapter && c.req.query('inline') === '1' ? 500 : 40;
  const { results } = await c.env.DB.prepare(`SELECT * FROM reader_marks WHERE book_id=?1
    AND (?2='' OR edition_id=?2) AND (?3='' OR chapter=?3)
    AND (?4='' OR style=?4 OR type=?4)
    AND (?5='' OR instr(lower(quote || ' ' || body),lower(?5))>0)
    ORDER BY CASE WHEN ?3<>'' THEN paragraph END,CASE WHEN ?3<>'' THEN start END,updated_at DESC,id LIMIT ?6 OFFSET ?7`)
    .bind(book, edition, chapter, type, query, limit + 1, cursor).all<Mark>();
  return c.json({ items: results.slice(0, limit), next: results.length > limit ? cursor + limit : null });
}).post('/marks', async c => {
  const data = noteFields.extend({
    edition: editionId, chapter: chapterId, version: z.string().length(64), paragraph: z.number().int().min(0).max(3000),
    start: z.number().int().min(0).max(90_000), end: z.number().int().min(0).max(90_000),
    quote: z.string().max(8000), style: styles,
  }).parse(await c.req.json());
  const { edition, layout } = await loadEdition(c.env, c.req.url, data.edition);
  if (data.version !== readerAnchorVersion(edition, data.chapter)) throw new InputError('판본이 바뀌었습니다. 구절을 다시 선택해 주세요.', 409);
  const chapter = await loadChapter(c.env, c.req.url, edition, data.chapter, layout);
  const paragraph = chapter.paragraphs[data.paragraph];
  const bookmark = data.style === 'bookmark';
  if (paragraph === undefined || data.end > paragraph.length || paragraph.slice(data.start, data.end) !== data.quote ||
    (bookmark ? data.start !== 0 || data.end !== 0 : data.start >= data.end || !data.quote.trim())) {
    throw new InputError('본문에서 구절을 다시 선택해 주세요.', 409);
  }
  const markId = crypto.randomUUID();
  const timestamp = now();
  await c.env.DB.prepare('INSERT INTO reader_marks VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(markId, edition.bookId, edition.id, data.version, data.chapter, data.paragraph, data.start, data.end, data.quote,
      paragraph.slice(Math.max(0, data.start - 48), data.start), paragraph.slice(data.end, data.end + 48),
      data.style, data.type, data.body, timestamp, timestamp).run();
  return c.json({ id: markId }, 201);
}).put('/marks/:id', async c => {
  const input = noteFields.extend({ expected: z.iso.datetime() }).parse(await c.req.json());
  const result = await c.env.DB.prepare('UPDATE reader_marks SET type=?,body=?,updated_at=? WHERE id=? AND updated_at=?')
    .bind(input.type, input.body, now(), id.parse(c.req.param('id')), input.expected).run();
  if (!result.meta.changes) throw new InputError('다른 곳에서 변경된 주석입니다. 목록을 새로고침해 주세요.', 409);
  return c.json({ ok: true });
}).delete('/marks/:id', async c => {
  const expected = z.iso.datetime().parse(c.req.query('expected'));
  const result = await c.env.DB.prepare('DELETE FROM reader_marks WHERE id=? AND updated_at=?')
    .bind(id.parse(c.req.param('id')), expected).run();
  if (!result.meta.changes) throw new InputError('다른 곳에서 변경된 주석입니다. 목록을 새로고침해 주세요.', 409);
  return c.json({ ok: true });
});

reader.get('/note/:id', async c => {
  const { results } = await c.env.DB.prepare(`SELECT m.* FROM reader_links l JOIN reader_marks m ON m.id=l.mark_id
    WHERE l.note_id=? ORDER BY m.updated_at DESC`).bind(id.parse(c.req.param('id'))).all<Mark>();
  return c.json(results);
}).post('/links', async c => {
  const { marks, note, project, topic } = z.object({ marks: z.array(id).min(1).max(40), note: id.optional(),
    project: id.nullable().optional(), topic: scalar(300).optional() }).parse(await c.req.json());
  const { DB } = c.env;
  const unique = [...new Set(marks)];
  const count = await DB.prepare('SELECT count(*) AS total FROM reader_marks WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(unique)).first<number>('total');
  if (count !== unique.length) throw new InputError('선택한 주석을 확인해 주세요.', 404);
  let noteId = note;
  if (noteId) {
    if (!await DB.prepare("SELECT 1 FROM records WHERE id=? AND kind='study_note' AND deleted_at IS NULL").bind(noteId).first()) {
      throw new InputError('탐구 노트를 확인해 주세요.', 404);
    }
  } else {
    noteId = crypto.randomUUID();
    const projectYear = project ? await DB.prepare("SELECT year FROM records WHERE kind='study_project' AND deleted_at IS NULL AND id=?")
      .bind(project).first<number>('year') : null;
    await saveRecord(DB, { id: noteId, kind: 'study_note', title: topic || '원전 탐구', body: '', happened_on: null,
      year: projectYear, category_id: null, pinned: false, favorite: false,
      details: { topic: topic || '원전 탐구', ...(project ? { project_id: project } : {}) }, files: [], tags: [], album: [], links: [] }, null);
  }
  await DB.prepare('INSERT OR IGNORE INTO reader_links(mark_id,note_id) SELECT value,? FROM json_each(?)')
    .bind(noteId, JSON.stringify(unique)).run();
  return c.json({ id: noteId });
});

reader.get('/export/:book', async c => {
  const book = editionId.parse(c.req.param('book'));
  if (!await bookExists(c.env.DB, book)) throw new InputError('작품을 찾을 수 없습니다.', 404);
  const mark = c.req.query('mark') ? id.parse(c.req.query('mark')) : '';
  const chapter = c.req.query('chapter') ? chapterId.parse(c.req.query('chapter')) : '';
  const edition = c.req.query('edition') ? editionId.parse(c.req.query('edition')) : '';
  const [marks, records, links] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(`SELECT * FROM reader_marks WHERE book_id=?1 AND (?2='' OR id=?2)
      AND (?3='' OR chapter=?3) AND (?4='' OR edition_id=?4) ORDER BY edition_id,CAST(chapter AS INTEGER),paragraph,start`)
      .bind(book, mark, chapter, edition),
    c.env.DB.prepare(`WITH projects(id) AS (
      SELECT ?2 UNION SELECT project_id FROM reader_books WHERE id=?1
      ) SELECT DISTINCT r.id,r.kind,r.title,r.body,s.author,s.edition,s.pages,s.url,n.topic
      FROM records r LEFT JOIN study_sources s ON s.record_id=r.id LEFT JOIN study_notes n ON n.record_id=r.id
      WHERE r.deleted_at IS NULL AND r.id IN (SELECT note_id FROM reader_links l JOIN reader_marks m ON m.id=l.mark_id WHERE m.book_id=?1
        UNION SELECT record_id FROM study_notes WHERE project_id IN projects
        UNION SELECT record_id FROM study_sources WHERE project_id IN projects)`)
      .bind(book, catalog.books.find(item => item.id === book)?.projectId ?? null),
    c.env.DB.prepare('SELECT l.* FROM reader_links l JOIN reader_marks m ON m.id=l.mark_id WHERE m.book_id=?').bind(book),
  ]);
  const builtin = catalog.books.find(item => item.id === book);
  const custom = builtin ? null : await c.env.DB.prepare('SELECT title,author FROM reader_books WHERE id=?').bind(book).first();
  const activeVersions = [...new Set(marks.results.map(row => String(row.edition_id)))];
  const editions = await Promise.all(activeVersions.map(async key => {
    const { edition } = await loadEdition(c.env, c.req.url, key);
    return edition;
  }));
  const markIds = new Set(marks.results.map(row => row.id));
  return c.json({ book: builtin ?? custom, marks: marks.results.map(row => {
    const edition = editions.find(item => item.id === row.edition_id);
    const chapter = edition && readerAnchorVersion(edition, String(row.chapter)) === row.version ? edition.chapters.find(item => item.id === row.chapter) : undefined;
    return { ...row, editionLabel: edition?.label, chapterTitle: chapter?.title, source: chapter?.source ?? edition?.source };
  }), records: mark || chapter ? [] : records.results, links: links.results.filter(link => markIds.has(link.mark_id)) });
});

export { reader };
