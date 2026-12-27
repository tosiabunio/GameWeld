import { defineConfig, type ReporterDescription } from '@playwright/test';
import path from 'node:path';

export const browsers = ['chromium', 'firefox', 'webkit'] as const;
export const stabilityReport: ReporterDescription[] =
  process.env.STABILITY_REPORT === '1' ? [[path.resolve('e2e/stability-reporter.ts')]] : [];
const port = 3100;
const databaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://gameweld:gameweld@localhost:5433/gameweld_test';

const parallelBrowser = process.env.FIREFOX_TEST_DATABASE_URL ? 'firefox' : 'webkit';
const secondDatabase =
  process.env.FIREFOX_TEST_DATABASE_URL || process.env.WEBKIT_TEST_DATABASE_URL;
if (
  secondDatabase &&
  decodeURIComponent(new URL(secondDatabase).pathname) ===
    decodeURIComponent(new URL(databaseUrl).pathname)
) {
  throw new Error(`${parallelBrowser} needs two distinct disposable databases`);
}

// Balance by measured duration. Specs with direct database or port dependencies stay on 3100.
const secondarySpecs = [
  'backlog',
  'breakdown',
  'labels-dates',
  'local-drafts',
  'project-edits',
  'requests',
  ...(parallelBrowser === 'firefox' ? ['responsive'] : []),
  'rich-text',
  'workboard',
].map((name) => `**/${name}.spec.ts`);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: secondDatabase ? 2 : 1,
  reporter: process.env.CI
    ? [
        ['list'],
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report/e2e' }],
        ...stabilityReport,
      ]
    : [['list'], ...stabilityReport],
  use: {
    baseURL: `http://localhost:${port}`,
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: browsers.flatMap((browserName) => {
    const project = {
      name: browserName,
      outputDir: `test-results/e2e/${browserName}`,
      workers: 1,
      use: { browserName },
    };
    if (browserName !== parallelBrowser || !secondDatabase) return [project];

    // Keep one browser name and report. New specs default to the primary API.
    return [
      { ...project, testIgnore: secondarySpecs },
      {
        ...project,
        testMatch: secondarySpecs,
        use: { browserName, baseURL: 'http://localhost:3101' },
      },
    ];
  }),
  webServer: secondDatabase
    ? [api(port, databaseUrl), api(3101, secondDatabase, `attachments-${parallelBrowser}`)]
    : api(port, databaseUrl),
});

function api(port: number, databaseUrl: string, attachments = 'attachments') {
  return {
    cwd: import.meta.dirname,
    command: 'npm run start -w apps/api',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      TZ: 'UTC',
      APP_ENV: 'test',
      AUTH_MOCK: 'true',
      SEED_DEMO: 'true',
      RESET_DATABASE: 'true',
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      // The API starts with apps/api as its working directory, so paths must be absolute.
      WEB_DIST: path.resolve(import.meta.dirname, 'apps/web/dist'),
      ATTACHMENTS_DIR: path.resolve(import.meta.dirname, 'test-results', attachments),
    },
  };
}
