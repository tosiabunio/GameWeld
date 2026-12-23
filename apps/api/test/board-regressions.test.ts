import { readFile } from 'node:fs/promises';
import type { BoardView, ColumnStay, Task, DonePage } from '@gameweld/domain';
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { signInAs, startApp, type TestContext } from './helpers.ts';

let t: TestContext;
let cookie: string;
beforeAll(async () => {
  t = await startApp();
  cookie = await signInAs(t.app, 'director');
});
afterAll(async () => t.close());

const call = (method: 'PATCH' | 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
async function post(url: string, payload: object = {}) {
  const res = await call('POST', url, payload);
  expect([200, 201], res.body).toContain(res.statusCode);
  return res.json();
}
async function fixture() {
  const p = '/api/projects/' + (await post('/api/projects', { name: 'Review regression' })).id;
  const itemId = (await post(p + '/backlog', { title: 'Flight', category: 'must' })).id;
  const item = p + '/backlog/' + itemId;
  const board: BoardView = await post(p + '/boards', { name: 'Alpha' });
  const b = p + '/boards/' + board.id;
  await post(b + '/scope', { itemId });
  const task = async (title: string, extra: object = {}): Promise<Task> =>
    post(item + '/tasks', { title, category: 'code', ...extra });
  return { p, b, board, item, task };
}

it('keeps task moves visible in the history of their Workboard', async () => {
  const { p, board, task } = await fixture();
  const a = await task('Flight controls');
  await post(p + '/tasks/' + a.id + '/complete');
  const history = await call(
    'GET',
    p + '/activity?entityType=workboard&entityId=' + board.id + '&actions=task.moved',
  );
  expect(history.statusCode).toBe(200);
  expect(history.json()).toContainEqual(
    expect.objectContaining({ entityId: a.id, action: 'task.moved' }),
  );
});

it('stale drops into the same gap either conflict or produce distinct ranks', async () => {
  const { b, task } = await fixture();
  const a = await task('A'),
    z = await task('Z'),
    x = await task('X'),
    y = await task('Y');
  const columnId = a.placement!.columnId;
  const move = (id: string) =>
    call('POST', b + '/placements/' + id + '/move', { columnId, afterId: a.id, beforeId: z.id });
  expect((await move(x.id)).statusCode).toBe(200);
  const second = await move(y.id);
  expect(second.statusCode).toBe(409);
  const view = (await call('GET', b)).json<BoardView>();
  const ranks = view.cards[columnId]!.map((c) => c.rank);
  expect(ranks).toHaveLength(4);
  expect(new Set(ranks).size).toBe(4);
});

it('drops an obsolete assignment when reopening work after a member leaves', async () => {
  const { p, task } = await fixture();
  await post(p + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  const dev = await signInAs(t.app, 'developer');
  const assigneeId = (
    await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: dev } })
  ).json().id;
  const url = p + '/tasks/' + (await task('Review flight', { assigneeId })).id;
  await t.db.query("INSERT INTO my_task_ranks(user_id,task_id,rank) VALUES($1,$2,'a0')", [
    assigneeId,
    url.split('/').at(-1),
  ]);
  await post(url + '/complete');
  expect((await call('DELETE', p + '/members/' + assigneeId)).statusCode).toBe(204);
  const reopened = await post(url + '/reopen');
  expect(reopened).toMatchObject({ completed: false, assignee: null });
  expect(
    (await t.db.query('SELECT 1 FROM my_task_ranks WHERE task_id=$1', [reopened.id])).rowCount,
  ).toBe(0);
  expect(
    (
      await t.db.query(
        "SELECT previous FROM activity WHERE entity_id=$1 AND action='task.updated'",
        [reopened.id],
      )
    ).rows,
  ).toContainEqual({ previous: { assigneeId } });
});

it('ends the Done stay at archival even when the task reopens later', async () => {
  const { p, b, task } = await fixture();
  const a = await task('Check the build');
  await post(p + '/tasks/' + a.id + '/complete');
  const archived: BoardView = await post(b + '/archive');
  await post(p + '/tasks/' + a.id + '/reopen');
  const historic = (await call('GET', b)).json<BoardView>();
  expect(historic.cards).toEqual(archived.cards);
  expect(historic.counts.placedTasks).toBe(1);
  const stays = (await call('GET', p + '/column-stays?taskId=' + a.id)).json<ColumnStay[]>();
  expect(stays.find((s) => s.columnKind === 'done')?.leftAt).toBe(archived.archivedAt);
});

it('activates 100 tasks with tied creation dates in at most 30 SQL calls', async () => {
  const { p, b, board } = await fixture();
  const itemId = (await post(p + '/backlog', { title: 'Batched', category: 'must' })).id;
  const { rows } = await t.db.query<{ id: string }>(
    `INSERT INTO tasks(project_id,item_id,category,title)
    SELECT $1,$2,'code','Task '||i FROM generate_series(1,100) AS i RETURNING id`,
    [board.projectId, itemId],
  );
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    const view: BoardView = await post(b + '/scope', { itemId });
    expect(spy.mock.calls.length).toBeLessThanOrEqual(30);
    expect(
      Object.values(view.cards)
        .flat()
        .map((c) => c.id),
    ).toEqual(rows.map((row) => row.id).sort());
  } finally {
    spy.mockRestore();
  }
});

it('preserves individual decisions and notifications for different To Do columns', async () => {
  const { p, b, board } = await fixture();
  await post(p + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  const dev = await signInAs(t.app, 'developer');
  const itemId = (await post(p + '/backlog', { title: 'Requested', category: 'must' })).id;
  const ids: string[] = [];
  for (const category of ['code', 'assets']) {
    const { id } = await post(p + '/backlog/' + itemId + '/tasks', { title: category, category });
    ids.push(id);
    const req = await t.app.inject({
      method: 'POST',
      url: b + '/requests',
      headers: { cookie: dev },
      payload: { taskId: id, reason: 'Need it' },
    });
    expect(req.statusCode, req.body).toBe(201);
  }
  const view: BoardView = await post(b + '/scope', { itemId });
  for (const card of Object.values(view.cards).flat())
    expect(view.columns.find((c) => c.id === card.placement?.columnId)?.kind).toBe(
      'todo_' + card.category,
    );
  expect(view.counts).toMatchObject({ pendingRequests: 0, placedTasks: 2 });
  const notes = await t.db.query(
    `SELECT n.task_id FROM notifications n JOIN work_requests r ON r.task_id=n.task_id AND r.requester_id=n.user_id JOIN activity a ON a.entity_id=r.id AND a.next->>'taskId'=r.task_id::text WHERE n.kind='request.approved' AND r.status='approved' AND a.action='request.approved' AND n.project_id=$1`,
    [board.projectId],
  );
  expect(notes.rows.map((n) => n.task_id).sort()).toEqual(ids.sort());
});

it('rejects a stale backlog gap and repairs old placement ties', async () => {
  const { p, b, task } = await fixture();
  const ids: string[] = [];
  for (const title of ['A', 'B', 'C', 'D'])
    ids.push((await post(p + '/backlog', { title, category: 'should' })).id);
  const move = { category: 'should', afterId: ids[0], beforeId: ids[1] };
  await post(p + '/backlog/' + ids[2] + '/move', move);
  expect((await call('POST', p + '/backlog/' + ids[3] + '/move', move)).statusCode).toBe(409);
  const a = await task('A'),
    z = await task('Z'),
    x = await task('X');
  await t.db.query("UPDATE task_placements SET rank='a0' WHERE task_id=ANY($1::uuid[])", [
    [a.id, z.id],
  ]);
  const [afterId, beforeId] = [a.id, z.id].sort();
  const columnId = a.placement!.columnId;
  const view: BoardView = await post(b + '/placements/' + x.id + '/move', {
    afterId,
    beforeId,
    columnId,
  });
  expect(view.cards[columnId]!.map((c) => c.id)).toEqual([afterId, x.id, beforeId]);
  expect(new Set(view.cards[columnId]!.map((c) => c.rank)).size).toBe(3);
});

it('drops an Observer on a drag out of Done and records both board moves', async () => {
  const { p, b, task, board } = await fixture();
  await post(p + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  const dev = await signInAs(t.app, 'developer');
  const assigneeId = (
    await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: dev } })
  ).json().id;
  const a = await task('A', { assigneeId });
  await post(p + '/tasks/' + a.id + '/complete');
  expect(
    (await call('PATCH', p + '/members/' + assigneeId, { roles: ['observer'] })).statusCode,
  ).toBe(200);
  const columnId = a.placement!.columnId;
  const view: BoardView = await post(b + '/placements/' + a.id + '/move', { columnId });
  expect(view.cards[columnId]![0]!.assignee).toBeNull();
  const moves = (
    await call(
      'GET',
      p + '/activity?entityType=workboard&entityId=' + board.id + '&actions=task.moved',
    )
  ).json();
  expect(moves).toHaveLength(2);
  expect(moves).toMatchObject([
    { next: { boardId: board.id, columnId } },
    { next: { boardId: board.id } },
  ]);
});

it('serializes an assignment against a simultaneous role downgrade', async () => {
  const { p, task } = await fixture();
  await post(p + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  const dev = await signInAs(t.app, 'developer');
  const assigneeId = (
    await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: dev } })
  ).json().id;
  const a = await task('A');
  const url = p + '/tasks/' + a.id;
  const [change, downgrade] = await Promise.all([
    call('PATCH', url, { version: a.version, assigneeId }),
    call('PATCH', p + '/members/' + assigneeId, { roles: ['observer'] }),
  ]);
  expect([200, 400]).toContain(change.statusCode);
  expect(downgrade.statusCode).toBe(200);
  expect((await call('GET', url)).json().assignee).toBeNull();
});

it('returns a completed card when reparented to an accepted item', async () => {
  const { p, b, task } = await fixture();
  const itemId = (await post(p + '/backlog', { title: 'Finished', category: 'must' })).id;
  const other = await post(p + '/backlog/' + itemId + '/tasks', {
    title: 'Done',
    category: 'code',
  });
  await post(p + '/tasks/' + other.id + '/complete');
  await post(p + '/backlog/' + itemId + '/accept');
  const url = p + '/tasks/' + (await task('Moving')).id;
  const done = await post(url + '/complete');
  const changed = await call('PATCH', url, { itemId, version: done.version });
  expect(changed.statusCode, changed.body).toBe(200);
  expect(changed.json()).toMatchObject({ placement: null, completed: true, itemId });
  expect((await call('GET', b)).json().counts.placedTasks).toBe(0);
  expect((await call('GET', p + '/backlog/' + itemId)).json().state).toBe('done');
});

it('backfills historical movements by their own board and reconstructs old archived cards', async () => {
  const { p, b, task, board } = await fixture();
  const a = await task('Legacy');
  await post(p + '/tasks/' + a.id + '/complete');
  await post(b + '/archive');
  await post(p + '/tasks/' + a.id + '/reopen');
  await t.db.query('UPDATE workboards SET closing_view=NULL WHERE id=$1', [board.id]);
  expect((await call('GET', b)).json().counts.placedTasks).toBe(1);
  const migration = await readFile(
    new URL('../migrations/0021_board_history.sql', import.meta.url),
    'utf8',
  );
  const tx = await t.db.connect();
  try {
    await tx.query('BEGIN');
    await tx.query(
      `UPDATE activity SET next=next-'boardId' WHERE entity_id=$1 AND action='task.moved'`,
      [a.id],
    );
    await tx.query(migration.slice(migration.indexOf('UPDATE activity')));
    const moved = await tx.query(
      "SELECT next FROM activity WHERE entity_id=$1 AND action='task.moved'",
      [a.id],
    );
    expect(moved.rows[0].next.boardId).toBe(board.id);
  } finally {
    await tx.query('ROLLBACK');
    tx.release();
  }
});

it('pages Done across tied timestamps and searches beyond the first page by title and task facet', async () => {
  const { p, board } = await fixture();
  const ids: string[] = [];
  for (const [index, title] of ['Newest', 'Tie 1', 'Tie 2', 'Older 100%_'].entries()) {
    const id = (await post(p + '/backlog', { title, category: 'must' })).id;
    const a = await post(p + '/backlog/' + id + '/tasks', {
      title: 'Work',
      category: index === 3 ? 'assets' : 'code',
    });
    await post(p + '/tasks/' + a.id + '/complete');
    await post(p + '/backlog/' + id + '/accept');
    ids.push(id);
    await t.db.query(`UPDATE acceptances SET accepted_at=$2::timestamptz WHERE item_id=$1`, [
      id,
      '2026-01-01T00:00:00.00000' + [3, 2, 2, 1][index] + 'Z',
    ]);
  }
  const done = async (params: Record<string, string>) => {
    const res = await call('GET', p + '/backlog/done?' + new URLSearchParams(params));
    expect(res.statusCode, res.body).toBe(200);
    return res.json<DonePage>();
  };
  const page = await done({ limit: '2' });
  expect(page).toMatchObject({
    total: 4,
    matched: 4,
    next: { beforeAt: '2026-01-01T00:00:00.000002Z' },
  });
  const older = await done({ limit: '2', ...page.next });
  expect(older.next).toBeNull();
  expect([...page.items, ...older.items].map((i) => i.id)).toEqual([
    ids[0],
    ...ids.slice(1, 3).sort().reverse(),
    ids[3],
  ]);
  const found = await done({ text: 'OLDER 100%_', type: 'assets', assignee: 'none' });
  expect(found).toMatchObject({ matched: 1, total: 4, items: [{ id: ids[3] }] });
  expect(await done({ text: 'Old%', type: 'assets' })).toMatchObject({ matched: 0, total: 4 });
  expect((await call('GET', p + '/backlog/done?beforeId=' + ids[0])).statusCode).toBe(400);
  const summary = (await call('GET', p + '/board/scope-summary')).json();
  expect(summary).toMatchObject({ id: board.id, counts: { scopeItems: 1 }, nextEligible: null });
  expect(summary).not.toHaveProperty('cards');
});
