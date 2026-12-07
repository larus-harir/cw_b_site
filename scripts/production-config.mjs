import { readFile, writeFile } from 'node:fs/promises';

const id = process.env.CW_D1_ID;
const host = process.env.CW_HOST;
if (!id || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id) ||
    id === '00000000-0000-0000-0000-000000000001' || !host || !/^[\w.-]+\.[a-z]{2,}$/i.test(host)) {
  throw new Error('CW_D1_ID와 CW_HOST를 운영 값으로 설정해 주세요.');
}
const config = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
config.d1_databases[0].database_id = id;
config.routes = [{ pattern: host, custom_domain: true }];
await writeFile('wrangler.production.json', JSON.stringify(config, null, 2));
