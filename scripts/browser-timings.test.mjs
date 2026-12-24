import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL } from 'node:url';
import { parse } from 'yaml';
import { browserTimings } from './browser-timings.mjs';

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
  const step = config.steps.find((s) => /^(npm run test:|make visual)/.test(s.run));
  const name = (step.name ?? `Run ${step.run}`).replace('${{ matrix.browser }}', browser);
  return {
    name: `${suite === 'smoke' ? 'deploy / ' : ''}${suite} (${browser})`,
    html_url: 'https://github.com/tosiabunio/GameWeld/actions/runs/1/job/2',
    conclusion: 'success',
    ...interval(0, elapsed),
    steps: [{ name, conclusion: 'success', ...interval(30, 41) }],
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
    assert.equal(step.env.BROWSER_NAME, '${{ matrix.browser }}');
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

test('the live timer warns during a slow test and preserves the test exit status', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gameweld-timer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const step = join(dir, 'step.sh');
  function run(script, start) {
    writeFileSync(step, script);
    return spawnSync('bash', ['scripts/browser-step.sh', step], {
      encoding: 'utf8',
      timeout: 5000,
      env: {
        ...process.env,
        GITHUB_JOB: 'smoke',
        BROWSER_NAME: 'webkit',
        BROWSER_STEPS_START: String(start),
        TIMEOUT_MINUTES: String(limits.smoke),
      },
    });
  }

  const fast = run('echo done', Date.now() / 1000);
  assert.equal(fast.status, 0);
  assert.equal(fast.stdout, 'done\n');

  // Simulate setup consuming the warning budget. Wait for the timer without sleeping.
  const slow = run("wait\necho finished\nbash -c 'exit 17'\necho unreachable", 1);
  assert.equal(slow.status, 17);
  assert.match(slow.stdout, /^::warning .*Smoke \/ WebKit .*80%.*\nfinished\n$/);
});
