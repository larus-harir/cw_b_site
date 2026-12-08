import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Columns2, Highlighter, List, Maximize, Search, Settings2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import {
  markTypes, readerAnchorVersion, readerDefaults, readingProgress,
  type Chapter, type Edition, type Mark, type MarkStyle, type MarkType, type Position, type Preferences, type Selection, type ShelfBook,
} from '../shared/reader';
import { download, json, message, request, useLoad } from './client';
import { Empty, Notice, RecordPicker } from './components';
import { libraryPath, readerApi, readingUrl } from './library';
import { editUrl, newUrl } from './navigation';
import { pieces, selectedText } from './reader-selection';

type Panel = 'toc' | 'search' | 'notes' | 'settings';
type EditionPayload = { edition: Edition; position?: Position };
type Result = { chapter: string; title: string; paragraph: number; excerpt: string };
type OriginalPassage = { edition: string; label: string; language: string; chapter: string; title: string;
  paragraph: number; text: string; citation?: string; source: string; restoredSource: boolean };
type MarksPage = { items: Mark[]; next: number | null };
const marksPath = (params: Record<string, string>) => readerApi + '/marks?' + new URLSearchParams(params);
const editionPath = (id: string) => readerApi + '/edition/' + id;
const roleName = { author: '저자 각주', translator: '번역자 주', edition: '출처 각주' } as const;
const titleOf = (mark: Mark) => mark.style === 'bookmark' ? '책갈피' : mark.type;
const paragraphId = (index: number) => 'reader-paragraph-' + index;

export default function Reader({ id }: { id: string }) {
  const data = useLoad<EditionPayload>(editionPath(id));
  const shelf = useLoad<ShelfBook[]>(readerApi);
  const preference = useLoad<Preferences>(readerApi + '/preferences');
  if (!data.data) return <main><a className="back" href={libraryPath}><ArrowLeft size={15} />원전 서재</a>
    <Notice error={Boolean(data.error)}>{data.error ?? '판본을 불러오는 중…'}{data.error && <button onClick={data.refresh}>다시 시도</button>}</Notice></main>;
  return <ReadingRoom key={id} payload={data.data} book={shelf.data?.find(item => item.id === data.data?.edition.bookId)}
    syncedSettings={preference.data} settingsError={preference.error} />;
}

function ReadingRoom({ payload, book, syncedSettings, settingsError }: {
  payload: EditionPayload; book?: ShelfBook; syncedSettings?: Preferences; settingsError?: string;
}) {
  const { edition, position } = payload;
  const params = new URLSearchParams(location.search);
  const chapterCandidate = params.get('chapter') || position?.chapter;
  const [chapter, setChapter] = useState(() => edition.chapters.find(item => item.id === chapterCandidate)?.id ?? edition.chapters[0].id);
  const [panel, setPanel] = useState<Panel | undefined>(params.get('panel') === 'notes' ? 'notes' : undefined);
  const [focus, setFocus] = useState(false);
  const [visible, setVisible] = useState(true);
  const [prefs, setPrefs] = useState<Preferences>();
  const settings = prefs ?? syncedSettings ?? readerDefaults;
  const [compare, setCompare] = useState('');
  const [parallelChapter, setParallelChapter] = useState('');
  const [readingIndex, setReadingIndex] = useState(0);
  const [selection, setSelection] = useState<Selection>();
  const [referencePassage, setReferencePassage] = useState<Selection>();
  const [draft, setDraft] = useState<{ selection: Selection; style: MarkStyle }>();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [linkMark, setLinkMark] = useState<string>();
  const [markRevision, setMarkRevision] = useState(0);
  const article = useRef<HTMLElement>(null);
  const pendingJump = useRef<number | undefined>(params.has('paragraph') && params.has('chapter') ? Math.max(0, Number(params.get('paragraph')) || 0)
    : !params.has('chapter') ? position?.paragraph : 0);
  const content = useLoad<Chapter>(editionPath(edition.id) + '/chapter/' + chapter);
  const marks = useLoad<MarksPage>(marksPath({ book: edition.bookId, edition: edition.id, chapter, inline: '1', revision: String(markRevision) }));
  const comparison = useLoad<EditionPayload>(compare ? editionPath(compare) : undefined);
  const chapterInfo = edition.chapters.find(item => item.id === chapter)!;
  const anchorVersion = chapterInfo.anchorVersion ?? edition.version;
  const reference = edition.reference;
  const sourceToc = useLoad<EditionPayload>(panel === 'toc' && reference && reference.translatedSections < reference.totalSections ?
    editionPath(reference.editionId) : undefined);
  const missing = reference && sourceToc.data?.edition.version === reference.version ?
    sourceToc.data.edition.chapters.filter(item => !edition.chapters.some(available => available.id === item.id)) : [];
  const pairedSource = reference && comparison.data?.edition.id === reference.editionId &&
    comparison.data.edition.version === reference.version;
  const matching = pairedSource ? chapter : chapterInfo.parallel &&
    comparison.data?.edition.chapters.find(item => item.parallel === chapterInfo.parallel)?.id;
  const original = useLoad<OriginalPassage>(referencePassage && reference ?
    editionPath(edition.id) + '/chapter/' + chapter + '/source?paragraph=' + referencePassage.paragraph : undefined);
  const selectedComparison = parallelChapter || matching || '';
  const sourceChapter = pairedSource && selectedComparison === chapter ? content.data?.referenceText : undefined;
  const translated = useLoad<Chapter>(compare && selectedComparison && !sourceChapter ? editionPath(compare) + '/chapter/' + selectedComparison : undefined);
  const validMarks = useMemo(() => (marks.data?.items ?? []).filter(mark => mark.version === anchorVersion &&
    (mark.style === 'bookmark' || content.data?.paragraphs[mark.paragraph]?.slice(mark.start, mark.end) === mark.quote)), [marks.data, content.data, anchorVersion]);
  const activeMark = validMarks.find(mark => mark.id === open);
  const numbered = useMemo(() => new Map(validMarks.filter(mark => mark.style !== 'bookmark').map((mark, index) => [mark.id, index + 1])), [validMarks]);
  const byParagraph = useMemo(() => {
    const grouped = new Map<number, Mark[]>();
    for (const mark of validMarks) grouped.set(mark.paragraph, [...grouped.get(mark.paragraph) ?? [], mark]);
    return grouped;
  }, [validMarks]);

  function navigate(target: string, paragraph = 0) {
    if (target === chapter) {
      pendingJump.current = undefined;
      document.getElementById(paragraphId(paragraph))?.scrollIntoView({ block: 'start' });
    } else {
      pendingJump.current = paragraph;
      setChapter(target); setParallelChapter('');
    }
    const url = new URL(location.href);
    url.searchParams.set('chapter', target); url.searchParams.set('paragraph', String(paragraph));
    history.replaceState(history.state, '', url);
    setOpen(undefined); setDraft(undefined); setSelection(undefined); setReferencePassage(undefined);
  }

  useEffect(() => {
    if (!content.data || pendingJump.current === undefined) return;
    const target = Math.min(content.data.paragraphs.length - 1, pendingJump.current);
    pendingJump.current = undefined;
    setReadingIndex(target);
    if (target > 0) requestAnimationFrame(() => document.getElementById(paragraphId(target))?.scrollIntoView());
    else window.scrollTo(0, 0);
  }, [content.data]);

  useEffect(() => {
    if (!content.data || !article.current) return;
    const view = article.current;
    let frame = 0;
    function positionChanged() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nodes = Array.from(view.querySelectorAll<HTMLElement>('[data-reader-paragraph]'));
        const first = nodes.find(node => node.getBoundingClientRect().bottom > 150);
        if (first && view.getBoundingClientRect().top < window.innerHeight) setReadingIndex(Number(first.dataset.readerParagraph));
      });
    }
    window.addEventListener('scroll', positionChanged, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', positionChanged); };
  }, [content.data]);

  useEffect(() => {
    if (!content.data) return;
    const save = () => void request(editionPath(edition.id) + '/position',
      { ...json('PUT', { chapter, paragraph: readingIndex, version: anchorVersion }), keepalive: true })
      .catch(() => setError('읽기 위치를 동기화하지 못했습니다.'));
    let pending = true;
    const flush = () => {
      if (pending) { pending = false; save(); }
    };
    const timeout = window.setTimeout(flush, 750);
    window.addEventListener('pagehide', flush);
    return () => { window.clearTimeout(timeout); window.removeEventListener('pagehide', flush); };
  }, [content.data, chapter, readingIndex, edition.id, anchorVersion]);

  useEffect(() => {
    if (!content.data) return;
    function update() {
      if (!article.current || !content.data) return;
      const result = selectedText(article.current, content.data.paragraphs);
      if (result) setSelection(result);
    }
    document.addEventListener('selectionchange', update);
    return () => document.removeEventListener('selectionchange', update);
  }, [content.data]);

  function refreshMarks() { setMarkRevision(value => value + 1); }
  async function saveMark(style: MarkStyle, passage: Selection, type: MarkType = '메모', body = '', connect = false) {
    setSaving(true); setError(''); setStatus('');
    try {
      const saved = await request<{ id: string }>(readerApi + '/marks', json('POST', { edition: edition.id, chapter, version: anchorVersion,
        style, type, body, ...passage }));
      setDraft(undefined); setSelection(undefined);
      window.getSelection()?.removeAllRanges(); refreshMarks();
      if (connect) { setLinkMark(saved.id); setPanel('notes'); }
      setStatus(style === 'bookmark' ? '책갈피를 저장했습니다.' : '개인 주석을 저장했습니다.');
    } catch (cause) { setError(message(cause)); }
    finally { setSaving(false); }
  }
  async function updateSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const data = new FormData(event.currentTarget);
    const next: Preferences = { size: Number(data.get('size')), line: Number(data.get('line')), width: Number(data.get('width')),
      palette: data.get('palette') as Preferences['palette'], serif: data.get('serif') === 'on' };
    try { setPrefs(await request<Preferences>(readerApi + '/preferences', json('PUT', next))); setPanel(undefined); }
    catch (cause) { setError(message(cause)); }
  }
  function quoteCitation(passage: Selection) {
    const citation = [book?.title, edition.label, chapterInfo.title, content.data?.citations?.[passage.paragraph],
      chapterInfo.source ?? edition.source].filter(Boolean).join(' · ');
    void navigator.clipboard.writeText(passage.quote + '\n— ' + citation).then(() => setStatus('출처와 인용을 복사했습니다.'))
      .catch(cause => setError(message(cause)));
  }
  const chapterIndex = edition.chapters.indexOf(chapterInfo);
  const estimate = readingProgress(edition.chapters, { chapter, paragraph: readingIndex });
  const toolbar = (target: Panel, label: string, icon: ReactNode) =>
    <button aria-pressed={panel === target} onClick={() => setPanel(panel === target ? undefined : target)}>{icon}{label}</button>;
  return <main className={'reader-screen' + (focus ? ' reader-focus' : '')} data-paper={settings.palette}
    style={{ '--reader-size': settings.size + 'px', '--reader-line': settings.line, '--reader-width': settings.width + 'ch' } as CSSProperties}>
    <header className="reader-heading">
      <div><a className="back" href={libraryPath}><ArrowLeft size={15} />원전 서재</a>
        <h1>{book?.title ?? edition.label}</h1><p>{edition.label}{book?.author ? ' · ' + book.author : ''}</p></div>
      <div className="reader-progress"><label>{reference ? '번역분 읽은 위치' : '읽은 위치'} {estimate}%<progress max={100} value={estimate} /></label></div>
    </header>
    <div className="reader-tools field-line" aria-label="읽기 도구">
      {toolbar('toc','목차',<List size={16} />)}
      {toolbar('search','본문 검색',<Search size={16} />)}
      {toolbar('notes','주석',<Highlighter size={16} />)}
      {toolbar('settings','읽기 설정',<Settings2 size={16} />)}
      <button aria-pressed={focus} onClick={() => setFocus(!focus)}><Maximize size={16} />{focus ? '집중 보기 닫기' : '집중 보기'}</button>
      <button disabled={saving || !content.data} onClick={() => void saveMark('bookmark', { paragraph: readingIndex, start: 0, end: 0, quote: '' })}>
        <Bookmark size={16} />책갈피</button>
    </div>
    {reference && <p className="reader-reference-status">
      <strong>AI 참고 번역</strong> · {edition.coverage} · 원전 전자본 {reference.totalSections}개 절 중 {reference.translatedSections}개 번역
      {reference.translatedSections < reference.totalSections && ' · 나머지 절 번역 대기'}
    </p>}
    <div className="reader-editions field-line">
      {!!book && <label>판본<select aria-label="판본" value={edition.id} onChange={event => { location.href = readingUrl(event.target.value); }}>
        {book.editions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>}
      {!!book && book.editions.length > 1 && <label><Columns2 size={15} />병렬 보기<select aria-label="병렬 보기" value={compare}
        onChange={event => { setCompare(event.target.value); setParallelChapter(''); }}>
        <option value="">끄기</option>{book.editions.filter(item => item.id !== edition.id).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>}
      <button className="plain" aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? '본문의 개인 표시 숨기기' : '본문의 개인 표시 보이기'}</button>
    </div>
    {error && <Notice error>{error}</Notice>}{status && <div className="reader-status" role="status">{status}</div>}
    <div className={'reader-layout' + (panel ? ' reader-panel-open' : '')}>
      {panel && <aside className="reader-panel" aria-label="리더 도구 패널">
        {panel === 'toc' && <><h2>목차</h2><ol className="reader-toc">
          {edition.chapters.map(item => <li key={item.id}><button aria-current={item.id === chapter ? 'location' : undefined} onClick={() => {
            navigate(item.id);
            if (matchMedia('(max-width: 900px)').matches) setPanel(undefined);
          }}>{item.title}</button></li>)}</ol>
          {missing.length > 0 && <details className="editor-details">
            <summary>미번역 절 {missing.length}개</summary>
            <ul className="reader-missing-toc" lang={reference?.language}>{missing.map(item => <li key={item.id}>{item.title}</li>)}</ul>
          </details>}
        </>}
        {panel === 'search' && <SearchPanel edition={edition.id} jump={(target, para) => { navigate(target, para); setPanel(undefined); }} />}
        {panel === 'notes' && <NotesPanel book={book} edition={edition} chapter={chapter} revision={markRevision} changed={refreshMarks} linkMark={linkMark}
          jump={mark => {
            if (mark.edition_id !== edition.id) { location.href = readingUrl(mark.edition_id, mark.chapter, mark.paragraph); return; }
            navigate(mark.chapter, mark.paragraph); setOpen(mark.id);
            if (matchMedia('(max-width: 900px)').matches) setPanel(undefined);
          }} />}
        {panel === 'settings' && <form className="reader-settings" onSubmit={event => void updateSettings(event)}>
          <h2>읽기 설정</h2>{settingsError && <Notice error>{settingsError}</Notice>}
          <label>글자 크기<input type="number" name="size" min={14} max={32} required defaultValue={settings.size} /></label>
          <label>줄 간격<input type="number" name="line" min={1.3} max={2.4} step={0.05} required defaultValue={settings.line} /></label>
          <label>본문 너비<input type="number" name="width" min={42} max={90} required defaultValue={settings.width} /></label>
          <label>읽기 색상<select name="palette" defaultValue={settings.palette}><option value="auto">사이트 설정</option>
            <option value="light">라이트</option><option value="dark">다크</option><option value="paper">종이색</option></select></label>
          <label className="checkbox"><input type="checkbox" name="serif" defaultChecked={settings.serif} />명조체 사용</label>
          <button className="primary" type="submit">읽기 설정 저장</button>
        </form>}
      </aside>}
      <div className="reader-content">
        <div className={'reader-columns' + (compare ? ' comparing' : '')}>
          <div>
            <article className={'reader-text' + (settings.serif ? ' serif' : '')} ref={article} lang={edition.language}>
              <h2>{chapterInfo.title}</h2>
              {content.error && <Notice error>{content.error} <button onClick={content.refresh}>다시 시도</button></Notice>}
              {content.loading && <Notice>본문을 불러오는 중…</Notice>}
              {content.data?.paragraphs.map((text, index) => <p key={index} id={paragraphId(index)} data-reader-paragraph={index}>
                {content.data?.citations?.[index] && <span data-reader-marker className="reader-citation">{content.data.citations[index]}</span>}
                {visible && byParagraph.has(index) ? pieces(text, byParagraph.get(index)!).map(piece => <span key={piece.start}>
                  <span className={piece.active.some(item => item.style === 'underline') ? 'reader-underline'
                    : piece.active.length ? 'reader-highlight' : undefined}>{piece.text}</span>
                  {piece.ending.map(mark => <sup key={mark.id} data-reader-marker><button type="button" className="reader-note-number"
                    aria-label={'개인 주석 ' + numbered.get(mark.id)} onClick={() => setOpen(mark.id)}>{numbered.get(mark.id)}</button></sup>)}
                </span>) : text}
                {content.data?.notes?.filter(note => note.paragraph === index).map(note => <sup key={note.label} data-reader-marker>
                  <a href={'#reader-source-note-' + note.label} aria-label={roleName[note.role] + ' ' + note.label} className="reader-source-reference">↘</a></sup>)}
              </p>)}
              {!!content.data?.notes?.length && <section className="reader-source-notes"><h3>판본 각주</h3>
                {content.data.notes.map((note, index) => <p key={index} id={'reader-source-note-' + note.label}><strong>{roleName[note.role]} {note.label}</strong> {note.text}</p>)}</section>}
            </article>
            {marks.error && <Notice error>{marks.error}</Notice>}
            {activeMark && <section className="reader-active-mark editor-panel">
              <div className="section-head"><h3>개인 주석</h3><button onClick={() => setOpen(undefined)}>닫기</button></div>
              <MarkCard key={activeMark.id} mark={activeMark} edition={edition} changed={refreshMarks} />
            </section>}
            {visible && validMarks.length > 0 && <details className="reader-chapter-notes editor-details"><summary>이 절의 개인 주석 {validMarks.length}개</summary>
              {validMarks.map(mark => <MarkCard key={mark.id} mark={mark} edition={edition} changed={refreshMarks} />)}</details>}
          </div>
          {compare && <article className={'reader-text reader-translation' + (settings.serif ? ' serif' : '')} lang={comparison.data?.edition.language}>
            <h2>{comparison.data?.edition.label ?? '비교 판본'}</h2>
            {comparison.error && <Notice error>{comparison.error}</Notice>}
            {comparison.data && <label>비교할 장·절<select value={selectedComparison} onChange={event => setParallelChapter(event.target.value)}>
              <option value="">장·절 선택</option>{comparison.data.edition.chapters.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
            {matching && !parallelChapter && <p className="muted">같은 장을 표시합니다.</p>}
            {!selectedComparison && comparison.data && <p className="muted">대응이 확인된 장이 없으면 비교할 장을 직접 고를 수 있습니다.</p>}
            {translated.error && <Notice error>{translated.error}</Notice>}
            {translated.loading && <Notice>비교 판본을 불러오는 중…</Notice>}
            {(sourceChapter?.paragraphs ?? translated.data?.paragraphs)?.map((text, index) => <p key={index}>{text}</p>)}
          </article>}
        </div>
        <div className="reader-page-turn">
          <button disabled={chapterIndex <= 0} onClick={() => navigate(edition.chapters[chapterIndex - 1].id)}><ArrowLeft size={17} />{reference ? '이전 번역 절' : '이전 장·절'}</button>
          <span>{reference ? '번역된 절 ' : ''}{chapterIndex + 1} / {edition.chapters.length}</span>
          <button disabled={chapterIndex >= edition.chapters.length - 1} onClick={() => navigate(edition.chapters[chapterIndex + 1].id)}>{reference ? '다음 번역 절' : '다음 장·절'}<ArrowRight size={17} /></button>
        </div>
        <EditionCredits edition={edition} />
        {book?.projectId && <div className="field-line reader-related">
          <a className="text-link" href={editUrl(book.projectId)}><BookOpen size={17} />탐구 노트와 참고문헌</a>
          <a className="text-link" href={newUrl('writing')}>에세이 작성</a>
          {book.goalId && <a className="text-link" href={editUrl(book.goalId)}>연간 탐구 목표</a>}
        </div>}
      </div>
    </div>
    {selection && !draft && !referencePassage && <div className="reader-selection field-line" aria-label="선택 구절 도구" onMouseDown={event => event.preventDefault()}>
      <button disabled={saving} onClick={() => void saveMark('highlight', selection)}>하이라이트</button>
      <button disabled={saving} onClick={() => void saveMark('underline', selection)}>밑줄</button>
      <button className="primary" onClick={() => setDraft({ selection, style: 'note' })}>주석 작성</button>
      <button onClick={() => quoteCitation(selection)}>인용 복사</button>
      {reference && <button onClick={() => setReferencePassage(selection)}>대응 원문 보기</button>}
      <button disabled={saving} onClick={() => void saveMark('highlight', selection, '메모', '', true)}>탐구 노트 연결</button>
      <button onClick={() => { setSelection(undefined); window.getSelection()?.removeAllRanges(); }}>닫기</button>
    </div>}
    {referencePassage && <div className="reader-selection reader-compose reader-original" role="dialog" aria-label="대응 원문">
      <div className="section-head"><h3>대응 원문 문단</h3><button onClick={() => setReferencePassage(undefined)}>닫기</button></div>
      <blockquote lang="ko">{referencePassage.quote}</blockquote>
      {original.loading && <Notice>원문을 불러오는 중…</Notice>}
      {original.error && <Notice error>{original.error} <button onClick={original.refresh}>다시 시도</button></Notice>}
      {original.data && <>
        <p className="muted">{[original.data.label, original.data.title, original.data.citation, '문단 ' + (original.data.paragraph + 1)].filter(Boolean).join(' · ')}</p>
        <p className="reader-original-text" lang={original.data.language}>{original.data.text}</p>
        {original.data.restoredSource ?
          <a className="text-link" href={original.data.source} rel="noreferrer" target="_blank">출처 원문 열기<ArrowRight size={15} /></a> :
          <a className="text-link" href={readingUrl(original.data.edition, original.data.chapter, original.data.paragraph)}>원전에서 열기<ArrowRight size={15} /></a>}
      </>}
    </div>}
    {draft && <div className="reader-selection reader-compose" role="dialog" aria-label="개인 주석 편집">
      <blockquote>{draft.selection.quote}</blockquote>
      <MarkForm busy={saving} onSave={(type, body) => saveMark(draft.style, draft.selection, type, body)} />
      {error && <Notice error>{error}</Notice>}
      <button onClick={() => setDraft(undefined)}>닫기</button>
    </div>}
  </main>;
}

function EditionCredits({ edition }: { edition: Edition }) {
  return <details className="editor-details reader-credits"><summary>판본과 출처</summary>
    <dl><dt>판본</dt><dd>{[edition.label, edition.year, edition.translator].filter(Boolean).join(' · ')}</dd>
      <dt>언어</dt><dd>{edition.language}</dd><dt>수록 범위</dt><dd>{edition.coverage}</dd>
      <dt>이용 조건</dt><dd>{edition.license}</dd><dt>확보일</dt><dd>{edition.acquired}</dd>
      {edition.source && <><dt>출처</dt><dd>{/^https?:\/\//i.test(edition.source)
        ? <a className="text-link" href={edition.source} target="_blank" rel="noreferrer">{edition.source}</a> : edition.source}</dd></>}
    </dl>
    {edition.originalName && <a className="text-link" href={editionPath(edition.id) + '/original'}>보관한 전자책 원본 다운로드</a>}
    {(edition.id === 'montaigne-fr' || edition.reference?.editionId === 'montaigne-fr') && <p><a className="text-link" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
      {' · 위키문헌 기여자의 보르도본 전사를 사용했습니다. 리더용으로 문단의 공백을 정리하고 그림을 생략했습니다.'}</p>}
  </details>;
}

function SearchPanel({ edition, jump }: { edition: string; jump: (chapter: string, paragraph: number) => void }) {
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [offset, setOffset] = useState(0);
  const index = useLoad<{ results: Result[]; next: number | null }>(query ? editionPath(edition) + '/search?' + new URLSearchParams({ q: query, offset: String(offset) }) : undefined);
  return <><h2>본문 검색</h2><form onSubmit={event => { event.preventDefault(); setQuery(text.trim()); setOffset(0); }}>
    <label>검색어<input type="search" required minLength={2} maxLength={140} value={text} onChange={event => setText(event.target.value)} /></label>
    <button className="primary">찾기</button></form>
    {index.loading && <Notice>본문을 찾는 중…</Notice>}
    {index.error && <Notice error>{index.error}</Notice>}
    {index.data?.results.length === 0 && <p className="muted">{index.data.next === null ? '이 범위에 일치하는 구절이 없습니다.' : '이 범위에 결과가 없습니다. 다음 범위를 확인할 수 있습니다.'}</p>}
    <ol className="reader-results">{index.data?.results.map(result => <li key={result.chapter + '/' + result.paragraph}>
      <button onClick={() => jump(result.chapter, result.paragraph)}><strong>{result.title}</strong><span>{result.excerpt}</span></button>
    </li>)}</ol>
    {index.data?.next != null && <button onClick={() => setOffset(index.data!.next!)}>다음 검색 범위</button>}</>;
}

function MarkForm({ busy, initial, onSave }: { busy: boolean; initial?: Mark; onSave: (type: MarkType, body: string) => Promise<void> }) {
  return <form className="reader-mark-form" onSubmit={event => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void onSave(data.get('type') as MarkType, String(data.get('body')));
  }}>
    <label>개인 주석<textarea name="body" rows={3} maxLength={16000} defaultValue={initial?.body} /></label>
    <div className="field-line"><label>유형<select name="type" defaultValue={initial?.type ?? '메모'}>
      {markTypes.map(type => <option value={type} key={type}>{type}</option>)}</select></label>
      <button type="submit" className="primary" disabled={busy}>주석 저장</button></div>
  </form>;
}

type ExportData = { book: { title: string; author?: string }; marks: (Mark & { editionLabel?: string; chapterTitle?: string; source?: string })[];
  records: { title: string; body: string; kind: string; author?: string; edition?: string; pages?: string; url?: string; topic?: string }[]; links: { mark_id: string; note_id: string }[] };
async function exportReader(book: string, format: string, filters: Record<string, string> = {}) {
  const data = await request<ExportData>(readerApi + '/export/' + book + '?' + new URLSearchParams(filters));
  const md = ['# ' + data.book.title, data.book.author ?? '', ...data.marks.map(mark =>
    ['## ' + titleOf(mark), [mark.editionLabel ?? mark.edition_id, mark.chapterTitle ?? ('절 ' + mark.chapter), '문단 ' + (mark.paragraph + 1), mark.source].filter(Boolean).join(' · '),
      mark.quote ? '> ' + mark.quote.replaceAll('\n', '\n> ') : '', mark.body].filter(Boolean).join('\n\n')),
  ...data.records.map(record => ['## ' + (record.kind === 'source' ? '참고문헌' : '탐구 노트') + ' · ' + record.title, [record.author, record.edition, record.pages, record.url, record.topic].filter(Boolean).join(' · '), record.body].join('\n\n'))].join('\n\n');
  download(new Blob([format === 'md' ? md : JSON.stringify(data, null, 2)], { type: format === 'md' ? 'text/markdown' : 'application/json' }),
    'cw_b_site-' + book + '.' + format);
}

function MarkCard({ mark, edition, changed, jump }: { mark: Mark; edition: Edition; changed: () => void; jump?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const current = mark.edition_id === edition.id;
  const resolved = !current || mark.version === readerAnchorVersion(edition, mark.chapter);
  async function mutate(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); setEditing(false); changed(); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  return <div className="reader-mark-card">
    <strong>{titleOf(mark)}</strong>
    <small>{current ? edition.chapters.find(item => item.id === mark.chapter)?.title : mark.edition_id}</small>
    {!resolved && <Notice error>본문 버전이 달라 위치 확인이 필요합니다.</Notice>}
    {mark.quote && <blockquote>{mark.quote}</blockquote>}
    {mark.body && !editing && <p>{mark.body}</p>}
    {editing && <MarkForm busy={busy} initial={mark} onSave={(type, body) =>
      mutate(() => request(readerApi + '/marks/' + mark.id, json('PUT', { type, body, expected: mark.updated_at })))} />}
    <div className="field-line">
      {resolved && jump && <button onClick={jump}>원문으로</button>}
      <button disabled={busy} onClick={() => setEditing(!editing)}>{editing ? '편집 닫기' : '주석 수정'}</button>
      <button disabled={busy} onClick={() => void exportReader(mark.book_id, 'md', { mark: mark.id }).catch(cause => setError(message(cause)))}>주석 내보내기</button>
      <button className="danger" disabled={busy} onClick={() => {
        if (confirm('이 개인 표시를 삭제할까요?')) void mutate(() => request(readerApi + '/marks/' + mark.id + '?' + new URLSearchParams({ expected: mark.updated_at }), { method: 'DELETE' }));
      }}>삭제</button>
    </div>{error && <Notice error>{error}</Notice>}
  </div>;
}

function NotesPanel({ edition, book, chapter, revision, jump, changed, linkMark }: { edition: Edition; book?: ShelfBook;
  chapter: string; revision: number; linkMark?: string; jump: (mark: Mark) => void; changed: () => void }) {
  const [filter, setFilter] = useState('');
  const [local, setLocal] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string[]>(linkMark ? [linkMark] : []);
  const [note, setNote] = useState('');
  const [topic, setTopic] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const results = useLoad<MarksPage>(marksPath({ book: edition.bookId, q: query, type: filter,
    ...(local ? { edition: edition.id, chapter } : {}), offset: String(offset), revision: String(revision) }));
  async function link() {
    setBusy(true); setError('');
    try {
      const record = await request<{ id: string }>(readerApi + '/links', json('POST', {
        marks: selected, note: note || undefined, project: book?.projectId, topic,
      }));
      location.href = editUrl(record.id);
    } catch (cause) { setError(message(cause)); setBusy(false); }
  }
  function exportAs(format: string, scope = false) {
    void exportReader(edition.bookId, format, scope ? { edition: edition.id, chapter } : {}).catch(cause => setError(message(cause)));
  }
  return <div className="reader-notes-panel">
    <h2>개인 주석</h2>
    <label>주석 검색<input type="search" maxLength={120} value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} /></label>
    <label>유형<select aria-label="주석 유형 필터" value={filter} onChange={event => { setFilter(event.target.value); setOffset(0); }}>
      <option value="">전체</option><option value="highlight">하이라이트</option><option value="underline">밑줄</option><option value="bookmark">책갈피</option>
      {markTypes.map(type => <option value={type} key={type}>{type}</option>)}</select></label>
    <label className="checkbox"><input type="checkbox" checked={local} onChange={event => { setLocal(event.target.checked); setOffset(0); }} />이 장·절만</label>
    <details className="editor-details"><summary>탐구 기록 내보내기</summary><div className="field-line">
      <button onClick={() => exportAs('md', true)}>이 장·절 Markdown</button>
      <button onClick={() => exportAs('md')}>작품 Markdown</button><button onClick={() => exportAs('json')}>작품 JSON</button>
    </div></details>
    {selected.length > 0 && <section className="reader-link-selection">
      <h3>선택한 주석 {selected.length}개 연결</h3>
      <RecordPicker label="기존 탐구 노트" kind="study_note" value={note} onChange={setNote} />
      {!note && <label>새 탐구 주제<input value={topic} maxLength={300} onChange={event => setTopic(event.target.value)} /></label>}
      <button className="primary" disabled={busy} onClick={() => void link()}>{note ? '기존 노트에 연결' : '새 탐구 노트 만들기'}</button>
    </section>}
    {(error || results.error) && <Notice error>{error || results.error}</Notice>}
    {results.loading && <Notice>주석을 불러오는 중…</Notice>}
    {results.data?.items.length === 0 && <Empty>표시할 주석이 없습니다.</Empty>}
    {results.data?.items.map(mark => <div className="reader-selectable-mark" key={mark.id}>
      <label className="checkbox"><input type="checkbox" checked={selected.includes(mark.id)} aria-label={(mark.quote || '책갈피') + ' 선택'}
        disabled={!selected.includes(mark.id) && selected.length >= 40} onChange={event => setSelected(list =>
          event.target.checked ? [...list, mark.id] : list.filter(id => id !== mark.id))} />연결할 주석 선택</label>
      <MarkCard mark={mark} edition={edition} changed={() => { setSelected(list => list.filter(id => id !== mark.id)); changed(); }} jump={() => jump(mark)} />
    </div>)}
    <div className="field-line">{offset > 0 && <button onClick={() => setOffset(Math.max(offset - 40, 0))}>이전 주석</button>}
      {results.data?.next != null && <button onClick={() => setOffset(results.data!.next!)}>다음 주석</button>}</div>
  </div>;
}
