import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import { accountAPI } from './cloudflare.mjs';
import { bucketPattern, dbName, defaultBucket, uuid, writeProductionConfig } from './production-config.mjs';

const api = accountAPI();
const output = process.env.CW_WORKER_SECRETS_FILE;
if (!output) throw new Error('CW_WORKER_SECRETS_FILE에 임시 파일 경로를 지정해 주세요.');
const auth = process.env.CW_AUTH_MODE || 'passkey';
const prepareOnly = process.env.CW_PREPARE_ONLY === 'true';
if (!['passkey','access'].includes(auth)) throw new Error('CW_AUTH_MODE는 passkey 또는 access여야 합니다.');
const secrets = {};
if (!prepareOnly && auth === 'passkey') {
  if (!/^[a-f0-9]{64}$/.test(process.env.CW_PASSKEY_SETUP_CODE ?? '')) throw new Error('CW_PASSKEY_SETUP_CODE 시크릿을 등록해 주세요.');
  secrets.PASSKEY_SETUP_CODE = process.env.CW_PASSKEY_SETUP_CODE;
} else if (!prepareOnly && auth === 'access') {
  for (const key of ['ACCESS_ISSUER','ACCESS_AUD','OWNER_EMAIL']) {
    if (!process.env[key]) throw new Error(key + ' 시크릿을 등록해 주세요.');
    secrets[key] = process.env[key];
  }
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(secrets.ACCESS_ISSUER)) throw new Error('ACCESS_ISSUER의 팀 주소를 확인해 주세요.');
}
if (!prepareOnly && process.env.CW_BACKUP_TOKEN) {
  if (process.env.CW_BACKUP_TOKEN.length < 32) throw new Error('CW_BACKUP_TOKEN은 최소 32자여야 합니다.');
  secrets.BACKUP_TOKEN = process.env.CW_BACKUP_TOKEN;
}

let host = process.env.CW_HOST?.trim().toLowerCase();
if (!host || host.endsWith('.workers.dev')) {
  let subdomain = (await api('/workers/subdomain', { missing: true }))?.subdomain;
  if (!subdomain && !host) {
    const candidate = process.env.CW_WORKERS_SUBDOMAIN ||
      'cw-studio-' + createHash('sha256').update(process.env.CLOUDFLARE_ACCOUNT_ID).digest('hex').slice(0, 12);
    if (!/^[a-z0-9][a-z0-9-]{2,61}[a-z0-9]$/.test(candidate)) throw new Error('CW_WORKERS_SUBDOMAIN의 형식을 확인해 주세요.');
    subdomain = (await api('/workers/subdomain', { method: 'PUT', payload: { subdomain: candidate } })).subdomain;
  }
  if (!/^[a-z0-9-]+$/.test(subdomain ?? '')) throw new Error('Cloudflare 계정의 workers.dev 서브도메인을 확인해 주세요.');
  const canonical = `cw-b-site.${subdomain}.workers.dev`;
  if (host && host !== canonical) throw new Error('CW_HOST가 이 계정의 Worker 주소와 다릅니다.');
  host = canonical;
}

const bucket = process.env.CW_R2_BUCKET || defaultBucket;
if (!bucketPattern.test(bucket)) throw new Error('CW_R2_BUCKET 이름을 확인해 주세요.');
const bucketPath = '/r2/buckets/' + bucket;
if (!await api(bucketPath, { missing: true })) {
  if (process.env.CW_R2_BUCKET) throw new Error('지정한 기존 R2 버킷을 찾지 못했습니다.');
  await api('/r2/buckets', { method: 'POST', payload: { name: bucket, storageClass: 'Standard' } });
}
const [managed, custom] = await Promise.all([
  api(bucketPath + '/domains/managed'), api(bucketPath + '/domains/custom'),
]);
if (managed?.enabled !== false || !Array.isArray(custom?.domains) || custom.domains.some(domain => domain.enabled !== false)) {
  throw new Error('R2의 r2.dev 도메인과 공개 사용자 지정 도메인을 꺼야 합니다.');
}
const lifecyclePath = bucketPath + '/lifecycle';
const { rules } = await api(lifecyclePath);
const dailyId = 'cw-site-daily-backups-30-days';
if (!rules.some(rule => rule.id === dailyId)) {
  await api(lifecyclePath, { method: 'PUT', payload: { rules: [...rules, { id: dailyId, enabled: true,
    conditions: { prefix: 'backups/daily/' }, deleteObjectsTransition: { condition: { type: 'Age', maxAge: 30 * 86400 } } }] } });
}

let id = process.env.CW_D1_ID;
let created = false;
if (id) {
  if (!uuid.test(id)) throw new Error('CW_D1_ID의 형식을 확인해 주세요.');
  await api('/d1/database/' + id);
} else {
  const entries = await api('/d1/database?name=' + encodeURIComponent(dbName));
  id = entries.find(database => database.name === dbName)?.uuid;
  if (!id) {
    id = (await api('/d1/database', { method: 'POST', payload: { name: dbName } })).uuid;
    created = true;
  }
}
await writeProductionConfig({ id, host, bucket, auth });
if (!prepareOnly) await writeFile(output, JSON.stringify(secrets), { flag: 'wx', mode: 0o600 });
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `host=${host}\nsite_url=${prepareOnly ? '' : 'https://' + host}\nauth=${auth}\ncreated=${created}\n`);
console.log(prepareOnly ? '운영 저장소 설정 준비 완료' : `배포 설정 준비: https://${host}`);
