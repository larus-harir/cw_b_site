import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Images, Link2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { catalog } from '../shared/catalog';
import type { PublicPost } from '../shared/types';
import { dateLabel, message, useLoad } from './client';
import { Empty, Notice, Pagination } from './components';
import { Prose } from './markdown';

const tabs = [['','전체'], ['writing','글'], ['music','음악'], ['film','영화'], ['book','책'],
  ['photo','사진'], ['study','학습'], ['review','문화'], ['goal','연간 목표'], ['space_entry','기타']] as const;
const postPath = (slug: string) => '/public/' + slug;
const postAnchor = (slug: string) => 'post-' + slug;
const imagePath = (slug: string, index: number) => '/api/public/' + slug + '/image/' + index;
const postType = (item: PublicPost) => item.work_type || catalog[item.kind].label;
const itemTitle = (item: PublicPost) => item.title || item.work_title || (item.kind === 'photo' ? '사진' : '제목 없음');
type Feed = { items: PublicPost[]; types: string[]; next: number | null };

function feedSearch(kind: string, type: string, offset: number) {
  const values = new URLSearchParams();
  if (kind) values.set('kind', kind);
  if (kind === 'review' && type) values.set('type', type);
  if (offset) values.set('offset', String(offset));
  const query = values.toString();
  return query ? '?' + query : '';
}

function Gallery({ item }: { item: PublicPost }) {
  const [position, setPosition] = useState(0);
  const touchStart = useRef<number | undefined>(undefined);
  const images = item.images;
  if (!images.length) return null;
  function move(delta: number) {
    setPosition(value => Math.min(images.length - 1, Math.max(0, value + delta)));
  }
  return <div className="feed-gallery" data-multiple={images.length > 1} aria-label="게시물 이미지" onTouchStart={event => { touchStart.current = event.touches[0].clientX; }}
    onTouchCancel={() => { touchStart.current = undefined; }} onTouchEnd={event => {
      if (touchStart.current === undefined) return;
      const delta = event.changedTouches[0].clientX - touchStart.current;
      if (Math.abs(delta) > 45) move(delta < 0 ? 1 : -1);
      touchStart.current = undefined;
    }}>
    <img src={imagePath(item.slug, images[position])} alt={itemTitle(item) + (images.length > 1 ? ' · 이미지 ' + (position + 1) : '')}
      decoding="async" draggable={false} />
    {images.length > 1 && <div className="gallery-controls">
      <button className="icon-button" aria-label="이전 이미지" disabled={position === 0} onClick={() => move(-1)}><ChevronLeft size={18} /></button>
      <span role="status">{position + 1} / {images.length}</span>
      <button className="icon-button" aria-label="다음 이미지" disabled={position === images.length - 1} onClick={() => move(1)}><ChevronRight size={18} /></button>
    </div>}
  </div>;
}

function FeedTile({ item, href, onOpen }: { item: PublicPost; href: string; onOpen: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const excerpt = item.body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+] |\d+[.)] )\s*/gm, '')
    .replace(/[*_`~]/g, '').trim();
  const title = itemTitle(item);
  return <article className={'feed-tile' + (item.image ? ' feed-tile-image' : '')} id={postAnchor(item.slug)}>
    <a href={href} aria-label={title} onClick={onOpen}>
      {item.image && <div className="feed-cover">
        <img src={imagePath(item.slug, item.images[0] ?? 0)} alt="" loading="lazy" decoding="async" />
        {item.images.length > 1 && <span className="feed-image-count" title={item.images.length + '장'}><Images size={14} aria-hidden />{item.images.length}</span>}
      </div>}
      <div className="feed-tile-text">
        <p className="feed-type">{postType(item)}</p>
        <h2>{title}</h2>
        {!item.image && (excerpt || item.creator) && <p className="feed-excerpt">{excerpt || item.creator}</p>}
      </div>
    </a>
  </article>;
}

function Share({ slug }: { slug: string }) {
  const [status, setStatus] = useState('');
  const address = location.origin + postPath(slug);
  return <div className="field-line share-row">
    <button className="secondary" onClick={() => { void navigator.clipboard.writeText(address).then(() => setStatus('공유 주소를 복사했습니다.')).catch(cause => setStatus(message(cause))); }}>
      <Link2 size={16} />공유 주소 복사</button>
    {status && <span className="muted" role="status">{status}</span>}
  </div>;
}

type FeedPosition = { anchor: string; width: number; offsetTop: number };
const positionKey = (filters: string) => 'cw_b_site:feed:' + filters;

function rememberPosition(event: MouseEvent<HTMLAnchorElement>, slug: string, filters: string) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const anchor = postAnchor(slug);
  const tile = document.getElementById(anchor);
  if (!tile) return;
  const position: FeedPosition = { anchor, width: window.innerWidth, offsetTop: tile.getBoundingClientRect().top };
  window.history.replaceState({ ...window.history.state, feedPosition: position }, '');
  try { sessionStorage.setItem(positionKey(filters), JSON.stringify(position)); } catch { /* Position is optional. */ }
}

export function PublicSite({ slug, themeToggle }: { slug?: string; themeToggle: ReactNode }) {
  const params = new URLSearchParams(location.search);
  const [kind, setKind] = useState<string>(() => tabs.find(([value]) => params.get('kind') === value)?.[0] ?? '');
  const [workType, setWorkType] = useState(() => kind === 'review' ? (params.get('type') ?? '').slice(0, 60) : '');
  const [offset, setOffset] = useState(() => Math.floor(Math.max(0, Math.min(1_000_000, Number(params.get('offset')) || 0)) / 24) * 24);
  const filters = feedSearch(kind, workType, offset);
  const selected = useLoad<PublicPost>(slug ? '/api/public/' + slug : undefined);
  const page = useLoad<Feed>(!slug ? '/api/public?' + new URLSearchParams({ kind, offset: String(offset), type: workType }) : undefined);
  const item = selected.data;
  const [workTypes, setWorkTypes] = useState<string[]>([]);
  useEffect(() => { if (page.data) setWorkTypes(page.data.types); }, [page.data]);
  const restore = useRef(!slug);
  useLayoutEffect(() => {
    if (slug || !restore.current || !page.data) return;
    restore.current = false;
    const hash = location.hash.slice(1);
    const fromHistory = performance.getEntriesByType('navigation').some(entry => (entry as PerformanceNavigationTiming).type === 'back_forward');
    let position: FeedPosition | undefined = fromHistory ? history.state?.feedPosition : undefined;
    if (hash) {
      try { position = JSON.parse(sessionStorage.getItem(positionKey(filters)) ?? 'null') ?? undefined; } catch { /* Use the anchor. */ }
    }
    const tile = document.getElementById(hash || position?.anchor || '');
    if (tile) {
      const offsetTop = position?.anchor === tile.id && Math.abs(position.width - window.innerWidth) < 40 ? position.offsetTop : 16;
      window.scrollTo(0, window.scrollY + tile.getBoundingClientRect().top - offsetTop);
    }
  }, [filters, page.data, slug]);
  useEffect(() => {
    if (!slug) window.history.replaceState(window.history.state, '', location.pathname + filters + (restore.current ? location.hash : ''));
  }, [filters, page.data, slug]);

  function changeFilters(nextKind: string, nextType = '', nextOffset = 0) {
    restore.current = false;
    window.history.replaceState(null, '', location.pathname + feedSearch(nextKind, nextType, nextOffset));
    setKind(nextKind); setWorkType(nextType); setOffset(nextOffset);
    window.scrollTo(0, 0);
  }

  return <div className={'public-site' + (slug ? ' public-detail' : '')}><header className="public-header">
    <a href="/" className="public-brand">cw_b_site<span aria-hidden="true">.</span></a>
    <nav className="public-header-actions" aria-label="공개 사이트 메뉴"><a className="text-link" href="/app">작업실<ArrowUpRight size={14} /></a>{themeToggle}</nav>
  </header><main className="public-main">{slug ? <>
    <a className="back" href={'/' + filters + '#' + postAnchor(slug)}><ArrowLeft size={16} />공개 기록</a>
    {selected.loading && <Notice>불러오는 중…</Notice>}
    {selected.error && <Notice error>{selected.error}</Notice>}
    {item && <article className="public-article">
      <p className="article-meta">{postType(item)} · <time dateTime={item.published_at}>{dateLabel(item.published_at)}</time></p>
      <h1>{itemTitle(item)}</h1>
      {(item.work_title && item.work_title !== item.title || item.creator) && <p className="feed-creator">
        {[item.work_title !== item.title && item.work_title, item.creator].filter(Boolean).join(' · ')}</p>}
      <Gallery item={item} />
      <Prose publicMode publicSlug={item.slug} text={item.body} />
      <Share slug={item.slug} />
    </article>}
  </> : <>
    <header className="public-heading"><h1>공개 기록</h1></header>
    <div className="tabs public-tabs" role="group" aria-label="공개 기록 유형">{tabs.map(([value, label]) => <button key={value} aria-pressed={value === kind}
      onClick={() => changeFilters(value)}>{label}</button>)}</div>
    {kind === 'review' && (workTypes.length > 0 || workType) && <label className="feed-filter">작품 유형
      <select value={workType} onChange={event => changeFilters(kind, event.target.value)}>
        <option value="">전체 작품</option>{[...new Set([...workTypes, ...(workType ? [workType] : [])])].map(type => <option key={type}>{type}</option>)}
      </select>
    </label>}
    {page.loading && <Notice>불러오는 중…</Notice>}
    {page.error && <Notice error>{page.error} <button onClick={page.refresh}>다시 시도</button></Notice>}
    {!page.loading && !page.error && !page.data?.items.length && <Empty>공개된 기록이 없습니다.</Empty>}
    <div className="public-feed">{page.data?.items.map(item => <FeedTile key={item.slug} item={item} href={postPath(item.slug) + filters}
      onOpen={event => rememberPosition(event, item.slug, filters)} />)}</div>
    <Pagination offset={offset} next={page.data?.next ?? null} size={24} onChange={next => changeFilters(kind, workType, next)} />
  </>}</main></div>;
}
