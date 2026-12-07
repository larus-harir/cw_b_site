import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { productionConfig } from '../scripts/production-config.mjs';

const base = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const id = '318b0147-f89d-4878-bc7d-8f2349409988';
test('workers.dev deployment pins origin and keeps preview URLs closed', () => {
  const config = productionConfig(base, { id, host: 'cw-b-site.workspace.workers.dev' });
  expect(config).toMatchObject({ workers_dev: true, preview_urls: false, vars: {
    AUTH_MODE: 'passkey', SITE_ORIGIN: 'https://cw-b-site.workspace.workers.dev',
  } });
  expect(config.d1_databases[0].database_id).toBe(id);
  expect(config.r2_buckets[0].bucket_name).toBe('cw-b-site-private-production');
  expect(config).not.toHaveProperty('routes');
  expect(base.workers_dev).toBe(false);
});
test('custom deployment preserves access mode and rejects local or unrelated Worker addresses', () => {
  expect(productionConfig(base, { id, host: 'study.example.com', auth: 'access' })).toMatchObject({
    workers_dev: false, routes: [{ pattern: 'study.example.com', custom_domain: true }], vars: { AUTH_MODE: 'access' },
  });
  expect(() => productionConfig(base, { id, host: 'unrelated.workspace.workers.dev' })).toThrow();
  expect(() => productionConfig(base, { id: base.d1_databases[0].database_id, host: 'example.com' })).toThrow();
});
