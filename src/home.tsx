import { useState } from 'react';
import { ArrowRight, CalendarDays, Plus } from 'lucide-react';
import { catalog, kindList, seoulDate, seoulYear } from '../shared/catalog';
import type { Bootstrap, Section } from '../shared/types';
import { listPath, message, owner, useLoad, type RecordPage } from './client';
import { Empty, Notice, RecordList } from './components';
import { DeviceDrafts } from './capture';
import { Calendar, CalendarHome } from './calendar';
import { DashboardLayout, sectionNames } from './home-layout';
import { dashboardYear, rememberGoalYear } from './goal-navigation';
import { editUrl, newUrl, route } from './navigation';

type CalendarSection = 'calendar_today' | 'calendar_upcoming' | 'calendar_mini';
type RecordSection = Exclude<Section, 'yearly' | CalendarSection>;
const activeKinds = kindList.filter(kind => catalog[kind].space !== 'personal').join(',');
const homeQuery: Record<RecordSection, Record<string, string | number>> = {
  recent: { kind: activeKinds, sort: 'recent' }, study: { kind: 'study_project', state: '진행 중' }, culture: { kind: 'review', sort: 'date' },
  photography: { kind: 'photo' }, favorites: { kind: activeKinds, favorite: 1 }, spaces: { kind: 'space', home: 1 },
};

export function Home({ boot }: { boot: Bootstrap }) {
  const [sections, setSections] = useState(boot.settings.sections);
  const [calendarRevision, setCalendarRevision] = useState(0);
  const date = new Date(seoulDate() + 'T00:00:00+09:00');
  return <div className="home">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-content">
        <time className="hero-date" dateTime={seoulDate()}><CalendarDays size={15} />
          {new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' }).format(date)}</time>
        <h1 id="hero-title">cw_b_site</h1>
      </div>
      <div className="hero-actions"><a className="button primary" href={newUrl('memo')}><Plus size={18} />빠른 메모</a></div>
    </section>
    <DeviceDrafts />
    <DashboardLayout sections={sections} onSave={setSections} />
    <div className="home-grid">{sections.map(section => section === 'yearly'
      ? <YearWidget key={section} boot={boot} /> : section === 'calendar_mini'
        ? <Calendar key={section} compact onChange={() => setCalendarRevision(value => value + 1)} />
        : section === 'calendar_today' || section === 'calendar_upcoming'
          ? <CalendarHome key={section} mode={section} revision={calendarRevision} /> : <HomeSection key={section} section={section} />)}</div>
  </div>;
}

function HomeSection({ section }: { section: RecordSection }) {
  const data = useLoad<RecordPage>(listPath({ ...homeQuery[section], limit: section === 'spaces' ? 25 : 4 }));
  const items = data.data?.items.filter(item => section !== 'spaces' || item.details.show_home === '표시') ?? [];
  const href = route(section === 'recent' ? 'search' : section === 'favorites' ? 'search?favorite=1' : section);
  if (data.data && !items.length && !['recent','study'].includes(section)) return null;
  return <section className="home-panel">
    <div className="section-head"><h2>{sectionNames[section]}</h2><a className="text-link" href={href}>전체 보기<ArrowRight size={15} /></a></div>
    {data.loading && <Notice>불러오는 중…</Notice>}
    {data.error && <Notice error>{data.error}</Notice>}
    {!data.loading && !data.error && (items.length ? <RecordList items={items} gallery={section === 'photography'} /> :
      <Empty action={section === 'recent' ? <a className="text-link" href={newUrl('memo')}>첫 기록 남기기<ArrowRight size={15} /></a> : undefined}>
        {section === 'recent' ? '아직 작성한 기록이 없어요.' : '표시할 기록이 없어요.'}</Empty>)}
  </section>;
}

function YearWidget({ boot }: { boot: Bootstrap }) {
  const current = seoulYear();
  const [year, setYear] = useState(() => dashboardYear(boot));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const years = [...new Set([current, year, ...boot.years])].sort((a,b) => b-a);
  const progress = useLoad<RecordPage>(listPath({ kind: 'goal', state: '진행 중', year, limit: 4, sort: 'goal' }));
  const planned = useLoad<RecordPage>(progress.data && !progress.data.items.length ? listPath({ kind: 'goal', state: '예정', year, limit: 4, sort: 'goal' }) : undefined);
  const metrics = useLoad<{ goals: { total: number; complete: number; progress: number };
    categories: { id: string; name: string; count: number }[] }>(owner + '/metrics?year=' + year);
  const items = progress.data?.items.length ? progress.data.items : planned.data?.items ?? [];
  const goals = metrics.data?.goals;

  async function chooseYear(next: number) {
    setBusy(true); setError('');
    try { await rememberGoalYear(next); setYear(next); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <section className="home-panel year-panel">
    <div className="section-head"><h2>{year}년 목표</h2><a className="text-link" href={route('yearly?year=' + year)}>전체 목표<ArrowRight size={15} /></a></div>
    {years.length > 1 && <select className="home-year-select" aria-label="홈 목표 연도" value={year} disabled={busy}
      onChange={event => void chooseYear(Number(event.target.value))}>
      {years.map(value => <option key={value} value={value}>{value === current ? value + '년 (올해)' : value + '년'}</option>)}
    </select>}
    {(progress.loading || planned.loading || metrics.loading) && <Notice>목표를 불러오는 중…</Notice>}
    {(error || progress.error || planned.error || metrics.error) && <Notice error>{error || progress.error || planned.error || metrics.error}</Notice>}
    {goals && <>
      <div className="year-summary"><strong>{goals.progress}<span>%</span></strong><span>전체 {goals.total}개 · 완료 {goals.complete}개</span></div>
      <progress value={goals.progress} max={100} aria-label="연간 진행률" />
      {!!metrics.data?.categories.length && <details className="editor-details year-categories">
        <summary>목표 분야 {metrics.data.categories.length}개</summary>
        <ul>{metrics.data.categories.map(category => <li key={category.id}>
          <a className="text-link" href={route('yearly?' + new URLSearchParams({ year: String(year), category: category.id }))}>{category.name} {category.count}개</a>
        </li>)}</ul>
      </details>}
      {items.length ? <ul className="calendar-events year-status">{items.map(item => <li key={item.id}>
        <a className="calendar-event-title" href={editUrl(item.id)}>{item.title}</a>
        <span>{[boot.categories.find(category => category.id === item.category_id)?.name, item.details.status].filter(Boolean).join(' · ')}</span>
      </li>)}</ul> : !progress.loading && !planned.loading && <p className="muted">{goals.total ? '진행 중이거나 예정된 목표가 없어요.' : '등록된 연간 목표가 없어요.'}</p>}
    </>}
  </section>;
}
