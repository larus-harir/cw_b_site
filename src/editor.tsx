import { ArrowDown, ArrowLeft, ArrowUp, Download, Eye, Focus, History, ImagePlus, Pin, Save, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { catalog, kindList, seoulDate, studyTemplate, type Kind } from '../shared/catalog';
import { books } from '../shared/scripture';
import type { Bootstrap, PhotoFile, RecordInput, SiteRecord, Visibility } from '../shared/types';
import { assetUrl, dateLabel, download, fetchChecked, json, listPath, message, owner, recordInput, RequestError, request, useLoad, type RecordPage } from './client';
import { Empty, Notice, RecordList, RecordPicker } from './components';
import { clearDraft, draftKey, ownsDraft, readDraft, type Draft, type WorkDraft } from './drafts';
import { imageBlob, metadata, uploadFile } from './images';
import { Prose } from './markdown';
import { editUrl, newUrl, route } from './navigation';

type Scope = 'private' | Visibility;
const requiredRelations = ['review:work_id','goal_log:goal_id','entry:tracker_id','space_entry:space_id'];
function initialRecord(kind: Kind, params: URLSearchParams, boot: Bootstrap): RecordInput {
  const details = Object.fromEntries(catalog[kind].fields.map(field => [field.key, params.get(field.key) ?? field.options?.[0] ?? null]));
  const today = seoulDate();
  const year = Number(today.slice(0, 4));
  return { id: crypto.randomUUID(), kind, title: '', body: '', happened_on: today,
    year: Number(params.get('year')) || (boot.years.includes(year) || kind === 'goal' || kind === 'reflection' ? year : null), category_id: null, pinned: false, favorite: false, details, tags: [], links: [], files: [], album: [] };
}

export function EditorPage({ id, boot }: { id?: string; boot: Bootstrap }) {
  const requested = useLoad<SiteRecord>(id ? owner + '/records/' + id : undefined);
  const params = new URLSearchParams(window.location.search);
  const choice = params.get('kind') as Kind;
  const kind = kindList.includes(choice) ? choice : 'memo';
  if (id && requested.loading) return <Notice>기록을 불러오는 중…</Notice>;
  if (id && requested.error) return <Notice error>{requested.error}</Notice>;
  if (id && !requested.data) return null;
  return <Editor boot={boot} server={requested.data} create={() => initialRecord(kind, params, boot)} key={id ?? window.location.search} />;
}

function comparable(input: RecordInput) {
  const details = Object.fromEntries(catalog[input.kind].fields.map(field => {
    const value = input.details[field.key];
    return [field.key, typeof value === 'string' ? value.trim() || null : value ?? null];
  }));
  return JSON.stringify({ ...recordInput(input), title: input.title.trim(), details,
    tags: [...new Set(input.tags.map(tag => tag.trim().normalize()))].sort(), links: [...input.links].sort() });
}

function Editor({ boot, server, create }: { boot: Bootstrap; server?: SiteRecord; create: () => RecordInput }) {
  const params = new URLSearchParams(location.search);
  const [stored] = useState(() => readDraft(draftKey(server?.id, params.get('draft'))));
  const local = stored?.value;
  const draftStorage = useRef({ key: stored?.key, raw: stored?.raw, protected: Boolean(stored) });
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
  const [workDraft, setWorkDraft] = useState<WorkDraft | undefined>(() => local?.work ??
    (!server && record.kind === 'review' && !record.details.work_id ? { id: crypto.randomUUID(), creator: '' } : undefined));
  const workCurrent = useRef(workDraft);
  const [versionView, setVersionView] = useState<SiteRecord>();
  const [scope, setScope] = useState<Scope>(server?.publication?.visibility ?? 'private');
  const [publicFiles, setPublicFiles] = useState<string[]>(server?.publication?.images ?? []);
  const [keepLegacy, setKeepLegacy] = useState(Boolean(server?.publication?.legacyImage));
  const [approveGoal, setApproveGoal] = useState(false);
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
  const childRecords = useLoad<RecordPage>(saved && !saved.deleted_at ? listPath({ parent: saved.id, limit: 8 }) : undefined);
  const definition = catalog[record.kind];
  const workRecord = useLoad<SiteRecord>(record.kind === 'review' && record.details.work_id ? owner + '/records/' + record.details.work_id : undefined);
  const publishSources = useLoad<{ images: PhotoFile[] }>(saved && record.kind === 'album' && scope !== 'private'
    ? owner + '/records/' + record.id + '/publication/sources?v=' + saved.version : undefined);
  const imageChoices = [...new Map([...assets.filter(asset => record.files.includes(asset.id)),
    ...(workRecord.data?.deleted_at ? [] : workRecord.data?.assets ?? []), ...(publishSources.data?.images ?? [])]
    .filter(asset => asset.mime.startsWith('image/')).map(asset => [asset.id, asset])).values()];
  const previewImages = [...publicFiles];
  const selectedWorkType = boot.categories.find(category => category.id === (workRecord.data?.category_id ?? record.category_id))?.name ?? '';
  const creatorLabel = /음악|앨범/.test(selectedWorkType) ? '아티스트' : /영화|드라마/.test(selectedWorkType) ? '감독'
    : /책|문학/.test(selectedWorkType) ? '저자' : /공연/.test(selectedWorkType) ? '공연자' : /전시/.test(selectedWorkType) ? '작가' : '창작자';

  function persistDraft() {
    const currentStorage = draftStorage.current;
    try {
      const token = new URLSearchParams(location.search).get('draft');
      const savedId = savedVersion.current !== null ? current.current.id : undefined;
      const routeKey = token ? draftKey(savedId, token) : undefined;
      const appOwnsKey = routeKey && currentStorage.key === routeKey && ownsDraft(routeKey, currentStorage.raw);
      const nextToken = appOwnsKey ? token : crypto.randomUUID();
      const nextKey = draftKey(savedId, nextToken);
      const draft: Draft = { value: current.current, version: savedVersion.current, work: workCurrent.current, updatedAt: new Date().toISOString() };
      const raw = JSON.stringify(draft);
      localStorage.setItem(nextKey, raw);
      if (currentStorage.key && currentStorage.key !== nextKey) clearDraft(currentStorage.key, currentStorage.raw);
      draftStorage.current = { key: nextKey, raw, protected: true };
      if (!appOwnsKey) {
        const path = savedId ? editUrl(savedId) + '?draft=' + nextToken : newUrl(current.current.kind, { draft: nextToken! });
        window.history.replaceState(window.history.state, '', path);
      }
      return true;
    } catch {
      draftStorage.current.protected = false;
      setError('이 브라우저에서 임시 초안을 저장할 수 없습니다. 화면을 닫기 전에 저장해 주세요.');
      return false;
    }
  }

  function releaseDraft() {
    const { key, raw } = draftStorage.current;
    if (key) clearDraft(key, raw);
    draftStorage.current = { key: undefined, raw: undefined, protected: false };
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

  function save(explicit = false): Promise<SiteRecord | undefined> {
    clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (conflict || saved?.deleted_at || !changed.current) return Promise.resolve(saved);
    const draft = current.current;
    const companion = workCurrent.current;
    if (companion && !explicit) { setStatus(draftStorage.current.protected ? '이 기기에 초안 보관' : '초안 저장 실패'); return Promise.resolve(undefined); }
    const snapshot = companion ? { ...draft, details: { ...draft.details, work_id: companion.id } } : draft;
    if ((companion && !snapshot.title.trim()) || (snapshot.kind === 'goal' && !snapshot.title.trim()) ||
      (snapshot.kind === 'study_note' && !snapshot.title.trim() && !snapshot.details.project_id && !snapshot.details.topic) || (['goal','reflection'].includes(snapshot.kind) && snapshot.year === null) ||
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
    const work: RecordInput | undefined = companion ? { ...snapshot, id: companion.id, kind: 'work', title: draft.title,
      body: '', details: { creator: companion.creator, status: '감상 완료' }, tags: [], links: [], album: [] } : undefined;
    inFlight.current = request<SiteRecord>(endpoint, json('PUT', { expected: savedVersion.current, record: snapshot, work }))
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
        const latest = current.current;
        if (companion) { workCurrent.current = undefined; setWorkDraft(undefined); }
        const next = latest === draft ? recordInput(result) : companion
          ? { ...latest, details: { ...latest.details, work_id: companion.id } } : latest;
        current.current = next;
        setRecord(next);
        setAssets(files => [...new Map([...result.assets, ...files].map(file => [file.id, file])).values()]);
        if (latest === draft) {
          changed.current = false;
          setStatus('저장 완료');
          releaseDraft();
          window.history.replaceState(window.history.state, '', editUrl(result.id));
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
          timer.current = setTimeout(() => void save(explicit), 1200 * retryCount.current);
        }
        return undefined;
      }).finally(() => { inFlight.current = undefined; });
    return inFlight.current;
  }

  useEffect(() => {
    mounted.current = true;
    const onUnload = (event: BeforeUnloadEvent) => {
      if (changed.current && !draftStorage.current.protected) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { mounted.current = false; clearTimeout(timer.current); window.removeEventListener('beforeunload', onUnload); };
  }, []);
  useEffect(() => {
    const onOnline = () => { if (changed.current && !conflict) void save(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  });


  async function reloadLatest() {
    try {
      const latest = await request<SiteRecord>(owner + '/records/' + record.id);
      if (!confirm('현재 초안을 내려받고 최신 서버 기록을 불러올까요?')) return;
      download(new Blob([JSON.stringify(current.current, null, 2)], { type: 'application/json' }), 'local-draft.json');
      releaseDraft();
      window.history.replaceState(window.history.state, '', editUrl(record.id));
      current.current = recordInput(latest);
      savedVersion.current = latest.version;
      changed.current = false;
      setSaved(latest); setScope(latest.publication?.visibility ?? 'private'); setPublicFiles(latest.publication?.images ?? []); setKeepLegacy(Boolean(latest.publication?.legacyImage)); setAssets(latest.assets); setRecord(current.current); setConflict(false); setError(''); setStatus('저장 완료');
    } catch (cause) { setError(message(cause)); }
  }
  async function handleFiles(files: FileList) {
    setUploading(true); setError('');
    try {
      for (const file of Array.from(files)) {
        if (current.current.files.length >= 20) throw new Error('한 기록에 첨부파일을 최대 20개까지 추가할 수 있습니다.');
        const asset = await uploadFile(file);
        setAssets(existing => [...existing.filter(item => item.id !== asset.id), asset]);
        const latest = current.current;
        if (!latest.files.includes(asset.id)) {
          const photo = latest.kind === 'photo' && !latest.files.length && file.type.startsWith('image/') ? await metadata(file) : null;
          const live = current.current;
          const exif = photo ? Object.fromEntries(Object.entries(photo.details).filter(([key, value]) => value && !live.details[key])) : {};
          update({ files: [...live.files, asset.id], ...(photo ? { details: { ...live.details, ...exif }, happened_on: live.happened_on === seoulDate() ? photo.happened_on ?? live.happened_on : live.happened_on,
            ...(photo.happened_on && live.happened_on === seoulDate() && (!live.year || live.year === Number(seoulDate().slice(0,4)))
              ? { year: boot.years.includes(Number(photo.happened_on.slice(0,4))) ? Number(photo.happened_on.slice(0,4)) : null } : {}) } : {}) });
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
      releaseDraft();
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

  function saveOriginal() {
    if (!changed.current && !savedVersion.current) { changed.current = true; persistDraft(); }
    void save(true);
  }

  async function submit() {
    if (!changed.current && !savedVersion.current) { changed.current = true; persistDraft(); }
    setPublicBusy(true); setError('');
    try {
      let item = await save(true);
      if (changed.current && item) item = await save(true);
      if (!item || changed.current || conflict) {
        if (scope !== 'private') setError(value => value || '기록이 저장된 후 게시할 수 있습니다.');
        return;
      }
      if (scope === 'private') {
        if (item.publication) {
          await request(owner + '/records/' + item.id + '/publication', { method: 'DELETE' });
          setSaved({ ...item, publication: null });
          setPublicFiles([]); setKeepLegacy(false);
          setStatus('공개 취소 완료');
        }
        return;
      }
      const form = new FormData();
      form.append('visibility', scope);
      form.append('version', String(item.version));
      form.append('images', JSON.stringify(publicFiles));
      if (keepLegacy) form.append('keepLegacy', '1');
      for (const id of publicFiles) {
        if (item.publication?.images?.includes(id)) continue;
        const original = await (await fetchChecked(assetUrl(id))).blob();
        let png = await imageBlob(original, 1200, 'image/png');
        for (const size of [750, 450, 320]) {
          if (png.size <= 500_000) break;
          png = await imageBlob(original, size, 'image/png');
        }
        if (png.size > 500_000) throw new Error('공개 이미지 용량을 줄일 수 없습니다.');
        form.append('image:' + id, png, 'published.png');
      }
      const result = await request<SiteRecord>(owner + '/records/' + item.id + '/publication', { method: 'POST', body: form });
      setSaved(result); setKeepLegacy(Boolean(result.publication?.legacyImage));
      setStatus('공개본 저장 완료');
    } catch (cause) {
      setError(message(cause));
      setStatus('요청 실패');
    } finally { setPublicBusy(false); }
  }

  function changeWork(next: WorkDraft | undefined) {
    workCurrent.current = next; setWorkDraft(next); update({});
  }

  function setDetail(key: string, value: string | number | null) {
    update({ details: { ...current.current.details, [key]: value } });
  }

  function reorderPublic(index: number, offset: number) {
    setPublicFiles(images => {
      const next = [...images];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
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

  const attachments = <section className="editor-attachments" aria-label="첨부파일">
        <label className="button secondary file-input"><ImagePlus size={17} />{uploading ? '첨부 중…' : record.kind === 'photo' || record.kind === 'album' ? '사진 추가' : ['review','work'].includes(record.kind) ? '커버 또는 사진 추가' : '사진 및 첨부파일'}<input type="file" multiple accept={['photo','album','review','work'].includes(record.kind) ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,application/pdf'}
          disabled={uploading} onChange={event => { const files = event.target.files; if (files?.length) void handleFiles(files); }} /></label>
        <div className="attachments">{record.files.map(id => {
          const asset = assets.find(item => item.id === id);
          return <div key={id} className="attachment">{asset?.mime.startsWith('image/') && <img src={assetUrl(id, true)} alt={asset.name} loading="lazy" />}
            <a href={assetUrl(id)} target="_blank" rel="noreferrer">{asset?.name ?? '첨부파일'}</a>
            {asset?.mime.startsWith('image/') && <button className="plain" onClick={() => update({ body: current.current.body + '\n\n![' + asset.name.replace(/[\[\]]/g, '') + '](' + assetUrl(id) + ')\n' })}>본문에 삽입</button>}
            <button className="icon-button" aria-label="첨부 해제" onClick={() => { setPublicFiles(files => files.filter(file => file !== id)); update({ files: record.files.filter(file => file !== id) }); }}><X size={15} /></button></div>;
        })}</div>
      </section>;
  const compact = ['photo','album','goal','work','review'].includes(record.kind);
  const primaryFields = record.kind === 'goal' ? ['status', ...(['보류','취소'].includes(String(record.details.status)) ? ['reason'] : [])] : record.kind === 'study_note' ? ['project_id','topic']
    : record.kind === 'review' && !workDraft ? ['work_id'] : record.kind === 'work' ? ['creator']
      : definition.fields.filter(field => requiredRelations.includes(record.kind + ':' + field.key)).map(field => field.key);
  const advancedFields = definition.fields.filter(field => !primaryFields.includes(field.key) && field.key !== 'position' &&
    (record.kind !== 'goal' || (!['current','target'].includes(field.key) || record.details.method === '수치') &&
      (field.key !== 'reason' || ['보류','취소'].includes(String(record.details.status)))));
  function renderField(field: (typeof definition.fields)[number]) {
    const value = record.details[field.key] ?? '';
    if (field.relation) return <RecordPicker key={field.key} kind={field.relation} value={String(value)} label={field.label}
      required={requiredRelations.includes(record.kind + ':' + field.key)} onChange={next => setDetail(field.key, next || null)} />;
    const options = field.key === 'book' && record.kind === 'scripture' ? Object.keys(books) : field.options;
    const label = field.key === 'creator' ? creatorLabel : field.label;
    return <label key={field.key}>{label}{options
      ? <select aria-label={label} value={value} onChange={event => setDetail(field.key, event.target.value || null)}><option value="">선택</option>{options.map(option => <option key={option}>{option}</option>)}</select>
      : field.type === 'long' ? <textarea value={value} rows={3} onChange={event => setDetail(field.key, event.target.value)} />
        : <input value={value} type={['number','date','url'].includes(field.type ?? '') ? field.type : 'text'}
          step={field.type === 'number' ? 'any' : undefined} min={field.min} max={field.max}
          onChange={event => setDetail(field.key, event.target.value ? (field.type === 'number' ? event.target.valueAsNumber : event.target.value) : null)} />}</label>;
  }
  const categories = boot.categories.filter(item => item.space === definition.space);
  const categoryPicker = <label>{record.kind === 'work' || record.kind === 'review' ? '작품 유형' : '분류'}
    <select value={record.category_id ?? ''} onChange={event => update({ category_id: event.target.value || null })}>
      <option value="">선택 안 함</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>;
  const titleLabel = record.kind === 'work' || workDraft ? '작품명' : record.kind === 'goal' ? '목표명' : '제목';
  const mainTitle = record.kind !== 'study_note' && !(record.kind === 'review' && !workDraft);
  const bodyLabel = record.kind === 'review' ? '감상평' : record.kind === 'goal' ? '메모' : '본문';
  const mainCategory = ['goal','work'].includes(record.kind) || Boolean(workDraft);
  const activeScope = saved?.publication?.visibility;
  const action = scope === 'private' ? activeScope ? '저장 및 공개 취소' : '저장'
    : activeScope ? '저장 및 공개본 갱신' : '저장 및 게시';

  return <main className={'editor' + (focus ? ' focus-editor' : '')}>
    <div className="editor-top"><a className="back" href={route(definition.space)}><ArrowLeft size={16} />{definition.label}</a>
      <div className="field-line editor-submit">
        <span className="save-status" role="status">{status}</span>
        {definition.publish && <label className="scope-field">공개 범위<select value={scope} disabled={publicBusy} onChange={event => setScope(event.target.value as Scope)}>
          <option value="private">비공개</option><option value="public">공개</option><option value="unlisted">링크 공개</option>
        </select></label>}
        <button type="button" className="primary" disabled={conflict || publicBusy || uploading ||
          (scope !== 'private' && (!boot.settings.publicEnabled || (record.kind === 'goal' && !approveGoal)))}
          onClick={() => void submit()}><Save size={16} />{action}</button>
        {definition.publish && (activeScope || scope !== 'private') && <button className="secondary" disabled={conflict || publicBusy || uploading}
          onClick={saveOriginal}>원본만 저장</button>}
      </div>
    </div>
    {error && <Notice error>{error}{loginRequired && <> <a className="text-link" href={location.pathname + location.search}>이 초안을 유지하고 다시 로그인</a></>}</Notice>}
    {conflict && <div className="notice error">서버와 이 기기의 초안이 다릅니다. 초안을 보관한 뒤 다시 편집해 주세요. <button onClick={() => void reloadLatest()}>최신 기록 열기</button></div>}
    {definition.publish && activeScope && <p className="muted">현재 {activeScope === 'public' ? '공개' : '링크 공개'} · <a className="text-link" href={'/public/' + saved!.publication!.slug}>게시물 열기</a>
      {' · '}<button className="plain inline-action" onClick={() => { void navigator.clipboard.writeText(location.origin + '/public/' + saved!.publication!.slug)
        .then(() => setStatus('공유 주소 복사 완료')).catch(cause => setError(message(cause))); }}>주소 복사</button></p>}
    {definition.publish && scope !== 'private' && !boot.settings.publicEnabled &&
      <Notice>게시하려면 <a className="text-link" href={route('settings')}>설정에서 공개 기능</a>을 켜 주세요. 원본은 자동 저장됩니다.</Notice>}
    {scope === 'unlisted' && <p className="muted">링크를 아는 누구나 게시물을 볼 수 있습니다.</p>}
    {record.kind === 'review' && !saved && <div className="field-line">
      <button aria-pressed={Boolean(workDraft)} disabled={publicBusy} onClick={() => {
        if (!workDraft) { setDetail('work_id', null); changeWork({ id: crypto.randomUUID(), creator: '' }); }
      }}>새 작품과 감상</button>
      <button aria-pressed={!workDraft} disabled={publicBusy} onClick={() => { if (workDraft) changeWork(undefined); }}>기존 작품 감상</button>
    </div>}
    {mainTitle && record.kind !== 'memo' && <input className="editor-title" aria-label={titleLabel} placeholder={record.kind === 'photo' ? '제목 (선택)' : titleLabel}
      value={record.title} maxLength={300} disabled={Boolean(workDraft && publicBusy)} onChange={event => update({ title: event.target.value })} />}
    {(primaryFields.length > 0 || mainCategory || workDraft) && <div className="form-grid editor-main-fields">
      {mainCategory && categoryPicker}
      {workDraft && <label>{creatorLabel}<input value={workDraft.creator} disabled={publicBusy} maxLength={2000}
        onChange={event => changeWork({ ...workDraft, creator: event.target.value })} /></label>}
      {definition.fields.filter(field => primaryFields.includes(field.key)).map(renderField)}
    </div>}
    {!focus && ['photo','album','work','review'].includes(record.kind) && attachments}
    {record.kind !== 'work' && <div className="editor-toolbar">
      <button className="secondary" onClick={() => setPreview(!preview)}><Eye size={16} />{preview ? '편집' : '미리보기'}</button>
      {['writing','study_note'].includes(record.kind) && <button className="secondary" onClick={() => setFocus(!focus)}><Focus size={16} />{focus ? '집중 모드 닫기' : '집중 모드'}</button>}
      {record.kind === 'study_note' && <button className="secondary" onClick={() => update({ body: record.body + (record.body ? '\n\n' : '') + studyTemplate })}>탐구 템플릿</button>}
    </div>}
    {record.kind !== 'work' && (preview ? <div className="editor-body">{record.body ? <Prose text={record.body} /> : <Empty>작성한 내용이 없습니다.</Empty>}</div>
      : <textarea className={'editor-body' + (compact ? ' editor-body-short' : '')} aria-label={bodyLabel}
        placeholder={record.kind === 'goal' ? '메모 (선택)' : record.kind === 'photo' || record.kind === 'album' ? '설명 (선택)' : bodyLabel}
        maxLength={250000} value={record.body} onChange={event => update({ body: event.target.value })} />)}
    {record.kind === 'memo' && <input aria-label="제목" placeholder="제목 (선택)" value={record.title} maxLength={300}
      onChange={event => update({ title: event.target.value })} />}
    {['writing','study_note'].includes(record.kind) && <p className="editor-caption">{record.body.length.toLocaleString('ko-KR')}자 · Markdown</p>}
    {!focus && <>
      {!['goal','photo','album','review','work'].includes(record.kind) && attachments}
      {record.kind === 'album' && <section className="editor-panel"><h2>앨범 구성</h2>
        <RecordPicker label="사진 추가" value="" kind="photo" excluded={record.album} onChange={id => id && update({ album: [...record.album, id] })} />
        {record.album.map((id, index) => <Linked key={id} id={id} remove={() => removePhoto(id)}
          reorder={{ up: () => moveAlbum(index, -1), down: () => moveAlbum(index, 1), first: index === 0, last: index === record.album.length - 1 }} />)}
      </section>}
      {definition.publish && scope !== 'private' && <section className="editor-panel publish-options">
        <details className="editor-details" open={record.kind === 'goal' ? true : undefined}><summary>공개 미리보기 및 이미지 선택</summary>
          <p className="muted">제목, 본문, 선택한 이미지를 게시합니다. 공개본은 저장 및 게시 동작으로만 갱신됩니다.</p>
          <div className="public-preview"><h3>{record.title || workRecord.data?.title || String(record.details.topic ?? '') || '제목 없음'}</h3>
            {(workDraft?.creator || workRecord.data?.details.creator) && <p>{workDraft?.creator || workRecord.data?.details.creator}</p>}
            <Prose publicMode text={record.body} />
          </div>
          {saved?.publication?.legacyImage && <label className="checkbox"><input type="checkbox" checked={keepLegacy} onChange={event => setKeepLegacy(event.target.checked)} />기존 공개 이미지 유지</label>}
          {record.kind === 'album' && !saved && <p className="muted">앨범 사진을 선택하려면 먼저 앨범을 저장해 주세요.</p>}
          {publishSources.error && <Notice error>{publishSources.error}</Notice>}
          {!!imageChoices.length && <div className="publish-image-choices">{imageChoices.map(asset => <label key={asset.id} className="checkbox">
            <input type="checkbox" checked={publicFiles.includes(asset.id)} disabled={!publicFiles.includes(asset.id) && publicFiles.length >= 20}
              onChange={event => setPublicFiles(files => event.target.checked ? [...files, asset.id] : files.filter(id => id !== asset.id))} />
            <img src={assetUrl(asset.id, true)} alt="" loading="lazy" />{asset.name}</label>)}</div>}
          {previewImages.length > 0 && <ol className="publication-order">{previewImages.map((id, index) => <li key={id}>
            <span>{imageChoices.find(asset => asset.id === id)?.name ?? '게시된 이미지 ' + (index + 1)}</span>
            <button className="icon-button" aria-label="공개 이미지 위로" disabled={index === 0} onClick={() => reorderPublic(index, -1)}><ArrowUp size={15} /></button>
            <button className="icon-button" aria-label="공개 이미지 아래로" disabled={index === previewImages.length - 1} onClick={() => reorderPublic(index, 1)}><ArrowDown size={15} /></button>
            <button className="icon-button" aria-label="공개 이미지 제외" onClick={() => setPublicFiles(files => files.filter(file => file !== id))}><X size={15} /></button>
          </li>)}</ol>}
          {record.kind === 'goal' && <label className="checkbox"><input type="checkbox" checked={approveGoal}
            onChange={event => setApproveGoal(event.target.checked)} />이 목표의 제목과 메모를 공개하는 데 동의합니다.</label>}
        </details>
      </section>}
      {saved && (childrenKinds[record.kind] || childRecords.data?.items.length) && <section className="editor-panel editor-children">
        <h2>이어진 기록</h2>
        <div className="field-line">{childrenKinds[record.kind]?.map(([kind, field]) => <a className="button secondary" key={kind}
          href={newUrl(kind, { [field]: record.id, year: record.year ?? undefined })}>{catalog[kind].label} 추가</a>)}</div>
        {!!childRecords.data?.items.length && <RecordList items={childRecords.data.items} />}
        {childRecords.data?.next != null && <a className="text-link" href={route('search?parent=' + record.id)}>연결된 기록 모두 보기</a>}
      </section>}
      <details className="editor-details"><summary>세부 설정 및 기록 관리</summary>
        <div className="form-grid">
          {!mainTitle && <label>제목<input value={record.title} maxLength={300} onChange={event => update({ title: event.target.value })} /></label>}
          {record.kind === 'work' && <label>작품 메모<textarea value={record.body} maxLength={250000} onChange={event => update({ body: event.target.value })} /></label>}
          <label>{record.kind === 'photo' ? '촬영일' : record.kind === 'review' ? '감상일' : '기록 날짜'}<input type="date" value={record.happened_on ?? ''}
            onChange={event => {
              const day = event.target.value || null;
              const nextYear = Number(day?.slice(0,4));
              const autoYear = record.kind !== 'goal' && record.kind !== 'reflection' &&
                (!record.year || record.year === Number(record.happened_on?.slice(0,4)));
              update({ happened_on: day, ...(autoYear ? { year: boot.years.includes(nextYear) ? nextYear : null } : {}) });
            }} /></label>
          <label>연도<select value={record.year ?? ''} onChange={event => update({ year: Number(event.target.value) || null })}>
            {!['goal','reflection'].includes(record.kind) && <option value="">연결 안 함</option>}
            {[...new Set([...(record.year ? [record.year] : []), ...boot.years])].sort((a,b) => b-a).map(year => <option key={year}>{year}</option>)}</select></label>
          {!mainCategory && categoryPicker}
          {advancedFields.map(renderField)}
        </div>
        {record.kind === 'goal' && attachments}
        {record.kind === 'study_project' && Number(record.details.total) > 0 &&
          <progress value={Number(record.details.pages ?? 0)} max={Number(record.details.total)} aria-label="학습 진척도" />}
        <div className="tags"><label htmlFor="record-tag">태그</label><div className="field-line"><input id="record-tag" list="known-tags" value={tagText} maxLength={50}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addTag(); } }} onChange={event => setTagText(event.target.value)} />
          <datalist id="known-tags">{boot.tags.map(tag => <option key={tag} value={tag} />)}</datalist><button onClick={addTag}>추가</button></div>
          <div className="chips">{record.tags.map(tag => <button key={tag} onClick={() => update({ tags: record.tags.filter(item => item !== tag) })}>#{tag} <X size={13} /></button>)}</div>
        </div>
        <RecordPicker label="관련 기록 연결" value="" excluded={[record.id, ...record.links]} onChange={id => id && update({ links: [...record.links, id] })} />
        {record.links.map(id => <Linked key={id} id={id} remove={() => update({ links: record.links.filter(item => item !== id) })} />)}
        <div className="field-line editor-tools">
          <button aria-pressed={record.pinned} aria-label="고정" onClick={() => update({ pinned: !record.pinned })}><Pin size={17} />고정</button>
          <button aria-pressed={record.favorite} aria-label="즐겨찾기" onClick={() => update({ favorite: !record.favorite })}><Star size={17} />즐겨찾기</button>
          <button onClick={() => download(new Blob([record.title ? '# ' + record.title + '\n\n' + record.body : record.body], { type: 'text/markdown' }),
            (record.title || '기록').replace(/[\/\\]/g, '-') + '.md')}><Download size={15} />Markdown</button>
        </div>
        {record.kind === 'memo' && <div className="field-line editor-tools"><select aria-label="전환할 기록 유형" value={move} onChange={event => setMove(event.target.value as Kind | '')}>
          <option value="">기록 전환</option><option value="writing">글</option><option value="study_note">탐구 노트</option></select>
          <button disabled={!move} onClick={() => { if (move) update({ kind: move, category_id: null, details: move === 'writing' ? { stage: '초안' } : {} }); }}>전환</button></div>}
        {saved && <>
          <p className="muted">작성 {dateLabel(saved.created_at)} · 수정 {dateLabel(saved.updated_at)}</p>
          <div className="field-line">
            <button onClick={() => setShowHistory(!showHistory)}><History size={16} />수정 이력</button>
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
        </>}
      </details>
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
