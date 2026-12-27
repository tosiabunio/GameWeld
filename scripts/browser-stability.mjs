import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const samples = [1, 2, 3];
const browsers = ['chromium', 'firefox', 'webkit'];
const suites = ['e2e', 'visual'];
const targets = (suite, browser) =>
  suite === 'visual' && browser === 'webkit' ? ['webkit-en', 'webkit-pl'] : [browser];
const artifactName = (suite, browser, n) => `stability-data-${suite}-${browser}-${n}`;
export const artifacts = suites.flatMap((suite) =>
  browsers.flatMap((browser) =>
    targets(suite, browser).flatMap((target) => samples.map((n) => artifactName(suite, target, n))),
  ),
);

function classify(runs, expected) {
  const attempts = runs.flat();
  const passed = attempts.includes(expected);
  const failed = attempts.some(
    (status) => ['passed', 'failed', 'timedOut'].includes(status) && status !== expected,
  );
  // Even an incomplete set can prove flakiness, but cannot prove consistency.
  if (passed && failed) return 'flaky';
  if (runs.some((run) => !run.length) || attempts.includes('interrupted')) return 'incomplete';
  if (attempts.every((status) => status === 'skipped')) return 'skipped';
  if (attempts.includes('skipped')) return 'incomplete';
  return failed ? 'failed' : 'stable';
}

function validTest(test) {
  return (
    typeof test?.id === 'string' &&
    typeof test.project === 'string' &&
    typeof test.file === 'string' &&
    Number.isInteger(test.line) &&
    typeof test.title === 'string' &&
    ['passed', 'failed', 'skipped'].includes(test.expected) &&
    Array.isArray(test.attempts) &&
    test.attempts.every((status) =>
      ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'].includes(status),
    )
  );
}

export function compare(suite, browser, reports) {
  const tests = new Map();
  const issues = [];
  for (const [index, report] of reports.entries()) {
    const label = `Sample ${index + 1}`;
    if (!Array.isArray(report?.tests) || !report.tests.length || !report.tests.every(validTest)) {
      issues.push(label + ': missing, empty or invalid report');
      continue;
    }
    if (report.errors || !['passed', 'failed'].includes(report.status)) {
      issues.push(label + ': runner error or interruption');
    }
    for (const { id, attempts, ...info } of report.tests) {
      const key = JSON.stringify([info.project, id]);
      const row = tests.get(key) ?? { id, ...info, runs: samples.map(() => []) };
      if (
        row.runs[index].length ||
        row.expected !== info.expected ||
        (suite === 'visual' ? !info.project.startsWith(browser + '-') : info.project !== browser)
      ) {
        issues.push(label + ': inconsistent test metadata');
        continue;
      }
      row.runs[index] = attempts;
      tests.set(key, row);
    }
    if (
      report.status === 'failed' &&
      !report.tests.some((t) => t.attempts.some((s) => s !== t.expected && s !== 'skipped'))
    ) {
      issues.push(label + ': run failed outside a test');
    }
  }
  const counts = { stable: 0, flaky: 0, failed: 0, skipped: 0, incomplete: 0 };
  const rows = [...tests.values()].map((row) => {
    const outcome = classify(row.runs, row.expected);
    counts[outcome]++;
    return { ...row, outcome };
  });
  return { suite, browser, counts, issues, tests: rows };
}

// Only repository-controlled labels and escaped text go into the Markdown table.
const safe = (value) =>
  String(value)
    .replace(/[\r\n|`]/g, ' ')
    .slice(0, 300);

export function summary(groups) {
  const lines = [
    '## Browser test stability',
    'Three independent runs per browser. A flaky test had both expected and unexpected results. Each visual configuration counts separately.',
    '',
    '| Suite | Browser | Stable | Flaky | Always failed | Skipped | Incomplete |',
    '|---|---|---:|---:|---:|---:|---:|',
  ];
  const details = [];
  for (const { suite, browser, counts, issues, tests } of groups) {
    lines.push(
      `| ${suite} | ${browser} | ${counts.stable} | ${counts.flaky} | ${counts.failed} | ${counts.skipped} | ${counts.incomplete} |`,
    );
    for (const issue of issues) details.push(`- **${suite} / ${browser}** — ${issue}`);
    for (const row of tests) {
      if (['stable', 'skipped'].includes(row.outcome)) continue;
      const runs = row.runs.map((r) => r.join(' → ') || 'missing').join(' / ');
      details.push(
        `- **${row.outcome}** \`${safe(row.project)} · ${safe(row.file)}:${row.line} · ${safe(row.title)}\` — ${runs}`,
      );
    }
  }
  lines.push('', 'See the browser-stability JSON artifact for every test and all three samples.');
  if (details.length)
    lines.push('', '### Results to investigate (first 50)', ...details.slice(0, 50));
  return lines.join('\n') + '\n';
}

function loadSample(root, suite, browser, n) {
  const file = join(root, artifactName(suite, browser, n), 'results.json');
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// Compare repetitions within each language first. This preserves setup failures
// and missing samples even when the other language has a complete report.
function collectBrowser(root, suite, browser) {
  const parts = targets(suite, browser).map((target) => {
    const reports = samples.map((n) => loadSample(root, suite, target, n));
    const group = compare(suite, browser, reports);
    if (target !== browser) {
      const locale = target.split('-')[1];
      if (group.tests.some((t) => t.project.split('-')[2] !== locale)) {
        group.issues.push('Unexpected language in visual report');
      }
      group.issues = group.issues.map((issue) => target + ' ' + issue);
    }
    return group;
  });
  const [total, ...others] = parts;
  for (const part of others) {
    total.tests.push(...part.tests);
    total.issues.push(...part.issues);
    for (const key of Object.keys(total.counts)) total.counts[key] += part.counts[key];
  }
  return total;
}

export function collect(root) {
  return suites.flatMap((suite) => browsers.map((browser) => collectBrowser(root, suite, browser)));
}

if (import.meta.main) {
  const [, , root, output] = process.argv;
  const groups = collect(root);
  writeFileSync(output, JSON.stringify(groups, null, 2));
  const markdown = summary(groups);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  else console.log(markdown);
  for (const { suite, browser, counts, issues } of groups) {
    if (counts.flaky)
      console.log(
        `::warning::${suite} / ${browser} — ${counts.flaky} flaky tests. See Browser test stability.`,
      );
    if (counts.incomplete || issues.length)
      console.log(`::error::Incomplete stability data for ${suite} / ${browser}.`);
    if (counts.flaky || counts.failed || counts.incomplete || issues.length) process.exitCode = 1;
  }
}
