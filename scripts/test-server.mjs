import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const [role, port] = process.argv.slice(2);
const state = mkdtempSync(join(tmpdir(), 'cw-site-tests-'));
const cli = 'node_modules/wrangler/bin/wrangler.js';
const env = { ...process.env, CI: '1', XDG_CONFIG_HOME: join(state, 'config'), XDG_CACHE_HOME: join(state, 'cache'),
  WRANGLER_SEND_METRICS: 'false' };
const db = ['d1', 'execute', 'DB', '--local', '--persist-to', state];
const migrations = ['0001_records', '0002_initial_data', '0003_passkeys', '0004_publication_cleanup', '0005_r2_usage', '0006_feed_calendar', '0007_public_boundary_and_dashboard', '0008_reader'];
for (const migration of migrations.filter(name => role !== 'restore' || name !== '0002_initial_data')) {
  if (role === 'primary' && migration.startsWith('0007')) {
    const fixture = spawnSync(process.execPath, [cli, ...db, '--file', 'tests/legacy-publication.sql'], { env, stdio: 'inherit' });
    if (fixture.status !== 0) { rmSync(state, { recursive: true }); process.exit(fixture.status ?? 1); }
  }
  const applied = spawnSync(process.execPath, [cli, ...db, '--file', 'migrations/' + migration + '.sql'], { env, stdio: 'inherit' });
  if (applied.status !== 0) { rmSync(state, { recursive: true }); process.exit(applied.status ?? 1); }
}
if (role === 'quota') {
  const command = "UPDATE r2_usage SET bytes=8999999960,objects=10,measured_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE singleton=1";
  const seeded = spawnSync(process.execPath, [cli, ...db, '--command', command], { env, stdio: 'inherit' });
  if (seeded.status !== 0) { rmSync(state, { recursive: true }); process.exit(seeded.status ?? 1); }
}
const auth = role === 'passkey'
  ? ['--var','AUTH_MODE:passkey','--var',`SITE_ORIGIN:http://localhost:${port}`,'--var','PASSKEY_SETUP_CODE:' + 'a'.repeat(64)]
  : [];
const server = spawn(process.execPath, [cli, 'dev', '--local', '--ip', '127.0.0.1', '--port', port, '--persist-to', state,
  '--var', `LOCAL_OWNER:${!['private','passkey'].includes(role)}`, ...auth, '--var', 'BACKUP_TOKEN:fixture-only-cw-backup-token-46c9a9d0', '--env-file', '.dev.vars.example'],
{ env, stdio: 'inherit' });
server.on('close', code => { rmSync(state, { recursive: true, force: true }); process.exit(code ?? 0); });
for (const signal of ['SIGTERM','SIGINT']) process.on(signal, () => server.kill(signal));
