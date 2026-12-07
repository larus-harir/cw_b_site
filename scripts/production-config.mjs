import { readFile, writeFile } from 'node:fs/promises';

export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const bucketPattern = /^[a-z0-9](?:[a-z0-9-]{1,61})[a-z0-9]$/;
const hostPattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const configFile = 'wrangler.production.json';
export const dbName = 'cw-b-site-production';
export const defaultBucket = 'cw-b-site-private-production';

export function productionConfig(base, { id, host, bucket = defaultBucket, auth = 'passkey' }) {
  if (!uuid.test(id ?? '') || id === base.d1_databases[0].database_id || !hostPattern.test(host ?? '') ||
      !bucketPattern.test(bucket) || !['passkey','access'].includes(auth)) throw new Error('운영 DB, 버킷, 호스트 또는 인증 모드 값을 확인해 주세요.');
  const workersDev = host.endsWith('.workers.dev');
  if (workersDev && !host.startsWith(base.name + '.')) throw new Error('workers.dev 주소에 Worker 이름이 일치해야 합니다.');
  const config = structuredClone(base);
  config.workers_dev = workersDev;
  config.preview_urls = false;
  config.vars = { AUTH_MODE: auth, SITE_ORIGIN: 'https://' + host };
  config.d1_databases[0] = { ...config.d1_databases[0], database_name: dbName, database_id: id };
  config.r2_buckets[0].bucket_name = bucket;
  if (workersDev) delete config.routes;
  else config.routes = [{ pattern: host, custom_domain: true }];
  return config;
}

export async function writeProductionConfig(options) {
  const baseline = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
  const config = productionConfig(baseline, options);
  await writeFile(configFile, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  return config;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  await writeProductionConfig({ id: process.env.CW_D1_ID, host: process.env.CW_HOST,
    bucket: process.env.CW_R2_BUCKET || undefined, auth: process.env.CW_AUTH_MODE || undefined });
}
