import { BookOpen, ArrowRight, ArrowLeft, FileUp } from 'lucide-react';
import { lazy, Suspense, useState, type FormEvent } from 'react';
import { isKorean, type EditionInfo, type Mark, type ShelfBook } from '../shared/reader';
import { editUrl } from './navigation';
import { owner, request, useLoad, message } from './client';
import { Notice, RecordPicker } from './components';
import './reader.css';

export const libraryPath = '/app/study/library';
export const readerApi = owner + '/reader';
export const readingUrl = (edition: string, chapter?: string, paragraph?: number) => libraryPath + '/' + edition +
  (chapter ? '?' + new URLSearchParams({ chapter, ...(paragraph === undefined ? {} : { paragraph: String(paragraph) }) }) : '');
const Reader = lazy(() => import('./reader'));

export function LibraryRoute({ edition }: { edition?: string }) {
  return edition ? <Suspense fallback={<Notice>본문을 준비하는 중…</Notice>}><Reader id={edition} /></Suspense> : <Library />;
}

function Library() {
  const shelf = useLoad<ShelfBook[]>(readerApi);
  const [adding, setAdding] = useState(false);
  return <main className="library-screen">
    <a className="back" href="/app/study"><ArrowLeft size={15} />학습</a>
    <header className="reader-heading"><div><h1>원전 서재</h1></div>
      <button className="secondary" aria-expanded={adding} onClick={() => setAdding(!adding)}><FileUp size={16} />전자책 추가</button>
    </header>
    {adding && <ImportEdition books={shelf.data ?? []} close={() => setAdding(false)} />}
    {shelf.loading && <Notice>서재를 불러오는 중…</Notice>}
    {shelf.error && <Notice error>{shelf.error} <button onClick={shelf.refresh}>다시 시도</button></Notice>}
    <div className="library-books">
      {shelf.data?.map(book => {
        const preferred = book.editions.find(item => item.id === book.position?.edition_id) ?? book.editions[0];
        return <article className="library-book" key={book.id}>
          <div className="library-book-title"><BookOpen size={23} aria-hidden /><div>
            <p>{book.author || '저자 미입력'}</p><h2>{book.title}</h2></div></div>
          <div className="library-book-editions">{book.editions.map(edition =>
            <div className="library-edition" key={edition.id}>
              <a className="text-link" href={readingUrl(edition.id)}>{edition.label}<ArrowRight size={14} /></a>
              {edition.reference && <small>{edition.coverage} · {edition.reference.translatedSections}/{edition.reference.totalSections}개 절 번역</small>}
            </div>)}</div>
          <div className="library-book-activity">
            {book.position && <span>최근 원전 절 번호 {book.position.chapter} · {book.progress}%</span>}
            <span>개인 표시 {book.marks}개</span>
          </div>
          <div className="field-line">
            {preferred && <a className="button primary" href={readingUrl(preferred.id)}>
              {isKorean(preferred) ? book.position ? '한국어 이어 읽기' : '한국어 읽기' : book.position ? '이어 읽기' : '읽기 시작'}</a>}
            {book.editions[0] && <a className="button secondary" href={readingUrl(book.position?.edition_id ?? book.editions[0].id) + '?panel=notes'}>
              주석 보기</a>}
            {book.projectId && <a className="text-link" href={editUrl(book.projectId)}>탐구 프로젝트</a>}
          </div>
        </article>;
      })}
    </div>
  </main>;
}

function ImportEdition({ books, close }: { books: ShelfBook[]; close: () => void }) {
  const [book, setBook] = useState('');
  const [project, setProject] = useState('');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? '').trim();
    const title = books.find(item => item.id === book)?.title ?? field('title');
    setBusy(true); setError('');
    try {
      const { parseBook } = await import('./reader-import');
      const { chapters, search } = await parseBook(file, title);
      const body = new FormData();
      body.set('original', file);
      body.set('search', search, 'search.bin');
      body.set('edition', JSON.stringify({ bookId: book || null, title, author: field('author'), projectId: project || null,
        label: field('label') || file.name.replace(/\.[^.]+$/, ''), language: field('language'),
        translator: field('translator'), year: field('year'), source: field('source'),
        license: field('license'), coverage: field('coverage'), chapters }));
      const saved = await request<EditionInfo>(readerApi + '/import', { method: 'POST', body });
      location.href = readingUrl(saved.id);
    } catch (cause) { setError(message(cause)); setBusy(false); }
  }
  return <form className="editor-panel library-import" onSubmit={event => void submit(event)}>
    <h2>비공개 전자책 추가</h2>
    <fieldset disabled={busy}>
      <div className="form-grid">
        <label>작품<select value={book} onChange={event => setBook(event.target.value)}>
          <option value="">새 작품</option>{books.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        {!book && <label>작품명<input name="title" required maxLength={300} /></label>}
        <label>원본 파일<input type="file" required accept=".epub,.txt,.md,.markdown,.html,.htm" onChange={event => setFile(event.target.files?.[0])} /></label>
        <label>언어<select name="language"><option value="ko">한국어</option><option value="de">독일어</option>
          <option value="en">영어</option><option value="fr">프랑스어</option><option value="und">기타 / 미지정</option></select></label>
      </div>
      <p className="muted">보관할 권한이 있는 4 MiB 이하의 DRM 없는 EPUB, TXT, Markdown, HTML을 추가할 수 있습니다.</p>
      <details className="editor-details"><summary>판본 정보와 학습 연결</summary><div className="form-grid">
        {!book && <label>저자<input name="author" maxLength={300} /></label>}
        <label>판본 이름<input name="label" maxLength={300} /></label>
        <label>번역자<input name="translator" maxLength={300} /></label>
        <label>출판연도<input name="year" maxLength={40} /></label>
        <label>출처<input name="source" maxLength={900} /></label>
        <label>이용 조건<input name="license" maxLength={300} /></label>
        <label>수록 범위<input name="coverage" maxLength={300} /></label>
        {!book && <RecordPicker label="학습 프로젝트" kind="study_project" value={project} onChange={setProject} />}
      </div></details>
      {error && <Notice error>{error}</Notice>}
      <div className="field-line"><button type="submit" className="primary">{busy ? '본문을 추출하는 중…' : '서재에 추가'}</button>
        <button type="button" onClick={close}>닫기</button></div>
    </fieldset>
  </form>;
}

export function StudyLibraryEntry({ recordId, type }: { recordId: string; type: 'goal' | 'study_project' | 'study_note' }) {
  const books = useLoad<ShelfBook[]>(type === 'study_note' ? undefined : readerApi);
  const annotations = useLoad<Mark[]>(type === 'study_note' ? readerApi + '/note/' + recordId : undefined);
  const filtered = books.data?.filter(book => (type === 'goal' ? book.goalId : book.projectId) === recordId) ?? [];
  if (!filtered.length && !annotations.data?.length) return null;
  return <section className="reader-links" aria-label="연결된 원전">
    <h2>연결된 원전</h2>
    {filtered.map(book => book.editions[0] && <div className="field-line" key={book.id}>
      <a className="text-link" href={readingUrl(book.position?.edition_id ?? book.editions[0].id)}>{book.title} {isKorean(book.editions[0]) ? '한국어 ' : ''}{book.position ? '이어 읽기' : '읽기'}<ArrowRight size={15} /></a>
      <a className="text-link" href={readingUrl(book.position?.edition_id ?? book.editions[0].id) + '?panel=notes'}>주석 보기</a>
      {type === 'goal' && book.projectId && <a className="text-link" href={editUrl(book.projectId)}>탐구 프로젝트</a>}
    </div>)}
    {annotations.data?.map(mark => <p key={mark.id}><a className="text-link" href={readingUrl(mark.edition_id, mark.chapter, mark.paragraph)}>
      {mark.quote || '책갈피'}<ArrowRight size={15} /></a></p>)}
  </section>;
}
