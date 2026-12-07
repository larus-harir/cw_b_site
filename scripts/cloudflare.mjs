export function accountAPI({ account = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN } = {}) {
  if (!/^[a-f0-9]{32}$/i.test(account ?? '') || !token) throw new Error('Cloudflare 운영 계정 ID와 API 토큰을 production 환경에 등록해 주세요.');
  return async function api(path, { method = 'GET', payload, missing = false } = {}) {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (missing && response.status === 404) return null;
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) {
      const codes = (body?.errors ?? []).map(error => error.code).filter(Number.isInteger).join(',');
      throw new Error(`Cloudflare ${method} ${path.split('?')[0]}: HTTP ${response.status}${codes ? ' (코드 ' + codes + ')' : ''}`);
    }
    return body.result;
  };
}
