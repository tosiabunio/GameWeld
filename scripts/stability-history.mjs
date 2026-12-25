import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { github, trendSize } from './browser-history.mjs';

const exec = promisify(execFile);

async function download(repo, run) {
  const dir = await mkdtemp(join(tmpdir(), 'stability-history-'));
  try {
    await exec(
      'gh',
      [
        'run',
        'download',
        String(run.id),
        '--repo',
        repo,
        '--name',
        'browser-stability-' + run.run_attempt,
        '--dir',
        dir,
      ],
      { timeout: 15000 },
    );
    return JSON.parse(await readFile(join(dir, 'browser-stability.json'), 'utf8'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Read the current report locally, including when a flaky test failed the job.
// Earlier reports belong to completed PRs, regardless of their conclusions.
export async function stabilityHistory(env, current, api = github, load = download) {
  const repo = env.GITHUB_REPOSITORY;
  const base = `repos/${repo}/actions`;
  const number = Number(env.GITHUB_RUN_NUMBER);
  const runs = [{ number, groups: current }];
  let previous, cutoff;
  try {
    const run = await api(`${base}/runs/${env.GITHUB_RUN_ID}`);
    cutoff = run.created_at;
    const before = encodeURIComponent('<' + run.created_at);
    const { workflow_runs } = await api(
      `${base}/workflows/${run.workflow_id}/runs?event=pull_request&status=completed&created=${before}&per_page=${trendSize}`,
    );
    previous = workflow_runs
      .filter((r) => Number.isSafeInteger(r.run_number) && r.run_number < number)
      .sort((a, b) => b.run_number - a.run_number)
      .slice(0, trendSize - 1);
  } catch {
    return { runs, unavailable: true };
  }
  for (let i = 0; i < previous.length; i += 4) {
    const batch = previous.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map(async (r) => {
        // A newer rerun must not leak into an older report.
        if (r.updated_at > cutoff) return null;
        return load(repo, r);
      }),
    );
    for (const [j, result] of results.entries()) {
      runs.push({
        number: batch[j].run_number,
        groups: result.status === 'fulfilled' ? result.value : null,
      });
    }
  }
  return { runs: runs.reverse(), unavailable: false };
}
