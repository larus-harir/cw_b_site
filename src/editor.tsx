import { ArrowDown, ArrowLeft, ArrowUp, Download, Eye, Focus, History, ImagePlus, Link2, Pin, Save, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { catalog, kindList, seoulDate, studyTemplate, type Kind } from '../shared/catalog';
import { books } from '../shared/scripture';
import type { Bootstrap, PhotoFile, RecordInput, SiteRecord, Visibility } from '../shared/types';
import { assetUrl, dateLabel, download, fetchChecked, json, listPath, message, owner, recordInput, RequestError, request, useLoad, type RecordPage } from './client';
import { Empty, Notice, RecordList, RecordPicker } from './components';
import { imageBlob, metadata, uploadFile } from './images';
import { Prose } from './markdown';
import { editUrl, newUrl, route } from './navigation';

const draftPrefix = 'cw_b_site:draft:';
type Draft = { value: RecordInput; version: number | null };
const requiredRelations = ['review:work_id','study_note:project_id','goal_log:goal_id','entry:tracker_id','space_entry:space_id'];
function initialRecord(kind: Kind, params: URLSearchParams): RecordInput {
  const details = Object.fromEntries(catalog[kind].fields.map(field => [field.key, params.get(field.key) ?? field.options?.[0] ?? null]));
  return { id: crypto.randomUUID(), kind, title: '', body: '', happened_on: kind === 'memo' ? null : seoulDate(),
    year: Number(params.get('year')) || null, category_id: null, pinned: false, favorite: false, details, tags: [], links: [], files: [], album: [] };
}

export function EditorPage({ id, boot }: { id?: string; boot: Bootstrap }) {
  const requested = useLoad<SiteRecord>(id ? owner + '/records/' + id : undefined);
  const params = new URLSearchParams(window.location.search);
  const choice = params.get('kind') as Kind;
  const kind = kindList.includes(choice) ? choice : 'memo';
  if (id && requested.loading) return <Notice>기록을 불러오는 중…</Notice>;
  if (id && requested.error) return <Notice error>{requested.error}</Notice>;
  if (id && !requested.data) return null;
  return <Editor boot={boot} server={requested.data} create={() => initialRecord(kind, params)} key={id ?? window.location.search} />;
}

function comparable(input: RecordInput) {
  const details = Object.fromEntries(catalog[input.kind].fields.map(field => {
    const value = input.details[field.key];
    return [field.key, typeof value === 'string' ? value.trim() || null : value ?? null];
  }));
  return JSON.stringify({ ...recordInput(input), title: input.title.trim(), details,
    tags: [...new Set(input.tags.map(tag => tag.trim().normalize()))].sort(), links: [...input.links].sort() });
}

function readDraft(key: string): Draft | undefined {
  try { const saved = localStorage.getItem(key); return saved ? JSON.parse(saved) : undefined; }
  catch { return undefined; }
}
function clearDraft(key: string) { try { localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ } }

function Editor({ boot, server, create }: { boot: Bootstrap; server?: SiteRecord; create: () => RecordInput }) {
  const draftKey = useRef(draftPrefix + (server?.id ?? window.location.search));
  const [local] = useState(() => readDraft(draftKey.current));
  const [record, setRecord] = useState<RecordInput>(() => local?.value ?? (server ? recordInput(server) : create()));
  const [saved, setSaved] = useState(server);
  const [assets, setAssets] = useState<PhotoFile[]>(server?.assets ?? []);
  const [status, setStatus] = useState(local ? '이 기기에서 찾은 초안' : server ? '저장 완료' : '새 기록');
  const [error, setError] = useState('');
  const [loginRequired, setLoginRequired] = useState(false);
  const [conflict, setConflict] = useState(Boolean(local && server && local.version !== server.version));
  const [preview, setPreview] = useState(false);
  const [focus, setFocus] = useState(false);
  const [tagText, setTagText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showPublic, setShowPublic] = useState(false);
  const [versionView, setVersionView] = useState<SiteRecord>();
  const [visibility, setVisibility] = useState<Visibility>(server?.publication?.visibility ?? 'public');
  const [publicFile, setPublicFile] = useState(server?.files[0] ?? '');
  const [publicBusy, setPublicBusy] = useState(false);
  const [move, setMove] = useState<Kind | ''>('');
  const current = useRef(record);
  const savedVersion = useRef(local?.version ?? server?.version ?? null);
  const changed = useRef(Boolean(local));
  const inFlight = useRef<Promise<SiteRecord | undefined> | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retryCount = useRef(0);
  const mounted = useRef(true);
  const history = useLoad<{ version: number; created_at: string }[]>(showHistory && saved ? owner + '/records/' + record.id + '/history' : undefined);
  const childRecords = useLoad<RecordPage>(saved && ['study_project','source','work','goal','tracker','space','project'].includes(saved.kind)
    ? listPath({ parent: saved.id, limit: 20 }) : undefined);
  const definition = catalog[record.kind];

  function persistDraft() {
    try { localStorage.setItem(draftKey.current, JSON.stringify({ value: current.current, version: savedVersion.current })); }
    catch { setError('이 브라우저에서 임시 초안을 저장할 수 없습니다. 화면을 닫기 전에 저장해 주세요.'); }
  }

  function update(patch: Partial<RecordInput>) {
    const next = { ...current.current, ...patch };
    current.current = next;
    changed.current = true;
    setRecord(next);
    setStatus('저장 대기');
    retryCount.current = 0;
    persistDraft();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 850);
  }

  function save(): Promise<SiteRecord | undefined> {
    clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (conflict || saved?.deleted_at || !changed.current) return Promise.resolve(saved);
    const snapshot = current.current;
    if ((['goal','reflection'].includes(snapshot.kind) && snapshot.year === null) ||
      catalog[snapshot.kind].fields.some(field => requiredRelations.includes(snapshot.kind + ':' + field.key) && !snapshot.details[field.key]) ||
      (snapshot.kind === 'scripture' && (!snapshot.details.book || !snapshot.details.chapter)) ||
      (snapshot.kind === 'entry' && snapshot.details.value == null)) {
      setStatus('필수 항목 입력 대기');
      return Promise.resolve(undefined);
    }
    setStatus('저장 중…');
    setError('');
    setLoginRequired(false);
    const endpoint = owner + '/records/' + snapshot.id;
    inFlight.current = request<SiteRecord>(endpoint, json('PUT', { expected: savedVersion.current, record: snapshot }))
      .catch(async cause => {
        // A network interruption can hide a successful write. Only adopt an exact match.
        if (cause instanceof RequestError && cause.status === 409) {
          const latest = await request<SiteRecord>(endpoint).catch(() => undefined);
          if (latest && !latest.deleted_at && comparable(latest) === comparable(snapshot)) return latest;
        }
        throw cause;
      })
      .then(result => {
        savedVersion.current = result.version;
        retryCount.current = 0;
        setSaved(result);
        setAssets(files => [...new Map([...result.assets, ...files].map(file => [file.id, file])).values()]);
        const previousDraftKey = draftKey.current;
        draftKey.current = draftPrefix + snapshot.id;
        clearDraft(previousDraftKey);
        if (location.pathname === '/app/new') window.history.replaceState(null, '', editUrl(result.id));
        if (snapshot === current.current) {
          changed.current = false;
          setStatus('저장 완료');
          clearDraft(draftKey.current);
        } else {
          persistDraft();
          setStatus('저장 대기');
          if (mounted.current) timer.current = setTimeout(() => void save(), 400);
        }
        if (showHistory) history.refresh();
        return result;
      }).catch(cause => {
        const statusCode = cause instanceof RequestError ? cause.status : 0;
        if (statusCode === 409) setConflict(true);
        if (statusCode === 401 || statusCode === 403) setLoginRequired(true);
        setStatus('저장 실패');
        setError(message(cause));
        if ((statusCode === 0 || statusCode >= 500) && ++retryCount.current <= 3 && mounted.current) {
          timer.current = setTimeout(() => void save(), 1200 * retryCount.current);
        }
        return undefined;
      }).finally(() => { inFlight.current = undefined; });
    return inFlight.current;
  }

  useEffect(() => {
    mounted.current = true;
    const onUnload = (event: BeforeUnloadEvent) => {
      if (changed.current) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { mounted.current = false; clearTimeout(timer.current); window.removeEventListener('beforeunload', onUnload); };
  }, []);
  useEffect(() => {
    const onOnline = () => { if (changed.current && !conflict) void save(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  });

  function forcedSave() {
    if (!changed.current && !savedVersion.current) { changed.current = true; persistDraft(); }
    void save();
  }
  async function reloadLatest() {
    try {
      const latest = await request<SiteRecord>(owner + '/records/' + record.id);
      if (!confirm('현재 초안을 내려받고 최신 서버 기록을 불러올까요?')) return;
      download(new Blob([JSON.stringify(current.current, null, 2)], { type: 'application/json' }), 'local-draft.json');
      clearDraft(draftKey.current);
      current.current = recordInput(latest);
      savedVersion.current = latest.version;
      changed.current = false;
      setSaved(latest); setAssets(latest.assets); setRecord(current.current); setConflict(false); setError(''); setStatus('저장 완료');
    } catch (cause) { setError(message(cause)); }
  }
  async function handleFiles(files: FileList) {
    setUploading(true); setError('');
    try {
      for (const file of Array.from(files)) {
        if (current.current.files.length >= 20) throw new Error('한 기록에 첨부파일을 최대 20개까지 추가할 수 있습니다.');
        const asset = await uploadFile(file);
        setAssets(existing => [...existing.filter(item => item.id !== asset.id), asset]);
        setPublicFile(value => value || asset.id);
        const latest = current.current;
        if (!latest.files.includes(asset.id)) {
          const photo = latest.kind === 'photo' && !latest.files.length && file.type.startsWith('image/') ? await metadata(file) : null;
          const live = current.current;
          const exif = photo ? Object.fromEntries(Object.entries(photo.details).filter(([key, value]) => value && !live.details[key])) : {};
          update({ files: [...live.files, asset.id], ...(photo ? { details: { ...live.details, ...exif }, happened_on: photo.happened_on ?? live.happened_on } : {}) });
        }
      }
    } catch (cause) { setError(message(cause)); }
    finally { setUploading(false); }
  }
  async function deletion(action: 'trash' | 'restore' | 'purge') {
    if (!saved || (action !== 'restore' && !confirm(action === 'purge' ? '기록과 수정 이력을 영구 삭제할까요?' : '이 기록을 휴지통으로 이동할까요?'))) return;
    try {
      const item = changed.current ? await save() : saved;
      if (!item || changed.current || conflict) return;
      await request(owner + '/records/' + record.id + '/deletion', json('POST', { action, version: item.version }));
      clearDraft(draftKey.current);
      location.href = action === 'trash' || action === 'purge' ? route('trash') : editUrl(record.id);
    } catch (cause) { setError(message(cause)); }
  }
  async function restoreVersion() {
    if (!versionView || !confirm('선택한 버전을 새 수정본으로 되돌릴까요?')) return;
    try {
      const item = changed.current ? await save() : saved;
      if (!item || changed.current || conflict) return;
      const restored = await request<SiteRecord>(owner + '/records/' + record.id + '/history/' + versionView.version + '/restore',
        json('POST', { expected: item.version }));
      setSaved(restored); setAssets(restored.assets); setRecord(recordInput(restored));
      current.current = recordInput(restored); savedVersion.current = restored.version; setVersionView(undefined); history.refresh();
    } catch (cause) { setError(message(cause)); }
  }

  async function publish() {
    setPublicBusy(true); setError('');
    try {
      const item = changed.current ? await save() : saved;
      if (!item || changed.current || conflict) throw new Error('먼저 최신 기록을 저장해 주세요.');
      const form = new FormData();
      form.append('visibility', visibility);
      form.append('version', String(item.version));
      if (record.kind === 'photo') {
        if (!item.files.includes(publicFile)) throw new Error('공개할 사진을 선택해 주세요.');
        const original = await (await fetchChecked(assetUrl(publicFile))).blob();
        let png = await imageBlob(original, 1200, 'image/png');
        if (png.size > 2 * 1024 * 1024) png = await imageBlob(original, 750, 'image/png');
        form.append('image', png, 'published.png');
      }
      setSaved(await request<SiteRecord>(owner + '/records/' + record.id + '/publication', { method: 'POST', body: form }));
      setStatus('공개본 저장 완료');
    } catch (cause) { setError(message(cause)); }
    finally { setPublicBusy(false); }
  }
  async function revoke() {
    if (!confirm('공개본과 공유 주소를 비활성화할까요?')) return;
    try {
      await request(owner + '/records/' + record.id + '/publication', { method: 'DELETE' });
      setSaved(value => value ? { ...value, publication: null } : value);
    } catch (cause) { setError(message(cause)); }
  }
  function moveAlbum(index: number, direction: number) {
    const album = [...record.album];
    const other = index + direction;
    if (other < 0 || other >= album.length) return;
    [album[index], album[other]] = [album[other], album[index]];
    update({ album });
  }
  function removePhoto(id: string) {
    update({ album: record.album.filter(item => item !== id),
      details: { ...record.details, ...(record.details.cover_id === id ? { cover_id: null } : {}) } });
  }
  function addTag() {
    const tag = tagText.trim();
    if (tag && !record.tags.includes(tag) && record.tags.length < 20) update({ tags: [...record.tags, tag] });
    setTagText('');
  }
  const childrenKinds: Partial<Record<Kind, [Kind, string][]>> = {
    work: [['review','work_id']], study_project: [['study_note','project_id'],['source','project_id']],
    goal: [['goal_log','goal_id']], tracker: [['entry','tracker_id']], space: [['space_entry','space_id']],
  };

  if (saved?.deleted_at) return <main className="editor">
    <a className="back" href={route('trash')}><ArrowLeft size={16} />휴지통</a>
    <h1>{record.title || '제목 없음'}</h1><Prose text={record.body} />
    <div className="field-line"><button onClick={() => void deletion('restore')}>기록 복원</button><button className="danger" onClick={() => void deletion('purge')}>영구 삭제</button></div>
    {error && <Notice error>{error}</Notice>}
  </main>;

  return <main className={'editor' + (focus ? ' focus-editor' : '')}>
    <div className="editor-top"><a className="back" href={route(definition.space)}><ArrowLeft size={16} />{definition.label}</a>
      <div className="field-line"><span className="save-status" role="status">{status}</span><button type="button" className="primary" disabled={conflict} onClick={forcedSave}><Save size={16} />저장</button></div></div>
    {error && <Notice error>{error}{loginRequired && <> <a className="text-link" href={location.pathname + location.search}>이 초안을 유지하고 다시 로그인</a></>}</Notice>}
    {conflict && <div className="notice error">서버와 이 기기의 초안이 다릅니다. 초안을 보관한 뒤 다시 편집해 주세요. <button onClick={() => void reloadLatest()}>최신 기록 열기</button></div>}
    <input className="editor-title" aria-label="제목" placeholder={record.kind === 'memo' ? '제목 (선택)' : definition.label + ' 제목'} maxLength={300}
      value={record.title} onChange={event => update({ title: event.target.value })} />
    <div className="editor-toolbar">
      <button className="secondary" onClick={() => setPreview(!preview)}><Eye size={16} />{preview ? '편집' : '미리보기'}</button>
      <button className="secondary" onClick={() => setFocus(!focus)}><Focus size={16} />{focus ? '집중 모드 닫기' : '집중 모드'}</button>
      <button aria-pressed={record.pinned} className="icon-button" aria-label="고정" title="고정" onClick={() => update({ pinned: !record.pinned })}><Pin size={17} /></button>
      <button aria-pressed={record.favorite} className="icon-button" aria-label="즐겨찾기" title="즐겨찾기" onClick={() => update({ favorite: !record.favorite })}><Star size={17} /></button>
      {record.kind === 'study_note' && <button className="secondary" onClick={() => update({ body: record.body + (record.body ? '\n\n' : '') + studyTemplate })}>탐구 템플릿</button>}
    </div>
    {preview ? <div className="editor-body">{record.body ? <Prose text={record.body} /> : <Empty>작성한 내용이 없습니다.</Empty>}</div>
      : <textarea className="editor-body" aria-label="본문" placeholder="여기에 기록하세요. Markdown을 사용할 수 있습니다." maxLength={250000}
        value={record.body} onChange={event => update({ body: event.target.value })} />}
    <div className="editor-caption"><span>{record.body.length.toLocaleString('ko-KR')}자</span>
      {saved && <span>작성 {dateLabel(saved.created_at)} · 수정 {dateLabel(saved.updated_at)}</span>}
      <button className="plain" onClick={() => download(new Blob([record.title ? '# ' + record.title + '\n\n' + record.body : record.body], { type: 'text/markdown' }), (record.title || '기록').replace(/[\/\\]/g, '-') + '.md')}><Download size={15} />Markdown</button>
    </div>
    {!focus && <>
      <section className="editor-panel"><h2>기록 정보</h2>
        <div className="form-grid">
          <label>{record.kind === 'photo' ? '촬영일' : record.kind === 'review' ? '감상일' : record.kind === 'writing' ? '작성일 (기록용)' : '날짜'}<input type="date"  value={record.happened_on ?? ''} onChange={event => update({ happened_on: event.target.value || null })} /></label>
          <label>연도<select value={record.year ?? ''} onChange={event => update({ year: Number(event.target.value) || null })}>
            <option value="">연결 안 함</option>{boot.years.map(year => <option key={year}>{year}</option>)}</select></label>
          <label>분류<select value={record.category_id ?? ''} onChange={event => update({ category_id: event.target.value || null })}>
            <option value="">분류 없음</option>{boot.categories.filter(item => item.space === definition.space).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {definition.fields.map(field => {
            const value = record.details[field.key] ?? '';
            const set = (next: string | number | null) => update({ details: { ...current.current.details, [field.key]: next } });
            if (field.relation) return <RecordPicker key={field.key} kind={field.relation} value={String(value)} label={field.label} required={requiredRelations.includes(record.kind + ':' + field.key)} onChange={next => set(next || null)} />;
            const options = field.key === 'book' && record.kind === 'scripture' ? Object.keys(books) : field.options;
            return <label key={field.key}>{field.label}{options
              ? <select value={value} onChange={event => set(event.target.value || null)}><option value="">선택</option>{options.map(option => <option key={option}>{option}</option>)}</select>
              : field.type === 'long' ? <textarea value={value} rows={3} onChange={event => set(event.target.value)} />
                : <input value={value} type={['number','date','url'].includes(field.type ?? '') ? field.type : 'text'}
                  step={field.type === 'number' ? 'any' : undefined} min={field.min} max={field.max}
                  onChange={event => set(event.target.value ? (field.type === 'number' ? event.target.valueAsNumber : event.target.value) : null)} />}</label>;
          })}
        </div>
        <div className="tags"><label htmlFor="record-tag">태그</label><div className="field-line"><input id="record-tag" list="known-tags" value={tagText} maxLength={50}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addTag(); } }} onChange={event => setTagText(event.target.value)} />
          <datalist id="known-tags">{boot.tags.map(tag => <option key={tag} value={tag} />)}</datalist><button onClick={addTag}>추가</button></div>
          <div className="chips">{record.tags.map(tag => <button key={tag} onClick={() => update({ tags: record.tags.filter(item => item !== tag) })}>#{tag} <X size={13} /></button>)}</div>
        </div>
      </section>
      {record.kind === 'study_project' && Number(record.details.total) > 0 && <section className="editor-panel">
        <h2>학습 진척도</h2><p className="muted">{Number(record.details.pages ?? 0)} / {Number(record.details.total)}</p>
        <progress value={Number(record.details.pages ?? 0)} max={Number(record.details.total)} aria-label="학습 진척도" />
      </section>}
      <section className="editor-panel"><h2>첨부파일</h2><p className="muted">원본을 보관합니다. JPEG, PNG, WebP, PDF · 파일당 8 MiB.</p>
        <label className="button secondary file-input"><ImagePlus size={17} />{uploading ? '첨부 중…' : '파일 첨부'}<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={uploading} onChange={event => { const files = event.target.files; if (files?.length) void handleFiles(files); }} /></label>
        <div className="attachments">{record.files.map(id => {
          const asset = assets.find(item => item.id === id);
          return <div key={id} className="attachment">{asset?.mime.startsWith('image/') && <img src={assetUrl(id, true)} alt={asset.name} loading="lazy" />}
            <a href={assetUrl(id)} target="_blank" rel="noreferrer">{asset?.name ?? '첨부파일'}</a>
            {asset?.mime.startsWith('image/') && <button className="plain" onClick={() => update({ body: current.current.body + '\n\n![' + asset.name.replace(/[\[\]]/g, '') + '](' + assetUrl(id) + ')\n' })}>본문에 삽입</button>}
            <button className="icon-button" aria-label="첨부 해제" onClick={() => update({ files: record.files.filter(file => file !== id) })}><X size={15} /></button></div>;
        })}</div>
      </section>
      <section className="editor-panel"><h2><Link2 size={18} /> 관련 기록</h2>
        <RecordPicker label="기록 연결" value="" excluded={[record.id, ...record.links]} onChange={id => id && update({ links: [...record.links, id] })} />
        {record.links.map(id => <Linked key={id} id={id} remove={() => update({ links: record.links.filter(item => item !== id) })} />)}
        {saved && <div className="field-line">{childrenKinds[record.kind]?.map(([kind, field]) => <a className="button secondary" key={kind} href={newUrl(kind, { [field]: record.id, year: record.year ?? undefined })}>{catalog[kind].label} 추가</a>)}</div>}
        {!!childRecords.data?.items.length && <RecordList items={childRecords.data.items} />}
      </section>
      {record.kind === 'album' && <section className="editor-panel"><h2>앨범 구성</h2>
        <RecordPicker label="사진 추가" value="" kind="photo" excluded={record.album} onChange={id => id && update({ album: [...record.album, id] })} />
        {record.album.map((id, index) => <Linked key={id} id={id} remove={() => removePhoto(id)}
          reorder={{ up: () => moveAlbum(index, -1), down: () => moveAlbum(index, 1), first: index === 0, last: index === record.album.length - 1 }} />)}
      </section>}
      {record.kind === 'memo' && <section className="editor-panel"><h2>기록 전환</h2>
        <div className="field-line"><select aria-label="전환할 기록 유형" value={move} onChange={event => setMove(event.target.value as Kind | '')}><option value="">유형 선택</option><option value="writing">글</option><option value="study_note">탐구 노트</option></select>
          <button disabled={!move} onClick={() => { if (move) update({ kind: move, category_id: null, details: move === 'writing' ? { stage: '초안' } : {} }); }}>전환</button></div>
      </section>}
      {saved && <section className="editor-panel"><h2>기록 관리</h2><div className="field-line">
        <button onClick={() => setShowHistory(!showHistory)}><History size={16} />수정 이력</button>
        {definition.publish && <button onClick={() => setShowPublic(!showPublic)}><Eye size={16} />공개본 관리</button>}
        {record.kind === 'goal' && record.year && boot.years.includes(record.year + 1) && <button onClick={async () => {
          if (!confirm('다음 연도에 같은 목표를 새로 만들까요?')) return;
          try {
            const input = { ...record, id: crypto.randomUUID(), year: record.year! + 1, links: [record.id], details: { ...record.details, status: '예정', current: null, progress: null, completed_on: null, reason: null } };
            const item = await request<SiteRecord>(owner + '/records/' + input.id, json('PUT', { expected: null, record: input }));
            location.href = editUrl(item.id);
          } catch (cause) { setError(message(cause)); }
        }}>다음 연도로 이월</button>}
        <button className="danger" onClick={() => void deletion('trash')}><Trash2 size={16} />휴지통으로</button>
      </div>
        {showHistory && <div className="subpanel">
          {history.error && <Notice error>{history.error}</Notice>}
          {!history.loading && !history.data?.length && <p className="muted">저장된 이전 버전이 없습니다.</p>}
          <div className="field-line">{history.data?.map(item => <button key={item.version} onClick={() => {
            void request<SiteRecord>(owner + '/records/' + record.id + '/history/' + item.version).then(setVersionView).catch(cause => setError(message(cause)));
          }}>버전 {item.version} · {dateLabel(item.created_at)}</button>)}</div>
          {versionView && <div className="version-view"><h3>{versionView.title || '제목 없음'}</h3><Prose text={versionView.body} />
            <button onClick={() => void restoreVersion()}>이 버전 복원</button></div>}
        </div>}
        {showPublic && <div className="subpanel">
          <p className="muted">게시할 때 제목과 본문을 복제합니다. 연결 기록과 첨부파일은 함께 공개되지 않습니다. 비목록 공개는 주소를 아는 누구나 볼 수 있습니다.</p>
          {!boot.settings.publicEnabled && <Notice>설정에서 공개 기능을 먼저 켜 주세요.</Notice>}
          <div className="public-preview"><h3>{record.title || '제목 없음'}</h3><Prose publicMode text={record.body} />
            {record.kind === 'photo' && publicFile && <img src={assetUrl(publicFile, true)} alt="선택한 공개 사진 미리보기" loading="lazy" />}</div>
          <div className="form-grid"><label>공개 범위<select value={visibility} onChange={event => setVisibility(event.target.value as Visibility)}><option value="public">공개</option><option value="unlisted">비목록 공개</option></select></label>
            {record.kind === 'photo' && <label>공개 사진<select value={publicFile} onChange={event => setPublicFile(event.target.value)}><option value="">선택</option>
              {assets.filter(file => file.mime.startsWith('image/') && record.files.includes(file.id)).map(file => <option key={file.id} value={file.id}>{file.name}</option>)}</select></label>}</div>
          <div className="field-line"><button className="primary" disabled={!boot.settings.publicEnabled || publicBusy} onClick={() => void publish()}>{saved.publication ? '공개본 갱신' : '게시하기'}</button>
            {saved.publication && <><a className="button" href={'/public/' + saved.publication.slug}>공유 페이지</a>
              <button onClick={() => { void navigator.clipboard.writeText(location.origin + '/public/' + saved.publication!.slug).then(() => setStatus('공유 주소 복사 완료')).catch(cause => setError(message(cause))); }}>주소 복사</button>
              <button className="danger" onClick={() => void revoke()}>공개 취소</button></>}</div>
          {saved.publication && <p className="muted">공개 취소 후에도 외부에 복제된 내용은 회수할 수 없습니다.</p>}
        </div>}
      </section>}
    </>}
  </main>;
}
function Linked({ id, remove, reorder }: { id: string; remove: () => void; reorder?: { up: () => void; down: () => void; first: boolean; last: boolean } }) {
  const item = useLoad<SiteRecord>(owner + '/records/' + id);
  const photo = reorder && item.data?.assets.find(asset => asset.mime.startsWith('image/'));
  return <div className="linked">
    {photo && <img src={assetUrl(photo.id, true)} alt="" loading="lazy" />}
    {item.data && !item.data.deleted_at ? <a href={editUrl(id)}>{item.data.title || '제목 없음'}</a> : <span>{item.loading ? '불러오는 중…' : '삭제되었거나 찾을 수 없는 기록'}</span>}
    {reorder && <><button className="icon-button" aria-label="위로 이동" disabled={reorder.first} onClick={reorder.up}><ArrowUp size={15} /></button>
      <button className="icon-button" aria-label="아래로 이동" disabled={reorder.last} onClick={reorder.down}><ArrowDown size={15} /></button></>}
    <button className="icon-button" aria-label="연결 해제" onClick={remove}><X size={15} /></button>
  </div>;
}
