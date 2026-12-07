import { ArrowUpRight, BookOpen, ChevronRight, LogOut, Menu, Plus, Search, Trash2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { spaces, type Space } from '../shared/catalog';
import type { Bootstrap } from '../shared/types';
import { json, message, owner, request, useLoad } from './client';
import { Notice } from './components';
import { Calendar } from './calendar';
import { Home } from './home';
import { icons, newUrl, route } from './navigation';
import { PublicSite } from './public';
import { SettingsPage } from './settings';
import { initializeTheme, ThemeToggle } from './theme';
import '@fontsource-variable/noto-sans-kr';
import './style.css';

const LoginPage = lazy(() => import('./login').then(module => ({ default: module.LoginPage })));
const Room = lazy(() => import('./rooms').then(module => ({ default: module.Room })));
const EditorPage = lazy(() => import('./editor').then(module => ({ default: module.EditorPage })));

const path = location.pathname.split('/').filter(Boolean);
const home = '/app';
const initialTheme = initializeTheme();
const primary = ['memo','writing','study','culture','photography','yearly','calendar','spaces'] as const;

function Workspace() {
  const [menu, setMenu] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const menuFirstLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => { if (menu) menuFirstLink.current?.focus(); }, [menu]);
  const [search, setSearch] = useState('');
  const load = useLoad<Bootstrap>(owner + '/bootstrap');
  const [ready, setReady] = useState<Bootstrap>();
  useEffect(() => { if (load.data) setReady(load.data); }, [load.data]);
  useEffect(() => {
    const desktopSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); document.getElementById('top-search')?.focus();
      }
      if (menu && event.key === 'Escape') {
        setMenu(false);
        menuToggle.current?.focus();
      }
    };
    window.addEventListener('keydown', desktopSearch);
    return () => window.removeEventListener('keydown', desktopSearch);
  }, [menu]);
  const page = path[0] === 'app' ? path[1] ?? 'home' : 'home';
  const label = page in spaces ? spaces[page as Space][1] : ({ home: '홈', new: '새 기록', record: '기록', settings: '설정', calendar: '캘린더', search: '검색', trash: '휴지통' }[page] ?? '홈');
  const boot = load.data ?? ready;

  async function logout() {
    if (!confirm('로그아웃하면 이 브라우저에만 저장된 임시 초안이 삭제됩니다. 계속할까요?')) return;
    if (boot?.authMode === 'passkey') {
      try { await request('/api/passkey/logout', json('POST', {})); }
      catch (cause) { window.alert(message(cause)); return; }
    }
    try {
      Object.keys(localStorage).filter(key => key.startsWith('cw_b_site:draft:')).forEach(key => localStorage.removeItem(key));
    } catch { /* Browser storage is optional. */ }
    location.href = boot?.authMode === 'passkey' ? '/login' : '/cdn-cgi/access/logout';
  }
  function nav(name: keyof typeof icons, label: string, href: string) {
    const Icon = icons[name];
    return <a href={href} key={name} aria-current={page === name ? 'page' : undefined}><Icon size={17} strokeWidth={1.7} /><span>{label}</span>{name === 'public' && <ArrowUpRight size={13} />}</a>;
  }

  return <div className="workspace">
    {menu && <button className="mobile-scrim" onClick={() => { setMenu(false); menuToggle.current?.focus(); }} aria-label="탐색 닫기" />}
    <aside className={menu ? 'sidebar sidebar-open' : 'sidebar'} aria-label="작업실 탐색">
      <a className="brand" href={home} ref={menuFirstLink}><span className="brand-icon"><BookOpen size={19} strokeWidth={1.7} /></span><span>cw_b_site<span aria-hidden="true">.</span></span></a>
      <nav className="side-nav">
        {nav('home','홈',home)}
        {primary.map(name => nav(name, (name === 'calendar' ? '캘린더' : spaces[name][1]), route(name)))}
        <hr className="side-section" />
        {nav('public','공개 홈페이지','/')}{nav('settings','설정',route('settings'))}
        <a href={route('trash')} aria-current={page === 'trash' ? 'page' : undefined}><Trash2 size={17} strokeWidth={1.7} /><span>휴지통</span></a>
      </nav>
      <div className="sidebar-footer"><button className="side-logout" aria-label="로그아웃" title="로그아웃" onClick={() => void logout()}><LogOut size={16} /></button></div>
    </aside>
    <div className="work-area">
      <header className="topbar">
        <div className="breadcrumb"><button className="icon-button mobile-menu" ref={menuToggle} aria-expanded={menu} aria-label="탐색 열기" onClick={() => setMenu(!menu)}><Menu size={21} /></button>
          <a href={home}>작업실</a><ChevronRight size={13} /><span>{label}</span></div>
        <div className="top-actions"><form className="top-search" action={route('search')}><Search size={16} />
          <input id="top-search" name="q" type="search" aria-label="통합 검색" placeholder="기록 검색..." value={search} onChange={event => setSearch(event.target.value)} />
          <kbd>Ctrl K</kbd></form>
          <a className="icon-button mobile-search" href={route('search')} aria-label="통합 검색"><Search size={19} /></a>
          <ThemeToggle initial={initialTheme} />
          <a className="button primary top-new" aria-label="새 기록" href={newUrl('memo')}><Plus size={17} /><span>새 기록</span></a></div>
      </header>
      <div className="main-content">
        {!boot && load.loading && <Notice>작업실을 불러오는 중…</Notice>}
        {load.error && <Notice error>{load.error} <button onClick={load.refresh}>다시 시도</button></Notice>}
        {boot && (page === 'settings' ? <SettingsPage boot={boot} refresh={load.refresh} /> :
          page === 'calendar' ? <Calendar /> :
          page === 'record' || page === 'new' ? <Suspense fallback={<Notice>편집기를 불러오는 중…</Notice>}><EditorPage id={page === 'record' ? path[2] : undefined} boot={boot} /></Suspense> :
          page in spaces || page === 'search' || page === 'trash' ? <Suspense fallback={<Notice>기록을 불러오는 중…</Notice>}><Room name={page as Space | 'search' | 'trash'} boot={boot} /></Suspense> : <Home boot={boot} />)}
      </div>
    </div>
  </div>;
}
const container = document.getElementById('root');
if (container) createRoot(container).render((!path.length || path[0] === 'public') ? <PublicSite slug={path[1]} themeToggle={<ThemeToggle initial={initialTheme} />} /> : path[0] === 'login' ? <Suspense fallback={<Notice>로그인을 준비하는 중…</Notice>}><LoginPage themeToggle={<ThemeToggle initial={initialTheme} />} /></Suspense> : <Workspace />);
