import { ArrowLeft, ArrowRight, Camera, Film, PenLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { dateLabel, useLoad } from './client';
import { Empty, Notice } from './components';
import { Prose } from './markdown';

type Item = { slug: string; kind: 'writing' | 'review' | 'photo'; title: string; body: string; image: boolean; published_at: string };
const tabs = [['','전체'], ['writing','글'], ['review','감상'], ['photo','사진']] as const;

export function PublicSite({ slug, themeToggle }: { slug?: string; themeToggle: ReactNode }) {
  const [kind, setKind] = useState<string>('');
  const [offset, setOffset] = useState(0);
  const selected = useLoad<Item>(slug ? '/api/public/' + slug : undefined);
  const page = useLoad<{ items: Item[]; next: number | null }>(!slug ? '/api/public?kind=' + kind + '&offset=' + offset : undefined);
  return <div className="public-site"><header className="public-header"><a href="/" className="public-brand">cw_b_site<span aria-hidden="true">.</span></a>{themeToggle}</header>
    <main className="public-main">{slug ? <>
      <a className="back" href="/"><ArrowLeft size={16} />공개 기록</a>
      {selected.loading && <Notice>불러오는 중…</Notice>}
      {selected.error && <Notice error>{selected.error}</Notice>}
      {selected.data && <article className="public-article"><p className="article-meta">{tabs.find(tab => tab[0] === selected.data?.kind)?.[1]} · {dateLabel(selected.data.published_at)}</p>
        <h1>{selected.data.title || '제목 없음'}</h1>
        {selected.data.image && <img src={'/api/public/' + slug + '/image'} alt={selected.data.title} />}
        <Prose publicMode text={selected.data.body} /></article>}
    </> : <>
      <header className="public-heading"><h1>공개 기록</h1></header>
      <div className="tabs">{tabs.map(([value, label]) => <button key={value} aria-pressed={value === kind} onClick={() => { setKind(value); setOffset(0); }}>{label}</button>)}</div>
      {page.loading && <Notice>불러오는 중…</Notice>}
      {page.error && <Notice error>{page.error}</Notice>}
      {!page.loading && !page.error && !page.data?.items.length && <Empty>공개된 기록이 없습니다.</Empty>}
      <div className={kind === 'photo' ? 'public-items public-photos' : 'public-items'}>{page.data?.items.map(item => {
        const Icon = item.kind === 'photo' ? Camera : item.kind === 'review' ? Film : PenLine;
        return <a className="public-item" href={'/public/' + item.slug} key={item.slug}>
          {item.image && <img src={'/api/public/' + item.slug + '/image'} alt="" loading="lazy" />}
          <span><small><Icon aria-hidden className={item.kind === 'review' ? 'category-icon culture-icon' : 'category-icon'} size={15} />{dateLabel(item.published_at)}</small><strong>{item.title || '제목 없음'}</strong>{item.body && <p>{item.body}</p>}</span><ArrowRight size={17} /></a>;
      })}</div>
      <div className="pagination">{offset > 0 && <button onClick={() => setOffset(Math.max(0, offset - 24))}>이전</button>}
        {page.data?.next != null && <button onClick={() => setOffset(page.data!.next!)}>다음</button>}</div>
    </>}</main>
  </div>;
}
