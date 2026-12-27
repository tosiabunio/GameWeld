import assert from 'node:assert/strict';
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
    assert.deepEqual(job.strategy.matrix.browser.toSorted(), browsers.toSorted());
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
  assert.deepEqual(visual.strategy.matrix, e2e.strategy.matrix);
  assert.equal(visual.services.postgres.image, e2e.services.postgres.image);
  assert.equal(new URL(visual.env.TEST_DATABASE_URL).hostname, 'postgres');
  const command = visual.steps.find((s) => s.run?.startsWith('npm run test:visual'));
  assert.equal(command.run, "npm run test:visual -- --project='${{ matrix.browser }}-*'");
  assert.equal(
    command.env.STABILITY_REPORT,
    "${{ github.event_name == 'pull_request' && '1' || '0' }}",
  );
});
