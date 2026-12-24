import { defineConfig } from '@playwright/test';
import path from 'node:path';
import base from '../playwright.config.ts';

const screens = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 850 },
];

export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: './seed.ts',
  workers: 2,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.resolve('playwright-report/visual') }],
  ],
  snapshotPathTemplate: '{testDir}/baselines/{projectName}/{arg}{ext}',
  updateSnapshots: 'none',
  use: {
    ...base.use,
    browserName: 'chromium',
    timezoneId: 'UTC',
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    screenshot: 'only-on-failure',
    storageState: 'test-results/director.json',
  },
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      stylePath: path.join(import.meta.dirname, 'screenshot.css'),
      threshold: 0.1,
      maxDiffPixels: 0,
    },
  },
  projects: screens.flatMap((viewport) =>
    ['en-US', 'pl-PL'].flatMap((locale) =>
      (['light', 'dark'] as const).map((colorScheme) => ({
        name: `${viewport.width}x${viewport.height}-${locale.slice(0, 2)}-${colorScheme}`,
        use: { viewport, hasTouch: viewport.width < 1024, locale, colorScheme },
      })),
    ),
  ),
});
