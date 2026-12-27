import type {
  ItemState,
  MoscowCategory,
  MustScope,
  ProductionChanges,
  ProductionDuration,
  ProductionFlow,
  ProductionGap,
  ProductionItem,
  ProductionMetric,
  ProductionReport,
  ProductionRow,
  ProductionView,
} from '@gameweld/domain';
import type { Queryable } from '../db.ts';
import { badRequest } from '../errors.ts';

interface Boundary {
  week: string;
  at: Date;
}
interface Current {
  id: string;
  title: string;
  category: MoscowCategory;
  state: ItemState;
  archived: boolean;
  active: Date | null;
  board: string | null;
  created: Date;
}
interface Event {
  id: string;
  at: Date;
  action: string;
  entity: string;
  board: string | null;
  item: string | null;
  before: MoscowCategory | null;
  after: MoscowCategory | null;
  archived: boolean | null;
  wasArchived: boolean | null;
  previousState: ItemState | null;
  wasInScope: boolean | null;
  status: string | null;
  taskTitle: string | null;
  taskArchived: boolean | null;
  taskParent: string | null;
}
interface Acceptance {
  id: string;
  item: string;
  at: Date;
  invalid: Date | null;
  number: number;
}
interface Input {
  projectId: string;
  tz: string;
  asOf: Date;
  created: Date;
  boundaries: Boundary[];
  hasBoard: boolean;
  items: Map<string, Current>;
  events: Event[];
  acceptances: Acceptance[];
}
export function metricView(metric: ProductionMetric): ProductionView {
  if (metric.startsWith('must_')) return 'scope';
  if (metric === 'pace_candidates') return 'pace';
  if (['cycle', 'review', 'first', 'repeat'].includes(metric)) return 'flow';
  return 'changes';
}

/** The local Mondays are converted individually, so a change of offset cannot skew a week. */
export async function weekBoundaries(tx: Queryable, asOf: Date, weeks: number, tz: string) {
  return (
    await tx.query<Boundary>(
      `SELECT to_char(local_day, 'YYYY-MM-DD') AS week, local_day AT TIME ZONE $1 AS at
       FROM (SELECT date_trunc('week', $3::timestamptz AT TIME ZONE $1) - interval '7 days' * i AS local_day
               FROM generate_series($2::int, 0, -1) i) days ORDER BY local_day`,
      [tz, weeks, asOf],
    )
  ).rows;
}

export async function readProduction(
  tx: Queryable,
  projectId: string,
  view: ProductionView,
  weeks: number,
  tz: string,
): Promise<Input> {
  const {
    rows: [clock],
  } = await tx.query<{ asOf: Date; created: Date; hasBoard: boolean }>(
    `SELECT now() AS "asOf",created_at AS created,EXISTS(SELECT 1 FROM workboards WHERE project_id=$1 AND state='active') AS "hasBoard" FROM projects WHERE id=$1`,
    [projectId],
  );
  if (!clock) throw badRequest('Project unavailable');
  const boundaries = await weekBoundaries(tx, clock.asOf, weeks, tz);
  const from = boundaries[0]!.at;
  const to = boundaries[weeks]!.at;
  const items = (
    await tx.query<Current>(
      `SELECT b.id,b.title,b.category,b.state,b.archived_at IS NOT NULL AS archived,b.created_at AS created,
 s.added_at AS active,s.board_id AS board FROM backlog_items b
 LEFT JOIN workboards w ON w.project_id=b.project_id AND w.state='active'
 LEFT JOIN workboard_scope s ON s.board_id=w.id AND s.item_id=b.id
 WHERE b.project_id=$1`,
      [projectId],
    )
  ).rows;

  // Number before filtering. The same row can contribute an acceptance and a later invalidation.
  const acceptances = (
    await tx.query<Acceptance>(
      `SELECT * FROM (
   SELECT a.id,a.item_id AS item,a.accepted_at AS at,a.invalidated_at AS invalid,
     (row_number() OVER (PARTITION BY a.item_id ORDER BY a.accepted_at,a.id))::int AS number
   FROM acceptances a JOIN backlog_items b ON b.id=a.item_id WHERE b.project_id=$1
 ) ranked WHERE at >= $2 OR invalid >= $2 ORDER BY at,id`,
      [projectId, from],
    )
  ).rows;
  const actions = {
    scope: [
      'item.created',
      'item.archived',
      'item.restored',
      'item.recategorized',
      'item.accepted',
      'item.reopened',
      'project.imported',
    ],
    flow: [
      'scope.added',
      'scope.removed',
      'board.archived',
      'item.archived',
      'item.accepted',
      'item.ready_for_review',
      'item.reopened',
    ],
    changes: ['task.completed', 'task.created', 'scope.added'],
    pace: [],
  }[view];
  // For current scopes read the original creation events even if the task was moved or deleted.
  // For durations keep only relevant layers, but look back before the first week.
  const relevant = new Set(
    items.filter((i) => i.active || i.state === 'ready_for_review').map((i) => i.id),
  );
  for (const a of acceptances) if (a.at >= from && a.at < to) relevant.add(a.item);
  const earliest = items.reduce((min, i) => (i.active && i.active < min ? i.active : min), from);
  const events =
    view === 'pace'
      ? []
      : (
          await tx.query<Event>(
            `SELECT a.id::text, a.created_at AS at,a.action,a.entity_id AS entity,
 a.next->>'boardId' AS board,a.next->>'itemId' AS item,a.previous->>'category' AS before,a.next->>'category' AS after,
 (a.previous->>'archived')::boolean AS "wasArchived",(a.next->>'archived')::boolean AS archived,
 a.previous->>'state' AS "previousState",(a.next->>'wasInScope')::boolean AS "wasInScope",
 a.next->>'scopeAtCompletion' AS status,t.title AS "taskTitle",t.archived_at IS NOT NULL AS "taskArchived",t.item_id AS "taskParent"
 FROM activity a LEFT JOIN tasks t ON a.entity_type='task' AND t.id=a.entity_id AND t.project_id=$1
 WHERE a.project_id=$1 AND a.action=ANY($2::text[]) AND a.created_at >= $3
 AND ($4::uuid[] IS NULL OR a.entity_id=ANY($4) OR a.action='board.archived')
 ORDER BY a.created_at,a.id`,
            [
              projectId,
              actions,
              view === 'flow' ? '-infinity' : view === 'changes' ? earliest : from,
              view === 'flow' ? [...relevant] : null,
            ],
          )
        ).rows;
  return {
    projectId,
    tz,
    ...clock,
    boundaries,
    items: new Map(items.map((i) => [i.id, i])),
    events,
    acceptances,
  };
}

type Fact = ProductionRow & { acceptedAtChange?: boolean; withoutScope?: boolean };
function row(i: Current, metric: ProductionMetric, id: string, at: Date): Fact {
  return { id, metric, at: at.toISOString(), itemId: i.id, title: i.title, archived: i.archived };
}
function elapsed(start: Date | undefined, end: Date) {
  return start && start <= end ? (end.getTime() - start.getTime()) / 1000 : undefined;
}
export function duration(values: number[], total: number): ProductionDuration {
  const ordered = values.sort((a, b) => a - b),
    n = values.length,
    mid = Math.floor(n / 2);
  return {
    n,
    missing: total - n,
    medianSeconds: n ? (ordered[mid]! + ordered[Math.floor((n - 1) / 2)]!) / 2 : null,
  };
}

type Gap = (metric: string, at: Date | null, reason: ProductionGap['reason']) => void;
function current(
  data: Input,
  ready: Map<string, Date>,
  added: Map<string, number>,
  flow: boolean,
  gap: Gap,
) {
  const now: ProductionItem[] = [];
  for (const i of data.items.values()) {
    if (i.archived || (!i.active && !(flow && i.state === 'ready_for_review'))) continue;
    const candidate = i.state === 'ready_for_review' ? ready.get(i.id) : undefined;
    const since = candidate && candidate <= data.asOf ? candidate : undefined;
    if (flow && i.state === 'ready_for_review' && !since) gap('review', null, 'missing_event');
    const active = i.active && i.active <= data.asOf ? i.active : null;
    if (i.active && !active) gap('active', null, 'bad_order');
    now.push({
      itemId: i.id,
      title: i.title,
      category: i.category,
      state: i.state,
      inScope: !!i.active,
      activeSince: active?.toISOString() ?? null,
      readySince: since?.toISOString() ?? null,
      createdSinceActivation: active && !flow ? (added.get(i.id) ?? 0) : null,
    });
  }
  return now.sort(
    (a, b) =>
      (a.activeSince && b.activeSince
        ? a.activeSince.localeCompare(b.activeSince)
        : Number(!!b.activeSince) - Number(!!a.activeSince)) || a.itemId.localeCompare(b.itemId),
  );
}

function flowFacts(data: Input, rows: Fact[], gap: Gap) {
  const active = new Map<string, { board: string; at: Date }>();
  const ready = new Map<string, Date>();
  const times = new Map<
    string,
    { cycle: number | undefined; review: number | undefined; withoutScope: boolean }[]
  >();
  const key = (item: string, at: Date) => item + at.toISOString();
  // An acceptance can legitimately have no activation. If the same transaction
  // released an active membership, however, its missing start is a history gap.
  const released = new Set(
    data.events
      .filter((e) => e.action === 'scope.removed' && e.wasInScope === true)
      .map((e) => key(e.entity, e.at)),
  );
  for (const e of data.events) {
    const id = e.entity;
    switch (e.action) {
      case 'scope.added':
        if (e.board) active.set(id, { board: e.board, at: e.at });
        break;
      case 'scope.removed':
        if (e.wasInScope !== false && active.get(id)?.board === e.board) active.delete(id);
        break;
      case 'board.archived':
        for (const [item, a] of active) if (a.board === id) active.delete(item);
        break;
      case 'item.archived':
        active.delete(id);
        break;
      case 'item.ready_for_review':
        ready.set(id, e.at);
        break;
      case 'item.reopened':
        ready.delete(id);
        break;
      case 'item.accepted': {
        const k = key(id, e.at),
          q = times.get(k) ?? [];
        q.push({
          cycle: elapsed(active.get(id)?.at, e.at),
          review: elapsed(ready.get(id), e.at),
          withoutScope: !active.has(id) && !released.has(k),
        });
        times.set(k, q);
        ready.delete(id);
        active.delete(id);
        break;
      }
    }
  }
  for (const a of data.acceptances) {
    if (a.at < data.boundaries[0]!.at || a.at >= data.boundaries.at(-1)!.at) continue;
    const item = data.items.get(a.item)!;
    const acceptance = {
      ...row(item, a.number === 1 ? 'first' : 'repeat', a.id, a.at),
      acceptanceNo: a.number,
    };
    const match = times.get(key(a.item, a.at))?.shift();
    rows.push({ ...acceptance, withoutScope: match?.withoutScope ?? false });
    for (const metric of ['cycle', 'review'] as const) {
      if (metric === 'cycle' && match?.withoutScope) continue;
      const seconds = match?.[metric];
      if (seconds !== undefined) rows.push({ ...acceptance, metric, durationSeconds: seconds });
      else if (
        a.at >= data.created &&
        data.boundaries.some((b) => b.at >= data.created && b.at <= a.at)
      )
        gap(metric, a.at, 'missing_event');
    }
  }
  return current(data, ready, new Map(), true, gap);
}

function changeFacts(data: Input, rows: Fact[], gap: Gap) {
  const added = new Map<string, number>(),
    seen = new Set<string>(),
    started = new Map<string, string>();
  // Timestamps from pg are rounded to milliseconds. Resolve ties by event ID.
  for (const event of data.events) {
    if (event.action === 'scope.added' && event.board === data.items.get(event.entity)?.board)
      started.set(event.entity, event.id);
  }
  for (const a of data.acceptances)
    if (a.invalid) rows.push(row(data.items.get(a.item)!, 'invalidations', a.id, a.invalid));
  for (const e of data.events) {
    if (e.action === 'scope.added') continue;
    const i = e.item ? data.items.get(e.item) : undefined;
    const task = { taskId: e.entity, taskTitle: e.taskTitle ?? undefined };
    if (e.action === 'task.created') {
      if (!i?.active || e.at < i.active || seen.has(e.entity)) continue;
      if (+e.at === +i.active && started.has(i.id) && BigInt(e.id) < BigInt(started.get(i.id)!))
        continue;
      seen.add(e.entity);
      added.set(i.id, (added.get(i.id) ?? 0) + 1);
      rows.push({
        ...row(i, 'added_now', e.id, e.at),
        ...task,
        after: e.taskArchived ? 'archived' : e.taskParent !== i.id ? 'moved' : undefined,
      });
    } else if (
      e.action === 'task.completed' &&
      e.at >= data.boundaries[0]!.at &&
      e.at < data.boundaries.at(-1)!.at
    ) {
      const metric =
        e.status === 'in'
          ? 'in_scope'
          : e.status === 'out'
            ? 'out_of_scope'
            : e.status === 'off_board'
              ? 'off_board'
              : 'unknown';
      if (metric === 'unknown') gap(metric, e.at, 'unknown_scope');
      rows.push({
        id: e.id,
        metric,
        at: e.at.toISOString(),
        itemId: i?.id ?? null,
        title: i?.title ?? null,
        archived: i?.archived ?? false,
        ...task,
      });
    }
  }
  return current(data, new Map(), added, false, gap);
}

// Undo changes from the present, including this unfinished week. Count transitions in the
// forward direction. A Done layer entering Must affects both lines but is not a new acceptance.
function scopeFacts(data: Input, rows: Fact[], gap: Gap) {
  const states = new Map(
    [...data.items].map(([id, i]) => [
      id,
      { category: i.category, archived: i.archived, done: i.state === 'done' },
    ]),
  );
  const mandatory = (s: { category: MoscowCategory; archived: boolean }) =>
    s.category === 'must' && !s.archived;
  let total = 0,
    done = 0;
  for (const s of states.values())
    if (mandatory(s)) {
      total++;
      if (s.done) done++;
    }
  const pending = new Map<string, number>();
  const key = (id: string, at: Date, accepted: boolean) => id + at.toISOString() + accepted;
  const from = data.boundaries[0]!.at;
  for (const a of data.acceptances) {
    for (const [at, accepted] of [
      [a.at, true],
      [a.invalid, false],
    ] as const)
      if (at && at >= from) {
        const k = key(a.item, at, accepted);
        pending.set(k, (pending.get(k) ?? 0) + 1);
      }
  }
  let cutoff = +data.created,
    reason: ProductionGap['reason'] = 'before_project';
  function lose(at: Date, why: ProductionGap['reason']) {
    if (+at >= cutoff) {
      cutoff = +at;
      reason = why;
    }
  }
  const seen = new Set<string>();
  for (const e of data.events) {
    if (e.action === 'project.imported') lose(e.at, 'import');
    if (e.action === 'item.created') seen.add(e.entity);
    if (
      e.action === 'item.accepted' ||
      (e.action === 'item.reopened' && e.previousState === 'done')
    ) {
      const k = key(e.entity, e.at, e.action === 'item.accepted');
      pending.set(k, (pending.get(k) ?? 0) - 1);
    }
  }
  for (const i of data.items.values())
    if (i.created >= from && !seen.has(i.id) && +i.created > cutoff)
      lose(i.created, 'missing_event');
  for (const a of data.acceptances)
    for (const [at, accepted] of [
      [a.at, true],
      [a.invalid, false],
    ] as const) {
      if (at && at >= from && pending.get(key(a.item, at, accepted))) lose(at, 'missing_event');
    }
  let index = data.events.length - 1;
  const points = data.boundaries
    .slice()
    .reverse()
    .map(({ at }) => {
      while (index >= 0 && data.events[index]!.at >= at) {
        const e = data.events[index--]!,
          i = data.items.get(e.entity),
          s = states.get(e.entity);
        if (!i || !s || +e.at < cutoff || (+e.at === cutoff && reason !== 'before_project'))
          continue;
        const wasMust = mandatory(s),
          wasDone = wasMust && s.done;
        let before: string | undefined, after: string | undefined;
        switch (e.action) {
          case 'item.created':
            if (s.category !== e.after || s.done || s.archived) lose(e.at, 'missing_event');
            before = 'created';
            after = s.category;
            s.archived = true;
            break;
          case 'item.recategorized':
            if (!e.before || s.category !== e.after) {
              lose(e.at, 'bad_order');
              continue;
            }
            before = e.before;
            after = s.category;
            s.category = e.before;
            break;
          case 'item.archived':
          case 'item.restored':
            if (e.wasArchived === null || s.archived !== e.archived) {
              lose(e.at, 'bad_order');
              continue;
            }
            before = e.wasArchived ? 'archived' : s.category;
            after = s.archived ? 'archived' : s.category;
            s.archived = e.wasArchived;
            break;
          case 'item.accepted':
          case 'item.reopened': {
            if (e.action === 'item.reopened' && e.previousState !== 'done') continue;
            const accepted = e.action === 'item.accepted';
            if (s.done !== accepted || pending.get(key(i.id, e.at, accepted)) !== 0) {
              lose(e.at, 'missing_event');
              continue;
            }
            before = accepted ? 'ready_for_review' : 'done';
            after = accepted ? 'done' : 'open';
            s.done = !accepted;
            break;
          }
          default:
            continue;
        }
        const earlier = mandatory(s),
          earlierDone = earlier && s.done;
        total += Number(earlier) - Number(wasMust);
        done += Number(earlierDone) - Number(wasDone);
        if (wasMust !== earlier || wasDone !== earlierDone) {
          const metric =
            wasMust !== earlier
              ? wasMust
                ? 'must_enter'
                : 'must_leave'
              : wasDone
                ? 'must_accept'
                : 'must_reopen';
          rows.push({ ...row(i, metric, e.id, e.at), before, after, acceptedAtChange: s.done });
        }
      }
      if (+at <= cutoff && !(+at === +data.created && reason === 'before_project')) {
        if (at < data.boundaries.at(-1)!.at)
          gap('scope', at, at < data.created ? 'before_project' : reason);
        return { total: null, done: null };
      }
      return { total, done };
    });
  return points.reverse();
}

function count(rows: Fact[], metric: ProductionMetric) {
  return rows.filter((r) => r.metric === metric).length;
}
function flowTotals(rows: Fact[], known: boolean): ProductionFlow {
  const first = count(rows, 'first'),
    repeat = count(rows, 'repeat');
  const measure = (metric: ProductionMetric) =>
    duration(
      rows.filter((r) => r.metric === metric).map((r) => r.durationSeconds!),
      first + repeat,
    );
  return {
    first: known ? first : null,
    repeat: known ? repeat : null,
    withoutScope: known ? rows.filter((r) => r.withoutScope).length : null,
    cycle: measure('cycle'),
    review: measure('review'),
  };
}
function changeTotals(rows: Fact[], known: boolean): ProductionChanges {
  const invalid = rows.filter((r) => r.metric === 'invalidations');
  const value = (metric: ProductionMetric) => (known ? count(rows, metric) : null);
  return {
    reopenedItems: known ? new Set(invalid.map((r) => r.itemId)).size : null,
    invalidations: known ? invalid.length : null,
    inScope: value('in_scope'),
    outOfScope: value('out_of_scope'),
    offBoard: value('off_board'),
    unknown: value('unknown'),
  };
}
function scopeTotals(
  rows: Fact[],
  end: { total: number | null; done: number | null },
  known: boolean,
): MustScope {
  const value = (metric: ProductionMetric) => (known ? count(rows, metric) : null);
  const finished = rows.filter((r) => r.acceptedAtChange);
  return {
    ...end,
    entered: value('must_enter'),
    left: value('must_leave'),
    accepted: value('must_accept'),
    reopened: value('must_reopen'),
    enteredDone: known ? count(finished, 'must_enter') : null,
    leftDone: known ? count(finished, 'must_leave') : null,
  };
}

export function production(data: Input, view: ProductionView) {
  const { boundaries, asOf, tz } = data;
  const gaps: ProductionGap[] = [],
    rows: Fact[] = [];
  const end = boundaries.at(-1)!.at;
  const spans = boundaries.slice(0, -1).map(({ week, at }, j) => ({
    week,
    at,
    to: boundaries[j + 1]!.at,
    known: at >= data.created,
    rows: [] as Fact[],
  }));
  const gap: Gap = (metric, at, reason) => {
    const week = at ? (spans.find((w) => at >= w.at && at < w.to)?.week ?? null) : null;
    if (!gaps.some((g) => g.metric === metric && g.week === week && g.reason === reason))
      gaps.push({ metric, week, reason });
  };
  for (const s of spans) if (!s.known) gap(view, s.at, 'before_project');
  const header = {
    asOf: asOf.toISOString(),
    tz,
    from: boundaries[0]!.at.toISOString(),
    to: end.toISOString(),
    weeksRequested: spans.length,
    gaps,
  };
  const points = view === 'scope' ? scopeFacts(data, rows, gap) : [];
  const now =
    view === 'flow'
      ? flowFacts(data, rows, gap)
      : view === 'changes'
        ? changeFacts(data, rows, gap)
        : [];
  if (view === 'pace')
    for (const a of data.acceptances)
      if (a.number === 1 && a.at < end && a.at >= boundaries[0]!.at)
        rows.push({
          ...row(data.items.get(a.item)!, 'pace_candidates', a.id, a.at),
          after: a.invalid ? 'reopened' : undefined,
        });
  const complete = spans.filter((s) => s.known);
  const facts: Fact[] = [];
  for (const r of rows) {
    if (r.metric === 'added_now') {
      facts.push(r);
      continue;
    }
    const instant = Date.parse(r.at);
    const s = complete.find((s) => instant >= +s.at && instant < +s.to);
    if (!s) continue;
    s.rows.push(r);
    facts.push(r);
  }
  function series<T>(fold: (rs: Fact[], known: boolean) => T) {
    return {
      period: fold(facts, complete.length > 0),
      weeks: spans.map((s) => ({ week: s.week, values: fold(s.rows, s.known) })),
    };
  }
  function report(): ProductionReport {
    switch (view) {
      case 'scope':
        return {
          ...header,
          view,
          opening: points[0]!,
          period: scopeTotals(facts, points.at(-1)!, points[0]!.total !== null),
          weeks: spans.map((s, i) => ({
            week: s.week,
            values: scopeTotals(s.rows, points[i + 1]!, points[i]!.total !== null),
          })),
        };
      case 'flow':
        return { ...header, view, hasBoard: data.hasBoard, now, ...series(flowTotals) };
      case 'changes':
        return { ...header, view, hasBoard: data.hasBoard, now, ...series(changeTotals) };
      case 'pace':
        return {
          ...header,
          view,
          completeWeeks: complete.length,
          candidates: page('pace_candidates', {}),
        };
    }
  }
  type Options = {
    week?: string | undefined;
    itemId?: string | undefined;
    q?: string | undefined;
    limit?: number | undefined;
    cursor?: string | undefined;
  };
  function page(metric: ProductionMetric, { week, itemId, q, limit = 50, cursor }: Options) {
    const span = spans.find((s) => s.week === week);
    if (week && !span) throw badRequest('Week outside the reporting period');
    if (itemId && !data.items.has(itemId)) throw badRequest('Invalid item');
    const result = (span?.rows ?? facts)
      .filter(
        (r) =>
          r.metric === metric &&
          (!itemId || itemId === r.itemId) &&
          (!q || r.title?.toLowerCase().includes(q.toLowerCase())),
      )
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
    const token = (r: Fact) =>
      Buffer.from(
        JSON.stringify([data.projectId, header.from, tz, metric, week, itemId, q, r.at, r.id]),
      ).toString('base64url');
    let start = 0;
    if (cursor) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      } catch {
        throw badRequest('Invalid cursor');
      }
      if (!Array.isArray(decoded)) throw badRequest('Invalid cursor');
      start = result.findIndex((r) => r.id === decoded.at(-1) && r.at === decoded.at(-2)) + 1;
      if (!start || token(result[start - 1]!) !== cursor)
        throw badRequest('Invalid or expired cursor');
    }
    const slice = result.slice(start, start + limit);
    return {
      asOf: header.asOf,
      total: result.length,
      nextCursor: start + limit < result.length ? token(slice.at(-1)!) : null,
      rows: slice.map((r) => {
        const output = { ...r };
        delete output.acceptedAtChange;
        delete output.withoutScope;
        return output;
      }),
    };
  }
  return { report, page };
}
