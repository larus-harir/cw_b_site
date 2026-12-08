import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const origin = 'http://127.0.0.1';
export default defineConfig({
  testDir: 'tests', testMatch: '*.e2e.ts', workers: 1, timeout: 75_000,
  use: {
    baseURL: origin + ':3310', trace: 'retain-on-failure',
    launchOptions: !process.env.CI && existsSync('/usr/bin/chromium') ? { executablePath: '/usr/bin/chromium' } : {},
  },
  webServer: [
    { command: 'node scripts/test-server.mjs primary 3310', url: origin + ':3310/public', timeout: 90_000 },
    { command: 'node scripts/test-server.mjs private 3311', url: origin + ':3311/public', timeout: 90_000 },
    { command: 'node scripts/test-server.mjs passkey 3313', url: origin + ':3313/public', timeout: 90_000 },
    { command: 'node scripts/test-server.mjs quota 3314', url: origin + ':3314/public', timeout: 90_000 },
    { command: 'node scripts/test-server.mjs reader 3315', url: origin + ':3315/public', timeout: 90_000 },
    { command: 'node scripts/test-server.mjs restore 3312', url: origin + ':3312/public', timeout: 90_000 },
  ],
});
