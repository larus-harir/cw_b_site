import { useState } from 'react';
import { ArrowRight, CalendarDays, Plus } from 'lucide-react';
import { catalog, kindList, seoulDate, seoulYear } from '../shared/catalog';
import type { Bootstrap, Section } from '../shared/types';
import { listPath, owner, useLoad, type RecordPage } from './client';
import { Empty, Notice, RecordList } from './components';
import { CalendarHome } from './calendar';
import { newUrl, route } from './navigation';

export const sectionNames: Record<Section, string> = {
  yearly: '연간 목표', recent: '최근 기록', study: '진행 중인 학습', culture: '최근 감상', photography: '최근 추가한 사진',
  favorites: '고정 및 즐겨찾기', spaces: '기타', calendar_today: '오늘 일정', calendar_upcoming: '다가오는 일정', calendar_mini: '미니 캘린더',
};
type CalendarSection = 'calendar_today' | 'calendar_upcoming' | 'calendar_mini';
type RecordSection = Exclude<Section, 'yearly' | CalendarSection>;
const activeKinds = kindList.filter(kind => catalog[kind].space !== 'personal').join(',');
const homeQuery: Record<RecordSection, Record<string, string | number>> = {
  recent: { kind: activeKinds, sort: 'recent' }, study: { kind: 'study_project', state: '진행 중' }, culture: { kind: 'review', sort: 'date' },
  photography: { kind: 'photo' }, favorites: { kind: activeKinds, favorite: 1 }, spaces: { kind: 'space', home: 1 },
};

export function Home({ boot }: { boot: Bootstrap }) {
  const date = new Date(seoulDate() + 'T00:00:00+09:00');
  return <div className="home">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-content">
        <time className="hero-date" dateTime={seoulDate()}><CalendarDays size={15} />
          {new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' }).format(date)}</time>
        <h1 id="hero-title">cw_b_site</h1>
      </div>
      <div className="hero-actions"><a className="button primary" href={newUrl('memo')}><Plus size={18} />빠른 메모</a>
        <a className="button secondary" href={newUrl('writing')}>새 글 쓰기</a>
        <a className="button secondary" href={route('calendar?new=1')}>일정 추가</a></div>
    </section>
    <div className="home-grid">{boot.settings.sections.map(section => section === 'yearly'
      ? <YearWidget key={section} boot={boot} /> : section === 'calendar_today' || section === 'calendar_upcoming' || section === 'calendar_mini'
        ? <CalendarHome key={section} mode={section} /> : <HomeSection key={section} section={section} />)}</div>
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
  const [year, setYear] = useState(current);
  const years = [...new Set([current, ...boot.years])].sort((a,b) => b-a);
  const goals = useLoad<RecordPage>(listPath({ kind: 'goal', year, limit: 2, sort: 'goal' }));
  const metrics = useLoad<{ goals: { active: number; complete: number; progress: number } }>(owner + '/metrics?year=' + year);
  const percent = metrics.data?.goals.progress ?? 0;
  return <section className="home-panel year-panel">
    <div className="section-head"><h2>{year}년 목표</h2><a className="text-link" href={route('yearly?year=' + year)}>연간 기록<ArrowRight size={15} /></a></div>
    {years.length > 1 && <select className="home-year-select" aria-label="홈 목표 연도" value={year} onChange={event => setYear(Number(event.target.value))}>
      {years.map(value => <option key={value} value={value}>{value === current ? value + '년 (올해)' : value + '년'}</option>)}
    </select>}
    {goals.loading && <Notice>목표를 불러오는 중…</Notice>}
    {(goals.error || metrics.error) && <Notice error>{goals.error || metrics.error}</Notice>}
    {goals.data && metrics.data && <>
      <div className="year-summary"><strong>{percent}<span>%</span></strong><span>{metrics.data?.goals.complete ?? 0} / {metrics.data?.goals.active ?? 0} 완료</span></div>
      <progress value={percent} max={100} aria-label="연간 진행률" />
      <div className="year-status">{goals.data.items.length ? <RecordList items={goals.data.items.slice(0, 2)} /> : <p className="muted">등록된 연간 목표가 없어요.</p>}</div>
    </>}
  </section>;
}
