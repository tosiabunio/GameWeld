import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signInAs, startApp, type TestContext } from './helpers.ts';
import { duration, production, weekBoundaries } from '../src/services/productionOverview.ts';
import { ProductionReport, ProductionDetails } from '../src/schemas.ts';

describe('production history', () => {
  let ctx: TestContext, cookie: string, p: string, id: string, board: string, first: string;
  const call = (path: string, payload?: object) =>
    ctx.app.inject({
      url: p + path,
      method: payload ? 'POST' : 'GET',
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });
  async function post(path: string, body: object = {}) {
    const res = await call(path, body);
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json();
  }
  async function report(view: string) {
    const res = await call('/overview/production?view=' + view);
    expect(res.statusCode, res.body).toBe(200);
    return ProductionReport.parse(res.json());
  }
  async function details(query: string) {
    const res = await call('/overview/production/details?metric=' + query);
    expect(res.statusCode, res.body).toBe(200);
    return ProductionDetails.parse(res.json());
  }
  beforeAll(async () => {
    ctx = await startApp();
    cookie = await signInAs(ctx.app, 'director');
    p = '/api/projects';
    id = (await post('', { name: 'Production' })).id;
    p += '/' + id;
    board = (await post('/boards', { name: 'Only one' })).id;
    first = (await post('/backlog', { title: 'Cavern', category: 'must' })).id;
    const task = (
      await post('/backlog/' + first + '/tasks', { title: 'Build', category: 'content' })
    ).id;
    const scope = '/boards/' + board + '/scope';
    await post('/boards/' + board + '/placements', { taskId: task });
    await post(scope, { itemId: first });
    for (let j = 0; j < 3; j++) {
      if (j) await post('/tasks/' + task + '/reopen');
      if (j === 1) {
        await post(scope, { itemId: first });
        await post(scope + '/' + first + '/remove', { returnTasks: false });
      }
      await post('/tasks/' + task + '/complete');
      await post('/backlog/' + first + '/accept', { note: 'private note' });
    }
    const second = (await post('/backlog', { title: 'Forest', category: 'should' })).id;
    await post('/backlog/' + second + '/move', { category: 'must' });
    const t = (await post('/backlog/' + second + '/tasks', { title: 'Sound', category: 'assets' }))
      .id;
    await post('/tasks/' + t + '/complete');
    await post('/backlog/' + second + '/accept');
    // Put this history in a complete week, keeping identical times for matching facts.
    await ctx.db.query("UPDATE projects SET created_at=now()-interval '16 weeks' WHERE id=$1", [
      id,
    ]);
    await ctx.db.query(
      "UPDATE backlog_items SET created_at=created_at-interval '2 weeks' WHERE project_id=$1",
      [id],
    );
    await ctx.db.query(
      "UPDATE activity SET created_at=created_at-interval '2 weeks' WHERE project_id=$1",
      [id],
    );
    await ctx.db.query(
      "UPDATE acceptances SET accepted_at=accepted_at-interval '2 weeks',invalidated_at=invalidated_at-interval '2 weeks' WHERE item_id IN (SELECT id FROM backlog_items WHERE project_id=$1)",
      [id],
    );
    await ctx.db.query(
      "UPDATE activity SET next=next-'scopeAtCompletion' WHERE project_id=$1 AND entity_id=$2 AND action='task.completed'",
      [id, t],
    );
  });
  afterAll(async () => ctx.close());
  it('undoes moves and separates scope changes from repeated acceptances', async () => {
    expect(await report('scope')).toMatchObject({
      opening: { total: 0, done: 0 },
      period: { total: 2, done: 2, entered: 2, left: 0, accepted: 4, reopened: 2 },
      gaps: [],
    });
    const d = await details('must_enter');
    expect(d.rows.map((r) => r.before)).toEqual(['should', 'created']);
  });
  it('counts first and repeated acceptances, omitting cycles outside scope', async () => {
    const r = await report('flow');
    expect(r).toMatchObject({
      period: {
        first: 2,
        repeat: 2,
        withoutScope: 3,
        cycle: { n: 1, missing: 3 },
        review: { n: 4, missing: 0 },
      },
      gaps: [],
    });
    expect((await details('cycle')).rows[0]).toMatchObject({ itemId: first, acceptanceNo: 1 });
    expect(duration([25, 1, 3, 7], 5)).toEqual({ n: 4, missing: 1, medianSeconds: 5 });
    expect(duration([], 0).medianSeconds).toBeNull();
  });
  it('captures membership at completion, not at entry, and distinguishes legacy events', async () => {
    expect(await report('changes')).toMatchObject({
      period: {
        invalidations: 2,
        reopenedItems: 1,
        inScope: 1,
        outOfScope: 1,
        offBoard: 1,
        unknown: 1,
      },
    });
    expect((await details('invalidations')).total).toBe(2);
    expect((await details('out_of_scope')).rows[0]?.taskTitle).toBe('Build');
  });
  it('pages and searches first acceptances only, without exposing activity payloads', async () => {
    expect(await report('pace')).toMatchObject({ completeWeeks: 8, candidates: { total: 2 } });
    const page = await details('pace_candidates&limit=1');
    expect(page.nextCursor).toBeTruthy();
    const next = await details('pace_candidates&limit=1&cursor=' + page.nextCursor);
    expect(next.rows[0]?.title).toBe('Cavern');
    expect(next.nextCursor).toBeNull();
    expect(JSON.stringify(next)).not.toContain('private note');
    expect((await details('pace_candidates&q=FORE')).total).toBe(1);
    expect(
      (await call('/overview/production/details?metric=first&cursor=' + page.nextCursor))
        .statusCode,
    ).toBe(400);
  });
  it('shows current scope additions independently of the selected history', async () => {
    const itemId = (await post('/backlog', { title: 'Live', category: 'must' })).id;
    await post('/boards/' + board + '/scope', { itemId });
    const task = (await post('/backlog/' + itemId + '/tasks', { title: 'Art', category: 'assets' }))
      .id;
    await post('/tasks/' + task + '/complete');
    await post('/backlog/' + itemId + '/reject', { note: 'Make it brighter' });
    expect(await report('changes')).toMatchObject({ now: [{ itemId, createdSinceActivation: 1 }] });
    expect(await report('flow')).toMatchObject({
      now: [{ itemId, readySince: expect.any(String), activeSince: expect.any(String) }],
    });
    expect((await details('added_now&itemId=' + itemId)).rows[0]?.taskTitle).toBe('Art');
    expect(await report('scope')).toMatchObject({ period: { total: 2, done: 2 } });
  });
  it('validates filters, timezone and access', async () => {
    for (const qs of [
      '?view=other',
      '?view=flow&tz=Never/Here',
      '?view=flow&weeks=5',
      '/details?metric=first&week=2000-01-03',
      '/details?metric=added_now',
      '/details?metric=first&q=x',
    ]) {
      expect((await call('/overview/production' + qs)).statusCode).toBe(400);
    }
    const w = await call('/overview/production?view=flow&weeks=12&tz=Europe%2FWarsaw');
    expect(w.statusCode).toBe(200);
    expect(w.json().weeks).toHaveLength(12);
    expect([22, 23]).toContain(new Date(w.json().to).getUTCHours());
    await post('/members', { email: 'observer@gameweld.local', roles: ['observer'] });
    const observer = await signInAs(ctx.app, 'observer');
    for (const path of ['?view=changes', '/details?metric=first'])
      expect(
        (
          await ctx.app.inject({
            url: p + '/overview/production' + path,
            headers: { cookie: observer },
          })
        ).statusCode,
      ).toBe(403);
  });

  it('measures weeks across both Warsaw clock changes in real elapsed hours', async () => {
    for (const [monday, hours] of [
      ['2026-03-30', 167],
      ['2026-10-26', 169],
    ] as const) {
      const points = await weekBoundaries(
        ctx.db,
        new Date(monday + 'T00:00:00Z'),
        1,
        'Europe/Warsaw',
      );
      expect(points[1]!.week).toBe(monday);
      expect((+points[1]!.at - +points[0]!.at) / 3600000).toBe(hours);
    }
  });
});

type Input = Parameters<typeof production>[0];
type Action = Input['events'][number];
function fixture(): Input {
  const boundaries = Array.from({ length: 9 }, (_, i) => {
    const at = new Date(Date.UTC(2026, 9, 26 + 7 * i));
    return { week: at.toISOString().slice(0, 10), at };
  });
  return {
    projectId: 'test',
    tz: 'UTC',
    created: new Date('2026-01-01'),
    asOf: new Date('2026-12-23'),
    boundaries,
    hasBoard: false,
    events: [],
    acceptances: [],
    items: new Map(),
  };
}
function event(data: Input, entity: string, action: string, at: Date, extra: Partial<Action> = {}) {
  data.events.push({
    id: String(data.events.length + 1),
    entity,
    action,
    at,
    board: null,
    item: null,
    before: null,
    after: null,
    archived: null,
    wasArchived: null,
    previousState: null,
    wasInScope: null,
    status: null,
    taskTitle: null,
    taskArchived: null,
    taskParent: null,
    ...extra,
  });
}
function layer(data: Input, id: string, done: boolean) {
  data.items.set(id, {
    id,
    title: id,
    created: data.created,
    board: null,
    active: null,
    category: 'must',
    state: done ? 'done' : 'open',
    archived: false,
  });
}
it('reconciles the 55 → 75 and 31 → 48 example, including a Monday boundary and a quiet week', () => {
  const data = fixture();
  for (let j = 0; j < 55; j++) layer(data, String(j), j < 31);
  const at = data.boundaries[1]!.at;
  for (let j = 55; j < 81; j++) {
    const id = String(j);
    layer(data, id, false);
    data.items.get(id)!.created = at;
    event(data, id, 'item.created', at, { after: 'must' });
  }
  for (let j = 75; j < 81; j++) {
    const id = String(j);
    data.items.get(id)!.category = 'could';
    event(data, id, 'item.recategorized', at, { before: 'must', after: 'could' });
  }
  const invalid = data.boundaries[4]!.at;
  for (let j = 31; j < 52; j++) {
    const item = String(j);
    data.items.get(item)!.state = j < 35 ? 'open' : 'done';
    event(data, item, 'item.accepted', at);
    data.acceptances.push({ id: item, number: 1, item, at, invalid: j < 35 ? invalid : null });
  }
  for (let j = 31; j < 35; j++)
    event(data, String(j), 'item.reopened', invalid, { previousState: 'done' });
  const report = production(data, 'scope').report();
  expect(report).toMatchObject({
    opening: { total: 55, done: 31 },
    period: { total: 75, done: 48, entered: 26, left: 6, accepted: 21, reopened: 4 },
    gaps: [],
  });
  if (report.view === 'scope') {
    expect(report.weeks[0]?.values).toMatchObject({ total: 55, done: 31, accepted: 0 });
    expect(report.weeks[1]?.values).toMatchObject({ total: 75, done: 52, accepted: 21 });
  }
});
it('reproduces the example throughput and duration medians without counting repeats in pace', () => {
  const data = fixture();
  const day = 86400000;
  for (let j = 0; j < 28; j++) {
    const item = String(j % 25);
    const at = data.boundaries[j < 25 ? 2 : 6]!.at;
    const invalid = j < 3 ? data.boundaries[3]!.at : null;
    layer(data, item, true);
    event(data, item, 'scope.added', new Date(+at - 8 * day), { board: 'build' });
    event(data, item, 'item.ready_for_review', new Date(+at - day));
    event(data, item, 'item.accepted', at);
    if (invalid) event(data, item, 'item.reopened', invalid, { previousState: 'done' });
    data.acceptances.push({ id: String(j), number: j < 25 ? 1 : 2, item, at, invalid });
  }
  data.events.sort((a, b) => +a.at - +b.at);
  expect(production(data, 'flow').report()).toMatchObject({
    period: {
      first: 25,
      repeat: 3,
      cycle: { n: 28, medianSeconds: 8 * 86400 },
      review: { n: 28, medianSeconds: 86400 },
    },
  });
  expect(production(data, 'pace').report()).toMatchObject({
    completeWeeks: 8,
    candidates: { total: 25 },
  });
});

it('keeps the example 20 of 173 completions separate from off-board and legacy events', () => {
  const data = fixture();
  layer(data, 'a', false);
  for (let j = 0; j < 175; j++) {
    const status = j < 20 ? 'out' : j < 173 ? 'in' : j === 173 ? 'off_board' : null;
    event(data, String(j), 'task.completed', data.boundaries[1]!.at, { item: 'a', status });
  }
  const changes = production(data, 'changes');
  expect(changes.report()).toMatchObject({
    period: { inScope: 153, outOfScope: 20, offBoard: 1, unknown: 1 },
  });
  expect(changes.page('out_of_scope', {}).total).toBe(20);
});

it('keeps accepted transfers separate and breaks scope history at an opaque import', () => {
  const data = fixture();
  layer(data, 'a', true);
  event(data, 'test', 'project.imported', data.boundaries[2]!.at);
  event(data, 'a', 'item.recategorized', data.boundaries[5]!.at, {
    before: 'should',
    after: 'must',
  });
  event(data, 'a', 'item.archived', data.boundaries[6]!.at, { wasArchived: false, archived: true });
  event(data, 'a', 'item.restored', data.boundaries[7]!.at, { wasArchived: true, archived: false });
  const report = production(data, 'scope').report();
  if (report.view !== 'scope') throw Error('wrong view');
  expect(report.opening.total).toBeNull();
  expect(report.weeks[5]!.values).toMatchObject({ total: 1, done: 1, enteredDone: 1, accepted: 0 });
  expect(report.weeks[6]!.values).toMatchObject({ total: 0, done: 0, leftDone: 1 });
  expect(report.weeks[7]!.values).toMatchObject({ total: 1, done: 1, enteredDone: 1 });
  expect(report.gaps.some((g) => g.reason === 'import')).toBe(true);
});
it('distinguishes an off-board acceptance from a lost scope entry or acceptance event', () => {
  const data = fixture();
  const at = data.boundaries[1]!.at;
  for (const item of ['off', 'lostStart', 'lostAcceptance']) {
    layer(data, item, true);
    event(data, item, 'item.ready_for_review', at);
    if (item !== 'lostAcceptance') event(data, item, 'item.accepted', at);
    event(data, item, 'scope.removed', at, { board: 'b', wasInScope: item === 'lostStart' });
    data.acceptances.push({ id: item, number: 1, item, at, invalid: null });
  }
  const report = production(data, 'flow').report();
  if (report.view !== 'flow') throw Error('wrong view');
  expect(report.period).toMatchObject({
    first: 3,
    withoutScope: 1,
    cycle: { n: 0, missing: 3 },
    review: { n: 2, missing: 1 },
  });
  expect(report.weeks[1]!.values.withoutScope).toBe(1);
  expect(report.gaps).toEqual(
    ['cycle', 'review'].map((metric) => ({
      metric,
      week: data.boundaries[1]!.week,
      reason: 'missing_event',
    })),
  );
});

it('uses only the final activation and uninterrupted review, including starts before the window', () => {
  const data = fixture();
  layer(data, 'a', true);
  const end = data.boundaries[0]!.at;
  const prior = (hours: number) => new Date(+end - hours * 3600000);
  event(data, 'a', 'scope.added', prior(100), { board: 'old' });
  event(data, 'old', 'board.archived', prior(48));
  event(data, 'a', 'scope.added', prior(26), { board: 'new' });
  event(data, 'a', 'item.ready_for_review', prior(10));
  event(data, 'a', 'item.reopened', prior(1), { previousState: 'ready_for_review' });
  event(data, 'a', 'item.ready_for_review', prior(0.5));
  event(data, 'a', 'item.accepted', end);
  data.acceptances.push({ id: '1', item: 'a', at: end, number: 1, invalid: null });
  expect(production(data, 'flow').report()).toMatchObject({
    period: { first: 1, cycle: { medianSeconds: 93600 }, review: { medianSeconds: 1800 } },
  });
});

it('counts creations after the latest activation, including deleted and moved tasks, not restores', () => {
  const data = fixture();
  layer(data, 'a', false);
  const active = data.asOf;
  Object.assign(data.items.get('a')!, { active, board: 'w' });
  event(data, 'old', 'task.created', active, { item: 'a' });
  event(data, 'a', 'scope.added', active, { board: 'w' });
  event(data, 'removed', 'task.created', active, { item: 'a', taskArchived: true });
  event(data, 'incoming', 'task.created', active, { item: 'b', taskParent: 'a' });
  event(data, 'moved', 'task.created', active, { item: 'a', taskParent: 'b' });
  event(data, 'removed', 'task.restored', active, { item: 'a' });
  const model = production(data, 'changes');
  expect(model.report()).toMatchObject({ now: [{ createdSinceActivation: 2 }] });
  expect(model.page('added_now', { itemId: 'a' }).rows.map((r) => r.after)).toEqual([
    'moved',
    'archived',
  ]);
});
it('does not present the first partial week or the current week as a full week', () => {
  const data = fixture();
  data.created = new Date(+data.boundaries[6]!.at + 3600000);
  layer(data, 'a', true);
  for (const [number, index] of [
    [1, 6],
    [2, 8],
  ] as const)
    data.acceptances.push({
      id: String(number),
      item: 'a',
      at: new Date(+data.boundaries[index]!.at + 7200000),
      number,
      invalid: null,
    });
  const report = production(data, 'flow').report();
  if (report.view !== 'flow') throw Error('wrong view');
  expect(report.weeks[6]!.values.first).toBeNull();
  expect(report.weeks[7]!.values.first).toBe(0);
  expect(report.period).toMatchObject({ first: 0, repeat: 0 });
  expect(production(data, 'pace').report()).toMatchObject({
    completeWeeks: 1,
    candidates: { total: 0 },
  });
});
