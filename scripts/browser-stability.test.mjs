import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { compare, summary } from './browser-stability.mjs';

const sample = (status = 'passed', project = 'webkit') => ({
  id: 'one',
  title: 'Drag a card',
  project,
  file: 'e2e/example.spec.ts',
  line: 42,
  expected: 'passed',
  attempts: [status],
});
const report = (...tests) => ({ status: 'passed', errors: 0, tests });
const result = (...statuses) =>
  compare(
    'e2e',
    'webkit',
    statuses.map((s) => report(sample(s))),
  ).tests[0].outcome;

test('mixed outcomes and timeouts are distinct from consistent failures and skips', () => {
  assert.equal(result('passed', 'failed', 'passed'), 'flaky');
  assert.equal(result('timedOut', 'passed', 'failed'), 'flaky');
  assert.equal(result('failed', 'timedOut', 'failed'), 'failed');
  assert.equal(result('skipped', 'skipped', 'skipped'), 'skipped');
  assert.equal(result('passed', 'skipped', 'passed'), 'incomplete');
  assert.equal(result('passed', 'interrupted', 'passed'), 'incomplete');
  const retry = { ...sample(), attempts: ['failed', 'passed'] };
  assert.equal(
    compare('e2e', 'webkit', [report(retry), report(sample()), report(sample())]).counts.flaky,
    1,
  );
});

test('same test in different visual variants stays separate even when sample order changes', () => {
  const mobile = sample('passed', 'webkit-320x640-en-light');
  const desktop = sample('passed', 'webkit-1366x850-pl-dark');
  const group = compare('visual', 'webkit', [
    report(mobile, desktop),
    report(desktop, { ...mobile, attempts: ['failed'] }),
    report(mobile, desktop),
  ]);
  assert.equal(group.counts.stable, 1);
  assert.equal(group.counts.flaky, 1);
  const md = summary([group]);
  assert.match(
    md,
    /webkit-320x640-en-light.*example.spec.ts:42.*Drag a card.*passed \/ failed \/ passed/,
  );
  assert.doesNotMatch(md, /1366x850/);
});

test('lost samples, missing tests and failed setup cannot be counted as three passes', () => {
  for (const missing of [null, report(), report({}), report({ ...sample(), id: 'two' })]) {
    const group = compare('e2e', 'webkit', [report(sample()), missing, report(sample())]);
    assert.ok(group.counts.incomplete);
    assert.equal(group.counts.stable, 0);
  }
  assert.equal(
    compare('e2e', 'webkit', [
      { ...report(sample()), status: 'failed' },
      report(sample()),
      report(sample()),
    ]).issues.length,
    1,
  );
});

test('PR matrix, artifacts and CLI report cover all 21 jobs and preserve failure evidence', (t) => {
  const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const root = mkdtempSync(join(tmpdir(), 'gameweld-stability-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'result.json');
  const summaryPath = join(root, 'summary.md');
  const run = () =>
    spawnSync(process.execPath, ['scripts/browser-stability.mjs', root, output], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_STEP_SUMMARY: summaryPath },
    });
  const put = (suite, browser, n, status) => {
    const dir = join(root, `stability-data-${suite}-${browser}-${n}`);
    mkdirSync(dir, { recursive: true });
    const [engine, locale = 'en'] = browser.split('-');
    const project = suite === 'visual' ? engine + '-320x640-' + locale + '-light' : browser;
    writeFileSync(join(dir, 'results.json'), JSON.stringify(report(sample(status, project))));
  };
  for (const suite of ['visual', 'e2e']) {
    const { strategy, steps } = jobs[suite];
    assert.equal(strategy['fail-fast'], false);
    assert.match(strategy.matrix.sample, /pull_request.*\[1,2,3\].*\[1\]/);
    assert.ok(
      steps.some(
        (step) =>
          step.with?.name?.startsWith('stability-data-' + suite + '-') &&
          step.if.includes('!cancelled()'),
      ),
    );
    for (const browser of strategy.matrix.browser ?? strategy.matrix.target.map((t) => t.id))
      for (const n of [1, 2, 3]) put(suite, browser, n, 'passed');
  }
  assert.equal(run().status, 0);
  const records = () => JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(records().length, 6);
  const webkit = () => records().find((row) => row.suite === 'visual' && row.browser === 'webkit');
  assert.ok(
    records().every(
      (row) => row.counts.stable === (row.suite === 'visual' && row.browser === 'webkit' ? 2 : 1),
    ),
  );
  const pl = join(root, 'stability-data-visual-webkit-pl-2', 'results.json');
  rmSync(pl);
  assert.equal(run().status, 1);
  assert.equal(webkit().counts.incomplete, 1);
  assert.equal(webkit().counts.stable, 1);
  const en = sample('passed', 'webkit-320x640-en-light');
  writeFileSync(pl, JSON.stringify(report(en)));
  assert.equal(run().status, 1);
  assert.match(webkit().issues.join(), /webkit-pl.*language/);
  const item = sample('passed', 'webkit-320x640-pl-light');
  writeFileSync(pl, JSON.stringify(report(item, item)));
  assert.equal(run().status, 1);
  assert.match(webkit().issues.join(), /webkit-pl.*inconsistent/);
  put('visual', 'webkit-pl', 2, 'passed');
  put('visual', 'firefox', 2, 'failed');
  const mixed = run();
  assert.equal(mixed.status, 1);
  assert.match(mixed.stdout, /::warning::visual \/ firefox/);
  assert.match(readFileSync(summaryPath, 'utf8'), /passed \/ failed \/ passed/);
  assert.equal(records().filter((row) => row.counts.flaky).length, 1);
  writeFileSync(join(root, 'stability-data-e2e-chromium-2', 'results.json'), '{');
  assert.match(run().stdout, /::error::Incomplete stability data for e2e \/ chromium/);
});
