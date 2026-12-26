import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import visual from '../visual/playwright.config.ts';

const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));

function checkout(job) {
  const inputs = jobs[job].steps.find((s) => s.uses?.startsWith('actions/checkout@')).with;
  assert.ok(inputs['sparse-checkout'], job);
  assert.equal(inputs.filter, undefined, 'An explicit filter overrides sparse checkout');
  return inputs;
}

test('release and reports get the scripts, only version needs history and push credentials', () => {
  for (const job of ['version', 'browser-stability', 'browser-timings']) {
    const inputs = checkout(job);
    assert.equal(inputs['sparse-checkout'], 'scripts');
    assert.notEqual(inputs['sparse-checkout-cone-mode'], false);
    assert.equal(inputs['fetch-depth'] ?? 1, job === 'version' ? 0 : 1);
    assert.equal(inputs['persist-credentials'] ?? true, job === 'version');
  }
});

test('Git keeps every source file and only the reference images for the selected browser', (t) => {
  // The checks job has no PNGs. Model each real Playwright snapshot directory in a small repo.
  const cwd = mkdtempSync(join(tmpdir(), 'gameweld-checkout-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const sources = [
    'package.json',
    '.github/workflows/ci.yml',
    'apps/web/src/app.ts',
    'visual/layout.spec.ts',
    'visual/screenshot.css',
    'e2e/helpers.ts',
    'smoke/sign-in.ts',
    'scripts/browser-step.sh',
  ];
  const images = visual.projects.map(({ use, snapshotPathTemplate }) => ({
    browser: use.browserName,
    file: snapshotPathTemplate.replace('{testDir}', 'visual').replace('{arg}{ext}', 'task.png'),
  }));
  git('init', '-q');
  for (const path of [...sources, ...images.map((image) => image.file)]) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), '');
  }
  git('add', '.');
  git(
    '-c',
    'user.name=CI',
    '-c',
    'user.email=ci@example.com',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'Fixture',
  );

  function verify(job, browser) {
    const inputs = checkout(job);
    assert.equal(inputs.ref, '${{ needs.version.outputs.sha || github.sha }}');
    assert.equal(inputs['persist-credentials'], false);
    assert.equal(inputs['sparse-checkout-cone-mode'], false);
    const patterns = inputs['sparse-checkout']
      .trim()
      .replace(
        "${{ matrix.browser == 'chromium' && '[0-9]*' || matrix.browser }}",
        browser === 'chromium' ? '[0-9]*' : browser,
      );
    git('sparse-checkout', 'set', '--no-cone', '--', ...patterns.split('\n'));
    const files = git('ls-files', '-t')
      .split('\n')
      .filter((line) => line.startsWith('H '))
      .map((line) => line.slice(2));
    const expected = images.filter((image) => image.browser === browser).map((image) => image.file);
    assert.deepEqual(files.sort(), [...sources, ...expected].sort(), browser ?? job);
  }

  for (const job of ['checks', 'e2e', 'image']) verify(job);
  for (const browser of jobs.visual.strategy.matrix.browser) verify('visual', browser);
});
