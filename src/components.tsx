import { ArrowRight, ChevronLeft, ChevronRight, FileText, Pin, Search, Star } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { catalog } from '../shared/catalog';
import type { RecordSummary, Visibility } from '../shared/types';
import { assetUrl, dateLabel, listPath, type RecordPage, useLoad } from './client';
import { editUrl } from './navigation';

export function Notice({ children, error = false, tone = 'neutral' }: {
  children: ReactNode; error?: boolean; tone?: 'neutral' | 'success' | 'warning';
}) {
  return <div className={error ? 'notice error' : 'notice notice-' + tone} role={error ? 'alert' : 'status'}>{children}</div>;
}
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><FileText aria-hidden size={22} /><p>{children}</p>{action}</div>;
}
export const scopeLabel = (visibility?: Visibility | null) => visibility === 'public' ? '공개' : visibility === 'unlisted' ? '링크 공개' : '비공개';
export function RecordVisibility({ visibility, paused }: { visibility?: Visibility | null; paused?: boolean }) {
  return <small className="record-visibility" data-scope={visibility ?? 'private'}>{scopeLabel(visibility)}{visibility && paused ? ' · 게시 중지' : ''}</small>;
}
export function RecordList({ items, gallery = false, excerpts = false }: { items: RecordSummary[]; gallery?: boolean; excerpts?: boolean }) {
  return <div className={gallery ? 'gallery' : 'record-list'}>{items.map(item => {
    const file = item.assets.find(asset => asset.mime.startsWith('image/'));
    return <a className={gallery ? 'gallery-item' : 'record-row'} href={editUrl(item.id)} key={item.id}>
      {gallery && (file ? <img className="gallery-photo" src={assetUrl(file.id, true)} alt={item.title} loading="lazy" />
        : <span className="gallery-photo no-photo"><FileText /></span>)}
      <span className="record-text"><strong>{item.kind === 'space' && item.details.icon ? String(item.details.icon) + ' ' : ''}{item.title || item.related_title || (item.kind === 'memo' && item.body.trim().slice(0, 48)) || '제목 없음'}</strong>
        <span>{catalog[item.kind].label} · {dateLabel(item.happened_on ?? item.updated_at)}
          {item.tags.length ? ' · ' + item.tags.slice(0, 3).map(tag => '#' + tag).join(' ') : ''}</span>
        {excerpts && (item.snippet || item.body) && <span className="record-excerpt">{item.snippet || item.body}</span>}</span>
      {catalog[item.kind].publish && !item.deleted_at && <RecordVisibility visibility={item.publication_visibility} paused={Boolean(item.publication_paused)} />}
      {item.pinned && <Pin size={15} aria-label="고정됨" />}{item.favorite && <Star size={15} aria-label="즐겨찾기" />}
      {!gallery && <ArrowRight aria-hidden size={16} className="row-arrow" />}
    </a>;
  })}</div>;
}
export function Pagination({ offset, next, onChange, size = 30 }: { offset: number; next: number | null; size?: number; onChange: (offset: number) => void }) {
  if (!offset && next === null) return null;
  return <nav className="pagination" aria-label="목록 페이지"><button type="button" disabled={!offset} onClick={() => onChange(Math.max(0, offset - size))}><ChevronLeft size={16} />이전</button>
    <button type="button" disabled={next === null} onClick={() => next !== null && onChange(next)}>다음<ChevronRight size={16} /></button></nav>;
}

export function RecordPicker({ label, value, onChange, kind, excluded, required, id, invalid }: {
  label: string; value: string; onChange: (id: string, label: string) => void;
  kind?: string; excluded?: string[]; required?: boolean; id?: string; invalid?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const result = useLoad<RecordPage>(open ? listPath({ q: query, kind, limit: 20 }) : undefined);
  const selected = useLoad<RecordSummary>(value ? '/api/owner/records/' + value : undefined);
  const options = result.data?.items.filter(item => !excluded?.includes(item.id) && item.id !== value) ?? [];
  return <div className="picker">
    <span className="field-label">{label}{required ? ' *' : ''}</span>
    <div className="field-line">
      <button id={id} type="button" className="secondary" aria-invalid={invalid || undefined} aria-expanded={open} onClick={() => setOpen(!open)}><Search size={14} />{selected.data ? (selected.data.title || '제목 없음') : value ? '연결된 기록' : label + ' 선택'}</button>
      {value && <button type="button" className="plain" onClick={() => onChange('', '')}>해제</button>}
    </div>
    {open && <div className="picker-options">
      <input aria-label={label + ' 검색'} placeholder="기록 검색" value={query} onChange={event => setQuery(event.target.value)} />
      {result.loading && <small>불러오는 중…</small>}
      {result.error && <Notice error>{result.error}</Notice>}
      {!result.loading && !options.length && <small>선택할 기록이 없습니다.</small>}
      {options.map(item => <button key={item.id} type="button" className="plain" onClick={() => { onChange(item.id, item.title); setOpen(false); setQuery(''); }}>
        {item.title || '제목 없음'} <small>· {catalog[item.kind].label}</small>
      </button>)}
    </div>}
  </div>;
}
