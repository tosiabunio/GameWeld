import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { test } from 'node:test';
import { URL } from 'node:url';
import smoke from '../smoke/playwright.config.ts';

const primary = 'postgres://localhost/gameweld_test';
const secondary = 'postgres://localhost/gameweld_secondary_test';

test('smoke can run the demo scenarios concurrently without starting a local API', () => {
  assert.equal(smoke.fullyParallel, true);
  assert.equal(smoke.workers, 3);
  assert.equal(smoke.webServer, undefined);
});

// Use Playwright's own discovery, including nested describes and generated scenarios.
function discover(browser, database) {
  const result = execFileSync(
    process.execPath,
    ['scripts/test-e2e.mjs', '--project=' + browser, '--list', '--reporter=json'],
    {
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        ...process.env,
        TEST_DATABASE_URL: primary,
        FIREFOX_TEST_DATABASE_URL: browser === 'webkit' ? undefined : database,
        WEBKIT_TEST_DATABASE_URL: browser === 'firefox' ? undefined : database,
      },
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
        assert.equal(run.projectName, browser);
        cases.push([...path, spec.title].join(' › '));
      }
    }
    for (const child of suite.suites ?? []) collect(child, path);
  }
  for (const suite of suites) collect(suite);
  return { cases: cases.sort(), projects: projects.size, workers: config.workers };
}

for (const browser of ['firefox', 'webkit']) {
  test(`the two ${browser} groups run exactly the same scenarios as the serial suite`, () => {
    const serial = discover(browser, undefined);
    const parallel = discover(browser, secondary);
    assert.equal(serial.workers, 1);
    assert.equal(serial.projects, 1);
    assert.equal(parallel.workers, 2);
    assert.equal(parallel.projects, 2);
    assert.deepEqual(parallel.cases, serial.cases);
  });

  test(`the same database cannot enable parallel ${browser}`, () => {
    const alias = primary.replace('gameweld', 'game%77eld') + '?sslmode=disable';
    assert.throws(() => discover(browser, alias), /two distinct disposable databases/);
  });

  test(`${browser} isolates API state between the two E2E groups`, async (t) => {
    t.mock.property(process, 'env', {
      ...process.env,
      TEST_DATABASE_URL: primary,
      FIREFOX_TEST_DATABASE_URL: browser === 'firefox' ? secondary : '',
      WEBKIT_TEST_DATABASE_URL: browser === 'webkit' ? secondary : '',
    });
    const { default: config } = await import(`../playwright.config.ts?parallel-${browser}`);
    const groups = config.projects.filter((p) => p.name === browser);
    assert.equal(groups.length, 2);
    assert.ok(groups.every((p) => p.workers === 1));
    const [first, second] = config.webServer;
    assert.equal(first.env.DATABASE_URL, primary);
    assert.equal(second.env.DATABASE_URL, secondary);
    assert.notEqual(first.env.ATTACHMENTS_DIR, second.env.ATTACHMENTS_DIR);
    assert.notEqual(first.env.PORT, second.env.PORT);
    for (const [index, api] of config.webServer.entries()) {
      assert.equal(groups[index].use.baseURL ?? config.use.baseURL, new URL(api.url).origin);
    }
  });
}

test('Chromium stays serial even when the other browsers have a second database', () => {
  const chromium = discover('chromium', secondary);
  assert.equal(chromium.workers, 1);
  assert.equal(chromium.projects, 1);
});

test('visual CI keeps all variants and bounds browser workers by available CPUs', async (t) => {
  t.mock.property(process, 'env', { ...process.env, CI: 'true' });
  for (const browser of ['chromium', 'firefox', 'webkit']) {
    process.env.BROWSER_NAME = browser;
    const { default: config } = await import(`../visual/playwright.config.ts?${browser}`);
    assert.equal(config.workers, browser === 'chromium' ? 2 : Math.min(4, availableParallelism()));
    const projects = config.projects.filter((p) => p.name.startsWith(browser + '-'));
    assert.equal(new Set(projects.map((p) => p.name)).size, 16);
    assert.ok(projects.every((p) => p.workers === 1 && p.use.trace.screenshots === false));
    assert.equal(config.expect.toHaveScreenshot.threshold, 0.1);
    assert.equal(config.updateSnapshots, 'none');
    assert.equal(config.expect.toHaveScreenshot.maxDiffPixels, 0);
  }
});

for (const browser of ['chromium', 'firefox', 'webkit']) {
  test(`${browser} CI omits only the trace filmstrip and keeps failure evidence`, async (t) => {
    t.mock.property(process, 'env', { ...process.env, BROWSER_NAME: browser });
    delete process.env.CI;
    const { default: local } = await import('../visual/playwright.config.ts?local');
    process.env.CI = 'true';
    const { default: ci } = await import(`../visual/playwright.config.ts?ci-${browser}`);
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
        p.use.browserName === browser ? { ...p, workers: 1, use: { ...p.use, trace } } : p,
      ),
    );
    assert.deepEqual(ci.expect, local.expect);
    assert.deepEqual(ci.use, local.use);
  });
}
