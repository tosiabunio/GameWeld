import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { stabilityHistory } from './stability-history.mjs';
import { measurement, stabilityHtml } from './stability-trends.mjs';

const env = { GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '123', GITHUB_RUN_NUMBER: '50' };
const group = {
  suite: 'visual',
  browser: 'webkit',
  counts: { stable: 97, flaky: 2, failed: 1, incomplete: 0, skipped: 10 },
  issues: [],
};

test('window includes the current result and 19 earlier PRs including failures, without future retries', async () => {
  const workflow_runs = Array.from({ length: 24 }, (_, i) => ({
    run_number: 30 + i,
    updated_at: i === 16 ? '2026-03-02' : '2026-02-25',
    conclusion: 'failure',
    run_attempt: 2,
  }));
  const api = async (path) => {
    if (path.endsWith('/runs/123')) return { workflow_id: 7, created_at: '2026-03-01' };
    assert.match(
      path,
      /workflows\/7\/runs\?event=pull_request&status=completed&created=%3C2026-03-01&per_page=20/,
    );
    return { workflow_runs };
  };
  const { runs } = await stabilityHistory(env, [group], api, async (repo, r) => {
    assert.equal(repo, 'owner/repo');
    if (r.run_number === 35) throw new Error('expired');
    return [r.run_number];
  });
  assert.deepEqual(
    runs.map((r) => r.number),
    Array.from({ length: 20 }, (_, i) => 31 + i),
  );
  assert.equal(runs[4].groups, null);
  assert.equal(runs[15].groups, null);
  assert.deepEqual(runs[18].groups, [49]);
  assert.deepEqual(runs[19].groups, [group]);
});

test('missing history still produces six charts from the local result', async () => {
  const history = await stabilityHistory(env, [group], async () => {
    throw new Error('offline');
  });
  const html = stabilityHtml(history);
  assert.match(html, /History unavailable/);
  assert.equal(html.match(/<svg /g).length, 6);
  assert.equal(html.match(/<circle /g).length, 1);
  assert.match(html, /WebKit · Visual.*97.00%/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test('exclude skips, preserve zero, and suppress incomplete or invalid measurements', () => {
  const rate = (overrides) =>
    measurement([{ ...group, counts: { ...group.counts, ...overrides } }], 'visual', 'webkit')
      ?.rate;
  assert.equal(rate({}), 97);
  assert.equal(rate({ stable: 0 }), 0);
  assert.equal(rate({ stable: 0, flaky: 0, failed: 0 }), null);
  assert.equal(rate({ incomplete: 1 }), null);
  assert.equal(rate({ stable: -1 }), undefined);
  assert.equal(measurement([{ ...group, issues: ['setup'] }], 'visual', 'webkit').rate, null);
  assert.equal(measurement([group], 'e2e', 'webkit'), null);
});

test('missing runs break the line, all rows remain available and artifact strings stay out of HTML', () => {
  const bad = { ...group, counts: { ...group.counts, flaky: '<script>alert(1)</script>' } };
  const runs = [null, [group], [group], [bad], [group]].map((groups, i) => ({
    groups,
    number: i + 1,
  }));
  const html = stabilityHtml({ runs });
  assert.match(html, /first measurement \(#2\)/);
  assert.match(html, /class="trend" d="M54 (\d+)L185 \1M448 \1"/);
  assert.match(html, /#5 · 97.00% stable · 2 flaky · 1 failed/);
  assert.equal(html.match(/<th scope="row">/g).length, 30);
  assert.doesNotMatch(html, /<script|NaN|Infinity/);
});

test('CI keeps JSON and publishes a separate verified ZIP even when the comparisons fail', () => {
  const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const { steps } = jobs['browser-stability'];
  const upload = steps.find((s) => s.id === 'stability-charts');
  assert.equal(upload.with.archive, true);
  assert.equal(upload.with.name, 'browser-stability-trends-${{ github.run_attempt }}');
  assert.equal(
    steps.find((s) => s.id === 'stability-json').with.name,
    'browser-stability-${{ github.run_attempt }}',
  );
  assert.equal(steps.at(-1).run, jobs['browser-timings'].steps.at(-1).run);
  assert.equal(steps.at(-1).env.BROWSER_TRENDS_PATH, upload.with.path);
  assert.equal(steps.at(-1).env.REPORT_NAME, upload.with.name);
  for (const step of steps.slice(-4)) assert.match(step.if, /!cancelled\(\)/);
});
