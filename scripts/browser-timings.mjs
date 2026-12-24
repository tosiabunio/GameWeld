import { appendFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers';
import { timingRuns, trendSize } from './browser-history.mjs';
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

function measurement(jobs, suite, browser) {
  // Reusable workflow jobs have a caller prefix, e.g. "deploy / smoke (webkit)".
  const job = jobs.find((j) => j.name.split(' / ').at(-1) === `${suite} (${browser})`);
  const step = job?.steps?.find((s) => s.name === testStepName(suite, browser));
  const elapsed = seconds(job);
  const test = seconds(step);
  const comparable =
    job?.conclusion === 'success' && step?.conclusion === 'success' && test > 0 && elapsed >= test;
  return { job, elapsed, test, comparable };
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
  const samples = history
    .map((run) => measurement(run.jobs, suite, browser))
    .filter((sample) => sample.comparable);
  const pair = `${suites[suite]} / ${browsers[browser]}`;
  const row = `| ${suites[suite]} | ${browsers[browser]} | ${samples.length} |`;
  if (samples.length < minimumSamples) return { row: `${row} — | — | — | — |` };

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
    row: `${row} ${step.cells} | ${full.cells} |`,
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
    '| Suite | Browser | Result | Test step | Full job | Limit | Used |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |',
  ];
  const warnings = [];
  const comparisons = [];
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
      const percent = elapsed === null ? null : Math.floor((elapsed * 100) / limit);
      const slow = percent !== null && percent >= warningPercent;
      if (slow) {
        warnings.push(
          `${label} / ${name} took ${duration(elapsed)} (${percent}% of the ${minutes}m job limit).`,
        );
      }
      const result = job?.conclusion ?? 'not run';
      const link = job?.html_url ? `[${result}](${job.html_url})` : result;
      const used = percent === null ? '—' : `${slow ? '⚠️ ' : ''}${percent}%`;
      lines.push(
        `| ${label} | ${name} | ${link} | ${duration(test)} | ${duration(elapsed)} | ${minutes}m | ${used} |`,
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
    'The visual step includes the Docker build. A dash means no timing was recorded in this attempt.',
    '',
    '### Comparison with previous main runs',
    '',
  );
  if (incomplete) lines.push('Some historical data could not be retrieved.', '');
  if (baseline.length && comparisons.length) {
    lines.push(
      `Compared with successful main runs ${baseline.map((r) => `[#${r.number}](${r.url})`).join(', ')}.`,
      '',
      '| Suite | Browser | Samples | Step median | Step change | Job median | Job change |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
      ...comparisons,
      '',
      `Each comparison needs ${minimumSamples} successful samples for the same suite and browser.`,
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
  const { jobs, ...baseline } = await timingRuns(process.env);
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
