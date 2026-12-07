import { useEffect, useRef, useState } from 'react';
import { CalendarDays, Camera, Film, LibraryBig, NotebookPen, PenLine, Plus, X } from 'lucide-react';
import { catalog } from '../shared/catalog';
import { download } from './client';
import { listDrafts } from './drafts';
import { newUrl, route } from './navigation';

const actions = [
  ['빠른 메모', NotebookPen, newUrl('memo')],
  ['새 글', PenLine, newUrl('writing')],
  ['감상 쓰기', Film, newUrl('review')],
  ['사진 추가', Camera, newUrl('photo')],
  ['탐구 노트', LibraryBig, newUrl('study_note')],
  ['일정 추가', CalendarDays, route('calendar?new=1')],
] as const;

export function CaptureMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className="button primary top-new" aria-label="새 기록" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Plus size={17} /><span>새 기록</span>
    </button>
    <dialog className="capture-menu" ref={dialog} aria-labelledby="capture-title" onClick={event => {
      if (event.target === event.currentTarget) dialog.current?.close();
    }}>
      <div className="capture-content">
        <header className="section-head"><h2 id="capture-title">새 기록</h2>
          <button className="icon-button" type="button" aria-label="새 기록 닫기" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
        <ul>{actions.map(([label, Icon, href]) => <li key={label}><a href={href}><Icon size={18} />{label}</a></li>)}</ul>
      </div>
    </dialog>
  </>;
}

export function DeviceDrafts() {
  const [drafts, setDrafts] = useState(listDrafts);
  useEffect(() => {
    const refresh = () => setDrafts(listDrafts());
    window.addEventListener('storage', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  if (!drafts.length) return null;
  return <details className="device-drafts" open>
    <summary>이 기기의 초안 <span>{drafts.length}</span></summary>
    <ul>{drafts.map(({ key, value: draft, href }) => {
      const item = draft.value;
      const title = item.title || String(item.details.topic ?? '') || item.body.trim().slice(0, 65) || catalog[item.kind].label + ' 초안';
      return <li key={key}><a href={href}><strong>{title}</strong><small>{catalog[item.kind].label} · 이어 쓰기</small></a>
        <button className="plain" type="button" aria-label={title + ' 초안 내려받기'} onClick={() => download(
          new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }), 'cw-b-site-draft-' + item.id + '.json')}>내려받기</button></li>;
    })}</ul>
  </details>;
}
