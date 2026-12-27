import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL } from 'node:url';
import { parse } from 'yaml';
import { scenarioCount, timingRuns } from './browser-history.mjs';
import { browserTimings, loadScenarioCounts } from './browser-timings.mjs';
import { trendHtml } from './browser-trends.mjs';

function workflow(name) {
  return parse(readFileSync(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8'));
}

const ci = workflow('ci').jobs;
const { smoke } = workflow('deploy').jobs;
const report = ci['browser-timings'];
const env = report.steps.find((s) => s.run === 'node scripts/browser-timings.mjs').env;
const limits = {
  e2e: env.E2E_TIMEOUT_MINUTES,
  visual: env.VISUAL_TIMEOUT_MINUTES,
  smoke: env.SMOKE_TIMEOUT_MINUTES,
};

function interval(start, end) {
  return {
    started_at: new Date(start * 1000).toISOString(),
    completed_at: new Date(end * 1000).toISOString(),
  };
}

// Use the step names GitHub derives from the actual workflow commands.
function job(suite, browser, elapsed) {
  const config = suite === 'smoke' ? smoke : ci[suite];
  const step = config.steps.find((s) => s.run?.startsWith('npm run test:'));
  const name = (step.name ?? `Run ${step.run}`).replace(
    suite === 'visual' ? '${{ matrix.target.browser }}' : '${{ matrix.browser }}',
    browser,
  );
  return {
    name: `${suite === 'smoke' ? 'deploy / ' : ''}${suite} (${browser})`,
    scenarios: { e2e: 115, visual: 256, smoke: 4 }[suite],
    html_url: 'https://github.com/tosiabunio/GameWeld/actions/runs/1/job/2',
    conclusion: 'success',
    ...interval(0, elapsed),
    steps: [{ name, conclusion: 'success', ...interval(30, 41) }],
  };
}

function timed(suite, browser, step, elapsed) {
  const result = job(suite, browser, elapsed);
  Object.assign(result.steps[0], interval(0, step));
  return result;
}

function baseline(...runs) {
  return {
    history: runs.map((jobs, i) => ({
      number: 10 - i,
      url: `https://github.com/tosiabunio/GameWeld/actions/runs/${10 - i}`,
      jobs,
    })),
  };
}

test('the report uses the enforced timeouts and runs even after a failure or a skipped deploy', () => {
  assert.deepEqual(limits, {
    e2e: ci.e2e['timeout-minutes'],
    visual: ci.visual['timeout-minutes'],
    smoke: ci.deploy.with.smoke_timeout_minutes,
  });
  assert.equal(smoke['timeout-minutes'], '${{ inputs.smoke_timeout_minutes }}');
  assert.deepEqual(report.needs, ['e2e', 'visual', 'deploy']);
  assert.equal(report.if, 'always()');
  assert.equal(report['continue-on-error'], true);
  assert.deepEqual(report.permissions, { contents: 'read', actions: 'read' });
  for (const config of [ci.e2e, ci.visual, smoke]) {
    assert.match(config.steps[0].run, /BROWSER_STEPS_START/);
    const step = config.steps.find((s) => s.shell === 'bash scripts/browser-step.sh {0}');
    assert.equal(step.env.TIMEOUT_MINUTES, config['timeout-minutes']);
    assert.equal(
      step.env.BROWSER_NAME,
      config === ci.visual ? '${{ matrix.target.browser }}' : '${{ matrix.browser }}',
    );
  }
});

test('all nine matrix jobs show separate test and full job times, in stable order', () => {
  const jobs = Object.keys(limits).flatMap((suite) =>
    ci.e2e.strategy.matrix.browser.map((browser) => job(suite, browser, 62)),
  );
  const { summary, warnings } = browserTimings([{ name: 'checks' }, ...jobs.reverse()], limits);
  assert.deepEqual(warnings, []);
  const rows = summary.split('\n').filter((line) => line.includes('[success]'));
  assert.equal(rows.length, 9);
  for (const row of rows) assert.ok(row.includes('| 11s | 1m 02s |'));
  assert.match(rows[0], /^\| E2E \| Chromium /);
  assert.match(rows[4], /^\| Visual \| Firefox /);
  assert.match(rows[8], /^\| Smoke \| WebKit /);
  assert.ok(rows[8].includes(`[success](${jobs[0].html_url})`));
});

test('the 80% boundary uses the entire job, even when the test step is fast', () => {
  for (const [suite, minutes] of Object.entries(limits)) {
    const threshold = minutes * 60 * 0.8;
    const { summary, warnings } = browserTimings(
      [job(suite, 'chromium', threshold - 1), job(suite, 'webkit', threshold)],
      limits,
    );
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /WebKit .*80%/);
    assert.match(summary, /Chromium .*79%/);
    assert.match(summary, /WebKit .*⚠️ 80%/);
  }
});

test('a timeout during setup warns even if tests never ran, without inventing smoke results', () => {
  const cancelled = job('e2e', 'webkit', 1216);
  cancelled.conclusion = 'cancelled';
  cancelled.steps[0].conclusion = 'skipped';
  const { summary, warnings } = browserTimings([cancelled], limits);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /E2E \/ WebKit .*20m 16s .*101%/);
  assert.match(summary, /WebKit .*\[cancelled\].*\| — \| 20m 16s \| 20m \| ⚠️ 101%/);
  assert.match(summary, /Smoke \| WebKit \| not run \| — \| —/);
});

test('partial runs preserve failures and distinguish missing times from zero seconds', () => {
  const failed = job('visual', 'firefox', 90);
  failed.conclusion = 'failure';
  failed.steps[0].completed_at = null;
  const skipped = { name: 'e2e (chromium)', conclusion: 'skipped', ...interval(0, 0) };
  const { summary, warnings } = browserTimings([failed, skipped], limits);
  assert.match(summary, /Firefox .*\[failure\].*\| — \| 1m 30s/);
  assert.match(summary, /Chromium \| skipped \| — \| —/);
  assert.doesNotMatch(summary, /NaN|undefined/);
  assert.deepEqual(warnings, []);
});

test('each suite and browser has independent medians for the test command and full job', () => {
  const prior = baseline(
    ...[100, 800, 95, 105, 85].map((n) => [
      timed('e2e', 'webkit', n, n + 60),
      timed('visual', 'webkit', 200, 230),
      timed('e2e', 'firefox', 50, 80),
    ]),
  );
  const { summary, warnings } = browserTimings(
    [timed('e2e', 'webkit', 130, 144), timed('visual', 'webkit', 180, 230)],
    limits,
    prior,
  );
  assert.ok(
    summary.includes('| E2E | WebKit | 5 | 1m 40s | ⚠️ +30s (+30%) | 2m 40s | -16s (-10%) |'),
  );
  assert.ok(summary.includes('| Visual | WebKit | 5 | 3m 20s | -20s (-10%) | 3m 50s | 0s (0%) |'));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /E2E \/ WebKit .*test step/);
  assert.doesNotMatch(warnings[0], /full job/);
});

test('a slowdown requires both the relative and absolute increases and warns once per pair', () => {
  const row = (step, elapsed) => timed('visual', 'chromium', step, elapsed);
  const prior = baseline(...Array.from({ length: 3 }, () => [row(80, 200)]));
  const warn = (step, elapsed) => browserTimings([row(step, elapsed)], limits, prior).warnings;
  assert.deepEqual(warn(109, 259), []); // +36.25% but only 29s, and +59s but only 29.5%.
  assert.match(warn(80, 260)[0], /full job/);
  assert.doesNotMatch(warn(80, 260)[0], /test step/);
  const both = warn(110, 260);
  assert.equal(both.length, 1);
  assert.match(both[0], /test step .*full job/);
});

test('short smoke steps have a 10s floor and use both middle values for even sample counts', () => {
  const smokeJob = (n) => timed('smoke', 'firefox', n, 40);
  const prior = baseline(...[6, 8, 5, 7].map((n) => [smokeJob(n)]));
  const { summary, warnings } = browserTimings([smokeJob(16)], limits, prior);
  assert.ok(summary.includes('| Smoke | Firefox | 4 | 6.5s | +9.5s (+146.2%) |'));
  assert.deepEqual(warnings, []);
  const odd = baseline(...[5, 7, 6].map((n) => [smokeJob(n)]));
  assert.match(browserTimings([smokeJob(16)], limits, odd).warnings[0], /Smoke \/ Firefox/);
});

test('Playwright counts come from a complete run, independent of workers and GitHub notices', () => {
  const timestamp = '2026-12-25T23:42:45.9048415Z ';
  for (const [count, workers, duration] of [
    [1, 1, '503ms'],
    [4, 3, '20.8s'],
    [115, 2, '2.3m'],
    [256, 2, '3.7m'],
  ]) {
    const start = `Running ${count} test${count === 1 ? '' : 's'} using ${workers} worker${workers === 1 ? '' : 's'}`;
    const done = `${count} passed (${duration})`;
    const log = [start, '  ✓ 1 [webkit] example', `  \x1b[32m${done}\x1b[0m`, '##[notice]  ' + done]
      .map((line) => timestamp + line)
      .join('\r\n');
    assert.equal(scenarioCount(log), count);
    for (const invalid of [
      start,
      done,
      log + '\n' + log,
      done + '\n' + start,
      log + '\n' + done,
      start + '\n0 passed (3s)',
    ]) {
      assert.equal(scenarioCount(invalid), null);
    }
  }
  assert.equal(scenarioCount('Running 4 tests using 3 workers\n1 skipped\n3 passed (4s)'), null);
});

test('the 1.0.160 smoke report keeps all trend points without comparing two, three and four tests', () => {
  const matrix = (scenarios, times) =>
    ['chromium', 'firefox', 'webkit'].map((browser, i) => ({
      ...timed('smoke', browser, times[i], times[i] + 30),
      scenarios,
    }));
  const prior = baseline(
    matrix(4, [26, 31, 32]),
    matrix(3, [12, 15, 19]),
    matrix(2, [6, 8, 10]),
    matrix(2, [5, 9, 8]),
    matrix(2, [8, 7, 10]),
  );
  const { summary, warnings, trends } = browserTimings(matrix(4, [24, 19, 21]), limits, prior);
  assert.deepEqual(warnings, []);
  assert.equal(summary.match(/Excluded 4 with different counts · Need 3 matching runs/g).length, 3);
  assert.match(summary, /Smoke \| WebKit \| 1 \| — \| — \| — \| —/);
  assert.match(summary, /Smoke \| WebKit .*21s .*\| 4 \|/);
  assert.deepEqual(
    trends.suites[2].series[2].samples.map((s) => s.test),
    [10, 8, 10, 19, 32],
  );
});

test('both medians use only matching counts and real slowdowns still warn in every suite', () => {
  for (const suite of Object.keys(limits)) {
    const row = (scenarios, step) => ({ ...timed(suite, 'webkit', step, step + 30), scenarios });
    const prior = baseline([row(3, 5)], [row(4, 100)], [row(5, 450)], [row(4, 90)], [row(4, 110)]);
    const result = browserTimings([row(4, 140)], limits, prior);
    assert.equal(result.warnings.length, 1);
    assert.match(
      result.warnings[0],
      /3 main runs .*test step .*1m 40s median.*full job .*2m 10s median/,
    );
    assert.match(result.summary, /Excluded 2 with different counts/);
    const smaller = browserTimings([row(2, 250)], limits, prior);
    assert.deepEqual(smaller.warnings, []);
  }
});

test('only comparable primary jobs need logs and one missing log does not block the rest', async () => {
  const row = (id, seconds = 100) => ({ ...timed('e2e', 'webkit', seconds, seconds + 45), id });
  const jobs = [row(100, 145), { ...row(101), name: 'e2e (webkit) repeat 2' }];
  const prior = baseline([row(1)], [row(2)], [row(3)], [row(4)], [row(5)], [row(6)]);
  prior.history[0].jobs.push({ ...timed('smoke', 'webkit', 9, 40), id: 20 });
  prior.history[1].jobs[0].conclusion = 'failure';
  const calls = [];
  await loadScenarioCounts({ jobs, ...prior }, async (id) => {
    calls.push(id);
    if (id === 3) throw new Error('Log expired');
    return 115;
  });
  assert.deepEqual(
    calls.toSorted((a, b) => a - b),
    [1, 3, 4, 5, 100],
  );
  const { summary, warnings } = browserTimings(jobs, limits, prior);
  assert.match(summary, /E2E \| WebKit \| 3 .*Excluded 1 with unknown counts/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /WebKit .*3 main runs/);
});

test('unknown counts never match one another or suppress the independent timeout warning', () => {
  const row = (scenarios, step) => ({ ...timed('e2e', 'webkit', step, step + 30), scenarios });
  const prior = baseline(...[undefined, null, 0, -1, 2.5].map((n) => [row(n, 30)]));
  for (const count of [undefined, 115]) {
    const result = browserTimings([row(count, 930)], limits, prior);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /80%/);
    assert.match(
      result.summary,
      count ? /Excluded 5 with unknown counts/ : /Current count unavailable/,
    );
  }
});

test('failed, skipped, missing and invalid samples do not generate misleading comparisons', () => {
  const example = () => timed('e2e', 'webkit', 20, 50);
  const failed = { ...example(), conclusion: 'failure' };
  const skipped = example();
  skipped.steps[0].conclusion = 'skipped';
  const prior = baseline([example()], [failed], [skipped], [], [timed('e2e', 'webkit', 0, 60)]);
  const { summary, warnings } = browserTimings([timed('e2e', 'webkit', 90, 150)], limits, prior);
  assert.ok(summary.includes('| E2E | WebKit | 1 | — | — | — | — |'));
  assert.deepEqual(warnings, []);
  const valid = baseline([example()], [example()], [example()]);
  const cancelled = { ...job('e2e', 'webkit', 1216), conclusion: 'cancelled' };
  const timeout = browserTimings([cancelled], limits, valid);
  assert.equal(timeout.warnings.length, 1);
  assert.match(timeout.warnings[0], /101%/);
  assert.doesNotMatch(timeout.summary, /slowed down|NaN|Infinity|Step median/);
});

const runEnv = { GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: '88', GITHUB_RUN_ATTEMPT: '2' };

test('history follows the original workflow and excludes newer runs and later retries', async () => {
  const calls = [];
  const data = await timingRuns(runEnv, (path, paginate) => {
    calls.push(path);
    if (path.endsWith('/runs/88')) {
      return { workflow_id: 7, run_number: 14, created_at: '2026-12-24T11:00:00Z' };
    }
    if (path.includes('/workflows/')) {
      return {
        workflow_runs: [15, 14, 13, 12, 11].map((number) => ({
          id: 100 + number,
          run_number: number,
          run_attempt: 3,
          updated_at: number === 12 ? '2026-12-25T12:00:00Z' : '2026-12-23T12:00:00Z',
        })),
      };
    }
    assert.equal(paginate, true);
    return [{ jobs: [1] }, { jobs: [2] }];
  });
  assert.deepEqual(data.jobs, [1, 2]);
  assert.match(calls[0], /runs\/88\/attempts\/2\/jobs/);
  assert.match(
    calls[2],
    /workflows\/7\/runs\?branch=main&event=push&status=success&created=%3C2026-12-24T11%3A00%3A00Z&per_page=20/,
  );
  assert.deepEqual(
    data.history.map((run) => run.number),
    [13, 11],
  );
  assert.match(calls[3], /runs\/113\/attempts\/3\/jobs/);
  assert.equal(data.incomplete, false);
});

test('a history API failure keeps current durations and the existing timeout warnings', async () => {
  const warningSeconds = limits.visual * 60 * 0.8;
  const { jobs, ...prior } = await timingRuns(runEnv, (path) => {
    if (path.includes('/attempts/2/')) return [{ jobs: [job('visual', 'webkit', warningSeconds)] }];
    throw new Error('API unavailable');
  });
  const { summary, warnings } = browserTimings(jobs, limits, prior);
  assert.match(summary, /Some historical data could not be retrieved/);
  assert.match(summary, /No main runs available for trends/);
  assert.match(summary, /Visual .*WebKit .*80%/);
  assert.equal(warnings.length, 1);
});

test('one unavailable prior attempt still lets the other runs expose a slowdown', async () => {
  const { jobs, ...prior } = await timingRuns(runEnv, (path) => {
    if (path.includes('/88/attempts/')) return [{ jobs: [timed('e2e', 'webkit', 135, 180)] }];
    if (path.endsWith('/runs/88')) {
      return { workflow_id: 7, run_number: 14, created_at: '2026-12-24T11:00:00Z' };
    }
    if (path.includes('/workflows/')) {
      return {
        workflow_runs: [10, 11, 12, 13].map((id) => ({
          id,
          run_number: id,
          run_attempt: 1,
          updated_at: '2026-12-22T11:00:00Z',
          html_url: `https://github.com/owner/repo/actions/runs/${id}`,
        })),
      };
    }
    if (path.includes('/12/attempts/')) throw new Error('Attempt unavailable');
    return [{ jobs: [timed('e2e', 'webkit', 100, 145)] }];
  });
  const { summary, warnings } = browserTimings(jobs, limits, prior);
  assert.match(summary, /Some historical data could not be retrieved/);
  assert.match(summary, /\[#13\].*\[#11\].*\[#10\]/);
  assert.doesNotMatch(summary, /\[#12\]/);
  assert.match(summary, /E2E \| WebKit \| 3 \| `▄▄·▄` 100s \| `▄▄·▄` 145s/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /WebKit .*3 main runs .*35%/);
});

test('trends use 20 main runs in chronological order, adding the current attempt only on main', async () => {
  for (const event of ['pull_request', 'push']) {
    const calls = [];
    const current = [timed('e2e', 'chromium', 130, 180)];
    const { jobs, ...prior } = await timingRuns(runEnv, (path) => {
      if (path.includes('/88/attempts/')) return [{ jobs: current }];
      if (path.endsWith('/runs/88')) {
        return {
          event,
          head_branch: 'main',
          workflow_id: 7,
          run_number: 100,
          created_at: '2026-12-24T11:00:00Z',
        };
      }
      if (path.includes('/workflows/')) {
        return {
          workflow_runs: Array.from({ length: 20 }, (_, i) => ({
            id: 1000 + i,
            run_number: 80 + i,
            run_attempt: 1,
            updated_at: '2026-12-23T12:00:00Z',
          })),
        };
      }
      const id = Number(path.match(/runs\/(\d+)\/attempts/)[1]);
      calls.push(id);
      // The older, much slower runs must never influence the five-run warning threshold.
      const step = id >= 1015 ? 100 : 400;
      return [
        { jobs: [timed('e2e', 'chromium', step, step + 45), timed('smoke', 'webkit', 9, 40)] },
      ];
    });
    const { trends, summary, warnings } = browserTimings(jobs, limits, prior);
    const push = event === 'push';
    assert.equal(calls.length, push ? 19 : 20);
    assert.deepEqual(
      trends.runs,
      Array.from({ length: 20 }, (_, i) => (push ? 81 : 80) + i),
    );
    assert.equal(trends.suites[0].series[0].samples.at(-1).test, push ? 130 : 100);
    assert.equal(trends.suites[2].series[2].samples.at(-1)?.test, push ? undefined : 9);
    assert.match(summary, /E2E \| Chromium \| 5 \| 1m 40s \| ⚠️ \+30s/);
    assert.equal(warnings.length, 1);
    assert.match(summary, /20 main runs/);
  }
});

test('all suites chart independent test and job series, with exact times in the offline report', () => {
  const matrix = (offset) =>
    Object.keys(limits).flatMap((suite, i) =>
      ci.e2e.strategy.matrix.browser.map((browser, j) =>
        timed(suite, browser, 10 * (i + 1) + j + offset, 90 + j - offset),
      ),
    );
  const { trends, summary } = browserTimings([], limits, baseline(matrix(7), matrix(3), matrix(0)));
  const chartRows = summary
    .split('### Browser timing trends')[1]
    .split('\n')
    .filter((s) => s.includes('| 3 |'));
  assert.equal(chartRows.length, 9);
  assert.match(chartRows[0], /E2E \| Chromium \| 3 \| `▁▄█` 10–17s \| `█▅▁` 83–90s/);
  assert.match(chartRows[4], /Visual \| Firefox \| 3 \| `▁▄█` 21–28s/);
  assert.match(chartRows[8], /Smoke \| WebKit \| 3 \| `▁▄█` 32–39s/);
  const html = trendHtml(trends);
  assert.equal(html.match(/<figure>/g).length, 6);
  assert.equal(html.match(/class="line"/g).length, 18);
  assert.equal(html.match(/<details>/g).length, 3);
  assert.match(html, /#8 · Chromium · 10s/);
  assert.match(html, /#10 · WebKit · 85s/);
  assert.match(html, /<td>39s \/ 85s<\/td>/);
  assert.doesNotMatch(html, /<script|https?:|NaN|undefined|Infinity/);
});

test('trend lines break at invalid, failed or missing samples and tables keep all run numbers', () => {
  const point = timed('visual', 'firefox', 40, 60);
  const invalid = timed('visual', 'firefox', 90, 60);
  const failed = { ...point, conclusion: 'failure' };
  const prior = baseline([point], [point], [failed], [invalid], [], [point], []);
  const { trends, summary } = browserTimings([], limits, prior);
  assert.match(summary, /Visual \| Firefox \| 3 \| `·▄···▄▄` 40s \| `·▄···▄▄` 60s/);
  const html = trendHtml(trends);
  assert.match(html, /first measurement \(#5\)/);
  assert.match(html, /<th scope="row">#4<\/th>/);
  assert.match(html, /class="line" d="M[\d ]+M[\d ]+L[\d ]+"/);
  assert.doesNotMatch(html, /#(?:6|7|8) · Firefox|NaN|undefined|Infinity/);
  assert.match(html, /No measurements yet/);
});

test('a single measurement has a visible marker and no invented slope', () => {
  const { trends, summary } = browserTimings(
    [],
    limits,
    baseline([timed('smoke', 'webkit', 5, 25)]),
  );
  assert.match(summary, /1 main run\*\*/);
  assert.match(summary, /Smoke \| WebKit \| 1 \| `▄` 5s \| `▄` 25s/);
  const html = trendHtml(trends);
  assert.match(html, /class="line" d="M260 \d+"/);
  assert.match(html, /#10 · WebKit · 5s/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test('CI archives just the HTML report under a distinct artifact name for each attempt', () => {
  const upload = report.steps.find((s) => s.id === 'charts');
  assert.equal(upload.uses, 'actions/upload-artifact@v7');
  assert.equal(upload.with.name, 'browser-trends-${{ github.run_attempt }}');
  assert.equal(upload.with.path, env.BROWSER_TRENDS_PATH);
  assert.ok(upload.with.path.endsWith(`/${upload.with.name}.html`));
  assert.equal(upload.with.archive, true);
  assert.equal(upload.with['if-no-files-found'], 'ignore');
  assert.equal(upload.with['retention-days'], 14);
  const link = report.steps.at(-1);
  assert.equal(link.if, "steps.charts.outputs.artifact-url != ''");
  assert.equal(link.env.REPORT_URL, '${{ steps.charts.outputs.artifact-url }}');
  assert.equal(link.env.REPORT_NAME, upload.with.name);
  assert.equal(link.env.BROWSER_TRENDS_PATH, upload.with.path);
});

function chartDownload(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gameweld-charts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const summary = join(dir, 'summary.md');
  const original = join(dir, 'browser-trends-2.html');
  writeFileSync(original, '<html>report</html>');
  const url = 'https://github.com/owner/repo/actions/runs/123/artifacts/456';
  const command = 'gh run download 123 --repo owner/repo --name browser-trends-2';
  // Stand in for gh locally. The workflow itself exercises the published ZIP with the real CLI.
  const script = `
    calls=0
    sleep() { echo "delay=$1"; }
    gh() {
      [[ "gh \${*:1:7}" == "$EXPECTED" && "$8" == --dir ]] || return 2
      calls=$((calls + 1))
      echo "call=$calls"
      [[ ! -e "$9/browser-trends-2.html" ]] || return 3
      if (( calls <= FAILURES )); then
        echo partial > "$9/browser-trends-2.html"
        echo "$ERROR" >&2
        return 17
      fi
      printf '%s' "$DOWNLOADED" > "$9/browser-trends-2.html"
    }
    ${report.steps.at(-1).run}
  `;
  const run = (
    html,
    failures = 0,
    error = 'error downloading browser-trends-2: HTTP 404: Not Found',
  ) =>
    spawnSync('bash', ['-e', '-c', script], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        RUNNER_TEMP: dir,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_RUN_ID: '123',
        GITHUB_REPOSITORY: 'owner/repo',
        REPORT_NAME: 'browser-trends-2',
        REPORT_URL: url,
        BROWSER_TRENDS_PATH: original,
        EXPECTED: command,
        DOWNLOADED: html,
        FAILURES: String(failures),
        ERROR: error,
      },
    });
  return { run, summary, url, command };
}

test('the summary command selects the current attempt and CI rejects a mismatched download', (t) => {
  const { run, summary, url, command } = chartDownload(t);
  const ok = run('<html>report</html>');
  assert.equal(ok.stdout, 'call=1\n');
  assert.equal(ok.status, 0, ok.stderr);
  const markdown = readFileSync(summary, 'utf8');
  assert.ok(markdown.includes(`(ZIP)](${url})`));
  assert.ok(markdown.includes(`\`${command}\``));
  const mismatch = run('<html>different</html>');
  assert.equal(mismatch.status, 1);
  assert.doesNotMatch(mismatch.stdout, /delay=/);
});

test('a late ZIP is downloaded into a clean directory and linked just once', (t) => {
  const { run, summary } = chartDownload(t);
  const late = run('<html>report</html>', 4);
  assert.equal(late.status, 0, late.stderr);
  assert.deepEqual(late.stdout.match(/delay=\d+/g), ['delay=2', 'delay=4', 'delay=8', 'delay=16']);
  assert.equal(readFileSync(summary, 'utf8').match(/gh run download/g)?.length, 1);
  assert.equal(run('<html>report</html>', 1, 'no matching artifacts found to download').status, 0);
  assert.equal(run('corrupt', 1).status, 1);
});

test('retry the report ZIP when gh cannot yet match its name', (t) => {
  const { run } = chartDownload(t);
  const error = 'no artifact matches any of the names or patterns provided';
  const result = run('<html>report</html>', 1, error);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.match(/call=\d+|delay=\d+/g), ['call=1', 'delay=2', 'call=2']);
});

test('persistent 404 stops after five attempts and other CLI errors fail immediately', (t) => {
  const { run } = chartDownload(t);
  const missing = run('', 10);
  assert.equal(missing.status, 17);
  assert.equal(missing.stdout.match(/call=/g)?.length, 5);
  assert.equal(missing.stdout.match(/delay=/g)?.length, 4);
  assert.match(missing.stderr, /HTTP 404/);
  for (const error of ['HTTP 403: Forbidden', 'zip: not a valid zip file']) {
    const failed = run('', 10, error);
    assert.equal(failed.status, 17);
    assert.equal(failed.stdout, 'call=1\n');
    assert.equal(failed.stderr.trim(), error);
  }
});

test('the live timer warns during a slow test and preserves the test exit status', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gameweld-timer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const step = join(dir, 'step.sh');
  function run(script, start, job = 'smoke', browser = 'webkit') {
    writeFileSync(step, script);
    return spawnSync('bash', ['scripts/browser-step.sh', step], {
      encoding: 'utf8',
      timeout: 5000,
      env: {
        ...process.env,
        GITHUB_JOB: job,
        BROWSER_NAME: browser,
        BROWSER_STEPS_START: String(start),
        TIMEOUT_MINUTES: String(limits[job]),
      },
    });
  }

  const fast = run('echo done', Date.now() / 1000);
  assert.equal(fast.status, 0);
  assert.equal(fast.stdout, 'done\n');
  assert.doesNotMatch(fast.stderr, /Firefox .* timing/);

  for (const job of ['visual', 'e2e']) {
    for (const [engine, label] of [
      ['firefox', 'Firefox'],
      ['chromium', 'Chromium'],
      ['webkit', 'WebKit'],
    ]) {
      const timed = run('echo done', Date.now() / 1000, job, engine);
      assert.equal(timed.status, 0);
      assert.equal(timed.stdout, 'done\n');
      assert.match(timed.stderr, new RegExp(`${label} ${job} timing .*elapsed=.*user=.*system=`));
      const failed = run("bash -c 'exit 17'\necho unreachable", Date.now() / 1000, job, engine);
      assert.equal(failed.status, 17);
      assert.doesNotMatch(failed.stdout, /unreachable/);
    }
  }

  // Simulate setup consuming the warning budget. Wait for the timer without sleeping.
  const slow = run("wait\necho finished\nbash -c 'exit 17'\necho unreachable", 1);
  assert.equal(slow.status, 17);
  assert.match(slow.stdout, /^::warning .*Smoke \/ WebKit .*80%.*\nfinished\n$/);
});

test('WebKit combines both language intervals and counts, while keeping per-runner limits and checkout times', async () => {
  const part = (id, lang, start, end) => {
    const item = job('visual', 'webkit', end - start);
    Object.assign(item, {
      id,
      name: 'visual (webkit-' + lang + ')',
      scenarios: null,
      ...interval(start, end),
    });
    Object.assign(item.steps[0], interval(start + 30, end - 5));
    item.steps.push({ name: 'Run actions/checkout@v7', ...interval(start + 10, start + 13) });
    return item;
  };
  const en = part(1, 'en', 0, 300);
  const pl = part(2, 'pl', 45, 330);
  const repeat = { ...en, id: 3, name: en.name + ' repeat 2' };
  const jobs = [pl, repeat, en];
  const old = { ...timed('visual', 'webkit', 500, 550), id: 4 };
  const prior = baseline([old], [{ ...old, id: 5 }], [{ ...old, id: 6 }]);
  const calls = [];
  await loadScenarioCounts({ jobs, ...prior }, async (id) => {
    calls.push(id);
    return id < 4 ? 232 : 464;
  });
  assert.deepEqual(calls.sort(), [1, 2, 4, 5, 6]);
  const { summary, warnings } = browserTimings(jobs, limits, prior);
  assert.deepEqual(warnings, []);
  assert.match(
    summary,
    /Visual \| WebKit \| EN .*PL .*\| 4m 55s \| 5m 30s \| 20m \| 25% \| 464 \|/,
  );
  assert.match(summary, /visual \(webkit-pl\).*\| — \| 3s \| 4m 10s \| 4m 45s/);
  assert.match(summary, /Visual \| WebKit \| 3 \| 8m 20s/);
  assert.match(browserTimings([en], limits, prior).summary, /PL not run \| — \| —/);
  pl.scenarios = null;
  assert.match(browserTimings(jobs, limits, prior).summary, /Current count unavailable/);
  pl.conclusion = 'failure';
  const failed = browserTimings(jobs, limits, prior);
  assert.match(failed.summary, /PL \[failure\]/);
  assert.doesNotMatch(
    failed.summary.split('### Browser timing trends')[0],
    /Visual \| WebKit \| 3 \|/,
  );
});
