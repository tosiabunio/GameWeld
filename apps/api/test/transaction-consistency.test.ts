import type { BoardView, Task } from '@gameweld/domain';
import { randomUUID } from 'node:crypto';
import { utimes } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { inspectAttachments, sweepAttachments } from '../src/services/attachmentCleanup.ts';
import { coverKey } from '../src/covers.ts';
import { halves } from './images.ts';
import { multipart, signInAs, startApp, type TestContext } from './helpers.ts';

let t: TestContext;
let cookie: string;
beforeAll(async () => {
  t = await startApp();
  cookie = await signInAs(t.app, 'director');
});
afterAll(async () => t.close());

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
async function post(url: string, payload: object = {}) {
  const res = await call('POST', url, payload);
  expect([200, 201], res.body).toContain(res.statusCode);
  return res.json();
}
async function fixture() {
  const p = '/api/projects/' + (await post('/api/projects', { name: 'Concurrent changes' })).id;
  const itemId = (await post(p + '/backlog', { title: 'Flight', category: 'must' })).id;
  const item = p + '/backlog/' + itemId;
  const board: BoardView = await post(p + '/boards', { name: 'Alpha' });
  const b = p + '/boards/' + board.id;
  await post(b + '/scope', { itemId });
  const task = async (title: string): Promise<Task> =>
    post(item + '/tasks', { title, category: 'code' });
  return { p, b, board, item, task };
}

// Interrupt a specific query on a checked-out client. All other queries (including
// rollback) use the driver. Restore it even when an assertion in the other request fails.
async function interrupt<T>(
  part: string,
  request: () => Promise<T>,
  action: (resume: () => Promise<unknown>) => Promise<unknown>,
) {
  type Driver = { query: (...args: unknown[]) => Promise<unknown> };
  const driver = pg.Client.prototype as unknown as Driver;
  const original = driver.query;
  let hit = false;
  const spy = vi.spyOn(driver, 'query').mockImplementation(function (
    this: Driver,
    ...args: unknown[]
  ) {
    if (hit || typeof args[0] !== 'string' || !args[0].includes(part))
      return original.apply(this, args);
    hit = true;
    const run = action(() => original.apply(this, args));
    const cb = args.at(-1);
    if (typeof cb === 'function') void run.catch((err) => cb(err));
    return run;
  });
  try {
    const res = await request();
    expect(hit, 'Update the interleaving point if the SQL changed').toBe(true);
    return res;
  } finally {
    spy.mockRestore();
  }
}

async function upload(item: string) {
  const file = multipart('notes.txt', 'text/plain', 'check the build');
  return t.app.inject({
    method: 'POST',
    url: item + '/attachments',
    headers: { cookie, ...file.headers },
    payload: file.body,
  });
}

async function failBeforeCommit(): Promise<never> {
  throw new Error('Simulated pre-commit failure');
}

it('keeps a rolled-back deletion downloadable', async () => {
  const { p, item } = await fixture();
  const up = await upload(item);
  expect(up.statusCode).toBe(201);
  const url = p + '/attachments/' + up.json().id;
  const failed = await interrupt('COMMIT', async () => call('DELETE', url), failBeforeCommit);
  expect(failed.statusCode).toBe(500);
  await sweepAttachments(t.app);
  expect((await call('GET', item)).json().attachments).toHaveLength(1);
  const download = await call('GET', url);
  expect(download.statusCode).toBe(200);
  expect(download.body).toBe('check the build');
});

it('removes the file when the upload metadata rolls back', async () => {
  const { item } = await fixture();
  const put = vi.spyOn(t.app.ctx.storage, 'put');
  try {
    const res = await interrupt('COMMIT', () => upload(item), failBeforeCommit);
    expect(res.statusCode).toBe(500);
    const key = put.mock.calls[0]![0];
    expect((await call('GET', item)).json().attachments).toHaveLength(0);
    await expect(t.app.ctx.storage.get(key)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    put.mockRestore();
  }
});

it('keeps the file when the upload commits but its acknowledgement is lost', async () => {
  const { p, item } = await fixture();
  const res = await interrupt(
    'COMMIT',
    () => upload(item),
    async (resume) => {
      await resume();
      throw new Error('Simulated lost COMMIT reply');
    },
  );
  expect(res.statusCode).toBe(500);
  await sweepAttachments(t.app);
  const [file] = (await call('GET', item)).json().attachments;
  expect((await call('GET', p + '/attachments/' + file.id)).body).toBe('check the build');
});

it('retries a disk error after a committed deletion, including an already missing file', async () => {
  const { p, item } = await fixture();
  const up = await upload(item);
  const id = up.json().id;
  const key = p.split('/').at(-1) + '/' + id;
  const del = vi
    .spyOn(t.app.ctx.storage, 'delete')
    .mockRejectedValueOnce(new Error('Disk unavailable'));
  try {
    expect((await call('DELETE', p + '/attachments/' + id)).statusCode).toBe(204);
  } finally {
    del.mockRestore();
  }
  expect((await call('GET', p + '/attachments/' + id)).statusCode).toBe(404);
  const retry = await t.db.query(
    'UPDATE attachment_cleanup SET retry_at = now() WHERE storage_key = $1',
    [key],
  );
  expect(retry.rowCount).toBe(1);
  await sweepAttachments(t.app);
  await expect(t.app.ctx.storage.get(key)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(
    (await t.db.query('SELECT 1 FROM attachment_cleanup WHERE storage_key = $1', [key])).rowCount,
  ).toBe(0);
});

it('recovers interrupted uploads after the grace period, without touching live uploads', async () => {
  const key = randomUUID() + '/' + randomUUID();
  await t.db.query(
    "INSERT INTO attachment_cleanup (storage_key, retry_at) VALUES ($1, now() + interval '1 day')",
    [key],
  );
  const { storage } = t.app.ctx;
  await storage.put(key, Readable.from('bytes'), 10);
  await sweepAttachments(t.app);
  (await storage.get(key)).destroy();
  await t.db.query('UPDATE attachment_cleanup SET retry_at = now() WHERE storage_key = $1', [key]);
  await sweepAttachments(t.app);
  await expect(storage.get(key)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('reports missing originals and old orphans without deleting untracked files', async () => {
  const { item, p } = await fixture();
  const { storage, config } = t.app.ctx;
  const up = await upload(item);
  const prefix = p.split('/').at(-1) + '/';
  const missing = prefix + up.json().id;
  const orphan = prefix + randomUUID();
  const recent = prefix + randomUUID();
  await t.db.query(
    "UPDATE attachments SET created_at = now() - interval '2 days' WHERE storage_key = $1",
    [missing],
  );
  await storage.delete(missing);
  await storage.put(orphan, Readable.from('old'), 10);
  await storage.put(recent, Readable.from('new'), 10);
  await utimes(path.join(config.attachmentsDir, orphan), 1, 1);
  const error = vi.spyOn(t.app.log, 'error');
  const warn = vi.spyOn(t.app.log, 'warn');
  try {
    await inspectAttachments(t.app);
    expect(error).toHaveBeenCalledWith({ key: missing }, expect.any(String));
    expect(warn).toHaveBeenCalledWith({ key: orphan }, expect.any(String));
    expect(warn).not.toHaveBeenCalledWith({ key: recent }, expect.any(String));
    (await storage.get(orphan)).destroy();
  } finally {
    error.mockRestore();
    warn.mockRestore();
    await storage.delete(orphan);
    await storage.delete(recent);
  }
});

it('does not republish a cover when its attachment is deleted during rendering', async () => {
  const { p, item } = await fixture();
  const file = multipart('test.png', 'image/png', await halves(80, 60, 'png'));
  const up = await t.app.inject({
    method: 'POST',
    url: item + '/attachments',
    headers: { cookie, ...file.headers },
    payload: file.body,
  });
  const id = up.json().id;
  const url = p + '/attachments/' + id;
  const res = await interrupt(
    'WHERE storage_key = $1 FOR KEY SHARE',
    async () => call('GET', url + '/cover'),
    async (resume) => {
      expect((await call('DELETE', url)).statusCode).toBe(204);
      return resume();
    },
  );
  expect(res.statusCode).toBe(404);
  await expect(
    t.app.ctx.storage.get(coverKey(p.split('/').at(-1) + '/' + id)),
  ).rejects.toMatchObject({ code: 'ENOENT' });
});

async function interleave(url: string, part: string, change: () => Promise<void>) {
  const res = await interrupt(
    part,
    async () => call('GET', url),
    async (resume) => {
      await change();
      return resume();
    },
  );
  expect(res.statusCode, res.body).toBe(200);
  return res;
}

it.each(['active', 'specific'])(
  'reads consistent columns and cards on the %s board',
  async (which) => {
    const { p, b, task } = await fixture();
    const a = await task('Playtest');
    const res = await interleave(
      which === 'active' ? p + '/board' : b,
      'p.entered_as_exception, p.rank',
      async () => {
        const board: BoardView = await post(b + '/columns', { name: 'Playing' });
        const columnId = board.columns.find((c) => c.kind === 'intermediate')!.id;
        await post(b + '/placements/' + a.id + '/move', { columnId });
      },
    );
    const result = res.json<BoardView>();
    expect(
      Object.values(result.cards)
        .flat()
        .map((c) => c.id),
    ).toEqual([a.id]);
  },
);

it('exports consistent item states and acceptances during a review', async () => {
  const { p, item, task } = await fixture();
  const a = await task('Playtest');
  await post(p + '/tasks/' + a.id + '/complete');
  const res = await interleave(
    p + '/export.json',
    'FROM acceptances a JOIN backlog_items b',
    async () => {
      await post(item + '/accept');
    },
  );
  const row = res.json().items[0];
  expect(['ready_for_review', 'done']).toContain(row.state);
  expect(row.acceptances).toHaveLength(row.state === 'done' ? 1 : 0);
});
