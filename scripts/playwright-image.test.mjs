import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { parse } from 'yaml';
import { browsers } from '../playwright.config.ts';

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

const { e2e, visual, deploy } = parse(read('.github/workflows/ci.yml')).jobs;
const { smoke } = parse(read('.github/workflows/deploy.yml')).jobs;

test('E2E, smoke and visual tests share the image for the locked Playwright release', () => {
  const { image } = e2e.container;
  assert.match(image, /^mcr\.microsoft\.com\/playwright:v[\d.]+-[\w-]+@sha256:[a-f0-9]{64}$/);
  const { packages } = JSON.parse(read('package-lock.json'));
  for (const name of ['@playwright/test', 'playwright', 'playwright-core']) {
    const { version } = packages[`node_modules/${name}`];
    assert.ok(
      image.includes(`:v${version}-`),
      `Update the Playwright image for ${name} ${version}`,
    );
  }
  assert.equal(read('visual/Dockerfile').match(/^FROM (\S+)/m)?.[1], image);
  assert.equal(visual.container.image, image);
  assert.equal(deploy.with.playwright_image, image);
  assert.equal(smoke.container.image, '${{ inputs.playwright_image }}');
});

test('all suites run every browser without installing browsers or system packages', () => {
  for (const job of [e2e, visual, smoke]) {
    const { browser, target } = job.strategy.matrix;
    const engines = browser ?? [...new Set(target.map((t) => t.browser))];
    assert.deepEqual(engines.toSorted(), browsers.toSorted());
    for (const { run } of job.steps) {
      if (run) assert.doesNotMatch(run, /\bplaywright\s+install\b|\bapt(?:-get)?\s+install\b/);
    }
  }
});

test('Firefox launches with the container user’s home in every suite', () => {
  for (const [suite, job] of Object.entries({ e2e, visual, smoke })) {
    const step = job.steps.find(({ run }) => run?.startsWith(`npm run test:${suite} `));
    assert.equal(step?.env?.HOME, '/root', `Set HOME for the ${suite} browser step`);
  }
});

test('visual CI runs all screen, language and theme variants with a fresh database', () => {
  assert.equal(visual.strategy.matrix.sample, e2e.strategy.matrix.sample);
  assert.equal(visual.services.postgres.image, e2e.services.postgres.image);
  assert.equal(new URL(visual.env.TEST_DATABASE_URL).hostname, 'postgres');
  const command = visual.steps.find((s) => s.run?.startsWith('npm run test:visual'));
  assert.equal(command.run, "npm run test:visual -- --project='${{ matrix.target.project }}'");
  assert.equal(
    command.env.STABILITY_REPORT,
    "${{ github.event_name == 'pull_request' && '1' || '0' }}",
  );
});

test('visual matrix partitions the full Playwright suite without omissions or overlaps', () => {
  function list(target) {
    const args = [
      'node_modules/@playwright/test/cli.js',
      'test',
      '--config=visual/playwright.config.ts',
      '--list',
      '--reporter=list',
    ];
    if (target) args.push('--project=' + target.project);
    const output = execFileSync(process.execPath, args, {
      encoding: 'utf8',
      env: { ...process.env, CI: 'true', BROWSER_NAME: target?.browser, FORCE_COLOR: '0' },
    });
    return output
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('['));
  }
  const full = list();
  const scheduled = visual.strategy.matrix.target.flatMap((target) => {
    const cases = list(target);
    const [engine, language] = target.id.split('-');
    assert.equal(target.browser, engine);
    assert.equal(cases.length, language ? 232 : 464);
    for (const entry of cases) {
      assert.ok(entry.startsWith('[' + engine + '-'));
      if (language) assert.equal(entry.split('-')[2], language);
    }
    return cases;
  });
  assert.equal(new Set(scheduled).size, 1392);
  assert.deepEqual(scheduled.sort(), full.sort());
});
