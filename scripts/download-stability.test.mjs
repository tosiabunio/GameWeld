import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { artifacts } from './browser-stability.mjs';
import { downloadSamples } from './download-stability.mjs';

function fixture(t, respond) {
  const root = mkdtempSync(join(tmpdir(), 'stability-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const calls = [];
  const delays = [];
  const dirs = new Set();
  function gh(command, args) {
    assert.equal(command, 'gh');
    assert.deepEqual(args.slice(0, 6), ['run', 'download', '123', '--repo', 'owner/repo', '--dir']);
    const dir = args[6];
    assert.ok(!dirs.has(dir));
    dirs.add(dir);
    const names = args.slice(7).filter((_, i) => i % 2 === 1);
    assert.equal(args[7], names.length === 1 ? '--name' : '--pattern');
    calls.push(names);
    const { count = names.length, stderr = '' } = respond(calls.length);
    for (const name of names.slice(0, count)) {
      const target = names.length === 1 ? dir : join(dir, name);
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, 'results.json'), JSON.stringify({ name }));
    }
    return { status: stderr ? 1 : 0, stderr };
  }
  const run = () =>
    downloadSamples(root, { GITHUB_RUN_ID: '123', GITHUB_REPOSITORY: 'owner/repo' }, gh, (ms) =>
      delays.push(ms),
    );
  const check = (names) => {
    for (const name of names)
      assert.equal(JSON.parse(readFileSync(join(root, name, 'results.json'), 'utf8')).name, name);
  };
  return { calls, delays, run, check };
}

test('complete stability download needs no retries', async (t) => {
  const { calls, delays, run, check } = fixture(t, () => ({}));
  await run();
  assert.equal(artifacts.length, 21);
  assert.deepEqual(calls, [artifacts]);
  assert.deepEqual(delays, []);
  check(artifacts);
});

test('retry only missing samples after a 404 and a successful but incomplete listing', async (t) => {
  const { calls, delays, run, check } = fixture(
    t,
    (n) =>
      [
        { count: 0, stderr: 'no matching artifacts found to download' },
        { count: 15, stderr: 'error downloading file: HTTP 404: Not Found' },
        { count: 2 },
        {},
      ][n - 1],
  );
  await run();
  assert.deepEqual(calls, [artifacts, artifacts, artifacts.slice(15), artifacts.slice(17)]);
  assert.deepEqual(delays, [2000, 4000, 8000]);
  check(artifacts);
});

test('retry unmatched patterns and then only the last unmatched artifact name', async (t) => {
  const stderr = 'no artifact matches any of the names or patterns provided';
  const { calls, delays, run, check } = fixture(
    t,
    (n) => [{ count: 0, stderr }, { count: artifacts.length - 1 }, { count: 0, stderr }, {}][n - 1],
  );
  await run();
  assert.deepEqual(calls, [artifacts, artifacts, artifacts.slice(-1), artifacts.slice(-1)]);
  assert.deepEqual(delays, [2000, 4000, 8000]);
  check(artifacts);
});

test('persistent missing sample fails after five attempts and retains partial results', async (t) => {
  const { calls, delays, run, check } = fixture(t, (n) =>
    n === 1 ? { count: artifacts.length - 1 } : { count: 0, stderr: 'HTTP 404' },
  );
  await assert.rejects(run(), /Missing stability artifacts: stability-data-visual-webkit-pl-3/);
  assert.equal(calls.length, 5);
  assert.deepEqual(delays, [2000, 4000, 8000, 16000]);
  check(artifacts.slice(0, -1));
});

test('authorization and extraction errors fail immediately', async (t) => {
  for (const stderr of ['HTTP 403: Forbidden', 'zip: not a valid zip file']) {
    const { calls, delays, run } = fixture(t, () => ({ count: 0, stderr }));
    await assert.rejects(run(), { message: stderr });
    assert.equal(calls.length, 1);
    assert.deepEqual(delays, []);
  }
});
