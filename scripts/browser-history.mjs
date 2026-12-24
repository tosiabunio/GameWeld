import { execFileSync } from 'node:child_process';

const historySize = 5;

function github(path, paginate = false) {
  const args = paginate ? ['--paginate', '--slurp'] : [];
  return JSON.parse(
    execFileSync('gh', ['api', ...args, path], {
      encoding: 'utf8',
      timeout: 12_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
}

export function timingRuns(env, api = github) {
  const base = `repos/${env.GITHUB_REPOSITORY}/actions`;
  function jobsFor(id, attempt) {
    const pages = api(`${base}/runs/${id}/attempts/${attempt}/jobs?per_page=100`, true);
    return pages.flatMap((page) => page.jobs);
  }

  const jobs = jobsFor(env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT);
  const history = [];
  let incomplete = false;
  try {
    // Anchor the window to the original run, even when re-running an old PR.
    const current = api(`${base}/runs/${env.GITHUB_RUN_ID}`);
    const before = encodeURIComponent(`<${current.created_at}`);
    const { workflow_runs: runs } = api(
      `${base}/workflows/${current.workflow_id}/runs?branch=main&event=push&status=success&created=${before}&per_page=${historySize}`,
    );
    // A previous run might have been retried after this one started.
    const previous = runs
      .filter((run) => run.run_number < current.run_number && run.updated_at <= current.created_at)
      .sort((a, b) => b.run_number - a.run_number)
      .slice(0, historySize);
    for (const run of previous) {
      try {
        history.push({
          number: run.run_number,
          url: run.html_url,
          jobs: jobsFor(run.id, run.run_attempt),
        });
      } catch {
        // A missing attempt must not discard the other samples or today's report.
        incomplete = true;
      }
    }
  } catch {
    incomplete = true;
  }
  return { jobs, history, incomplete };
}
