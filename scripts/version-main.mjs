import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Publish the section for readers when present. Keep plain descriptions as a fallback,
// without template comments or the verification checklist.
export function releaseNotes(body) {
  const text = (body ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .trim();
  const section =
    /^#{1,2}[ \t]+(?:changelog|release notes|historia zmian|changes|zmiany)[: \t]*$/im.exec(text);
  if (section)
    return text
      .slice(section.index + section[0].length)
      .split(/^#{1,2}\s/m)[0]
      .trim();
  return text
    .split(/^#{1,2}[ \t]+(?:verification|testing|test plan|tests|weryfikacja|testy)\b/im)[0]
    .trim();
}

// Only Git-generated hashes go into the filter. PR text stays JSON data, including
// multiline descriptions, and is never interpolated into a shell command.
function mergedPulls(shas) {
  const output = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      'repos/{owner}/{repo}/pulls?base=main&state=closed&per_page=100',
      '--jq',
      `.[] | select(.merged_at and (.merge_commit_sha as $sha | ${JSON.stringify(shas)} | index($sha))) | {number,title,body,merged_at,merge_commit_sha} | @json`,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const pr = JSON.parse(line);
      return {
        sha: pr.merge_commit_sha,
        mergedAt: pr.merged_at,
        pr: pr.number,
        title: pr.title.trim(),
        body: releaseNotes(pr.body),
      };
    });
}

function pendingMerges(git, getMergedPulls) {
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
  if (!history) return [];
  const commits = history.split('\n').map((line) => line.split(' '));
  const pulls = getMergedPulls(commits.map(([sha]) => sha));
  const bySha = new Map(pulls.map((pull) => [pull.sha, pull]));
  // First-parent order, newest first. A rebase counts only at its recorded tip.
  return commits.flatMap(([sha, ...parents]) => {
    const pull = bySha.get(sha);
    if (pull) return [pull];
    if (parents.length < 2) return [];
    // A merge made outside GitHub still has a version and a commit subject.
    return [
      {
        sha,
        mergedAt: git('show', '-s', '--format=%cI', sha),
        pr: null,
        title: git('show', '-s', '--format=%s', sha),
        body: '',
      },
    ];
  });
}

// Run the model in a short-lived process without the workflow token. It only
// receives the public text. A failed download must not block a release.
function translateNotes(entries) {
  const script = join(import.meta.dirname, 'translate-changelog.mjs');
  const output = execFileSync(process.execPath, [script], {
    env: {},
    input: JSON.stringify(entries),
    encoding: 'utf8',
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(output);
}

function localize(entries, translate) {
  const pending = entries.filter((entry) => !entry.translations);
  if (!pending.length) return;
  try {
    const results = translate(pending.map(({ title, body }) => ({ title, body })));
    pending.forEach((entry, i) => {
      entry.translations = results[i];
    });
  } catch {
    console.warn(
      '::warning::Changelog translation failed. Publishing originals and retrying on the next merge.',
    );
  }
}

/** Run in a full, clean checkout of the push. Only a fast-forward may update main. */
export function versionMain(cwd, pushed, getMergedPulls = mergedPulls, translate = translateNotes) {
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
  if (git('rev-parse', 'HEAD') !== pushed || git('status', '--porcelain')) {
    throw new Error('Expected a clean checkout of the pushed commit');
  }
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    throw new Error('Versioning requires the full history of main');
  }

  git('fetch', '--quiet', '--no-tags', 'origin', 'main');
  const tip = git('rev-parse', 'FETCH_HEAD');
  let saved;
  if (tip !== pushed) {
    if (
      git('show', '-s', '--format=%P', tip) !== pushed ||
      git('diff', '--name-only', pushed, tip) !== 'changelog.json\npackage-lock.json\npackage.json'
    )
      return null;
    // A retry must reproduce the published snapshot even if someone edited the PR later.
    const snapshot = JSON.parse(git('show', `${tip}:changelog.json`));
    getMergedPulls = () => snapshot;
    // Reuse even a failed translation exactly as published, including any backfills.
    saved = new Map(snapshot.map((entry) => [entry.sha, entry.translations]));
  }
  const merges = pendingMerges(git, getMergedPulls);
  const count = merges.length;
  if (!count) return tip === pushed ? pushed : null;

  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'));
  const changelog = JSON.parse(readFileSync(join(cwd, 'changelog.json'), 'utf8'));
  const previous = manifest.version;
  if (
    !/^\d+\.\d+\.\d+$/.test(previous) ||
    lock.version !== previous ||
    lock.packages[''].version !== previous
  ) {
    throw new Error('Expected matching major.minor.patch versions in the root manifests');
  }
  const [major, minor, patch] = previous.split('.').map(Number);
  const entries = merges.map(({ sha, mergedAt, pr, title, body }, index) => {
    // Older pending merges may predate the request. Keep their original minor line.
    const bumpMinor =
      manifest.bumpMinor === true &&
      (index === 0 || JSON.parse(git('show', `${sha}:package.json`)).bumpMinor === true);
    return {
      version: `${major}.${bumpMinor ? minor + 1 : minor}.${patch + count - index}`,
      sha,
      mergedAt,
      pr,
      title,
      body,
    };
  });
  delete manifest.bumpMinor;
  const next = entries[0].version;
  const history = [...entries, ...changelog];
  if (saved) {
    for (const entry of history) entry.translations ??= saved.get(entry.sha);
  } else {
    localize(history, translate);
  }
  manifest.version = lock.version = lock.packages[''].version = next;
  const files = {
    'changelog.json': JSON.stringify(history, null, 2),
    'package.json': JSON.stringify(manifest, null, 2),
    'package-lock.json': JSON.stringify(lock, null, 2),
  };
  if (tip !== pushed) {
    // Reuse a previous attempt only if it pushed this exact tree on top of this merge.
    const sameVersion = Object.entries(files).every(
      ([file, text]) => git('show', `${tip}:${file}`) === text,
    );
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
