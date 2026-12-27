import { defineConfig } from '@playwright/test';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import base, { browsers, stabilityReport } from '../playwright.config.ts';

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

// The variants only read the seeded project. Keep the local Docker default and
// cap concurrency on CI so that screenshots and tracing still fit in memory.
const ciBrowser = process.env.CI ? process.env.BROWSER_NAME : undefined;
const parallel = ciBrowser === 'firefox' || ciBrowser === 'webkit';
// Playwright records the trace even when a passing test will discard it.
// Skip the continuous filmstrip, independent of PNG assertions and failure screenshots.
const firefoxTrace = {
  mode: 'retain-on-failure',
  screenshots: false,
  snapshots: true,
  sources: true,
  attachments: true,
} as const;

export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: './seed.ts',
  workers: parallel ? Math.min(4, availableParallelism()) : 2,
  reporter: [
    ['list'],
    ...stabilityReport,
    ['html', { open: 'never', outputFolder: path.resolve('playwright-report/visual') }],
  ],
  updateSnapshots: 'none',
  use: {
    ...base.use,
    deviceScaleFactor: 1,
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
      const firefoxCI = ciBrowser === 'firefox' && browserName === 'firefox';
      return {
        name: `${browserName}-${id}`,
        // Run different Firefox variants in parallel. Reuse one browser across
        // the spec files of a variant, with a fresh context for every test.
        ...(firefoxCI ? { workers: 1 } : {}),
        use: { ...variant, browserName, ...(firefoxCI ? { trace: firefoxTrace } : {}) },
        snapshotPathTemplate: `{testDir}/baselines/${directory}/{arg}{ext}`,
      };
    }),
  ),
});
