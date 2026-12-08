import { ArrowDown, ArrowUp, BookOpen, Grid2X2, List, Plus, Search, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { catalog, goalProgress, kindList, seoulDate, seoulYear, spaces, statuses, type Kind, type Space } from '../shared/catalog';
import type { Bootstrap, RecordInput, RecordSummary } from '../shared/types';
import { dateLabel, json, listPath, message, owner, request, useLoad, type RecordPage } from './client';
import { Empty, Notice, Pagination, RecordList, RecordPicker, RecordVisibility } from './components';
import { metadata, uploadFile } from './images';
import { dashboardYear, rememberGoalYear } from './goal-navigation';
import { newUrl } from './navigation';

export function Room({ name, boot }: { name: Space | 'search' | 'trash'; boot: Bootstrap }) {
  const params = new URLSearchParams(location.search);
  const room = name in spaces ? name as Space : undefined;
  const kinds = kindList.filter(kind => !room || catalog[kind].space === room);
  const isSearch = name === 'search';
  const [scope, setScope] = useState<Space | ''>(() => Object.hasOwn(spaces, params.get('space') ?? '') ? params.get('space') as Space : '');
  const [kind, setKind] = useState<Kind | ''>(() => {
    const choice = params.get('kind') as Kind;
    return kinds.includes(choice) ? choice : '';
  });
  const [year, setYear] = useState(params.get('year') ?? (room === 'yearly' ? String(dashboardYear(boot)) : ''));
  const [activityYear, setActivityYear] = useState(/^\d{4}$/.test(params.get('activityYear') ?? '') ? params.get('activityYear')! : '');
  const [yearBusy, setYearBusy] = useState(false);
  const [yearInput, setYearInput] = useState(String(seoulYear()));
  const [localYears, setLocalYears] = useState(boot.years);
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [tag, setTag] = useState(params.get('tag') ?? '');
  const [category, setCategory] = useState(params.get('category') ?? '');
  const [state, setState] = useState(params.get('state') ?? '');
  const [equipment, setEquipment] = useState(params.get('equipment') ?? '');
  const [parent, setParent] = useState(params.get('parent') ?? '');
  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [sort, setSort] = useState(params.get('sort') ?? (room === 'yearly' ? 'goal' : ''));
  const [offset, setOffset] = useState(() => Math.max(0, Math.min(1000000, Math.trunc(Number(params.get('offset')) || 0))));
  const [gallery, setGallery] = useState(room === 'photography' || room === 'culture');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [favorite, setFavorite] = useState(params.get('favorite') === '1');
  const yearContext = room === 'yearly' && localYears.includes(Number(year)) ? Number(year) : undefined;
  const filters = { kind, space: isSearch ? scope : '', year, activityYear, q: query, tag, category, sort, state, equipment, offset, parent, from, to, favorite: favorite ? 1 : undefined };
  const filterUrl = listPath({ ...filters, offset: offset || undefined }).split('?')[1];
  useEffect(() => {
    if (isSearch) window.history.replaceState(window.history.state, '', location.pathname + (filterUrl ? '?' + filterUrl : ''));
  }, [filterUrl, isSearch]);
  const page = useLoad<RecordPage>(listPath({ ...filters, kind: kind || (room && room !== 'yearly' ? kinds.join(',') : undefined), year,
    trash: name === 'trash' ? 1 : undefined }));
  const stats = useLoad<{ goals: { total: number; active: number; complete: number; progress: number }; scripture: number }>(
    room === 'yearly' ? owner + '/metrics?year=' + (year || '') : undefined);
  const trends = useLoad<{ id: string; title: string; target: number | null; unit: string | null; points: { date: string; value: number }[] }[]>(
    room === 'personal' ? owner + '/trends?' + new URLSearchParams({ year, from, to }) : undefined);
  const items = page.data?.items ?? [];
  const title = room === 'personal' ? '보관된 개인 관리' : room ? spaces[room][1] : name === 'search' ? '통합 검색' : '휴지통';
  const filter = (setter: (value: string) => void, value: string) => { setter(value); setOffset(0); };

  async function chooseYear(number: number) {
    setYearBusy(true); setError('');
    try {
      await rememberGoalYear(number);
      const search = new URLSearchParams(location.search);
      search.set('year', String(number));
      window.history.replaceState(window.history.state, '', location.pathname + '?' + search);
      filter(setYear, String(number));
    } catch (cause) { setError(message(cause)); }
    finally { setYearBusy(false); }
  }

  async function addYear() {
    try {
      const number = Number(yearInput);
      await request(owner + '/years', json('POST', { year: number }));
      setLocalYears(list => [...new Set([number, ...list])].sort((a, b) => b - a));
      await chooseYear(number);
    } catch (cause) { setError(message(cause)); }
  }
  async function bulkUpload(files: FileList) {
    setBulkBusy(true); setError(''); setNotice('');
    let saved = 0;
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        if (!file.type.startsWith('image/')) throw new Error('이미지만 추가할 수 있습니다.');
        const [asset, exif] = await Promise.all([uploadFile(file), metadata(file)]);
        const input: RecordInput = { id: crypto.randomUUID(), kind: 'photo', title: file.name.replace(/\.[^.]+$/, '').slice(0, 300), body: '',
          year: localYears.includes(Number((exif.happened_on ?? seoulDate()).slice(0, 4))) ? Number((exif.happened_on ?? seoulDate()).slice(0, 4)) : null,
          happened_on: exif.happened_on ?? seoulDate(), category_id: null, favorite: false, pinned: false,
          details: exif.details, tags: [], links: [], files: [asset.id], album: [] };
        await request(owner + '/records/' + input.id, json('PUT', { expected: null, record: input }));
        saved++;
      } catch (cause) { errors.push(file.name + ' · ' + message(cause)); }
    }
    setBulkBusy(false);
    if (saved) { page.refresh(); setNotice(saved + '장의 사진을 추가했습니다.'); }
    if (errors.length) setError(errors.join(' / '));
  }

  return <div className="room-page">
    <header className="page-heading"><h1>{title}</h1></header>
    {room && <div className="page-actions">
      {room === 'culture' && <a className="button primary" href={newUrl('review')}><Plus size={16} />감상 쓰기</a>}
      {room === 'study' && <a className="button secondary" href="/app/study/library"><BookOpen size={16} />원전 서재</a>}
      {room === 'study' && <a className="button primary" href={newUrl('study_note')}><Plus size={16} />탐구 노트 쓰기</a>}
      {kinds.filter(item => !['study_note','source','review','goal_log','entry','scripture','space_entry'].includes(item)).map(item =>
        <a className={'button ' + (item === kinds[0] && room !== 'culture' ? 'primary' : 'secondary')} key={item}
          href={newUrl(item, { year: room === 'yearly' ? Number(year) : undefined })}><Plus size={16} />{catalog[item].label} 추가</a>)}
      {room === 'photography' && <label className="button secondary file-input"><Upload size={16} />{bulkBusy ? '사진 추가 중…' : '사진마다 따로 등록'}
        <input type="file" multiple disabled={bulkBusy} accept="image/jpeg,image/png,image/webp" onChange={event => {
          if (event.target.files?.length) void bulkUpload(event.target.files);
        }} /></label>}
    </div>}
    {error && <Notice error>{error}</Notice>}
    {notice && <Notice tone="success">{notice}</Notice>}
    {room === 'yearly' && <section className="context-panel">
      <div className="section-head"><h2>연도 관리</h2><div className="field-line"><input type="number" min="1900" max="9999" aria-label="추가할 연도" value={yearInput} onChange={event => setYearInput(event.target.value)} />
        <button disabled={yearBusy} onClick={() => void addYear()}>연도 추가</button></div></div>
      <div className="tabs" aria-label="연도 선택">{[...new Set([seoulYear(), ...localYears])].sort((a,b) => b-a).map(number =>
        <button type="button" key={number} aria-pressed={year === String(number)} disabled={yearBusy} onClick={() => void chooseYear(number)}>{number}년</button>)}</div>
      {!yearContext && <p className="muted">이 연도는 아직 등록되지 않았습니다. 연도 추가로 시작할 수 있습니다.</p>}
      {stats.data && <><div className="year-summary"><strong>{stats.data.goals.progress}%</strong><span>전체 {stats.data.goals.total}개 · 완료 {stats.data.goals.complete}개</span></div>
        <progress aria-label="연간 진행률" value={stats.data.goals.progress} max={100} /><p className="muted">진행률은 목표별 진행률의 평균입니다. 보류 및 취소 목표는 평균과 완료 수에서 제외됩니다.</p></>}
    </section>}
    {room === 'personal' && <section className="context-panel"><p className="muted">건강, 재정 및 읽기 기록 보관함입니다. 앞으로의 목표는 연간 목표에 기록할 수 있습니다.</p>
      <div className="form-grid">
        <label>기간 시작<input type="date" value={from} onChange={event => filter(setFrom, event.target.value)} /></label>
        <label>기간 끝<input type="date" value={to} onChange={event => filter(setTo, event.target.value)} /></label>
      </div>
      {trends.error && <Notice error>{trends.error}</Notice>}
      {trends.data?.map(tracker => <Trend key={tracker.id} tracker={tracker} />)}
    </section>}
    <section className="filters">
      {activityYear && <div className="field-line"><strong>{activityYear}년 관련 기록</strong>
        <button onClick={() => filter(setActivityYear, '')}>연도 범위 해제</button></div>}
      {!isSearch && kinds.length > 1 && <div className="tabs" aria-label="기록 유형"><button aria-pressed={!kind} onClick={() => { setKind(''); setOffset(0); }}>전체</button>
        {kinds.map(item => <button aria-pressed={kind === item} key={item} onClick={() => { setKind(item); setOffset(0); }}>{catalog[item].label}</button>)}</div>}
      <div className="filter-row">
        <label className="filter-search"><Search size={17} /><input aria-label="기록 검색" type="search" maxLength={120} value={query} placeholder={isSearch ? "제목, 본문, 태그 검색" : "기록 검색"} onChange={event => filter(setQuery, event.target.value)} /></label>
        {isSearch && <select aria-label="검색할 공간" value={scope} onChange={event => { setScope(event.target.value as Space | ''); setKind(''); setOffset(0); }}>
          <option value="">모든 공간</option>{Object.entries(spaces).map(([key, value]) => <option value={key} key={key}>{value[1]}</option>)}
        </select>}
        {room && boot.categories.some(item => item.space === room) && <select aria-label="분류 필터" value={category} onChange={event => filter(setCategory, event.target.value)}>
          <option value="">전체 분류</option>{boot.categories.filter(item => item.space === room).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
        {['culture','photography'].includes(room ?? '') && <button className="icon-button" onClick={() => setGallery(!gallery)} aria-label={gallery ? '목록 보기' : '갤러리 보기'}>{gallery ? <List size={20} /> : <Grid2X2 size={20} />}</button>}
      </div>
      <details className="editor-details filter-details"><summary>세부 필터</summary><div className="filter-row">
        {isSearch && <select aria-label="기록 유형" value={kind} onChange={event => { setKind(event.target.value as Kind | ''); setOffset(0); }}>
          <option value="">모든 기록 유형</option>{kinds.filter(item => !scope || catalog[item].space === scope).map(item =>
            <option key={item} value={item}>{catalog[item].label}</option>)}
        </select>}
        {isSearch && <div className="filter-dates"><label>기간 시작<input type="date" value={from} onChange={event => filter(setFrom, event.target.value)} /></label>
          <label>기간 끝<input type="date" value={to} onChange={event => filter(setTo, event.target.value)} /></label></div>}
        {room !== 'yearly' && <select aria-label="연도 필터" value={year} onChange={event => filter(setYear, event.target.value)}><option value="">전체 연도</option>
          {localYears.map(value => <option key={value}>{value}</option>)}</select>}
        <select aria-label="태그 필터" value={tag} onChange={event => filter(setTag, event.target.value)}><option value="">전체 태그</option>
          {boot.tags.map(value => <option key={value}>{value}</option>)}</select>
        {['yearly','culture','study'].includes(room ?? '') && <select aria-label="상태 필터" value={state} onChange={event => filter(setState, event.target.value)}><option value="">전체 상태</option>
          {(room === 'culture' ? ['보고 싶은 작품','감상 중','감상 완료'] : statuses).map(value => <option key={value}>{value}</option>)}</select>}
        {room === 'photography' && <input type="search" value={equipment} aria-label="장비 필터" placeholder="카메라 · 렌즈" onChange={event => filter(setEquipment, event.target.value)} />}
        <select aria-label="정렬" value={sort} onChange={event => filter(setSort, event.target.value)}><option value="">고정 우선</option><option value="recent">최근 수정</option>
          <option value="title">제목순</option><option value="date">활동 날짜순</option>{room === 'study' && <option value="topic">주제순</option>}{room === 'yearly' && <option value="goal">목표 순서</option>}</select>
        {name !== 'trash' && <button className="secondary" aria-pressed={favorite} onClick={() => { setFavorite(!favorite); setOffset(0); }}>즐겨찾기</button>}
      </div>
      {room === 'study' && <RecordPicker label="프로젝트 필터" value={parent} kind="study_project" onChange={value => { setParent(value); setOffset(0); }} />}
      {room === 'spaces' && <RecordPicker label="공간 필터" value={parent} kind="space" onChange={value => { setParent(value); setOffset(0); }} />}
      </details>
    </section>
    {page.error && <Notice error>{page.error}</Notice>}
    {page.loading && <Notice>기록을 불러오는 중…</Notice>}
    {!page.loading && !page.error && !items.length && <Empty>{name === 'trash' ? '휴지통이 비어 있어요.' : '표시할 기록이 없어요.'}</Empty>}
    {room === 'yearly' && items.some(item => item.kind === 'goal') ? <div className="goal-list">
      {items.map(item => item.kind === 'goal' ? <GoalRow key={item.id} item={item} orderEnabled={sort === 'goal' && (!kind || kind === 'goal') && !query && !category && !tag && !state && !favorite}
        category={boot.categories.find(category => category.id === item.category_id)?.name} move={async direction => {
          setError('');
          try { await request(owner + '/records/' + item.id + '/order', json('POST', { direction, version: item.version })); }
          catch (cause) { setError(message(cause)); }
          finally { page.refresh(); }
        }} /> :
        <RecordList key={item.id} items={[item]} />)}
    </div> : <RecordList items={items} gallery={gallery} excerpts={isSearch && Boolean(query.trim())} />}
    <Pagination offset={offset} next={page.data?.next ?? null} onChange={setOffset} />
  </div>;
}
function GoalRow({ item, category, move, orderEnabled }: { item: RecordSummary; category?: string; move: (direction: -1 | 1) => Promise<void>; orderEnabled: boolean }) {
  const percent = goalProgress(item.details);
  const [moving, setMoving] = useState(false);
  async function reorder(direction: -1 | 1) {
    setMoving(true);
    try { await move(direction); } finally { setMoving(false); }
  }
  return <div className="goal-row-wrap"><a className="goal-row" href={'/app/record/' + item.id}>
    <span><small>{category ?? '목표'}</small><strong>{item.title || '제목 없음'}</strong><RecordVisibility visibility={item.publication_visibility} paused={Boolean(item.publication_paused)} /></span>
    <span>{String(item.details.status ?? '예정')}</span><progress aria-label="목표 진행률" max={100} value={percent} /><span>{percent}%</span>
  </a>{orderEnabled && <div className="field-line goal-order">
    <button className="icon-button" aria-label={item.title + ' 위로'} disabled={moving} onClick={() => void reorder(-1)}><ArrowUp size={15} /></button>
    <button className="icon-button" aria-label={item.title + ' 아래로'} disabled={moving} onClick={() => void reorder(1)}><ArrowDown size={15} /></button>
  </div>}</div>;
}

function Trend({ tracker }: { tracker: { title: string; target: number | null; unit: string | null; points: { date: string; value: number }[] } }) {
  const numbers = tracker.points.map(point => point.value);
  const min = Math.min(...numbers), max = Math.max(...numbers);
  return <div className="trend"><h3>{tracker.title || '수치 기록'}</h3>
    {tracker.target !== null && <p className="muted">목표 {tracker.target.toLocaleString('ko-KR')} {tracker.unit}</p>}
    <div className="trend-chart" aria-label={tracker.title + ' 변화 추이'}>{tracker.points.map((point, index) =>
      <div className="trend-point" key={point.date + index} title={dateLabel(point.date) + ' · ' + point.value.toLocaleString('ko-KR') + ' ' + (tracker.unit ?? '')}>
        <span style={{ height: (20 + 75 * (point.value - min) / (max - min || 1)) + '%' }} /></div>)}</div>
    <p className="muted">{dateLabel(tracker.points[0].date)} ~ {dateLabel(tracker.points.at(-1)!.date)} · 최근 {tracker.points.at(-1)!.value} {tracker.unit}</p>
  </div>;
}
