import { useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, LockKeyhole, Plus } from 'lucide-react';
import { seoulDate, seoulYear, spaces, type Space } from '../shared/catalog';
import type { Bootstrap, Section } from '../shared/types';
import { listPath, owner, useLoad, type RecordPage } from './client';
import { Empty, Notice, RecordList } from './components';
import { icons, newUrl, route } from './navigation';

export const sectionNames: Record<Section, string> = {
  yearly: '연간 목표', recent: '최근 기록', study: '진행 중인 학습', culture: '최근 감상', photography: '최근 추가한 사진',
  favorites: '고정 및 즐겨찾기', spaces: '나의 공간',
};
const shortcuts = ['memo','writing','study','culture','photography','yearly','personal','spaces'] as const;
const homeQuery: Record<Exclude<Section, 'yearly'>, Record<string, string | number>> = {
  recent: { sort: 'recent' }, study: { kind: 'study_project', state: '진행 중' }, culture: { kind: 'review', sort: 'date' },
  photography: { kind: 'photo' }, favorites: { favorite: 1 }, spaces: { kind: 'space', home: 1 },
};

export function Home({ boot }: { boot: Bootstrap }) {
  const date = new Date(seoulDate() + 'T00:00:00+09:00');
  return <div className="home">
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-meta"><span><LockKeyhole size={13} /> 비공개 작업실</span><time dateTime={seoulDate()}><CalendarDays size={14} />
        {new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' }).format(date)}</time></div>
      <div className="hero-content"><h1 id="hero-title">cw_b_site<span>.</span></h1>
        <p>생각과 취향, 하루의 흔적을 모아 두는 곳.</p>
        <div className="hero-actions"><a className="button primary" href={newUrl('memo')}><Plus size={18} />빠른 메모</a>
          <a className="button hero-secondary" href={newUrl('writing')}>새 글 쓰기<ArrowUpRight size={17} /></a></div>
      </div>
      <a href="#workspaces" className="hero-mark" aria-label="작업실 목록으로 이동"><ArrowDownRight size={22} /></a>
    </section>
    <section className="rooms-section" id="workspaces"><div className="section-head"><h2>나의 작업실</h2></div>
      <div className="shortcuts">{shortcuts.map(key => <RoomLink key={key} name={key} />)}</div>
    </section>
    <div className="home-grid">{boot.settings.sections.map(section => section === 'yearly'
      ? <YearWidget key={section} boot={boot} /> : <HomeSection key={section} section={section} />)}</div>
  </div>;
}

function RoomLink({ name }: { name: Space }) {
  const Icon = icons[name];
  return <a className="room-link" href={route(name)}><span className="room-icon"><Icon size={19} strokeWidth={1.65} /></span>
    <span><strong>{spaces[name][0]}</strong><small>{spaces[name][1]}</small></span><ArrowUpRight className="room-arrow" size={15} /></a>;
}

function HomeSection({ section }: { section: Exclude<Section, 'yearly'> }) {
  const data = useLoad<RecordPage>(listPath({ ...homeQuery[section], limit: section === 'spaces' ? 25 : 4 }));
  const items = data.data?.items.filter(item => section !== 'spaces' || item.details.show_home === '표시') ?? [];
  const href = route(section === 'recent' ? 'search' : section === 'favorites' ? 'search?favorite=1' : section);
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
