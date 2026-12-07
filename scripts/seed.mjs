// Seeding is migration-owned so repeated setup never reintroduces deleted data.
import { spawnSync } from 'node:child_process';
const result = spawnSync('npm', ['run', 'db:migrate'], { stdio: 'inherit' });
process.exit(result.status ?? 1);
