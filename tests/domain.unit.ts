import { describe, expect, test } from 'vitest';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { goalProgress, seoulDate } from '../shared/catalog';
import { chapterCount } from '../shared/scripture';
import { fileMime, stripPng } from '../server/files';
import { sameOrigin } from '../server/auth';
import { validateRecord } from '../server/validation';

describe('domain rules', () => {
  test('Seoul dates cross the UTC day boundary', () => {
    expect(seoulDate(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
  });
  test('numeric goals clamp and completed goals count as 100%', () => {
    expect(goalProgress({ target: 30, current: 20, method: '수치' })).toBe(67);
    expect(goalProgress({ target: 30, current: 150, method: '수치' })).toBe(100);
    expect(goalProgress({ status: '완료', progress: 5 })).toBe(100);
  });
  test('reading uses all 1189 chapters', () => { expect(chapterCount).toBe(1189); });
  test('malformed and out-of-range dates and chapters are rejected', () => {
    const record = { id: crypto.randomUUID(), kind: 'scripture', title: '읽기', body: '', year: null, happened_on: '2027-06-01',
      category_id: null, pinned: false, favorite: false, details: { book: '룻기', chapter: 5 }, tags: [], links: [], files: [], album: [] };
    expect(() => validateRecord(record)).toThrow();
    expect(() => validateRecord({ ...record, details: { book: '룻기', chapter: 4 }, happened_on: '2027-02-30' })).toThrow();
    expect(validateRecord({ ...record, details: { book: '룻기', chapter: 4 } }).details.chapter).toBe(4);
  });
  test('attachment MIME detection rejects active markup', () => {
    expect(fileMime(strToU8('<svg>'))).toBeNull();
    expect(() => stripPng(strToU8('not a png'))).toThrow();
  });
  test('reject cross-site and missing origin writes', () => {
    const url = 'https://example.com/api/owner/records';
    expect(sameOrigin(new Request(url, { method: 'PUT' }))).toBe(false);
    expect(sameOrigin(new Request(url, { method: 'PUT', headers: { Origin: 'https://other.invalid' } }))).toBe(false);
    expect(sameOrigin(new Request(url, { method: 'PUT', headers: { Origin: 'https://example.com' } }))).toBe(true);
  });
  test('portable ZIP format preserves Korean text and binary', () => {
    const files = { 'memo/기록.md': strToU8('오늘의 기록') };
    expect(unzipSync(zipSync(files, { level: 0 }))).toEqual(files);
  });
});

test('Access identity requires valid issuer, audience, owner, expiry and signature', async () => {
  const { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } = await import('jose');
  const { verifyOwnerJwt } = await import('../server/auth');
  const pair = await generateKeyPair('RS256');
  const stranger = await generateKeyPair('RS256');
  const resolver = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test', alg: 'RS256' }] });
  const identity = { issuer: 'https://team.cloudflareaccess.com', audience: 'id-for-app', email: 'owner@example.test' };
  async function sign(issuer = identity.issuer, audience = identity.audience, email = identity.email, expired = false, key = pair.privateKey) {
    return new SignJWT({ email }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer(issuer).setAudience(audience)
      .setSubject('test-user').setIssuedAt().setExpirationTime(expired ? '1 minute ago' : '1 minute').sign(key);
  }
  expect(await verifyOwnerJwt(await sign(), resolver, identity)).toBe(true);
  for (const jwt of [await sign('https://other.cloudflareaccess.com'), await sign(undefined, 'wrong-aud'),
    await sign(undefined, undefined, 'other@example.test'), await sign(undefined, undefined, undefined, true),
    await sign(undefined, undefined, undefined, false, stranger.privateKey)]) {
    expect(await verifyOwnerJwt(jwt, resolver, identity)).toBe(false);
  }
});
