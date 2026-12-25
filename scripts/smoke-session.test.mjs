import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signOut } from '../smoke/sign-in.ts';

function session(statuses, retryAfter) {
  const calls = [];
  const request = {
    async post(url) {
      calls.push(url);
      const code = statuses.shift();
      return { status: () => code, headers: () => ({ 'retry-after': retryAfter }) };
    },
  };
  return { calls, run: () => signOut({ request }, async (ms) => calls.push(ms)) };
}

const logout = '/api/auth/sign-out';

test('demo sign-out respects Retry-After for rate limits and resets', async () => {
  for (const status of [429, 503]) {
    const { calls, run } = session([status, 204], '60');
    await run();
    assert.deepEqual(calls, [logout, 60_000, logout]);
  }
});

test('demo sign-out fails after one retry and rejects unrelated or unbounded waits', async () => {
  const limited = session([429, 429], '2');
  await assert.rejects(limited.run());
  assert.deepEqual(limited.calls, [logout, 2000, logout]);
  for (const [status, seconds] of [
    [403, '1'],
    [429, undefined],
    [503, '61'],
  ]) {
    const { calls, run } = session([status], seconds);
    await assert.rejects(run());
    assert.deepEqual(calls, [logout]);
  }
});
