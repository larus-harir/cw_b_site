import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Trash2, Upload } from 'lucide-react';
import { spaces, type Space } from '../shared/catalog';
import { publicCategories, type PublicCategory, type PublicHome } from '../shared/public-feed';
import type { Bootstrap } from '../shared/types';
import { dateLabel, download, fetchChecked, json, message, owner, request, useLoad } from './client';
import { Notice } from './components';
import { HomeLayoutFields } from './home-layout';

const backupTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
const AddPasskeyButton = lazy(() => import('./login').then(module => ({ default: module.AddPasskeyButton })));

export function SettingsPage({ boot, refresh }: { boot: Bootstrap; refresh: () => void }) {
  useEffect(() => {
    if (location.hash === '#public-site' || location.hash === '#storage-backup') {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
    }
  }, []);
  const [settings, setSettings] = useState(boot.settings);
  const [categorySpace, setCategorySpace] = useState<Space>('culture');
  const [categoryId, setCategoryId] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [oldTag, setOldTag] = useState('');
  const [newTag, setNewTag] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [backupFile, setBackupFile] = useState<File>();
  const [restore, setRestore] = useState<{ createdAt: string; records: number; events: number; files: number }>();
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [storageCheck, setStorageCheck] = useState(0);
  const storage = useLoad<{ files: number; bytes: number; measuredAt: string | null; warningBytes: number; limitBytes: number }>(
    owner + '/storage' + (storageCheck ? '?refresh=1&check=' + storageCheck : ''));
  const usage = storage.data;
  const gigabytes = (bytes: number) => (bytes / 1_000_000_000).toLocaleString('ko-KR', {
    maximumFractionDigits: bytes < 10_000_000 ? 6 : 2,
  }) + 'GB';
  const backups = useLoad<{ id: string; channel: string; status: string; message: string; created_at: string }[]>(owner + '/backup-status');
  async function run(callback: () => Promise<void>) {
    setError(''); setStatus(''); setBusy(true);
    try { await callback(); }
    catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }
  async function importFile(confirmed: boolean) {
    if (!backupFile) return;
    await run(async () => {
      const preview = await request<typeof restore>(owner + '/restore', { method: 'POST', body: backupFile,
        headers: { 'Content-Type': 'application/zip', ...(confirmed ? { 'X-Restore-Confirm': 'restore-empty' } : {}) } });
      setRestore(preview); backups.refresh();
      if (confirmed) {
        setBackupFile(undefined); setRestore(undefined); refresh(); storage.refresh();
        try { setSettings((await request<Bootstrap>(owner + '/bootstrap')).settings); }
        catch { setStatus('복원했습니다. 설정 화면을 새로고침해 주세요.'); return; }
        setStatus('데이터와 파일 복원을 완료했습니다.');
      }
    });
  }
  return <div className="settings-page">
    <header className="page-heading"><h1>설정</h1></header>
    {boot.authMode === 'passkey' && <Suspense><AddPasskeyButton /></Suspense>}
    {error && <Notice error>{error}</Notice>}{status && <Notice>{status}</Notice>}
    <div className="field-line settings-shortcuts"><a className="button secondary" href="/app/trash"><Trash2 size={16} />휴지통</a>
      <a className="button secondary" href="#storage-backup">백업 및 복원</a></div>
    <section className="editor-panel"><h2>홈 섹션</h2>
      <HomeLayoutFields sections={settings.sections} onChange={sections => setSettings({ ...settings, sections })} />
      <h3 id="public-site">공개 사이트</h3><label className="checkbox"><input type="checkbox" checked={settings.publicEnabled} onChange={event => setSettings({ ...settings, publicEnabled: event.target.checked })} />공개 기능 사용</label>
      <p className="muted">기능을 끄면 공개 목록과 공유 주소가 차단됩니다. 다시 켜면 기존 공개본에 접근할 수 있습니다.</p>
      <PublicHomeFields value={settings.publicHome} onChange={publicHome => setSettings({ ...settings, publicHome })} />
      <div className="field-line"><button className="primary" disabled={busy} onClick={() => void run(async () => {
        await request(owner + '/settings', json('PUT', settings)); setStatus('사이트 설정을 저장했습니다.'); refresh();
      })}>사이트 설정 저장</button></div>
    </section>
    <section className="editor-panel"><h2>보관된 기능</h2><a className="button secondary" href="/app/personal">기존 개인 관리 기록 열기</a></section>
    <section className="editor-panel"><h2>분류 관리</h2>
      <div className="form-grid"><label>공간<select value={categorySpace} onChange={event => { setCategorySpace(event.target.value as Space); setCategoryId(''); setCategoryName(''); }}>
        {Object.entries(spaces).map(([name, labels]) => <option key={name} value={name}>{labels[1]}</option>)}</select></label>
        <label>분류<select value={categoryId} onChange={event => { setCategoryId(event.target.value); setCategoryName(boot.categories.find(item => item.id === event.target.value)?.name ?? ''); }}>
          <option value="">새 분류</option>{boot.categories.filter(item => item.space === categorySpace).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>분류 이름<input maxLength={60} value={categoryName} onChange={event => setCategoryName(event.target.value)} /></label></div>
      <button disabled={!categoryName.trim() || busy} onClick={() => void run(async () => {
        await request(owner + '/categories', json('POST', { id: categoryId || undefined, space: categorySpace, name: categoryName }));
        setStatus('분류를 저장했습니다.'); setCategoryId(''); setCategoryName(''); refresh();
      })}>분류 저장</button>
    </section>
    <section className="editor-panel"><h2>태그 관리</h2>
      <div className="form-grid"><label>기존 태그<select value={oldTag} onChange={event => { setOldTag(event.target.value); setNewTag(event.target.value); }}>
        <option value="">새 태그</option>{boot.tags.map(tag => <option key={tag}>{tag}</option>)}</select></label>
        <label>태그 이름<input value={newTag} maxLength={50} onChange={event => setNewTag(event.target.value)} /></label></div>
      <div className="field-line"><button disabled={!newTag.trim() || busy} onClick={() => void run(async () => {
        await request(owner + '/tags', json('POST', { from: oldTag || undefined, to: newTag }));
        setOldTag(''); setNewTag(''); setStatus('태그를 저장했습니다.'); refresh();
      })}>태그 저장</button><button className="danger" disabled={!oldTag || busy} onClick={() => {
        if (confirm('이 태그를 모든 기록에서 제거할까요?')) void run(async () => {
          await request(owner + '/tags', json('POST', { from: oldTag, to: null }));
          setOldTag(''); setNewTag(''); setStatus('태그를 삭제했습니다.'); refresh();
        });
      }}>태그 삭제</button></div>
    </section>
    <section id="storage-backup" className="editor-panel"><h2>저장소 및 백업</h2>
      {storage.error && <Notice error>{storage.error}</Notice>}
      <div className="field-line"><div>
        <h3>R2 저장 용량</h3>
        <p>{usage ? <><strong>{gigabytes(usage.bytes)}</strong> · 객체 {usage.files.toLocaleString('ko-KR')}개</>
          : storage.loading ? '사용량을 확인하는 중입니다.' : '사용량을 표시할 수 없습니다.'}</p>
      </div><button disabled={storage.loading} onClick={() => setStorageCheck(value => value + 1)}>사용량 다시 확인</button></div>
      {usage && <><progress aria-label="R2 이미지 제한 기준 사용량" max={usage.limitBytes} value={Math.min(usage.bytes, usage.limitBytes)} />
        <p className="muted">원본, 미리보기, 공개 이미지와 백업을 포함합니다. {gigabytes(usage.warningBytes)}부터 경고하고 {gigabytes(usage.limitBytes)}에서 새 이미지 업로드를 제한합니다.</p>
        {usage.measuredAt && <p className="muted">마지막 버킷 확인 {backupTime.format(new Date(usage.measuredAt))}</p>}
        {usage.bytes >= usage.limitBytes ? <Notice error>R2 사용량이 9GB에 도달했습니다. 새 이미지 저장이 제한됩니다.</Notice>
          : usage.bytes >= usage.warningBytes && <Notice tone="warning">R2 사용량이 8GB에 도달했습니다.</Notice>}</>}
      <div className="field-line"><button className="primary" disabled={busy} onClick={() => void run(async () => {
        const response = await fetchChecked(owner + '/backup');
        download(await response.blob(), 'cw_b_site-backup.zip'); backups.refresh(); setStatus('백업 파일을 생성했습니다.');
      })}><Download size={16} />전체 내보내기</button>
        <button disabled={busy} onClick={() => void run(async () => {
          try { await request(owner + '/backup/database', json('POST', {})); setStatus('운영 DB 백업과 저장 확인을 완료했습니다.'); }
          finally { backups.refresh(); }
        })}>DB 백업 실행</button>
        <label className="button secondary file-input"><Upload size={16} />복원 파일 선택<input type="file" accept=".zip,application/zip" onChange={event => {
          setBackupFile(event.target.files?.[0]); setRestore(undefined); setConfirmText('');
        }} /></label></div>
      {backupFile && <div className="subpanel"><p>{backupFile.name}</p><button disabled={busy} onClick={() => void importFile(false)}>검증 및 미리보기</button>
        {restore && <><p>기록 {restore.records}개 · 일정 {restore.events}개, 실제 파일 {restore.files}개 · {dateLabel(restore.createdAt)}</p>
          <p>기록과 파일이 없는 별도 환경에서만 복원할 수 있습니다. 공개 기능은 꺼진 상태로 복원됩니다.</p>
          <label>확인 문구<input value={confirmText} onChange={event => setConfirmText(event.target.value)} placeholder="빈 환경에 복원" /></label>
          <button className="danger" disabled={busy || confirmText !== '빈 환경에 복원'} onClick={() => void importFile(true)}>복원 실행</button></>}</div>}
      <p className="muted">ZIP은 18 MiB까지 만들 수 있습니다. 사진이 많아지면 운영 백업으로 전체 자료를 보관하세요.</p>
      <h3>최근 백업 상태 · 한국 시간</h3>
      {backups.error && <Notice error>{backups.error}</Notice>}
      {!backups.loading && !backups.data?.length && <p className="muted">기록된 백업 실행이 없습니다.</p>}
      <div className="backup-events">{backups.data?.map(item => <div key={item.id}><time>{backupTime.format(new Date(item.created_at))}</time><strong className={item.status === 'success' ? 'status-success' : 'status-error'}>{item.status === 'success' ? '성공' : '실패'}</strong><span>{item.message}</span></div>)}</div>
    </section>
  </div>;
}

function PublicHomeFields({ value, onChange }: { value: PublicHome; onChange: (value: PublicHome) => void }) {
  const categories = value.categories;
  const available = Object.keys(publicCategories) as PublicCategory[];
  const ordered = [...categories, ...available.filter(category => !categories.includes(category))];

  function move(index: number, direction: number) {
    const next = [...categories];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange({ ...value, categories: next });
  }

  return <fieldset className="home-layout-fields public-home-settings"><legend>공개 홈페이지 표시</legend>
    <label>소개 문구<textarea rows={2} value={value.introduction} maxLength={240}
      onChange={event => onChange({ ...value, introduction: event.target.value })} /></label>
    <label className="checkbox"><input type="checkbox" checked={value.showEmpty}
      onChange={event => onChange({ ...value, showEmpty: event.target.checked })} />공개 기록이 없는 분류도 표시</label>
    <p className="muted">분류를 숨기면 홈페이지 목록에서 해당 기록을 제외합니다. 이미 게시한 기록은 개별 공유 주소에서 계속 열람할 수 있습니다.</p>
    {ordered.map(category => {
      const index = categories.indexOf(category);
      const label = publicCategories[category];
      return <div className="setting-row" key={category}><label className="checkbox">
        <input type="checkbox" checked={index >= 0} onChange={() => onChange({ ...value, categories: index >= 0
          ? categories.filter(item => item !== category) : [...categories, category] })} />{label}</label>
        <button type="button" className="icon-button" disabled={index <= 0} aria-label={label + ' 위로'} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" disabled={index < 0 || index === categories.length - 1} aria-label={label + ' 아래로'} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
      </div>;
    })}
  </fieldset>;
}
