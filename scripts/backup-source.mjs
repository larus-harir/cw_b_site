import { appendFile } from 'node:fs/promises';
import { accountAPI } from './cloudflare.mjs';
import { dbName, uuid } from './production-config.mjs';

const api = accountAPI({ token: process.env.CW_D1_BACKUP_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN });
let id = process.env.CW_D1_ID;
if (!id) {
  const entries = await api('/d1/database?name=' + encodeURIComponent(dbName));
  id = entries.find(database => database.name === dbName)?.uuid;
}
if (!uuid.test(id ?? '') || id === '00000000-0000-0000-0000-000000000001') throw new Error('백업할 운영 D1을 확인해 주세요.');

let host = process.env.CW_HOST;
if (!host) {
  const { subdomain } = await api('/workers/subdomain');
  if (!/^[a-z0-9-]+$/.test(subdomain)) throw new Error('workers.dev 서브도메인을 확인해 주세요.');
  host = 'cw-b-site.' + subdomain + '.workers.dev';
}
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error('운영 주소를 확인해 주세요.');
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `host=${host}\nid=${id}\n`);
