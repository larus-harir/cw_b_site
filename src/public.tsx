import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Link2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { catalog } from '../shared/catalog';
import type { PublicPost } from '../shared/types';
import { dateLabel, message, useLoad } from './client';
import { Empty, Notice, Pagination } from './components';
import { Prose } from './markdown';

const tabs = [['','전체'], ['writing','글'], ['review','문화'], ['photo','사진'], ['study','학습'], ['goal','연간 목표'], ['space_entry','기타']] as const;
const postPath = (slug: string) => '/public/' + slug;
function feedSearch(kind: string, type: string, offset: number) {
  const values = new URLSearchParams();
  if (kind) values.set('kind', kind);
  if (kind === 'review' && type) values.set('type', type);
  if (offset) values.set('offset', String(offset));
  const query = values.toString();
  return query ? '?' + query : '';
}
const postType = (item: PublicPost) => item.work_type || catalog[item.kind].label;
const itemTitle = (item: PublicPost) => item.title || item.work_title || (item.kind === 'photo' ? '사진' : '제목 없음');

function Gallery({ item, href }: { item: PublicPost; href?: string }) {
  const [position, setPosition] = useState(0);
  const [touchStart, setTouchStart] = useState<number>();
  const inline = new Set(!href ? [...item.body.matchAll(/!\[[^\]]*\]\(\/api\/public\/[\da-f-]{36}\/image\/(\d+)(?:[\s)])/gi)]
    .map(match => Number(match[1])) : []);
  const images = item.images.filter(index => !inline.has(index));
  if (!images.length) return null;
  const shown = images[position] ?? images[0];
  const image = <img src={'/api/public/' + item.slug + '/image/' + shown}
    alt={itemTitle(item) + (images.length > 1 ? ' · 이미지 ' + (position + 1) : '')}
    loading="lazy" decoding="async" draggable={false} />;
  return <div className="feed-gallery" aria-label="게시물 이미지" onTouchStart={event => setTouchStart(event.touches[0].clientX)}
    onTouchEnd={event => {
      if (touchStart === undefined) return;
      const delta = event.changedTouches[0].clientX - touchStart;
      if (Math.abs(delta) > 45) setPosition(value => Math.min(images.length - 1, Math.max(0, value + (delta < 0 ? 1 : -1))));
      setTouchStart(undefined);
    }}>
    {href ? <a href={href}>{image}</a> : image}
    {images.length > 1 && <div className="gallery-controls">
      <button className="icon-button" aria-label="이전 이미지" disabled={position === 0} onClick={() => setPosition(position - 1)}><ChevronLeft size={18} /></button>
      <span role="status">{position + 1} / {images.length}</span>
      <button className="icon-button" aria-label="다음 이미지" disabled={position === images.length - 1} onClick={() => setPosition(position + 1)}><ChevronRight size={18} /></button>
    </div>}
  </div>;
}

function WorkInfo({ item }: { item: PublicPost }) {
  const title = item.work_title && item.work_title !== item.title ? item.work_title : '';
  return (title || item.creator) && <p className="feed-creator">{[title, item.creator].filter(Boolean).join(' · ')}</p>;
}

function FeedItem({ item, href }: { item: PublicPost; href: string }) {
  const excerpt = item.body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+] |\d+[.)] )\s*/gm, '')
    .replace(/[*_`~]/g, '').trim();
  const short = excerpt.length > 220 ? excerpt.slice(0, 220).trimEnd() + '…' : excerpt;
  const text = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const element = text.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setClipped(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [short]);
  return <article className="feed-item">
    <p className="article-meta">{postType(item)} · <time dateTime={item.published_at}>{dateLabel(item.published_at)}</time></p>
    <Gallery item={item} href={href} />
    <h2><a href={href}>{itemTitle(item)}</a></h2>
    <WorkInfo item={item} />
    {short && <p className="feed-excerpt" ref={text}>{short}</p>}
    {(clipped || excerpt.length > 220 || item.body.length >= 650) && <a className="text-link feed-more" href={href} aria-label={itemTitle(item) + ' 더보기'}>더보기<ArrowUpRight size={14} /></a>}
  </article>;
}

function Share({ slug }: { slug: string }) {
  const [status, setStatus] = useState('');
  const address = location.origin + postPath(slug);
  return <div className="field-line share-row">
    <button className="secondary" onClick={() => { void navigator.clipboard.writeText(address).then(() => setStatus('공유 주소를 복사했습니다.')).catch(cause => setStatus(message(cause))); }}>
      <Link2 size={16} />공유 주소 복사</button>
    <a className="text-link" href={address}>이 게시물의 주소</a>
    {status && <span className="muted" role="status">{status}</span>}
  </div>;
}

export function PublicSite({ slug, themeToggle }: { slug?: string; themeToggle: ReactNode }) {
  const params = new URLSearchParams(location.search);
  const [kind, setKind] = useState<string>(() => tabs.find(([value]) => params.get('kind') === value)?.[0] ?? '');
  const [workType, setWorkType] = useState(() => kind === 'review' ? (params.get('type') ?? '').slice(0, 60) : '');
  const [offset, setOffset] = useState(() => Math.floor(Math.max(0, Math.min(1_000_000, Number(params.get('offset')) || 0)) / 24) * 24);
  const filters = feedSearch(kind, workType, offset);
  useEffect(() => {
    if (!slug) window.history.replaceState(window.history.state, '', location.pathname + filters);
  }, [filters, slug]);
  const selected = useLoad<PublicPost>(slug ? '/api/public/' + slug : undefined);
  const page = useLoad<{ items: PublicPost[]; types: string[]; next: number | null }>(!slug ? '/api/public?' +
    new URLSearchParams({ kind, offset: String(offset), type: workType }) : undefined);
  const item = selected.data;
  return <div className="public-site"><header className="public-header">
    <a href="/" className="public-brand">cw_b_site<span aria-hidden="true">.</span></a>
    <nav className="public-header-actions" aria-label="공개 사이트 메뉴"><a className="text-link" href="/app">작업실<ArrowUpRight size={14} /></a>{themeToggle}</nav>
  </header><main className="public-main">{slug ? <>
    <a className="back" href={'/' + filters}><ArrowLeft size={16} />공개 기록</a>
    {selected.loading && <Notice>불러오는 중…</Notice>}
    {selected.error && <Notice error>{selected.error}</Notice>}
    {item && <article className="public-article">
      <p className="article-meta">{postType(item)} · <time dateTime={item.published_at}>{dateLabel(item.published_at)}</time></p>
      <h1>{itemTitle(item)}</h1>
      <WorkInfo item={item} />
      <Gallery item={item} />
      <Prose publicMode publicSlug={item.slug} text={item.body} />
      <Share slug={item.slug} />
    </article>}
  </> : <>
    <header className="public-heading"><h1>공개 기록</h1></header>
    <div className="tabs" aria-label="공개 기록 유형">{tabs.map(([value, label]) => <button key={value} aria-pressed={value === kind}
      onClick={() => { setKind(value); setWorkType(''); setOffset(0); }}>{label}</button>)}</div>
    {kind === 'review' && (Boolean(page.data?.types.length) || workType) && <label className="feed-filter">작품 유형
      <select value={workType} onChange={event => { setWorkType(event.target.value); setOffset(0); }}>
        <option value="">전체 작품</option>{(page.data?.types ?? [workType]).map(type => <option key={type}>{type}</option>)}
      </select>
    </label>}
    {page.loading && <Notice>불러오는 중…</Notice>}
    {page.error && <Notice error>{page.error} <button onClick={page.refresh}>다시 시도</button></Notice>}
    {!page.loading && !page.error && !page.data?.items.length && <Empty>공개된 기록이 없습니다.</Empty>}
    <div className="public-feed">{page.data?.items.map(item => <FeedItem key={item.slug} item={item} href={postPath(item.slug) + filters} />)}</div>
    <Pagination offset={offset} next={page.data?.next ?? null} size={24} onChange={next => { setOffset(next); window.scrollTo(0, 0); }} />
  </>}</main></div>;
}
