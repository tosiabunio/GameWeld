import { appendFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers';
import { jobScenarioCount, timingRuns, trendSize } from './browser-history.mjs';
import { trendHtml, trendSummary } from './browser-trends.mjs';

const browsers = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const suites = { e2e: 'E2E', visual: 'Visual', smoke: 'Smoke' };
const warningPercent = 80;
const comparisonSize = 5;
const minimumSamples = 3;
const increasePercent = 30;
const minimumSeconds = 30;
const smokeStepSeconds = 10;

function seconds(item) {
  if (!item || item.conclusion === 'skipped') return null;
  const ms = Date.parse(item.completed_at) - Date.parse(item.started_at);
  return ms >= 0 ? Math.floor(ms / 1000) : null;
}

function duration(value) {
  if (value === null) return '—';
  if (value < 60) return `${value}s`;
  const remainder = value % 60;
  return `${Math.floor(value / 60)}m ${remainder < 10 ? '0' : ''}${remainder}s`;
}

function testStepName(suite, browser) {
  return suite === 'visual'
    ? `Compare screenshots and check responsive layouts in ${browser}`
    : `Run npm run test:${suite} -- --project=${browser}`;
}

function singleJob(job, suite, browser) {
  const step = job?.steps?.find((s) => s.name === testStepName(suite, browser));
  const elapsed = seconds(job);
  const test = seconds(step);
  const comparable =
    job?.conclusion === 'success' && step?.conclusion === 'success' && test > 0 && elapsed >= test;
  const count = job?.scenarios;
  const scenarios = Number.isSafeInteger(count) && count > 0 ? count : null;
  return { job, step, elapsed, test, comparable, scenarios };
}

// Count the interval across both runners, including staggered starts. The
// workflow timeout still applies to each individual runner.
function span(items) {
  if (items.some((item) => seconds(item) === null)) return null;
  const start = Math.min(...items.map((item) => Date.parse(item.started_at)));
  const end = Math.max(...items.map((item) => Date.parse(item.completed_at)));
  return Math.floor((end - start) / 1000);
}

function measurement(jobs, suite, browser) {
  // Ignore PR repeats and handle the reusable deploy workflow's prefix.
  const find = (id) => jobs.find((j) => j.name.split(' / ').at(-1) === `${suite} (${id})`);
  if (suite === 'visual' && browser === 'webkit') {
    const parts = ['en', 'pl'].map((locale) => singleJob(find('webkit-' + locale), suite, browser));
    if (parts.some((part) => part.job)) {
      return {
        parts,
        elapsed: span(parts.map((part) => part.job)),
        test: span(parts.map((part) => part.step)),
        comparable: parts.every((part) => part.comparable),
        scenarios: parts.every((part) => part.scenarios !== null)
          ? parts.reduce((sum, part) => sum + part.scenarios, 0)
          : null,
      };
    }
  }
  // Also support historical, unsplit WebKit jobs.
  return singleJob(find(browser), suite, browser);
}

function resultLink(job) {
  const result = job?.conclusion ?? 'not run';
  return job?.html_url ? `[${result}](${job.html_url})` : result;
}

// Only fetch logs for the current pairs and the five runs used for comparison.
// The longer chart history and the repeat jobs need no additional requests.
export async function loadScenarioCounts({ jobs, history }, readCount) {
  const selected = [];
  for (const suite of Object.keys(suites)) {
    for (const browser of Object.keys(browsers)) {
      if (measurement(jobs, suite, browser).comparable) selected.push({ suite, browser });
    }
  }
  const targets = [jobs, ...history.slice(0, comparisonSize).map((run) => run.jobs)]
    .flatMap((run) => selected.map(({ suite, browser }) => measurement(run ?? [], suite, browser)))
    .filter(({ comparable }) => comparable)
    .flatMap((measurement) => measurement.parts ?? [measurement]);

  // Leave time in the three-minute report for trend generation and artifact verification.
  const deadline = Date.now() + 45_000;
  const queue = targets.values();
  async function worker() {
    for (const { job } of queue) {
      if (Date.now() >= deadline) return;
      try {
        job.scenarios = await readCount(job.id);
      } catch {
        // Expired or unavailable logs must not hide durations or timeout warnings.
        job.scenarios = null;
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
}

function compare(current, samples, minimum) {
  const sorted = samples.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const delta = current - median;
  const sign = delta > 0 ? '+' : delta < 0 ? '-' : '';
  const percent = Math.round((Math.abs(delta) * 1000) / median) / 10;
  const change = `${sign}${duration(Math.abs(delta))} (${sign}${percent}%)`;
  // Never apply the threshold to a rounded display value.
  const slow = delta >= minimum && delta * 100 >= median * increasePercent;
  return {
    cells: `${duration(median)} | ${slow ? '⚠️ ' : ''}${change}`,
    warning: slow ? `${duration(current)} vs ${duration(median)} median, ${change}` : null,
  };
}

function comparisonRow(current, history, suite, browser) {
  const valid = history
    .map((run) => measurement(run.jobs, suite, browser))
    .filter((sample) => sample.comparable);
  const samples = valid.filter(
    (s) => current.scenarios !== null && s.scenarios === current.scenarios,
  );
  const unknown = valid.filter((s) => s.scenarios === null).length;
  const different = valid.length - samples.length - unknown;
  const notes = [];
  if (current.scenarios === null) notes.push('Current count unavailable');
  else {
    if (different) notes.push(`Excluded ${different} with different counts`);
    if (unknown) notes.push(`Excluded ${unknown} with unknown counts`);
    if (samples.length < minimumSamples) notes.push(`Need ${minimumSamples} matching runs`);
  }
  const note = notes.join(' · ') || '—';
  const pair = `${suites[suite]} / ${browsers[browser]}`;
  const row = `| ${suites[suite]} | ${browsers[browser]} | ${samples.length} |`;
  if (samples.length < minimumSamples) return { row: `${row} — | — | — | — | ${note} |` };

  const step = compare(
    current.test,
    samples.map((s) => s.test),
    suite === 'smoke' ? smokeStepSeconds : minimumSeconds,
  );
  const full = compare(
    current.elapsed,
    samples.map((s) => s.elapsed),
    minimumSeconds,
  );
  const changes = [];
  if (step.warning) changes.push(`test step ${step.warning}`);
  if (full.warning) changes.push(`full job ${full.warning}`);
  return {
    row: `${row} ${step.cells} | ${full.cells} | ${note} |`,
    warning: changes.length
      ? `${pair} slowed down compared with ${samples.length} main runs (${changes.join(', ')}).`
      : null,
  };
}

export function browserTimings(jobs, limits, { history = [], mainRun, incomplete = false } = {}) {
  const baseline = history.slice(0, comparisonSize).filter((run) => run.jobs);
  const window = (mainRun ? [mainRun, ...history] : history).slice(0, trendSize).reverse();
  const trends = { runs: window.map((run) => run.number), suites: [] };
  const lines = [
    '## Browser test durations',
    '',
    '| Suite | Browser | Result | Test step | Full job | Limit | Used | Scenarios |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ];
  const warnings = [];
  const comparisons = [];
  const setup = [];
  for (const [suite, label] of Object.entries(suites)) {
    const series = [];
    trends.suites.push({ label, series });
    const minutes = limits[suite];
    if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`Invalid ${suite} timeout`);
    const limit = minutes * 60;
    for (const [browser, name] of Object.entries(browsers)) {
      const current = measurement(jobs, suite, browser);
      const samples = window.map((run) => {
        const sample = measurement(run.jobs ?? [], suite, browser);
        return sample.comparable ? { test: sample.test, elapsed: sample.elapsed } : null;
      });
      series.push({ name, samples });
      const { job, elapsed, test } = current;
      const runners = current.parts ?? [current];
      for (const runner of runners) {
        if (!runner.job) continue;
        const steps = runner.job.steps ?? [];
        const init = seconds(steps.find((s) => s.name === 'Initialize containers'));
        const checkout = seconds(steps.find((s) => s.name.startsWith('Run actions/checkout@')));
        const label = runner.job.name.split(' / ').at(-1);
        const title = runner.job.html_url ? `[${label}](${runner.job.html_url})` : label;
        setup.push(
          `| ${title} | ${duration(init)} | ${duration(checkout)} | ${duration(runner.test)} | ${duration(runner.elapsed)} |`,
        );
      }
      const longest = runners.reduce(
        (max, r) => (r.elapsed === null ? max : Math.max(max ?? 0, r.elapsed)),
        null,
      );
      const percent = longest === null ? null : Math.floor((longest * 100) / limit);
      const slow = percent !== null && percent >= warningPercent;
      if (slow) {
        warnings.push(
          `${label} / ${name} took ${duration(longest)} (${percent}% of the ${minutes}m job limit).`,
        );
      }
      const link = current.parts
        ? `EN ${resultLink(current.parts[0].job)} · PL ${resultLink(current.parts[1].job)}`
        : resultLink(job);
      const used = percent === null ? '—' : `${slow ? '⚠️ ' : ''}${percent}%`;
      lines.push(
        `| ${label} | ${name} | ${link} | ${duration(test)} | ${duration(elapsed)} | ${minutes}m | ${used} | ${current.scenarios ?? '—'} |`,
      );
      if (current.comparable) {
        const comparison = comparisonRow(current, baseline, suite, browser);
        comparisons.push(comparison.row);
        if (comparison.warning) warnings.push(comparison.warning);
      }
    }
  }
  lines.push(
    '',
    `Warnings start at ${warningPercent}% of the full job limit, including setup and cleanup.`,
    'Full job includes setup and build time. A dash means no timing was recorded in this attempt.',
    '',
    '### Runner setup and execution',
    '',
    '| Job | Containers | Checkout | Test step | Full job |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...setup,
    '',
    'Split WebKit times span the first start through the last finish. Limit usage is the maximum on one runner.',
    '',
    '### Comparison with previous main runs',
    '',
  );
  if (incomplete) lines.push('Some historical data could not be retrieved.', '');
  if (baseline.length && comparisons.length) {
    lines.push(
      `Candidate main runs ${baseline.map((r) => `[#${r.number}](${r.url})`).join(', ')}.`,
      '',
      '| Suite | Browser | Samples | Step median | Step change | Job median | Job change | Notes |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
      ...comparisons,
      '',
      `Each comparison needs ${minimumSamples} successful samples for the same suite, browser and scenario count. Runs with unknown counts are excluded.`,
      `A warning requires an increase of at least ${increasePercent}% and ${minimumSeconds}s (${smokeStepSeconds}s for the smoke test step).`,
      '',
    );
  } else {
    lines.push('No comparable browser timings are available for this attempt.', '');
  }
  lines.push(...trendSummary(trends));
  return { summary: lines.join('\n'), warnings, trends };
}

// The first workflow step runs after container initialization. The final report also
// covers that time, cleanup, and jobs that never reached the test command.
function watchTests() {
  const { GITHUB_JOB, BROWSER_NAME, BROWSER_STEPS_START, TIMEOUT_MINUTES } = process.env;
  const threshold = (Number(TIMEOUT_MINUTES) * 60 * warningPercent) / 100;
  const deadline = (Number(BROWSER_STEPS_START) + threshold) * 1000;
  const suite = suites[GITHUB_JOB];
  const browser = browsers[BROWSER_NAME];
  if (!Number.isFinite(deadline) || !suite || !browser) return;
  setTimeout(
    () => {
      console.log(
        `::warning title=Browser tests still running::${suite} / ${browser} has used at least ${warningPercent}% of its ${TIMEOUT_MINUTES}m job limit.`,
      );
    },
    Math.max(0, deadline - Date.now()),
  );
}

async function writeSummary() {
  const runs = await timingRuns(process.env);
  await loadScenarioCounts(runs, (id) => jobScenarioCount(process.env.GITHUB_REPOSITORY, id));
  const { jobs, ...baseline } = runs;
  const { summary, warnings, trends } = browserTimings(
    jobs,
    {
      e2e: Number(process.env.E2E_TIMEOUT_MINUTES),
      visual: Number(process.env.VISUAL_TIMEOUT_MINUTES),
      smoke: Number(process.env.SMOKE_TIMEOUT_MINUTES),
    },
    baseline,
  );
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  for (const message of warnings) console.log(`::warning title=Browser test duration::${message}`);
  if (process.env.BROWSER_TRENDS_PATH && trends.runs.length) {
    writeFileSync(process.env.BROWSER_TRENDS_PATH, trendHtml(trends));
  }
}

if (import.meta.main) {
  if (process.argv[2] === '--watch') watchTests();
  else await writeSummary();
}
