import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { browsers } from '../playwright.config.ts';

// Only share browser names with E2E. Production checks never start a server or seed a database.
export default defineConfig({
  testDir: '.',
  timeout: 150_000,
  // Each scenario has its own cookies, local storage and offline state. Demo writes are blocked.
  fullyParallel: true,
  workers: 3,
  outputDir: path.resolve('test-results/smoke'),
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.resolve('playwright-report/smoke') }],
  ],
  use: {
    baseURL: 'https://gameweld.eu/',
    locale: 'en-US',
    actionTimeout: 5_000,
    navigationTimeout: 15_000,
    extraHTTPHeaders: { 'Cache-Control': 'no-cache' },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: browsers.map((browserName) => ({ name: browserName, use: { browserName } })),
});
