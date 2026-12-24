import { defineConfig } from '@playwright/test';
import path from 'node:path';
import base from '../playwright.config.ts';

const browsers = ['chromium', 'firefox', 'webkit'] as const;
const screens = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1366, height: 850 },
];

const variants = screens.flatMap((viewport) =>
  ['en-US', 'pl-PL'].flatMap((locale) =>
    (['light', 'dark'] as const).map((colorScheme) => ({
      viewport,
      hasTouch: viewport.width < 1024,
      locale,
      colorScheme,
    })),
  ),
);

export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: './seed.ts',
  workers: 2,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: path.resolve('playwright-report/visual') }],
  ],
  updateSnapshots: 'none',
  use: {
    ...base.use,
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
  projects: browsers.flatMap((browserName) =>
    variants.map((variant) => {
      const { viewport, locale, colorScheme } = variant;
      const id = `${viewport.width}x${viewport.height}-${locale.slice(0, 2)}-${colorScheme}`;
      // Keep the reviewed Chromium images at their original paths.
      const directory = browserName === 'chromium' ? id : `${browserName}/${id}`;
      return {
        name: `${browserName}-${id}`,
        use: { ...variant, browserName },
        snapshotPathTemplate: `{testDir}/baselines/${directory}/{arg}{ext}`,
      };
    }),
  ),
});
