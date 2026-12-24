import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { versionMain } from './version-main.mjs';

// Each push goes to a private, local bare repository. Only GitHub's PR metadata is simulated.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gameweld-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'work');
  const origin = join(dir, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', origin);
  const write = (file, value) =>
    writeFileSync(join(cwd, file), JSON.stringify(value, null, 2) + '\n');
  const read = (file) => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
  const version = '1.0.123';
  write('package.json', { name: 'gameweld', version });
  write('package-lock.json', { version, packages: { '': { version }, web: { version: '0.0.0' } } });
  git('add', '.');
  git('commit', '-qm', 'Initial version');

  function merge(branch) {
    git('switch', '-qc', branch);
    git('commit', '-qm', 'Work on the branch', '--allow-empty');
    git('switch', '-q', '-');
    git('merge', '--no-ff', '-qm', 'Merge branch', branch);
  }
  function push() {
    git('push', '-q', 'origin', 'main');
    return git('rev-parse', 'HEAD');
  }
  function check(sha, expected) {
    assert.equal(git('rev-parse', 'origin/main'), sha);
    assert.equal(read('package.json').version, expected);
    const lock = read('package-lock.json');
    assert.equal(lock.version, expected);
    assert.equal(lock.packages[''].version, expected);
    assert.equal(lock.packages.web.version, '0.0.0');
  }
  return { cwd, git, merge, push, check, read, write };
}

test('one patch per merge, starting at 1.0.124, even when the workflow is rerun', (t) => {
  const { cwd, git, merge, push, check } = fixture(t);
  merge('first');
  const first = push();
  const published = versionMain(cwd, first);
  check(published, '1.0.124');
  assert.equal(git('rev-parse', 'HEAD^'), first);
  assert.equal(git('diff', '--name-only', first, published), 'package-lock.json\npackage.json');
  assert.equal(versionMain(cwd, published), published);
  git('switch', '-q', '--detach', first);
  assert.equal(versionMain(cwd, first), published);
  git('switch', '-q', 'main');
  merge('second');
  check(versionMain(cwd, push()), '1.0.125');
});

test('direct pushes keep the version, a squash and a multi-commit rebase each count once', (t) => {
  const { cwd, git, push, check, write, read } = fixture(t);
  write('package.json', { ...read('package.json'), description: 'Unrelated edit' });
  git('commit', '-qam', 'Direct push');
  const direct = push();
  assert.equal(
    versionMain(cwd, direct, () => new Set()),
    direct,
  );
  check(direct, '1.0.123');
  git('commit', '-qm', 'Squashed PR', '--allow-empty');
  const squash = git('rev-parse', 'HEAD');
  git('commit', '-qm', 'Rebased commit 1', '--allow-empty');
  git('commit', '-qm', 'Rebased commit 2', '--allow-empty');
  const rebase = push();
  check(
    versionMain(cwd, rebase, () => new Set([squash, rebase])),
    '1.0.125',
  );
});

test('a newer push supersedes the old one and accounts for both pending merges', (t) => {
  const { cwd, git, merge, push, check } = fixture(t);
  merge('one');
  const older = push();
  merge('two');
  const newer = push();
  git('switch', '-q', '--detach', older);
  assert.equal(versionMain(cwd, older), null);
  assert.equal(git('status', '--porcelain'), '');
  git('switch', '-q', 'main');
  check(versionMain(cwd, newer), '1.0.125');
});

test('a PR which itself contains a merge still advances the patch only once', (t) => {
  const { cwd, git, merge, push, check } = fixture(t);
  git('switch', '-qc', 'feature');
  merge('nested');
  git('switch', '-q', 'main');
  git('merge', '--no-ff', '-qm', 'Merge feature', 'feature');
  check(versionMain(cwd, push()), '1.0.124');
});

test('inconsistent version fields stop publication', (t) => {
  const { cwd, git, merge, push, write, read } = fixture(t);
  write('package-lock.json', { ...read('package-lock.json'), version: '1.0.99' });
  git('commit', '-qam', 'Outdated lockfile');
  merge('feature');
  const sha = push();
  assert.throws(() => versionMain(cwd, sha, () => new Set()), /matching major.minor.patch/);
  assert.equal(git('rev-parse', 'origin/main'), sha);
});
