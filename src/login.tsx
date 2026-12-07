import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { json, message, request, useLoad } from './client';
import { Notice } from './components';

async function addPasskey(code?: string) {
  const options = await request<PublicKeyCredentialCreationOptionsJSON>('/api/passkey/enroll/options', json('POST', code ? { code } : {}));
  const response = await startRegistration({ optionsJSON: options });
  await request('/api/passkey/enroll', json('POST', response));
}

export function LoginPage({ themeToggle }: { themeToggle: ReactNode }) {
  const { data, loading, error } = useLoad<{ enrolled: boolean }>('/api/passkey/state');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const secureContext = window.isSecureContext && 'PublicKeyCredential' in window;
  async function login() {
    setPending(true);
    setFailure('');
    try {
      if (data?.enrolled) {
        const options = await request<PublicKeyCredentialRequestOptionsJSON>('/api/passkey/login/options', json('POST', {}));
        const response = await startAuthentication({ optionsJSON: options });
        await request('/api/passkey/login', json('POST', response));
      } else {
        await addPasskey(code.trim());
        setCode('');
      }
      const next = new URLSearchParams(location.search).get('next') ?? '';
      location.assign(/^\/app(?:\/[^?#\\]*)?(?:\?[^#]*)?$/.test(next) ? next : '/app');
    } catch (cause) { setFailure(message(cause)); }
    finally { setPending(false); }
  }
  return <div className="public-site"><header className="public-header">
    <a className="public-brand" href="/login">cw_b_site<span aria-hidden="true">.</span></a><div className="public-header-actions"><a className="text-link" href="/">공개 기록</a>{themeToggle}</div>
  </header><main className="public-main login-page">
    <div className="editor-panel">
      <KeyRound size={22} aria-hidden /><h1>{data?.enrolled ? '작업실 로그인' : '작업실 패스키'}</h1>
      {loading && <Notice>인증 설정을 불러오는 중…</Notice>}
      {error && <Notice error>{error}</Notice>}
      {!secureContext && <Notice error>이 브라우저 또는 연결에서 패스키를 사용할 수 없습니다. HTTPS와 최신 브라우저를 사용해 주세요.</Notice>}
      {failure && <Notice error>{failure}</Notice>}
      {data && <form onSubmit={event => { event.preventDefault(); void login(); }}>
        <p>{data.enrolled ? '등록한 패스키로 개인 작업실을 엽니다.' : '처음 한 번만 운영 설정의 등록 코드로 보안 키나 기기의 패스키를 등록합니다.'}</p>
        {!data.enrolled && <label className="passkey-code">등록 코드<input required autoComplete="off" type="password" pattern="[a-f0-9]{64}"
          maxLength={64} value={code} onChange={event => setCode(event.target.value)} /></label>}
        <button className="primary" disabled={pending || !secureContext}>{data.enrolled ? '패스키로 로그인' : '첫 패스키 등록'}</button>
      </form>}
    </div>
  </main></div>;
}

export function AddPasskeyButton() {
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  return <section className="editor-panel"><h2>로그인 및 복구</h2><p className="muted">지원되는 두 번째 기기나 보안 키를 예비 패스키로 등록할 수 있습니다.</p>
    <button disabled={loading} onClick={async () => {
      setLoading(true); setError(''); setNotice('');
      try { await addPasskey(); setNotice('패스키를 추가했습니다.'); }
      catch (cause) { setError(message(cause)); }
      finally { setLoading(false); }
    }}><KeyRound size={16} />예비 패스키 등록</button>
    {notice && <Notice tone="success">{notice}</Notice>}{error && <Notice error>{error}</Notice>}</section>;
}
