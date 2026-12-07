import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type WebAuthnCredential, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { parse } from 'hono/utils/cookie';
import { SignJWT, jwtVerify } from 'jose';
import type { Context } from 'hono';
import type { Env } from './auth';
import { changed } from './records';
import { InputError } from './validation';

const sessionCookie = '__Host-cw_session';
const challengeCookie = '__Host-cw_passkey';
const secure = { secure: true, httpOnly: true, sameSite: 'Strict' as const, path: '/' };
const challengeAge = 300;
const sessionAge = 7 * 24 * 3600;
const clock = () => Math.floor(Date.now() / 1000);
type C = Context<{ Bindings: Env }>;
type Purpose = 'login' | 'enroll' | 'add';
type Credential = { id: string; public_key: string; counter: number; transports: string };

export async function tokenHash(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}
export async function secretMatches(a: string, b: string) {
  const [left, right] = await Promise.all([tokenHash(a), tokenHash(b)]);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}
const cookieValue = (request: Request) => parse(request.headers.get('Cookie') ?? '')[sessionCookie];
async function sessionDigest(request: Request) {
  const token = cookieValue(request);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? isoBase64URL.fromBuffer(await tokenHash(token)) : null;
}

export async function passkeySession(request: Request, env: Env) {
  if (new URL(request.url).origin !== env.SITE_ORIGIN) return null;
  const digest = await sessionDigest(request);
  if (!digest) return null;
  const active = await env.DB.prepare('SELECT 1 FROM owner_sessions WHERE digest=? AND expires_at>?')
    .bind(digest, clock()).first();
  return active ? digest : null;
}

async function startSession(c: C, writes: D1PreparedStatement[]) {
  const token = isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
  const now = clock();
  const db = c.env.DB;
  try {
    await db.batch([...writes, db.prepare('DELETE FROM owner_sessions WHERE expires_at<=?').bind(now),
      db.prepare('DELETE FROM owner_used_challenges WHERE expires_at<=?').bind(now),
      db.prepare('INSERT INTO owner_sessions VALUES (?,?)').bind(isoBase64URL.fromBuffer(await tokenHash(token)), now + sessionAge)]);
  } catch (error) {
    if (/CHECK constraint failed: ok|UNIQUE constraint failed: owner_/.test(String(error))) {
      throw new InputError('이미 사용했거나 변경된 요청입니다. 처음부터 다시 시도해 주세요.', 409);
    }
    throw error;
  }
  setCookie(c, sessionCookie, token, { ...secure, maxAge: sessionAge });
  deleteCookie(c, challengeCookie, secure);
}

function config(c: C) {
  const { AUTH_MODE, SITE_ORIGIN, PASSKEY_SETUP_CODE } = c.env;
  const url = new URL(c.req.url);
  if (AUTH_MODE !== 'passkey' || SITE_ORIGIN !== url.origin || !PASSKEY_SETUP_CODE ||
      !/^[0-9a-f]{64}$/.test(PASSKEY_SETUP_CODE)) throw new InputError('패스키 설정이 준비되지 않았습니다.', 503);
  return { origin: url.origin, rpID: url.hostname, key: new TextEncoder().encode(PASSKEY_SETUP_CODE) };
}

async function setChallenge(c: C, purpose: Purpose, challenge: string, current?: string | null) {
  const { origin, key } = config(c);
  const token = await new SignJWT({ purpose, challenge, current: current ?? null })
    .setProtectedHeader({ alg: 'HS256', typ: 'cw_passkey' }).setAudience(origin)
    .setIssuedAt().setExpirationTime(clock() + challengeAge).sign(key);
  setCookie(c, challengeCookie, token, { ...secure, maxAge: challengeAge });
}

async function challengeFor(c: C, purposes: Purpose[]) {
  const { origin, key } = config(c);
  const token = getCookie(c, challengeCookie);
  if (token && token.length <= 2000) {
    try {
      const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'], typ: 'cw_passkey', audience: origin,
        requiredClaims: ['exp','iat'] });
      if (purposes.includes(payload.purpose as Purpose) && typeof payload.challenge === 'string') {
        if (payload.purpose !== 'add' || (typeof payload.current === 'string' && await passkeySession(c.req.raw, c.env) === payload.current)) {
          return { challenge: payload.challenge, purpose: payload.purpose as Purpose, expires: payload.exp! };
        }
      }
    } catch { /* Invalid challenges require a new ceremony. */ }
  }
  throw new InputError('패스키 요청이 만료되었습니다. 다시 시도해 주세요.', 401);
}

export async function passkeyState(c: C) {
  config(c);
  const enrolled = Boolean(await c.env.DB.prepare('SELECT 1 FROM owner_passkeys LIMIT 1').first());
  return c.json({ enrolled });
}

export async function registrationOptions(c: C, code: string | undefined) {
  const { rpID } = config(c);
  const current = await passkeySession(c.req.raw, c.env);
  if (!current && (!code || !await secretMatches(code, c.env.PASSKEY_SETUP_CODE!))) {
    throw new InputError('등록 코드 또는 소유자 세션이 필요합니다.', 401);
  }
  const { results } = await c.env.DB.prepare('SELECT id FROM owner_passkeys ORDER BY created_at LIMIT 10').all<{ id: string }>();
  if (results.length && !current) throw new InputError('이미 등록된 패스키로 로그인한 뒤 추가해 주세요.', 403);
  if (results.length >= 10) throw new InputError('패스키를 최대 10개까지 등록할 수 있습니다.', 409);
  const options = await generateRegistrationOptions({ rpName: 'cw_b_site', rpID, userName: 'owner',
    userDisplayName: 'cw_b_site 소유자', userID: new TextEncoder().encode('cw_b_site:owner'),
    attestationType: 'none', supportedAlgorithmIDs: [-7, -257],
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    excludeCredentials: results.map(row => ({ id: row.id })),
  });
  await setChallenge(c, current ? 'add' : 'enroll', options.challenge, current);
  return c.json(options);
}

function useChallenge(db: D1Database, challenge: string, expires: number) {
  return db.prepare('INSERT INTO owner_used_challenges VALUES (?,?)').bind(challenge, expires);
}

export async function registerPasskey(c: C, response: RegistrationResponseJSON) {
  const { origin, rpID } = config(c);
  const pending = await challengeFor(c, ['enroll','add']);
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    result = await verifyRegistrationResponse({ response, expectedChallenge: pending.challenge,
      expectedRPID: rpID, expectedOrigin: origin, requireUserVerification: true, supportedAlgorithmIDs: [-7,-257] });
  } catch { throw new InputError('패스키 등록을 확인하지 못했습니다.', 401); }
  if (!result.verified) throw new InputError('패스키 등록을 확인하지 못했습니다.', 401);
  const { id, publicKey, counter, transports } = result.registrationInfo.credential;
  const db = c.env.DB;
  const active = pending.purpose === 'add' ? await passkeySession(c.req.raw, c.env) : null;
  if (pending.purpose === 'add' && !active) throw new InputError('소유자 세션이 만료되었습니다.', 401);
  await startSession(c, [useChallenge(db, pending.challenge, pending.expires),
    db.prepare(`INSERT INTO owner_passkeys SELECT ?,?,?,?,? WHERE
      (? IS NULL AND NOT EXISTS (SELECT 1 FROM owner_passkeys)) OR
      (EXISTS (SELECT 1 FROM owner_sessions WHERE digest=? AND expires_at>?) AND (SELECT count(*) FROM owner_passkeys)<10)`)
      .bind(id, isoBase64URL.fromBuffer(publicKey), counter, JSON.stringify(transports ?? []), clock(), active, active, clock()), ...changed(db),
    ...(active ? [db.prepare('DELETE FROM owner_sessions WHERE digest=?').bind(active)] : [])]);
  return c.json({ ok: true });
}

export async function authenticationOptions(c: C) {
  const { rpID } = config(c);
  const { results } = await c.env.DB.prepare('SELECT id,transports FROM owner_passkeys LIMIT 10').all<Credential>();
  if (!results.length) throw new InputError('먼저 소유자 패스키를 등록해 주세요.', 409);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required',
    allowCredentials: results.map(row => ({ id: row.id, transports: JSON.parse(row.transports) as WebAuthnCredential['transports'] })) });
  await setChallenge(c, 'login', options.challenge);
  return c.json(options);
}

export async function verifyPasskey(c: C, response: AuthenticationResponseJSON) {
  const { origin, rpID } = config(c);
  const pending = await challengeFor(c, ['login']);
  const db = c.env.DB;
  const entry = await db.prepare('SELECT id,public_key,counter,transports FROM owner_passkeys WHERE id=?').bind(response.id).first<Credential>();
  if (!entry) throw new InputError('등록된 패스키를 사용할 수 없습니다.', 401);
  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    result = await verifyAuthenticationResponse({ response, expectedChallenge: pending.challenge, expectedOrigin: origin, expectedRPID: rpID,
      credential: { id: entry.id, publicKey: isoBase64URL.toBuffer(entry.public_key), counter: entry.counter },
      requireUserVerification: true });
  } catch { throw new InputError('패스키 인증을 확인하지 못했습니다.', 401); }
  if (!result.verified) throw new InputError('패스키 인증을 확인하지 못했습니다.', 401);
  await startSession(c, [useChallenge(db, pending.challenge, pending.expires),
    db.prepare('UPDATE owner_passkeys SET counter=? WHERE id=? AND counter=?')
      .bind(result.authenticationInfo.newCounter, entry.id, entry.counter), ...changed(db)]);
  return c.json({ ok: true });
}

export async function logoutPasskey(c: C) {
  config(c);
  const digest = await sessionDigest(c.req.raw);
  if (digest) await c.env.DB.prepare('DELETE FROM owner_sessions WHERE digest=?').bind(digest).run();
  deleteCookie(c, sessionCookie, secure);
  deleteCookie(c, challengeCookie, secure);
  return c.json({ ok: true });
}
