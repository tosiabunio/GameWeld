import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout } from 'node:timers';

const browsers = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const suites = { e2e: 'E2E', visual: 'Visual', smoke: 'Smoke' };
const warningPercent = 80;

function seconds(item) {
  if (!item || item.conclusion === 'skipped') return null;
  const ms = Date.parse(item.completed_at) - Date.parse(item.started_at);
  return ms >= 0 ? Math.floor(ms / 1000) : null;
}

function duration(value) {
  if (value === null) return '—';
  return value < 60
    ? `${value}s`
    : `${Math.floor(value / 60)}m ${String(value % 60).padStart(2, '0')}s`;
}

function testStepName(suite, browser) {
  return suite === 'visual'
    ? `Compare screenshots and check responsive layouts in ${browser}`
    : `Run npm run test:${suite} -- --project=${browser}`;
}

export function browserTimings(jobs, limits) {
  const lines = [
    '## Browser test durations',
    '',
    '| Suite | Browser | Result | Test step | Full job | Limit | Used |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |',
  ];
  const warnings = [];
  for (const [suite, label] of Object.entries(suites)) {
    const minutes = limits[suite];
    if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`Invalid ${suite} timeout`);
    const limit = minutes * 60;
    for (const [browser, name] of Object.entries(browsers)) {
      // Reusable workflow jobs have a caller prefix, e.g. "deploy / smoke (webkit)".
      const job = jobs.find((j) => j.name.split(' / ').at(-1) === `${suite} (${browser})`);
      const step = job?.steps?.find((s) => s.name === testStepName(suite, browser));
      const elapsed = seconds(job);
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
        `| ${label} | ${name} | ${link} | ${duration(seconds(step))} | ${duration(elapsed)} | ${minutes}m | ${used} |`,
      );
    }
  }
  lines.push(
    '',
    `Warnings start at ${warningPercent}% of the full job limit, including setup and cleanup.`,
    'The visual step includes the Docker build. A dash means no timing was recorded in this attempt.',
    '',
  );
  return { summary: lines.join('\n'), warnings };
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

function writeSummary() {
  const { GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_STEP_SUMMARY } = process.env;
  const path = `repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/attempts/${GITHUB_RUN_ATTEMPT}/jobs?per_page=100`;
  const pages = execFileSync('gh', ['api', '--paginate', '--slurp', path], { encoding: 'utf8' });
  const jobs = JSON.parse(pages).flatMap((page) => page.jobs);
  const { summary, warnings } = browserTimings(jobs, {
    e2e: Number(process.env.E2E_TIMEOUT_MINUTES),
    visual: Number(process.env.VISUAL_TIMEOUT_MINUTES),
    smoke: Number(process.env.SMOKE_TIMEOUT_MINUTES),
  });
  appendFileSync(GITHUB_STEP_SUMMARY, summary);
  for (const message of warnings) console.log(`::warning title=Browser test duration::${message}`);
}

if (import.meta.main) {
  if (process.argv[2] === '--watch') watchTests();
  else writeSummary();
}
