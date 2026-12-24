import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Squash and rebase leave no merge commit. GitHub records the tip of either operation
// as merge_commit_sha, even when a rebase puts several commits on main.
function mergedTips() {
  const output = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      'repos/{owner}/{repo}/pulls?base=main&state=closed&per_page=100',
      '--jq',
      '.[] | select(.merged_at != null) | .merge_commit_sha',
    ],
    { encoding: 'utf8' },
  );
  return new Set(output.trim().split('\n'));
}

function pendingMerges(git, getMergedTips) {
  // Count every pending merge, including ones from a previous run interrupted before
  // pushing the version. Dependency edits elsewhere in package.json do not reset this.
  const base = git(
    'log',
    '--first-parent',
    '-1',
    '--format=%H',
    '-G^  "version":',
    '--',
    'package.json',
  );
  if (!base) throw new Error('Could not find the previous application version');
  const history = git('rev-list', '--first-parent', '--parents', `${base}..HEAD`);
  if (!history) return 0;
  const commits = history.split('\n').map((line) => line.split(' '));
  const tips = commits.some((commit) => commit.length === 2) ? getMergedTips() : new Set();
  return commits.filter(([sha, ...parents]) => parents.length > 1 || tips.has(sha)).length;
}

/** Run in a full, clean checkout of the push. Only a fast-forward may update main. */
export function versionMain(cwd, pushed, getMergedTips = mergedTips) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  if (git('rev-parse', 'HEAD') !== pushed || git('status', '--porcelain')) {
    throw new Error('Expected a clean checkout of the pushed commit');
  }
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('Versioning requires the full history of main');
  }

  const count = pendingMerges(git, getMergedTips);
  git('fetch', '--quiet', '--no-tags', 'origin', 'main');
  const tip = git('rev-parse', 'FETCH_HEAD');
  if (!count) return tip === pushed ? pushed : null;

  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'));
  const previous = manifest.version;
  if (
    !/^\d+\.\d+\.\d+$/.test(previous) ||
    lock.version !== previous ||
    lock.packages[''].version !== previous
  ) {
    throw new Error('Expected matching major.minor.patch versions in the root manifests');
  }
  const next = previous.replace(/\d+$/, (patch) => String(Number(patch) + count));
  manifest.version = lock.version = lock.packages[''].version = next;
  const files = {
    'package.json': JSON.stringify(manifest, null, 2),
    'package-lock.json': JSON.stringify(lock, null, 2),
  };
  if (tip !== pushed) {
    // Reuse a previous attempt only if it pushed this exact tree on top of this merge.
    const sameVersion =
      git('show', '-s', '--format=%P', tip) === pushed &&
      git('diff', '--name-only', pushed, tip) === 'package-lock.json\npackage.json' &&
      Object.entries(files).every(([file, text]) => git('show', `${tip}:${file}`) === text);
    return sameVersion ? tip : null;
  }

  for (const [file, text] of Object.entries(files)) writeFileSync(join(cwd, file), text + '\n');
  git('add', '--', ...Object.keys(files));
  git(
    '-c',
    'user.name=github-actions[bot]',
    '-c',
    'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit',
    '-m',
    `Set GameWeld version to ${next}`,
  );
  git('push', 'origin', 'HEAD:refs/heads/main');
  return git('rev-parse', 'HEAD');
}

if (import.meta.main) {
  const { GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_SHA, GITHUB_OUTPUT } = process.env;
  if (GITHUB_EVENT_NAME !== 'push' || GITHUB_REF !== 'refs/heads/main' || !GITHUB_OUTPUT) {
    throw new Error('Only run from the main push workflow');
  }
  const sha = versionMain(process.cwd(), GITHUB_SHA);
  if (sha) appendFileSync(GITHUB_OUTPUT, `sha=${sha}\n`);
  else console.log('A newer push is handling main.');
}
