import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { artifacts } from './browser-stability.mjs';

const unavailable =
  /HTTP 404\b|no matching artifacts found|no artifact matches any of the names or patterns provided/i;

export async function downloadSamples(root, env, run = spawnSync, wait = sleep) {
  mkdirSync(root, { recursive: true });
  let missing = artifacts;
  for (const delay of [2, 4, 8, 16, 0]) {
    const dir = mkdtempSync(join(root, 'attempt-'));
    const args = [
      'run',
      'download',
      env.GITHUB_RUN_ID,
      '--repo',
      env.GITHUB_REPOSITORY,
      '--dir',
      dir,
    ];
    // Multiple patterns can succeed with a subset. A single --name extracts directly into dir.
    if (missing.length === 1) args.push('--name', missing[0]);
    else for (const name of missing) args.push('--pattern', name);
    // Keep five downloads and backoff within the five-minute job budget.
    const { status, stderr, error } = run('gh', args, { encoding: 'utf8', timeout: 40_000 });
    if (error) throw error;
    const single = missing.length === 1;
    missing = missing.filter((name) => {
      const file = join(dir, single ? '' : name, 'results.json');
      if (!existsSync(file)) return true;
      mkdirSync(join(root, name), { recursive: true });
      renameSync(file, join(root, name, 'results.json'));
      return false;
    });
    if (status === 0 && !missing.length) return;
    if (status !== 0) {
      if (!missing.length || !unavailable.test(stderr)) {
        throw new Error(stderr || 'GitHub CLI download failed');
      }
      console.error(stderr.trim());
    }
    if (!delay) throw new Error('Missing stability artifacts: ' + missing.join(', '));
    console.log(`Waiting for ${missing.length} stability artifacts. Retrying in ${delay}s.`);
    await wait(delay * 1000);
  }
}

if (import.meta.main) await downloadSamples(process.argv[2], process.env);
