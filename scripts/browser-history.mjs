import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export const trendSize = 20;
const batchSize = 4;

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
