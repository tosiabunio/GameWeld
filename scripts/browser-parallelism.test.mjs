import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import smoke from '../smoke/playwright.config.ts';

const primary = 'postgres://localhost/gameweld_test';
const secondary = 'postgres://localhost/gameweld_webkit_test';

test('smoke can run the demo scenarios concurrently without starting a local API', () => {
  assert.equal(smoke.fullyParallel, true);
  assert.equal(smoke.workers, 3);
  assert.equal(smoke.webServer, undefined);
});

// Use Playwright's own discovery, including nested describes and generated scenarios.
function discover(database) {
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
  const result = execFileSync(
    process.execPath,
    [cli, 'test', '--project=webkit', '--list', '--reporter=json'],
    {
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, TEST_DATABASE_URL: primary, WEBKIT_TEST_DATABASE_URL: database },
    },
  );
  const { suites, config } = JSON.parse(result);
  const cases = [];
  const projects = new Set();
  function collect(suite, parents = []) {
    const path = [...parents, suite.title];
    for (const spec of suite.specs) {
      for (const run of spec.tests) {
        projects.add(run.projectId);
        assert.equal(run.projectName, 'webkit');
        cases.push([...path, spec.title].join(' › '));
      }
    }
    for (const child of suite.suites ?? []) collect(child, path);
  }
  for (const suite of suites) collect(suite);
  return { cases: cases.sort(), projects: projects.size, workers: config.workers };
}

test('the two WebKit groups run exactly the same scenarios as the serial suite', () => {
  const serial = discover(undefined);
  const parallel = discover(secondary);
  assert.equal(serial.workers, 1);
  assert.equal(serial.projects, 1);
  assert.equal(parallel.workers, 2);
  assert.equal(parallel.projects, 2);
  assert.deepEqual(parallel.cases, serial.cases);
});

test('a different connection string for the same database cannot enable parallel WebKit', () => {
  assert.throws(() => discover(primary + '?sslmode=disable'), /two distinct disposable databases/);
});

test('visual CI keeps all variants and bounds browser workers by available CPUs', async (t) => {
  t.mock.property(process, 'env', { ...process.env, CI: 'true' });
  for (const browser of ['chromium', 'firefox', 'webkit']) {
    process.env.BROWSER_NAME = browser;
    const { default: config } = await import(`../visual/playwright.config.ts?${browser}`);
    assert.equal(config.workers, browser === 'chromium' ? 2 : Math.min(4, availableParallelism()));
    const projects = config.projects.filter((p) => p.name.startsWith(browser + '-'));
    assert.equal(new Set(projects.map((p) => p.name)).size, 16);
    if (browser !== 'firefox') {
      assert.ok(projects.every((p) => p.workers === undefined && p.use.trace === undefined));
      assert.equal(config.use.trace, 'retain-on-failure');
    }
    assert.equal(config.updateSnapshots, 'none');
    assert.equal(config.expect.toHaveScreenshot.maxDiffPixels, 0);
  }
});

test('Firefox CI omits only the trace filmstrip and keeps visual comparisons and failure evidence', async (t) => {
  t.mock.property(process, 'env', { ...process.env, BROWSER_NAME: 'firefox' });
  delete process.env.CI;
  const { default: local } = await import('../visual/playwright.config.ts?local');
  process.env.CI = 'true';
  const { default: ci } = await import('../visual/playwright.config.ts?ci');
  assert.equal(local.workers, 2);
  assert.ok(local.projects.every((p) => p.workers === undefined));
  assert.equal(local.use.trace, 'retain-on-failure');
  assert.equal(ci.use.screenshot, 'only-on-failure');
  const trace = {
    mode: 'retain-on-failure',
    screenshots: false,
    snapshots: true,
    sources: true,
    attachments: true,
  };
  assert.deepEqual(
    ci.projects,
    local.projects.map((p) =>
      p.use.browserName === 'firefox' ? { ...p, workers: 1, use: { ...p.use, trace } } : p,
    ),
  );
  assert.deepEqual(ci.expect, local.expect);
  assert.deepEqual(ci.use, local.use);
});
