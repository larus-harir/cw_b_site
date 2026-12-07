import { ArrowDown, ArrowUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { homeSections } from '../shared/catalog';
import type { Section } from '../shared/types';
import { json, message, owner, request } from './client';
import { Notice } from './components';

export const sectionNames: Record<Section, string> = {
  yearly: '연간 목표', recent: '최근 기록', study: '진행 중인 학습', culture: '최근 감상', photography: '최근 추가한 사진',
  favorites: '고정 및 즐겨찾기', spaces: '기타', calendar_today: '오늘 일정', calendar_upcoming: '다가오는 일정', calendar_mini: '미니 캘린더',
};
const calendarFirst: Section[] = ['calendar_mini', 'calendar_today', 'calendar_upcoming'];

export function HomeLayoutFields({ sections, onChange }: { sections: Section[]; onChange: (sections: Section[]) => void }) {
  const ordered = [...sections, ...homeSections.filter(section => !sections.includes(section))];

  function move(index: number, direction: number) {
    const to = index + direction;
    if (index < 0 || to < 0 || to >= sections.length) return;
    const next = [...sections];
    [next[index], next[to]] = [next[to], next[index]];
    onChange(next);
  }

  return <div className="home-layout-fields">
    <div className="field-line"><button type="button" className="secondary" onClick={() => onChange([...calendarFirst, ...sections.filter(section => !calendarFirst.includes(section))])}>캘린더 맨 위로</button>
      <button type="button" className="secondary" onClick={() => onChange(['calendar_mini', 'yearly', ...sections.filter(section =>
        section !== 'calendar_mini' && section !== 'yearly')])}>캘린더와 목표 먼저</button></div>
    {ordered.map(section => {
      const index = sections.indexOf(section);
      return <div className="setting-row" key={section}><label className="checkbox">
        <input type="checkbox" checked={index >= 0} onChange={() => onChange(index >= 0
          ? sections.filter(item => item !== section) : [...sections, section])} />{sectionNames[section]}</label>
        <button type="button" className="icon-button" disabled={index <= 0} aria-label={sectionNames[section] + ' 위로'} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" disabled={index < 0 || index === sections.length - 1} aria-label={sectionNames[section] + ' 아래로'} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
      </div>;
    })}
  </div>;
}

export function DashboardLayout({ sections, onSave }: { sections: Section[]; onSave: (sections: Section[]) => void }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(sections);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function save() {
    setBusy(true); setError('');
    try {
      await request(owner + '/settings/home', json('PUT', { sections: draft }));
      onSave(draft); setOpen(false); setSaved(true);
      requestAnimationFrame(() => {
        toggle.current?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      });
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <section className="dashboard-layout" aria-label="홈 배치">
    <button ref={toggle} className="plain" aria-expanded={open} onClick={() => {
      setOpen(!open);
      setDraft(sections);
      setSaved(false);
      setError('');
    }}>홈 배치</button>
    {saved && <span className="muted" role="status">홈 배치를 저장했습니다.</span>}
    {open && <fieldset className="editor-panel" disabled={busy}>
      <HomeLayoutFields sections={draft} onChange={setDraft} />
      {error && <Notice error>{error}</Notice>}
      <div className="field-line"><button className="primary" onClick={() => void save()}>{busy ? '저장 중…' : '배치 저장'}</button>
        <button onClick={() => setOpen(false)}>취소</button></div>
    </fieldset>}
  </section>;
}
