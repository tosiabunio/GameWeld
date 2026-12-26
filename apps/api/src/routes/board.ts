import {
  can,
  TASK_CATEGORIES,
  todoKindFor,
  type BoardCard,
  type BoardColumn,
  type BoardSummary,
  type BoardView,
  type ColumnKind,
  type ItemState,
  type MoscowCategory,
  type ScopeItem,
} from '@gameweld/domain';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { generateKeyBetween } from 'fractional-indexing';
import { z } from 'zod';
import { recordActivity } from '../activity.ts';
import { projectRoute } from '../authz.ts';
import { avatarUrl } from '../avatars.ts';
import { withTransaction, type Db, type Queryable } from '../db.ts';
import { badRequest, conflict, HttpError, notFound } from '../errors.ts';
import { calendarDate } from '../input.ts';
import { rankForMove } from '../services/ranking.ts';
import { recalculateItemState } from '../services/readiness.ts';
import {
  assertItemNotArchived,
  placeTask,
  placeScopeTasks,
  returnTask,
} from '../services/placement.ts';
import * as schema from '../schemas.ts';
import {
  CHECKLIST_COUNTS,
  fetchTask,
  setTaskCompleted,
  taskExtras,
  type TaskExtrasRow,
} from './tasks.ts';

const uuid = z.uuid();
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

const createBoardSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(5000).default(''),
});
const updateBoardSchema = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  endsOn: calendarDate.nullable().optional(),
});
const archiveSchema = z.object({ returnUnfinished: z.boolean().default(false) });
const createColumnSchema = z.object({
  name: z.string().trim().min(1).max(100),
  afterColumnId: uuid.nullish(),
  beforeColumnId: uuid.nullish(),
});
const updateColumnSchema = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(100).optional(),
  afterColumnId: uuid.nullish(),
  beforeColumnId: uuid.nullish(),
});
const scopeSchema = z.object({ itemId: uuid });
const removeScopeSchema = z.object({ returnTasks: z.boolean() });
const placeSchema = z.object({ taskId: uuid });
const moveSchema = z.object({ columnId: uuid, afterId: uuid.nullish(), beforeId: uuid.nullish() });
const boardTaskSchema = z.object({
  itemId: uuid.optional(),
  category: z.enum(TASK_CATEGORIES),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(50_000).default(''),
});

// ---------------------------------------------------------------------------------------------
// Reading

interface BoardRow {
  id: string;
  project_id: string;
  name: string;
  description: string;
  state: 'active' | 'archived';
  version: number;
  created_at: Date;
  archived_at: Date | null;
  ends_on: string | null;
}

const BOARD_COLUMNS = `id, project_id, name, description, state, version, created_at, archived_at,
            to_char(ends_on, 'YYYY-MM-DD') AS ends_on`;

function toSummary(b: BoardRow): BoardSummary {
  return {
    id: b.id,
    projectId: b.project_id,
    name: b.name,
    description: b.description,
    state: b.state,
    version: b.version,
    createdAt: b.created_at.toISOString(),
    archivedAt: b.archived_at?.toISOString() ?? null,
    endsOn: b.ends_on,
  };
}

const KIND_ORDER: Record<ColumnKind, number> = {
  todo_code: 0,
  todo_assets: 1,
  todo_content: 2,
  intermediate: 3,
  done: 4,
};

async function fetchColumns(db: Queryable, boardId: string): Promise<BoardColumn[]> {
  const res = await db.query<BoardColumn & { kind: ColumnKind }>(
    'SELECT id, name, kind, rank, version FROM board_columns WHERE board_id = $1 AND deleted_at IS NULL',
    [boardId],
  );
  // Ranks compare bytewise, as fractional index keys do: localeCompare would put "a0l" before
  // "a0V".
  return res.rows.sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0),
  );
}

export async function fetchBoardRow(
  db: Queryable,
  projectId: string,
  boardId: string,
  lock = false,
): Promise<BoardRow | null> {
  if (!isUuid(boardId)) return null;
  const res = await db.query<BoardRow>(
    `SELECT ${BOARD_COLUMNS}
       FROM workboards WHERE project_id = $1 AND id = $2${lock ? ' FOR UPDATE' : ''}`,
    [projectId, boardId],
  );
  return res.rows[0] ?? null;
}

export async function fetchView(
  db: Queryable,
  projectId: string,
  board: BoardRow,
  scopeLimit: number,
): Promise<BoardView> {
  const columns = await fetchColumns(db, board.id);

  const scopeRows = await db.query<{
    id: string;
    title: string;
    category: MoscowCategory;
    state: ItemState;
    added_at: Date;
    total: string;
    completed: string;
  }>(
    `SELECT b.id, b.title, b.category, b.state, s.added_at,
            (SELECT count(*) FROM tasks t WHERE t.item_id = b.id AND t.archived_at IS NULL) AS total,
            (SELECT count(*) FROM tasks t WHERE t.item_id = b.id AND t.archived_at IS NULL AND t.completed) AS completed
       FROM workboard_scope s JOIN backlog_items b ON b.id = s.item_id
      WHERE s.board_id = $1 ORDER BY s.added_at`,
    [board.id],
  );
  const scope: ScopeItem[] = scopeRows.rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    state: r.state,
    taskCounts: { total: Number(r.total), completed: Number(r.completed) },
    accepted: r.state === 'done',
    addedAt: r.added_at.toISOString(),
  }));
  const scopeIds = new Set(scope.map((s) => s.id));

  const cardRows = await db.query<
    TaskExtrasRow & {
      id: string;
      project_id: string;
      item_id: string;
      category: BoardCard['category'];
      title: string;
      description: string;
      assignee_id: string | null;
      assignee_name: string | null;
      assignee_avatar_id: string | null;
      completed: boolean;
      completed_at: Date | null;
      archived_at: Date | null;
      cover_attachment_id: string | null;
      version: number;
      created_at: Date;
      updated_at: Date;
      column_id: string;
      column_name: string;
      column_kind: ColumnKind;
      entered_as_exception: boolean;
      rank: string;
      item_title: string;
      item_category: MoscowCategory;
    }
  >(
    `SELECT t.id, t.project_id, t.item_id, t.category, t.title, t.description, t.assignee_id,
            u.display_name AS assignee_name, u.avatar_id AS assignee_avatar_id, t.completed, t.completed_at, t.archived_at, t.version,
            t.created_at, t.updated_at, t.cover_attachment_id,
            ${CHECKLIST_COUNTS},
            c.id AS column_id, c.name AS column_name, c.kind AS column_kind,
            p.entered_as_exception, p.rank, b.title AS item_title, b.category AS item_category
       FROM task_placements p
       JOIN tasks t ON t.id = p.task_id
       JOIN backlog_items b ON b.id = t.item_id
       JOIN board_columns c ON c.id = p.column_id
       LEFT JOIN users u ON u.id = t.assignee_id
      WHERE p.board_id = $1 AND (p.is_current OR ($2 AND p.removed_reason='reopened after board archival'))
      ORDER BY p.rank, t.id`,
    [board.id, board.state === 'archived'],
  );
  const cards: Record<string, BoardCard[]> = Object.fromEntries(columns.map((c) => [c.id, []]));
  let outOfScopeTasks = 0;
  let unfinished = 0;
  for (const r of cardRows.rows) {
    const outOfScope = !scopeIds.has(r.item_id);
    if (outOfScope) outOfScopeTasks++;
    if (board.state === 'active' && !r.completed) unfinished++;
    cards[r.column_id]!.push({
      id: r.id,
      projectId: r.project_id,
      itemId: r.item_id,
      category: r.category,
      title: r.title,
      description: r.description,
      assignee:
        r.assignee_id && r.assignee_name
          ? {
              id: r.assignee_id,
              displayName: r.assignee_name,
              avatarUrl: avatarUrl(r.assignee_id, r.assignee_avatar_id),
            }
          : null,
      completed: board.state === 'archived' || r.completed,
      completedAt: r.completed_at?.toISOString() ?? null,
      archived: r.archived_at !== null,
      coverAttachmentId: r.cover_attachment_id,
      ...taskExtras(r),
      placement: {
        boardId: board.id,
        boardName: board.name,
        columnId: r.column_id,
        columnName: r.column_name,
        inDone: r.column_kind === 'done',
        enteredAsException: r.entered_as_exception,
      },
      pendingRequest: null,
      version: r.version,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      itemTitle: r.item_title,
      itemCategory: r.item_category,
      outOfScope,
      rank: r.rank,
    });
  }

  const next =
    board.state === 'active' && scope.length < scopeLimit
      ? await nextEligible(db, projectId, board.id)
      : null;
  const pending = Number(
    (
      await db.query<{ n: string }>(
        `SELECT count(*) AS n FROM work_requests WHERE board_id = $1 AND status = 'pending'`,
        [board.id],
      )
    ).rows[0]!.n,
  );

  return {
    ...toSummary(board),
    columns,
    cards,
    scope,
    scopeLimit,
    counts: {
      scopeItems: scope.length,
      acceptedItems: scope.filter((s) => s.accepted).length,
      outOfScopeTasks,
      placedTasks: cardRows.rows.length,
      unfinishedTasks: unfinished,
      pendingRequests: pending,
    },
    nextEligible: next,
  };
}

/**
 * D7 / Section 8: the item the priorities suggest bringing in next, the highest-ranked open item in
 * Must Have, then Should Have, then Could Have, that is not already in scope. A suggestion: the
 * Game Director may bring in another. Won't Have is never activated as a whole item.
 */
async function nextEligible(db: Queryable, projectId: string, boardId: string) {
  const res = await db.query<{
    id: string;
    title: string;
    category: MoscowCategory;
    unplaced: string;
  }>(
    `SELECT b.id, b.title, b.category,
            (SELECT count(*) FROM tasks t WHERE t.item_id = b.id AND t.archived_at IS NULL AND NOT t.completed
               AND NOT EXISTS (SELECT 1 FROM task_placements p WHERE p.task_id = t.id AND p.is_current)) AS unplaced
       FROM backlog_items b
      WHERE b.project_id = $1 AND b.state = 'open' AND b.archived_at IS NULL AND b.category <> 'wont'
        AND NOT EXISTS (SELECT 1 FROM workboard_scope s WHERE s.board_id = $2 AND s.item_id = b.id)
      ORDER BY CASE b.category WHEN 'must' THEN 0 WHEN 'should' THEN 1 ELSE 2 END, b.rank, b.id
      LIMIT 1`,
    [projectId, boardId],
  );
  const r = res.rows[0];
  return r
    ? { id: r.id, title: r.title, category: r.category, unplacedTasks: Number(r.unplaced) }
    : null;
}

// ---------------------------------------------------------------------------------------------
// Placement helpers shared by several routes

function requireAction(
  req: FastifyRequest,
  action: Parameters<typeof can>[1],
  message: string,
): void {
  const { membership, project } = req.access!;
  if (!can(membership, action, { doneRestricted: project.done_restricted }))
    throw new HttpError(403, message);
}

export async function activeBoardFor(
  tx: Queryable,
  projectId: string,
  boardId: string,
): Promise<BoardRow> {
  const board = await fetchBoardRow(tx, projectId, boardId, true);
  if (!board) throw notFound('Workboard not found');
  if (board.state !== 'active') throw conflict('This Workboard is archived.');
  return board;
}

// ---------------------------------------------------------------------------------------------

export const boardRoutes: FastifyPluginAsync = async (app) => {
  const db: Db = app.ctx.db;
  const base = '/projects/:projectId/boards';

  // Selecting the active board and reading its settings belong to the same snapshot as its cards.
  const view = (req: FastifyRequest, boardId: string | null) =>
    withTransaction(
      db,
      async (tx) => {
        const projectId = req.access!.project.id;
        if (boardId !== null && !isUuid(boardId)) throw notFound('Workboard not found');
        const {
          rows: [board],
        } = await tx.query<BoardRow & { scope_limit: number; closing_view: BoardView | null }>(
          `SELECT ${BOARD_COLUMNS}, closing_view, (SELECT scope_limit FROM projects WHERE id = $1) AS scope_limit
           FROM workboards WHERE project_id = $1 AND ${boardId === null ? "state = 'active'" : 'id = $2'}`,
          boardId === null ? [projectId] : [projectId, boardId],
        );
        if (!board) {
          if (boardId === null) return null;
          throw notFound('Workboard not found');
        }
        if (board.state === 'archived' && board.closing_view) {
          // Keep the existing post-cycle acceptance indicator alongside the frozen card data.
          const view = board.closing_view;
          const accepted = await tx.query<{ id: string }>(
            "SELECT id FROM backlog_items WHERE project_id=$1 AND id=ANY($2::uuid[]) AND state='done'",
            [projectId, view.scope.map((item) => item.id)],
          );
          const acceptedIds = new Set(accepted.rows.map((row) => row.id));
          for (const item of view.scope)
            if (acceptedIds.has(item.id)) {
              item.accepted = true;
              item.state = 'done';
            }
          view.counts.acceptedItems = view.scope.filter((item) => item.accepted).length;
          return { ...view, ...toSummary(board) };
        }
        return fetchView(tx, projectId, board, board.scope_limit);
      },
      'snapshot',
    );

  app.get(
    '/projects/:projectId/board/scope-summary',
    projectRoute('board.select_scope', {
      id: 'getScopeSummary',
      summary: 'The active Workboard’s scope limit, count and next suggestion',
      response: schema.ScopeSummary.nullable(),
    }),
    async (req) =>
      withTransaction(
        db,
        async (tx) => {
          const projectId = req.access!.project.id;
          const {
            rows: [board],
          } = await tx.query<{ id: string; name: string; scope_limit: number; items: number }>(
            `SELECT w.id,w.name,p.scope_limit,(SELECT count(*)::int FROM workboard_scope s WHERE s.board_id=w.id) AS items
         FROM workboards w JOIN projects p ON p.id=w.project_id WHERE p.id=$1 AND w.state='active'`,
            [projectId],
          );
          if (!board) return null;
          return {
            id: board.id,
            name: board.name,
            scopeLimit: board.scope_limit,
            counts: { scopeItems: board.items },
            nextEligible:
              board.items < board.scope_limit ? await nextEligible(tx, projectId, board.id) : null,
          };
        },
        'snapshot',
      ),
  );

  /** The project's active board, or null (D1: at most one). */
  app.get(
    '/projects/:projectId/board',
    projectRoute('project.view', {
      id: 'getActiveBoard',
      summary: 'The active Workboard, with its columns, cards, and scope',
      description: 'Null when the project has no active Workboard.',
      response: schema.BoardView.nullable(),
    }),
    async (req) => view(req, null),
  );

  app.get(
    base,
    projectRoute('project.view', {
      id: 'listBoards',
      summary: 'All of the project’s Workboards, the archived ones included',
      response: z.array(schema.BoardSummary),
    }),
    async (req): Promise<BoardSummary[]> => {
      const res = await db.query<BoardRow>(
        `SELECT ${BOARD_COLUMNS}
           FROM workboards WHERE project_id = $1 ORDER BY state, created_at DESC`,
        [req.access!.project.id],
      );
      return res.rows.map(toSummary);
    },
  );

  app.get(
    `${base}/:boardId`,
    projectRoute('project.view', {
      id: 'getBoard',
      summary: 'A Workboard, active or archived, with its columns, cards, and scope',
      response: schema.BoardView,
    }),
    async (req) => view(req, (req.params as { boardId: string }).boardId),
  );

  app.post(
    base,
    projectRoute('board.manage', {
      id: 'createBoard',
      summary: 'Start a Workboard',
      description:
        'A project has one active Workboard at a time. It starts with a To Do column for each task category and a Done column.',
      body: createBoardSchema,
      response: { status: 201, schema: schema.BoardView },
    }),
    async (req, reply) => {
      const parsed = createBoardSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid Workboard', z.flattenError(parsed.error));
      const projectId = req.access!.project.id;
      const boardId = await withTransaction(db, async (tx) => {
        await tx.query('SELECT 1 FROM projects WHERE id = $1 FOR NO KEY UPDATE', [projectId]);
        const active = await tx.query(
          `SELECT 1 FROM workboards WHERE project_id = $1 AND state = 'active'`,
          [projectId],
        );
        if (active.rowCount)
          throw conflict('This project already has an active Workboard. Archive it first.');
        const created = await tx.query<{ id: string }>(
          'INSERT INTO workboards (project_id, name, description) VALUES ($1, $2, $3) RETURNING id',
          [projectId, parsed.data.name, parsed.data.description],
        );
        const id = created.rows[0]!.id;
        let rank: string | null = null;
        for (const [kind, name] of [
          ['todo_code', 'To Do · Code'],
          ['todo_assets', 'To Do · Assets'],
          ['todo_content', 'To Do · Content'],
          ['done', 'Done'],
        ] as const) {
          rank = generateKeyBetween(rank, null);
          await tx.query(
            'INSERT INTO board_columns (board_id, name, kind, rank) VALUES ($1, $2, $3, $4)',
            [id, name, kind, rank],
          );
        }
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'board.created',
          entityType: 'workboard',
          entityId: id,
          next: parsed.data,
        });
        return id;
      });
      return reply.status(201).send(await view(req, boardId));
    },
  );

  app.patch(
    `${base}/:boardId`,
    projectRoute('board.manage', {
      id: 'updateBoard',
      summary: 'Rename a Workboard, or change its description or end date',
      body: updateBoardSchema,
      response: schema.BoardView,
    }),
    async (req) => {
      const parsed = updateBoardSchema.safeParse(req.body);
      if (!parsed.success)
        throw badRequest('Invalid Workboard update', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const projectId = req.access!.project.id;
      await withTransaction(db, async (tx) => {
        const board = await fetchBoardRow(tx, projectId, boardId, true);
        if (!board) throw notFound('Workboard not found');
        if (board.version !== parsed.data.version)
          throw conflict('The Workboard was changed by someone else. Reload and try again.', {
            currentVersion: board.version,
          });
        const endsOn = parsed.data.endsOn === undefined ? board.ends_on : parsed.data.endsOn;
        await tx.query(
          `UPDATE workboards SET name = $2, description = $3, ends_on = $4::date, version = version + 1
            WHERE id = $1`,
          [
            boardId,
            parsed.data.name ?? board.name,
            parsed.data.description ?? board.description,
            endsOn,
          ],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'board.updated',
          entityType: 'workboard',
          entityId: boardId,
          previous: { name: board.name, endsOn: board.ends_on },
          next: { name: parsed.data.name ?? board.name, endsOn },
        });
      });
      return view(req, boardId);
    },
  );

  // D12: archival never completes anything; unfinished placed tasks must be explicitly returned.
  app.post(
    `${base}/:boardId/archive`,
    projectRoute('board.manage', {
      id: 'archiveBoard',
      summary: 'Archive the active Workboard',
      description:
        'Unfinished tasks on it must go back to Breakdown first: send returnUnfinished: true to do that, or it is refused while there are any.',
      body: archiveSchema.optional(),
      response: schema.BoardView,
    }),
    async (req) => {
      const parsed = archiveSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw badRequest('Invalid request', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const projectId = req.access!.project.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        const unfinished = await tx.query<{ id: string; item_id: string }>(
          `SELECT t.id, t.item_id FROM task_placements p JOIN tasks t ON t.id = p.task_id
            WHERE p.board_id = $1 AND p.is_current AND NOT t.completed`,
          [boardId],
        );
        if (unfinished.rowCount && !parsed.data.returnUnfinished) {
          throw conflict(
            `${unfinished.rowCount} unfinished task(s) are still on this Workboard. Return them to Breakdown to archive.`,
            {
              unfinishedTasks: unfinished.rowCount,
            },
          );
        }
        if (unfinished.rowCount)
          await returnTask(
            tx,
            unfinished.rows.map((t) => t.id),
            'board archived',
          );
        const rejected = await tx.query<{ id: string; task_id: string }>(
          `UPDATE work_requests SET status = 'rejected', decided_by = $2, decided_at = now(),
             decision_note = 'Workboard archived', version = version + 1
           WHERE board_id = $1 AND status = 'pending' RETURNING id, task_id`,
          [boardId, req.user!.id],
        );
        for (const request of rejected.rows) {
          await recordActivity(tx, {
            projectId,
            actorId: req.user!.id,
            action: 'request.rejected',
            entityType: 'work_request',
            entityId: request.id,
            next: { taskId: request.task_id, boardId, note: 'Workboard archived' },
          });
        }
        const closed = await tx.query<BoardRow>(
          `UPDATE workboards SET state = 'archived', archived_at = clock_timestamp(), version = version + 1 WHERE id = $1 RETURNING ${BOARD_COLUMNS}`,
          [boardId],
        );
        const snapshot = await fetchView(
          tx,
          projectId,
          closed.rows[0]!,
          req.access!.project.scope_limit,
        );
        await tx.query('UPDATE workboards SET closing_view=$2 WHERE id=$1', [
          boardId,
          JSON.stringify(snapshot),
        ]);
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'board.archived',
          entityType: 'workboard',
          entityId: boardId,
          next: { returnedTasks: unfinished.rowCount },
        });
      });
      return view(req, boardId);
    },
  );

  // Columns ---------------------------------------------------------------------------------

  app.post(
    `${base}/:boardId/columns`,
    projectRoute('board.manage', {
      id: 'createColumn',
      summary: 'Add an intermediate column',
      description:
        'Insert between adjacent intermediate columns. Omit beforeColumnId to append before Done.',
      body: createColumnSchema,
      response: { status: 201, schema: schema.BoardView },
    }),
    async (req, reply) => {
      const parsed = createColumnSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid column', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const projectId = req.access!.project.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        const rank = await intermediateRank(
          tx,
          boardId,
          parsed.data.afterColumnId ?? null,
          parsed.data.beforeColumnId,
          null,
        );
        const created = await tx.query<{ id: string }>(
          `INSERT INTO board_columns (board_id, name, kind, rank) VALUES ($1, $2, 'intermediate', $3) RETURNING id`,
          [boardId, parsed.data.name, rank],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'column.created',
          entityType: 'board_column',
          entityId: created.rows[0]!.id,
          next: { name: parsed.data.name },
        });
      });
      return reply.status(201).send(await view(req, boardId));
    },
  );

  app.patch(
    `${base}/:boardId/columns/:columnId`,
    projectRoute('board.manage', {
      id: 'updateColumn',
      summary: 'Rename an intermediate column, or move it',
      body: updateColumnSchema,
      response: schema.BoardView,
    }),
    async (req) => {
      const parsed = updateColumnSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid column update', z.flattenError(parsed.error));
      const { boardId, columnId } = req.params as { boardId: string; columnId: string };
      const projectId = req.access!.project.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        const col = (
          await tx.query<BoardColumn>(
            'SELECT id, name, kind, rank, version FROM board_columns WHERE board_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE',
            [boardId, columnId],
          )
        ).rows[0];
        if (!col) throw notFound('Column not found');
        if (col.version !== parsed.data.version)
          throw conflict('The column was changed by someone else. Reload and try again.', {
            currentVersion: col.version,
          });
        let rank = col.rank;
        if (parsed.data.afterColumnId !== undefined || parsed.data.beforeColumnId !== undefined) {
          if (col.kind !== 'intermediate')
            throw conflict('To Do and Done columns keep their positions.');
          rank = await intermediateRank(
            tx,
            boardId,
            parsed.data.afterColumnId ?? null,
            parsed.data.beforeColumnId ?? null,
            columnId,
          );
        }
        // Renaming any column never changes rules or permissions (Section 8): only the kind matters.
        await tx.query(
          'UPDATE board_columns SET name = $2, rank = $3, version = version + 1 WHERE id = $1',
          [columnId, parsed.data.name ?? col.name, rank],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'column.updated',
          entityType: 'board_column',
          entityId: columnId,
          previous: { name: col.name, rank: col.rank },
          next: { name: parsed.data.name ?? col.name, rank },
        });
      });
      return view(req, boardId);
    },
  );

  app.delete(
    `${base}/:boardId/columns/:columnId`,
    projectRoute('board.manage', {
      id: 'deleteColumn',
      summary: 'Delete an empty intermediate column',
      description: 'The To Do and Done columns stay.',
      response: schema.BoardView,
    }),
    async (req) => {
      const { boardId, columnId } = req.params as { boardId: string; columnId: string };
      const projectId = req.access!.project.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        if (!isUuid(columnId)) throw notFound('Column not found');
        const col = (
          await tx.query<BoardColumn>(
            'SELECT id, name, kind FROM board_columns WHERE board_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE',
            [boardId, columnId],
          )
        ).rows[0];
        if (!col) throw notFound('Column not found');
        if (col.kind !== 'intermediate')
          throw conflict('To Do and Done columns cannot be deleted.');
        const occupied = await tx.query(
          'SELECT 1 FROM task_placements WHERE column_id = $1 AND is_current LIMIT 1',
          [columnId],
        );
        if (occupied.rowCount)
          throw conflict('Move the tasks out of this column before deleting it.');
        // Historical placements keep their column references and names.
        await tx.query('UPDATE board_columns SET deleted_at = now() WHERE id = $1', [columnId]);
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'column.deleted',
          entityType: 'board_column',
          entityId: columnId,
          previous: { name: col.name },
        });
      });
      return view(req, boardId);
    },
  );

  // Scope -----------------------------------------------------------------------------------

  app.post(
    `${base}/:boardId/scope`,
    projectRoute('board.select_scope', {
      id: 'addToScope',
      summary: 'Bring a Backlog item into the Workboard’s scope',
      description:
        'Any open item that is not in Won’t Have, within the scope limit. The Game Director chooses; the Workboard suggests the next item in priority as nextEligible (the first open item not yet in scope, by category and then by its place in the Backlog). Its unplaced tasks go to their To Do columns.',
      body: scopeSchema,
      response: { status: 201, schema: schema.BoardView },
    }),
    async (req, reply) => {
      const parsed = scopeSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid request', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const { project } = req.access!;
      const actorId = req.user!.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, project.id, boardId);
        const item = (
          await tx.query<{
            id: string;
            title: string;
            category: MoscowCategory;
            state: ItemState;
            archived_at: Date | null;
          }>(
            'SELECT id, title, category, state, archived_at FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE',
            [project.id, parsed.data.itemId],
          )
        ).rows[0];
        if (!item) throw notFound('Backlog item not found');
        const already = await tx.query(
          'SELECT 1 FROM workboard_scope WHERE board_id = $1 AND item_id = $2',
          [boardId, item.id],
        );
        if (already.rowCount) throw conflict('That item is already in scope.');
        // D6: every included item counts until it is accepted or the Director removes it.
        const count = Number(
          (
            await tx.query<{ n: string }>(
              'SELECT count(*) AS n FROM workboard_scope WHERE board_id = $1',
              [boardId],
            )
          ).rows[0]!.n,
        );
        if (count >= project.scope_limit) {
          throw conflict(
            `The Workboard already holds ${count} of ${project.scope_limit} items. Remove an item from scope to add another.`,
            {
              scopeItems: count,
              scopeLimit: project.scope_limit,
            },
          );
        }
        // D7 (revised 22 September 2026): the Game Director chooses, respecting the priorities but
        // free to take another open item than the next one. Won't Have is out, not later.
        if (item.archived_at || item.state !== 'open') {
          throw conflict('Only an open item can come into scope.');
        }
        if (item.category === 'wont') {
          throw conflict(
            'A Won’t Have item does not come into scope. Move it to another category first, or bring individual tasks in as out-of-scope work.',
          );
        }
        await tx.query(
          'INSERT INTO workboard_scope (board_id, item_id, added_by) VALUES ($1, $2, $3)',
          [boardId, item.id, actorId],
        );
        // Section 8: existing unfinished, unplaced tasks enter their To Do columns; completed ones stay complete.
        const tasks = await tx.query<{ id: string; category: BoardCard['category'] }>(
          `SELECT t.id, t.category FROM tasks t WHERE t.item_id = $1 AND t.archived_at IS NULL AND NOT t.completed
              AND NOT EXISTS (SELECT 1 FROM task_placements p WHERE p.task_id = t.id AND p.is_current) ORDER BY t.created_at,t.id`,
          [item.id],
        );
        await placeScopeTasks(tx, boardId, tasks.rows, actorId);
        await recordActivity(tx, {
          projectId: project.id,
          actorId,
          action: 'scope.added',
          entityType: 'backlog_item',
          entityId: item.id,
          next: { boardId, placedTasks: tasks.rowCount },
        });
      });
      return reply.status(201).send(await view(req, boardId));
    },
  );

  app.post(
    `${base}/:boardId/scope/:itemId/remove`,
    projectRoute('board.select_scope', {
      id: 'removeFromScope',
      summary: 'Take an item out of the Workboard’s scope',
      description:
        'Its unfinished tasks on the board either go back to Breakdown (returnTasks: true) or stay as out-of-scope work.',
      body: removeScopeSchema,
      response: schema.BoardView,
    }),
    async (req) => {
      const parsed = removeScopeSchema.safeParse(req.body);
      if (!parsed.success)
        throw badRequest(
          'Say whether unfinished tasks return to Breakdown or stay as exceptions.',
          z.flattenError(parsed.error),
        );
      const { boardId, itemId } = req.params as { boardId: string; itemId: string };
      const projectId = req.access!.project.id;
      if (!isUuid(itemId)) throw notFound('Item is not in scope');
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        const removed = await tx.query(
          'DELETE FROM workboard_scope WHERE board_id = $1 AND item_id = $2',
          [boardId, itemId],
        );
        if (!removed.rowCount) throw notFound('Item is not in scope');
        const unfinished = await tx.query<{ id: string }>(
          `SELECT t.id FROM task_placements p JOIN tasks t ON t.id = p.task_id
          WHERE p.board_id = $1 AND p.is_current AND t.item_id = $2 AND NOT t.completed`,
          [boardId, itemId],
        );
        if (parsed.data.returnTasks) {
          if (unfinished.rowCount)
            await returnTask(
              tx,
              unfinished.rows.map((t) => t.id),
              'item removed from scope',
            );
        } else {
          // The tasks stay; they now show the Out of scope badge, and history says why.
          await tx.query(
            `UPDATE task_placements SET entered_as_exception = true WHERE board_id = $1 AND is_current
            AND task_id IN (SELECT id FROM tasks WHERE item_id = $2 AND NOT completed)`,
            [boardId, itemId],
          );
        }
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'scope.removed',
          entityType: 'backlog_item',
          entityId: itemId,
          next: {
            boardId,
            unfinishedTasks: unfinished.rowCount,
            returned: parsed.data.returnTasks,
          },
        });
      });
      return view(req, boardId);
    },
  );

  // Placements ------------------------------------------------------------------------------

  /** Places an unplaced task from Breakdown (D8). Out-of-scope parents need Director approval. */
  app.post(
    `${base}/:boardId/placements`,
    projectRoute('task.work', {
      id: 'placeTask',
      summary: 'Put a task of an item in scope on the Workboard',
      description:
        'It goes to its category’s To Do column. A task of an item outside the scope needs an approved out-of-scope request instead.',
      body: placeSchema,
      response: { status: 201, schema: schema.BoardView },
    }),
    async (req, reply) => {
      const parsed = placeSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid request', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const projectId = req.access!.project.id;
      const actorId = req.user!.id;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        await tx.query('SELECT 1 FROM tasks WHERE id = $1 FOR UPDATE', [parsed.data.taskId]);
        const task = await fetchTask(tx, projectId, parsed.data.taskId);
        if (!task) throw notFound('Task not found');
        if (task.archived) throw conflict('Restore the task before placing it.');
        if (task.completed) throw conflict('The task is already complete.');
        if (task.placement) throw conflict(`The task is already on ${task.placement.boardName}.`);
        await assertItemNotArchived(tx, projectId, task.itemId);
        const inScope = await tx.query(
          'SELECT 1 FROM workboard_scope WHERE board_id = $1 AND item_id = $2',
          [boardId, task.itemId],
        );
        const exception = !inScope.rowCount;
        if (exception) {
          requireAction(
            req,
            'out_of_scope.approve',
            'This task’s item is outside the Workboard scope. Ask a Game Director to place it.',
          );
        }
        await placeTask(tx, boardId, task, actorId, exception);
        await recordActivity(tx, {
          projectId,
          actorId,
          action: exception ? 'task.placed_as_exception' : 'task.placed',
          entityType: 'task',
          entityId: task.id,
          next: { boardId },
        });
      });
      return reply.status(201).send(await view(req, boardId));
    },
  );

  /** Creates a task directly on the board (Section 8 parent rules) and places it. */
  app.post(
    `${base}/:boardId/tasks`,
    projectRoute('task.work', {
      id: 'createBoardTask',
      summary: 'Create a task from the Workboard',
      description:
        'Under an item in scope, and placed in its To Do column at once. itemId may be left out while exactly one item is in scope.',
      body: boardTaskSchema,
      response: { status: 201, schema: schema.BoardView },
    }),
    async (req, reply) => {
      const parsed = boardTaskSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid task', z.flattenError(parsed.error));
      const { boardId } = req.params as { boardId: string };
      const projectId = req.access!.project.id;
      const actorId = req.user!.id;
      const input = parsed.data;
      await withTransaction(db, async (tx) => {
        await activeBoardFor(tx, projectId, boardId);
        const scope = await tx.query<{ item_id: string }>(
          'SELECT item_id FROM workboard_scope WHERE board_id = $1',
          [boardId],
        );
        let itemId = input.itemId;
        if (!itemId) {
          if (scope.rowCount === 1) itemId = scope.rows[0]!.item_id;
          else if (scope.rowCount === 0)
            throw badRequest('No item is in scope. Choose the backlog item this task belongs to.');
          else
            throw badRequest(
              'Several items are in scope. Choose the backlog item this task belongs to.',
              { scopeItems: scope.rowCount },
            );
        }
        const item = (
          await tx.query<{ archived_at: Date | null }>(
            'SELECT archived_at FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE',
            [projectId, itemId],
          )
        ).rows[0];
        if (!item) throw notFound('Backlog item not found');
        if (item.archived_at) throw conflict('That backlog item is archived.');
        const exception = !scope.rows.some((s) => s.item_id === itemId);
        if (exception) {
          requireAction(
            req,
            'out_of_scope.approve',
            'That item is outside the Workboard scope. Create the task in Breakdown and ask a Game Director to place it.',
          );
        }
        const created = await tx.query<{ id: string }>(
          'INSERT INTO tasks (project_id, item_id, category, title, description) VALUES ($1, $2, $3, $4, $5) RETURNING id',
          [projectId, itemId, input.category, input.title, input.description],
        );
        const taskId = created.rows[0]!.id;
        await recordActivity(tx, {
          projectId,
          actorId,
          action: 'task.created',
          entityType: 'task',
          entityId: taskId,
          next: { itemId, category: input.category, title: input.title, onBoard: boardId },
        });
        await placeTask(tx, boardId, { id: taskId, category: input.category }, actorId, exception);
        await recalculateItemState(tx, itemId, actorId, 'task created on board');
      });
      return reply.status(201).send(await view(req, boardId));
    },
  );

  app.post(
    `${base}/:boardId/placements/:taskId/move`,
    projectRoute('task.work', {
      id: 'moveCard',
      summary: 'Move a card to a column, or within one',
      description:
        'Between afterId and beforeId in the column; with neither, to the end. Moving into or out of Done completes or reopens the task, and needs the task.complete permission.',
      body: moveSchema,
      response: schema.BoardView,
    }),
    async (req) => {
      const parsed = moveSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid move', z.flattenError(parsed.error));
      const { boardId, taskId } = req.params as { boardId: string; taskId: string };
      const { columnId, afterId, beforeId } = parsed.data;
      const projectId = req.access!.project.id;
      const actorId = req.user!.id;
      await withTransaction(db, async (tx) => {
        await tx.query('SELECT 1 FROM projects WHERE id=$1 FOR SHARE', [projectId]);
        // Serialize moves per board so concurrent drops never share a rank.
        await activeBoardFor(tx, projectId, boardId);
        await tx.query('SELECT 1 FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
        const task = await fetchTask(tx, projectId, taskId);
        if (!task?.placement || task.placement.boardId !== boardId)
          throw notFound('The task is not on this Workboard.');
        const target = (
          await tx.query<{ id: string; kind: ColumnKind }>(
            'SELECT id, kind FROM board_columns WHERE board_id = $1 AND id = $2 AND deleted_at IS NULL',
            [boardId, columnId],
          )
        ).rows[0];
        if (!target) throw notFound('Column not found');
        // Section 8: the three To Do columns are category-specific.
        if (target.kind.startsWith('todo_') && target.kind !== todoKindFor(task.category)) {
          throw conflict(`A ${task.category} task can only wait in its own To Do column.`);
        }
        const enteringDone = target.kind === 'done' && !task.placement.inDone;
        const leavingDone = task.placement.inDone && target.kind !== 'done';
        if (enteringDone || leavingDone) {
          // Invariant 4 and R2: both directions need the completion permission under the restriction.
          requireAction(
            req,
            'task.complete',
            'Only members with the completion permission can move tasks into or out of Done.',
          );
        }

        const lane = await tx.query<{ id: string; rank: string }>(
          'SELECT task_id AS id, rank FROM task_placements WHERE column_id=$1 AND is_current ORDER BY rank, task_id',
          [columnId],
        );
        const rank = await rankForMove(lane.rows, taskId, afterId, beforeId, (id, key) =>
          tx.query('UPDATE task_placements SET rank=$2 WHERE task_id=$1 AND is_current', [id, key]),
        );
        await tx.query(
          'UPDATE task_placements SET column_id = $2, rank = $3 WHERE task_id = $1 AND is_current',
          [taskId, columnId, rank],
        );
        await recordActivity(tx, {
          projectId,
          actorId,
          action: 'task.moved',
          entityType: 'task',
          entityId: taskId,
          previous: { columnId: task.placement.columnId },
          next: { boardId, columnId },
        });
        if (enteringDone) await setTaskCompleted(tx, task, true, actorId, 'moved into Done', false);
        if (leavingDone)
          await setTaskCompleted(tx, task, false, actorId, 'moved out of Done', false);
      });
      return view(req, boardId);
    },
  );
};

/** Rank for an intermediate column between two others (or at the end, just before Done). */
async function intermediateRank(
  tx: Queryable,
  boardId: string,
  afterId: string | null,
  beforeId: string | null | undefined,
  selfId: string | null,
): Promise<string> {
  const cols = (
    await tx.query<{ id: string; rank: string }>(
      `SELECT id, rank FROM board_columns WHERE board_id = $1 AND kind = 'intermediate' AND deleted_at IS NULL ORDER BY rank,id`,
      [boardId],
    )
  ).rows;
  // A creation preview also pins the outer edges. rankForMove normally allows an
  // unspecified neighbour to shift when another user inserts at the start or end.
  if (selfId === null && beforeId !== undefined) {
    const index = afterId ? cols.findIndex((column) => column.id === afterId) + 1 : 0;
    if ((cols[index]?.id ?? null) !== beforeId)
      throw conflict('The column order changed. Reload and try again.');
  }
  return rankForMove(cols, selfId, afterId, beforeId, (id, key) =>
    tx.query('UPDATE board_columns SET rank=$2 WHERE id=$1', [id, key]),
  );
}
