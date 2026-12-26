import { execFile } from 'node:child_process';
import { promisify, stripVTControlCharacters } from 'node:util';

const exec = promisify(execFile);
export const trendSize = 20;
const batchSize = 4;

// Use the Playwright invocation in the specific job attempt, including old releases.
// Neither the number of workers nor extra stability jobs are additional scenarios.
export function scenarioCount(log) {
  let scheduled = null;
  let passed = null;
  for (const raw of stripVTControlCharacters(log).split('\n')) {
    const line = raw.trim().replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s+/, '');
    const start = /^Running (\d+) tests? using \d+ workers?$/.exec(line);
    if (start) {
      if (scheduled !== null) return null;
      scheduled = Number(start[1]);
      if (!Number.isSafeInteger(scheduled) || scheduled < 1) return null;
    }
    // A partial log or a run with skipped tests cannot establish the same workload.
    const end = /^(\d+) passed \(\d+(?:\.\d+)?(?:ms|s|m|h)\)$/.exec(line);
    if (end) {
      if (passed !== null || Number(end[1]) !== scheduled) return null;
      passed = scheduled;
    }
  }
  return passed;
}

export async function jobScenarioCount(repository, jobId) {
  const path = `repos/${repository}/actions/jobs/${jobId}/logs`;
  // Keep raw logs out of the report and out of the timing job's console.
  const { stdout } = await exec('gh', ['api', '--allow-escape-sequences', path], {
    timeout: 8000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return scenarioCount(stdout);
}

export async function github(path, paginate = false) {
  const args = paginate ? ['--paginate', '--slurp'] : [];
  const { stdout } = await exec('gh', ['api', ...args, path], {
    timeout: 12_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

export async function timingRuns(env, api = github) {
  const base = `repos/${env.GITHUB_REPOSITORY}/actions`;
  async function jobsFor(id, attempt) {
    const pages = await api(`${base}/runs/${id}/attempts/${attempt}/jobs?per_page=100`, true);
    return pages.flatMap((page) => page.jobs);
  }

  const jobs = await jobsFor(env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT);
  const history = [];
  let mainRun;
  let incomplete = false;
  try {
    // Anchor the window to the original run, even when re-running an old PR.
    const current = await api(`${base}/runs/${env.GITHUB_RUN_ID}`);
    if (current.event === 'push' && current.head_branch === 'main') {
      mainRun = { number: current.run_number, url: current.html_url, jobs };
    }
    const before = encodeURIComponent(`<${current.created_at}`);
    const { workflow_runs: runs } = await api(
      `${base}/workflows/${current.workflow_id}/runs?branch=main&event=push&status=success&created=${before}&per_page=${trendSize}`,
    );
    // A previous run might have been retried after this one started.
    const previous = runs
      .filter((run) => run.run_number < current.run_number && run.updated_at <= current.created_at)
      .sort((a, b) => b.run_number - a.run_number)
      .slice(0, mainRun ? trendSize - 1 : trendSize);
    // Bound the number of simultaneous requests and stay within the report's three minutes.
    for (let i = 0; i < previous.length; i += batchSize) {
      const batch = previous.slice(i, i + batchSize);
      const results = await Promise.allSettled(
        batch.map((run) => jobsFor(run.id, run.run_attempt)),
      );
      for (const [index, result] of results.entries()) {
        const run = batch[index];
        if (result.status === 'rejected') incomplete = true;
        // Keep the slot even when a request fails so every chart shares the same time axis.
        history.push({ number: run.run_number, url: run.html_url, jobs: result.value });
      }
    }
  } catch {
    incomplete = true;
  }
  return { jobs, history, mainRun, incomplete };
}
