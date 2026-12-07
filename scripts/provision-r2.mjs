import { accountAPI } from './cloudflare.mjs';
import { bucketPattern, defaultBucket } from './production-config.mjs';

const api = accountAPI();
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

