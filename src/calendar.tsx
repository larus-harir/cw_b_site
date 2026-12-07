import { CalendarDays, ChevronLeft, ChevronRight, Focus, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { seoulDate } from '../shared/catalog';
import type { CalendarEvent, CalendarInput } from '../shared/types';
import { dateLabel, json, message, owner, request, useLoad } from './client';
import { Empty, Notice, Pagination, RecordPicker } from './components';
import { editUrl, route } from './navigation';

const endpoint = owner + '/calendar';
const dayString = (date: Date) => date.toISOString().slice(0, 10);
const week = ['일', '월', '화', '수', '목', '금', '토'];
const weekend = (index: number) => index % 7 === 0 ? 'sunday' : index % 7 === 6 ? 'saturday' : undefined;
const noon = (day: string) => new Date(day + 'T12:00:00Z');
function nextDay(day: string, offset: number) {
  const date = noon(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return dayString(date);
}
function nextMonth(day: string, offset: number) {
  const date = noon(day.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return dayString(date);
}
const displayDate = (value: string) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'long' }).format(noon(value));
type Events = { items: CalendarEvent[]; next: number | null };
const eventsUrl = (params: Record<string, string>) => endpoint + '?' + new URLSearchParams(params);

function MonthGrid({ month, selected, onSelect, mini = false, revision = 0 }: {
  month: string; selected: string; onSelect: (date: string) => void; mini?: boolean; revision?: number;
}) {
  const start = nextDay(month, -noon(month).getUTCDay());
  const last = nextDay(start, 41);
  const counts = useLoad<Record<string, number>>(endpoint + '/days?' + new URLSearchParams({ from: start, to: last, revision: String(revision) }));
  const days = Array.from({ length: 42 }, (_, index) => nextDay(start, index));
  const today = seoulDate();
  return <>
    <div className={'month-grid' + (mini ? ' mini-month' : '')}>
      {week.map((day, index) => <span className="weekday" data-weekend={weekend(index)} key={day}>{day}</span>)}
      {days.map((day, index) => {
        const count = counts.data?.[day] ?? 0;
        return <button key={day} data-weekend={weekend(index)} className={day.startsWith(month.slice(0, 7)) ? undefined : 'other-month'}
          aria-label={displayDate(day) + (count ? ', 일정 ' + count + '개' : '')}
          aria-current={day === today ? 'date' : undefined} aria-pressed={day === selected} onClick={() => onSelect(day)}>
          <span>{Number(day.slice(-2))}</span>{count > 0 && <small aria-hidden="true">{mini ? '•' : count + '건'}</small>}
        </button>;
      })}
    </div>
    {counts.error && <Notice error>{counts.error} <button onClick={counts.refresh}>다시 시도</button></Notice>}
  </>;
}

function scheduleLabel(event: CalendarEvent) {
  const days = event.start_on === event.end_on ? dateLabel(event.start_on) : dateLabel(event.start_on) + ' – ' + dateLabel(event.end_on);
  return days + ' · ' + (event.start_time ? event.start_time + (event.end_time ? ' – ' + event.end_time : '') : '종일');
}

function EventRows({ items, onEdit }: { items: CalendarEvent[]; onEdit?: (event: CalendarEvent) => void }) {
  return <ul className="calendar-events">{items.map(event => <li key={event.id}>
    {onEdit ? <button className="plain calendar-event-title" onClick={() => onEdit(event)}>{event.title}</button>
      : <a className="calendar-event-title" href={route('calendar?date=' + event.start_on)}>{event.title}</a>}
    <span>{scheduleLabel(event)}{event.location ? ' · ' + event.location : ''}</span>
    {onEdit && event.category && <span>{event.category}</span>}
    {onEdit && event.notes && <p>{event.notes}</p>}
    {onEdit && event.related_id && <a className="text-link" href={editUrl(event.related_id)}>관련 기록</a>}
  </li>)}</ul>;
}

function blank(day: string): CalendarInput {
  return { id: crypto.randomUUID(), title: '', start_on: day, end_on: day, start_time: null,
    end_time: null, location: '', notes: '', category: '', related_id: null };
}

export function Calendar() {
  const params = new URLSearchParams(location.search);
  const initial = params.get('date') ?? '';
  const today = seoulDate();
  const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(initial) && !Number.isNaN(noon(initial).getTime()) && dayString(noon(initial)) === initial ? initial : today;
  const [day, setDay] = useState(initialDay);
  const [month, setMonth] = useState(nextMonth(initialDay, 0));
  const [view, setView] = useState<'month' | 'list'>('month');
  const [focus, setFocus] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<CalendarInput | CalendarEvent | undefined>(() => params.get('new') === '1' ? blank(initialDay) : undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const items = useLoad<Events>(eventsUrl({ ...(query.trim() ? { q: query.trim() } : view === 'month' ? { from: day, to: day } : { from: today }),
    offset: String(offset), revision: String(revision) }));
  function select(date: string) {
    setMonth(nextMonth(date, 0)); setDay(date); setOffset(0);
    window.history.replaceState(window.history.state, '', route('calendar?date=' + date));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setError('');
    try {
      const { version, created_at: _created, updated_at: _updated, ...input } = draft as CalendarEvent & { created_at?: string; updated_at?: string };
      await request(endpoint + '/' + draft.id, json('PUT', { event: input, expected: version ?? null }));
      select(draft.start_on);
      setRevision(value => value + 1);
      setDraft(undefined);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!draft || !('version' in draft) || !confirm('이 일정을 삭제할까요?')) return;
    setBusy(true); setError('');
    try {
      await request(endpoint + '/' + draft.id + '?version=' + draft.version, { method: 'DELETE' });
      setRevision(value => value + 1); setOffset(0); setDraft(undefined);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  const patch = (partial: Partial<CalendarInput>) => setDraft(value => value ? { ...value, ...partial } : value);
  return <main className={'calendar-page' + (focus ? ' calendar-focus' : '')}>
    <header className="page-heading"><h1>캘린더</h1></header>
    <div className="field-line calendar-actions">
      <button className="primary" onClick={() => { setDraft(blank(day)); setError(''); }}><Plus size={16} />일정 추가</button>
      <button onClick={() => { select(today); setView('month'); setQuery(''); }}>오늘</button>
      <button aria-pressed={view === 'month'} onClick={() => { setView('month'); setQuery(''); setOffset(0); }}>월간</button>
      <button aria-pressed={view === 'list'} onClick={() => { setView('list'); setOffset(0); }}>예정 목록</button>
      <button aria-pressed={focus} onClick={() => setFocus(!focus)}><Focus size={16} />{focus ? '집중 보기 닫기' : '집중 보기'}</button>
    </div>
    <label className="calendar-search">일정 검색<input type="search" maxLength={120} value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} placeholder="일정명, 장소, 메모" /></label>
    {view === 'month' && !query.trim() && <section className="calendar-month">
      <div className="section-head"><button className="icon-button" aria-label="이전 달" onClick={() => select(nextMonth(month, -1))}><ChevronLeft size={19} /></button>
        <h2>{Number(month.slice(0,4))}년 {Number(month.slice(5,7))}월</h2>
        <button className="icon-button" aria-label="다음 달" onClick={() => select(nextMonth(month, 1))}><ChevronRight size={19} /></button></div>
      <MonthGrid month={month} selected={day} onSelect={select} revision={revision} />
    </section>}
    {draft && <form className="editor-panel calendar-form" onSubmit={event => void save(event)}>
      <h2>{'version' in draft ? '일정 수정' : '새 일정'}</h2>
      <fieldset disabled={busy}>
        <label>일정명<input autoFocus required maxLength={300} value={draft.title} onChange={event => patch({ title: event.target.value })} /></label>
        <div className="form-grid">
          <label>날짜<input type="date" required value={draft.start_on} onChange={event => {
            const date = event.target.value;
            patch({ start_on: date, end_on: draft.end_on === draft.start_on || draft.end_on < date ? date : draft.end_on });
          }} /></label>
          <label className="checkbox"><input type="checkbox" checked={draft.start_time === null}
            onChange={event => patch({ start_time: event.target.checked ? null : '09:00', end_time: event.target.checked ? null : draft.end_time })} />종일</label>
          {draft.start_time !== null && <label>시작 시간<input type="time" required value={draft.start_time} onChange={event => patch({ start_time: event.target.value })} /></label>}
        </div>
        <details className="editor-details"><summary>세부 설정</summary>
          <div className="form-grid">
            <label>종료일<input type="date" min={draft.start_on} value={draft.end_on} onChange={event => patch({ end_on: event.target.value || draft.start_on })} /></label>
            {draft.start_time !== null && <label>종료 시간<input type="time" value={draft.end_time ?? ''} onChange={event => patch({ end_time: event.target.value || null })} /></label>}
            <label>장소<input maxLength={300} value={draft.location} onChange={event => patch({ location: event.target.value })} /></label>
            <label>분류<input maxLength={80} value={draft.category} onChange={event => patch({ category: event.target.value })} /></label>
            <label>메모<textarea maxLength={12000} rows={3} value={draft.notes} onChange={event => patch({ notes: event.target.value })} /></label>
            <RecordPicker label="관련 목표 또는 기록" value={draft.related_id ?? ''} onChange={value => patch({ related_id: value || null })} />
          </div>
        </details>
        <div className="field-line"><button type="submit" className="primary">{busy ? '처리 중…' : '일정 저장'}</button>
          <button type="button" onClick={() => { setDraft(undefined); setError(''); }}>취소</button>
          {'version' in draft && <button type="button" className="danger" onClick={() => void remove()}>일정 삭제</button>}</div>
      </fieldset>
    </form>}
    {error && <Notice error>{error}</Notice>}
    <section className="calendar-list">
      <div className="section-head"><h2>{query.trim() ? '검색 결과' : view === 'list' ? '다가오는 일정' : displayDate(day)}</h2></div>
      {items.loading && <Notice>일정을 불러오는 중…</Notice>}
      {items.error && <Notice error>{items.error} <button onClick={items.refresh}>다시 시도</button></Notice>}
      {items.data && (items.data.items.length ? <EventRows items={items.data.items} onEdit={event => { setDraft(event); setError(''); }} />
        : <Empty>표시할 일정이 없어요.</Empty>)}
      <Pagination offset={offset} next={items.data?.next ?? null} onChange={setOffset} size={100} />
    </section>
  </main>;
}

export function CalendarHome({ mode }: { mode: 'calendar_today' | 'calendar_upcoming' | 'calendar_mini' }) {
  const today = seoulDate();
  const month = nextMonth(today, 0);
  const isToday = mode === 'calendar_today';
  const isMini = mode === 'calendar_mini';
  const items = useLoad<Events>(isMini ? undefined : eventsUrl({ from: isToday ? today : nextDay(today, 1), to: isToday ? today : nextDay(today, 30) }));
  return <section className="home-panel">
    <div className="section-head"><h2>{isMini ? Number(month.slice(5,7)) + '월 달력' : isToday ? '오늘 일정' : '다가오는 일정'}</h2>
      <a className="text-link" href={route('calendar')}><CalendarDays size={16} />캘린더</a></div>
    {isMini ? <MonthGrid month={month} selected={today} onSelect={day => { location.href = route('calendar?date=' + day); }} mini />
      : items.loading ? <Notice>불러오는 중…</Notice> : items.error ? <Notice error>{items.error}</Notice>
        : items.data?.items.length ? <EventRows items={items.data.items.slice(0, 4)} /> : <p className="muted">예정된 일정이 없어요.</p>}
  </section>;
}
