import { passkeySession, secretMatches } from './passkeys';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Env = {
  DB: D1Database; FILES: R2Bucket; WEB: Fetcher;
  ACCESS_ISSUER?: string; ACCESS_AUD?: string; OWNER_EMAIL?: string;
  LOCAL_OWNER?: string; BACKUP_TOKEN?: string;
  AUTH_MODE?: string; SITE_ORIGIN?: string; PASSKEY_SETUP_CODE?: string;
};
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function isOwner(request: Request, env: Env) {
  const url = new URL(request.url);
  if (env.SITE_ORIGIN && env.SITE_ORIGIN !== url.origin) return false;
  if (env.AUTH_MODE === 'passkey') return Boolean(await passkeySession(request, env));
  if (env.LOCAL_OWNER === 'true' && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return true;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const issuer = env.ACCESS_ISSUER;
  if (!token || !issuer || !env.ACCESS_AUD || !env.OWNER_EMAIL ||
      !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)) return false;
  try {
    let keys = keySets.get(issuer);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'));
      keySets.set(issuer, keys);
    }
    return await verifyOwnerJwt(token, keys, { issuer, audience: env.ACCESS_AUD, email: env.OWNER_EMAIL });
  } catch {
    return false;
  }
}

export async function verifyOwnerJwt(token: string, keys: JWTVerifyGetKey, identity: { issuer: string; audience: string; email: string }) {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: identity.issuer, audience: identity.audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'sub'],
    });
    return typeof payload.email === 'string' && payload.email.toLowerCase() === identity.email.toLowerCase();
  } catch { return false; }
}

export async function backupAuthorized(request: Request, env: Env) {
  if (!env.BACKUP_TOKEN || env.BACKUP_TOKEN.length < 32) return false;
  const supplied = request.headers.get('Authorization');
  if (!supplied?.startsWith('Bearer ') || supplied.length > 512) return false;
  return secretMatches(supplied.slice(7), env.BACKUP_TOKEN);
}

export function sameOrigin(request: Request) {
  return ['GET', 'HEAD', 'OPTIONS'].includes(request.method) ||
    (request.headers.get('Origin') === new URL(request.url).origin &&
     request.headers.get('Sec-Fetch-Site') !== 'cross-site');
}
