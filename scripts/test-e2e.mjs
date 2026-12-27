import { spawnSync } from 'node:child_process';
import { matchesGlob } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browsers } from '../playwright.config.ts';

const args = [];
const selected = new Set();
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg !== '--project' && !arg.startsWith('--project=')) {
    args.push(arg);
    continue;
  }
  const pattern = arg === '--project' ? process.argv[++i] : arg.slice('--project='.length);
  const matches = browsers.filter((name) => pattern && matchesGlob(name, pattern));
  if (!matches.length) throw new Error(`Expected --project to match one of ${browsers.join(', ')}`);
  for (const name of matches) selected.add(name);
}

// Each Playwright invocation starts the real API, which resets and seeds the test database.
// Reusing that server across engines would leak edits to the demo project between runs.
const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
for (const name of selected.size ? selected : browsers) {
  const result = spawnSync(process.execPath, [cli, 'test', '--project=' + name, ...args], {
    stdio: 'inherit',
    env: {
      PLAYWRIGHT_HTML_OUTPUT_DIR: `playwright-report/e2e/${name}`,
      ...process.env,
      FIREFOX_TEST_DATABASE_URL:
        name === 'firefox' ? process.env.FIREFOX_TEST_DATABASE_URL : undefined,
      WEBKIT_TEST_DATABASE_URL:
        name === 'webkit' ? process.env.WEBKIT_TEST_DATABASE_URL : undefined,
    },
  });
  if (result.error) throw result.error;
  if (result.signal) process.exit(1);
  if (result.status !== 0) process.exitCode = 1;
}
