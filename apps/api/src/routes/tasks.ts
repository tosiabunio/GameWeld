import {
  can,
  isObserver,
  TASK_CATEGORIES,
  type ChecklistItem,
  type Label,
  type ProjectRole,
  type Task,
  type TaskCategory,
  type TaskDetail,
} from '@gameweld/domain';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { generateKeyBetween } from 'fractional-indexing';
import { z } from 'zod';
import { recordActivity } from '../activity.ts';
import { projectRoute } from '../authz.ts';
import { withTransaction, type Queryable } from '../db.ts';
import { badRequest, conflict, notFound, HttpError } from '../errors.ts';
import { calendarDate } from '../input.ts';
import { recalculateItemState } from '../services/readiness.ts';
import { notifyOfMentions } from '../services/notifications.ts';
import { placeIfInScope, placeTask, returnTask, settleRequests } from '../services/placement.ts';
import { avatarUrl } from '../avatars.ts';
import { PREVIEW_IMAGE_TYPES } from '../storage.ts';
import * as schema from '../schemas.ts';
import { fetchAttachments, fetchComments, fetchLinks } from './collab.ts';

const uuid = z.uuid();

const createSchema = z.object({
  category: z.enum(TASK_CATEGORIES),
  title: z.string().trim().min(1).max(500),
  description: z.string().max(50_000).default(''),
  assigneeId: uuid.nullish(),
});

const updateSchema = z.object({
  version: z.number().int(),
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().max(50_000).optional(),
  category: z.enum(TASK_CATEGORIES).optional(),
  assigneeId: uuid.nullable().optional(),
  itemId: uuid.optional(),
  archived: z.boolean().optional(),
  coverAttachmentId: uuid.nullable().optional(),
  labelIds: z.array(uuid).max(50).optional(),
  dueDate: calendarDate.nullable().optional(),
  blocked: z.boolean().optional(),
  blockedReason: z.string().trim().max(500).optional(),
});

export interface TaskRow extends TaskExtrasRow {
  id: string;
  project_id: string;
  item_id: string;
  category: TaskCategory;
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
  board_id: string | null;
  board_name: string | null;
  column_id: string | null;
  column_name: string | null;
  column_kind: string | null;
  entered_as_exception: boolean | null;
  request_id: string | null;
  request_board_id: string | null;
  request_board_name: string | null;
  request_requester_id: string | null;
}

/**
 * What a card shows beyond the task's own row, for every query that lists tasks (the alias `t`
 * is the task): checklist progress, labels, the optional date as plain text so that no time
 * zone shifts it, and the blocked flag.
 */
export const CHECKLIST_COUNTS = `
         (SELECT count(*) FROM task_checklist_items k WHERE k.task_id = t.id) AS checklist_total,
         (SELECT count(*) FROM task_checklist_items k WHERE k.task_id = t.id AND k.done) AS checklist_done,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color)
                                    ORDER BY lower(l.name), l.id), '[]')
            FROM task_labels tl JOIN project_labels l ON l.id = tl.label_id
           WHERE tl.task_id = t.id) AS labels,
         to_char(t.due_date, 'YYYY-MM-DD') AS due_date, t.blocked, t.blocked_reason`;

/** The columns CHECKLIST_COUNTS adds to a row. */
export interface TaskExtrasRow {
  checklist_total: string;
  checklist_done: string;
  labels: Label[];
  due_date: string | null;
  blocked: boolean;
  blocked_reason: string;
}

export const taskExtras = (r: TaskExtrasRow) => ({
  checklist: { total: Number(r.checklist_total), done: Number(r.checklist_done) },
  labels: r.labels,
  dueDate: r.due_date,
  blocked: r.blocked,
  blockedReason: r.blocked_reason,
});

export const taskSelect = `
  SELECT t.id, t.project_id, t.item_id, t.category, t.title, t.description, t.assignee_id,
         u.display_name AS assignee_name, u.avatar_id AS assignee_avatar_id, t.completed, t.completed_at, t.archived_at, t.version,
         t.created_at, t.updated_at, t.cover_attachment_id,
         ${CHECKLIST_COUNTS},
         w.id AS board_id, w.name AS board_name, c.id AS column_id, c.name AS column_name, c.kind AS column_kind,
         p.entered_as_exception,
         r.id AS request_id, r.board_id AS request_board_id, rw.name AS request_board_name, r.requester_id AS request_requester_id
    FROM tasks t
    LEFT JOIN users u ON u.id = t.assignee_id
    LEFT JOIN task_placements p ON p.task_id = t.id AND p.is_current
    LEFT JOIN workboards w ON w.id = p.board_id
    LEFT JOIN board_columns c ON c.id = p.column_id
    LEFT JOIN work_requests r ON r.task_id = t.id AND r.status = 'pending'
    LEFT JOIN workboards rw ON rw.id = r.board_id`;

export function toTask(r: TaskRow): Task {
  return {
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
    completed: r.completed,
    completedAt: r.completed_at?.toISOString() ?? null,
    archived: r.archived_at !== null,
    coverAttachmentId: r.cover_attachment_id,
    ...taskExtras(r),
    placement:
      r.board_id && r.board_name && r.column_id && r.column_name
        ? {
            boardId: r.board_id,
            boardName: r.board_name,
            columnId: r.column_id,
            columnName: r.column_name,
            inDone: r.column_kind === 'done',
            enteredAsException: r.entered_as_exception ?? false,
          }
        : null,
    pendingRequest:
      r.request_id && r.request_board_id && r.request_board_name && r.request_requester_id
        ? {
            id: r.request_id,
            boardId: r.request_board_id,
            boardName: r.request_board_name,
            requesterId: r.request_requester_id,
          }
        : null,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function fetchChecklist(db: Queryable, taskId: string): Promise<ChecklistItem[]> {
  const res = await db.query<ChecklistItem>(
    'SELECT id, title, done FROM task_checklist_items WHERE task_id = $1 ORDER BY rank, id',
    [taskId],
  );
  return res.rows;
}

export async function fetchTask(
  db: Queryable,
  projectId: string,
  taskId: string,
): Promise<Task | null> {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return null;
  const res = await db.query<TaskRow>(`${taskSelect} WHERE t.project_id = $1 AND t.id = $2`, [
    projectId,
    taskId,
  ]);
  return res.rows[0] ? toTask(res.rows[0]) : null;
}

async function fetchDetail(
  db: Queryable,
  projectId: string,
  taskId: string,
): Promise<TaskDetail | null> {
  const task = await fetchTask(db, projectId, taskId);
  if (!task) return null;
  const item = (
    await db.query<{
      id: string;
      title: string;
      category: TaskDetail['item']['category'];
      state: TaskDetail['item']['state'];
    }>('SELECT id, title, category, state FROM backlog_items WHERE id = $1', [task.itemId])
  ).rows[0]!;
  const [comments, attachments, links, checklistItems] = await Promise.all([
    fetchComments(db, { taskId: task.id }),
    fetchAttachments(db, { taskId: task.id }),
    fetchLinks(db, { taskId: task.id }),
    fetchChecklist(db, task.id),
  ]);
  return { ...task, item, comments, attachments, links, checklistItems };
}

/**
 * A task is given to a member who can work on it: an Observer only reads. The membership is held
 * until the task is saved, so that a member being removed at the same moment is either gone
 * before the task is theirs, or loses it with their other unfinished tasks.
 */
async function assignableMember(tx: Queryable, projectId: string, userId: string) {
  const res = await tx.query<{ roles: ProjectRole[] }>(
    `SELECT roles::text[] AS roles FROM project_memberships
      WHERE project_id = $1 AND user_id = $2 FOR SHARE`,
    [projectId, userId],
  );
  return res.rows[0];
}

async function assertAssignable(tx: Queryable, projectId: string, userId: string) {
  const member = await assignableMember(tx, projectId, userId);
  if (!member) throw badRequest('The assignee must be a member of the project.');
  if (isObserver(member.roles))
    throw badRequest('An Observer reads the project and cannot be given tasks.');
}

function requireDirector(req: FastifyRequest, what: string): void {
  const { membership, project } = req.access!;
  if (!can(membership, 'backlog.manage', { doneRestricted: project.done_restricted })) {
    throw new HttpError(403, `Only a Game Director can ${what}.`);
  }
}

/**
 * Sets the completion flag (R1) and keeps any current board placement consistent: completing
 * moves the card to the board's Done column, reopening returns it to its category's To Do column.
 * Then recalculates the parent item's state. Shared with the Workboard column moves in Phase 4.
 */
export async function setTaskCompleted(
  tx: Queryable,
  task: Task,
  completed: boolean,
  actorId: string,
  reason: string,
  syncPlacement = true,
): Promise<void> {
  if (task.completed === completed) return;
  if (!completed && task.assignee) {
    const member = await assignableMember(tx, task.projectId, task.assignee.id);
    if (!member || isObserver(member.roles)) {
      await tx.query('UPDATE tasks SET assignee_id=NULL WHERE id=$1', [task.id]);
      await tx.query('DELETE FROM my_task_ranks WHERE task_id=$1', [task.id]);
      await recordActivity(tx, {
        projectId: task.projectId,
        actorId,
        action: 'task.updated',
        entityType: 'task',
        entityId: task.id,
        previous: { assigneeId: task.assignee.id },
        next: { assigneeId: null, reason: 'Assignee no longer eligible on reopening' },
      });
    }
  }
  await tx.query(
    // Finished work is not blocked: completing a task lifts its block with its reason.
    `UPDATE tasks SET completed = $2, completed_at = $3, completed_by = $4,
            blocked = blocked AND NOT $2, blocked_reason = CASE WHEN $2 THEN '' ELSE blocked_reason END,
            version = version + 1, updated_at = now() WHERE id = $1`,
    [task.id, completed, completed ? new Date() : null, completed ? actorId : null],
  );
  if (syncPlacement && task.placement) {
    const board = (
      await tx.query<{ state: string }>('SELECT state FROM workboards WHERE id = $1', [
        task.placement.boardId,
      ])
    ).rows[0]!;
    if (!completed && board.state === 'archived') {
      await returnTask(tx, task.id, 'reopened after board archival');
      await recordActivity(tx, {
        projectId: task.projectId,
        actorId,
        action: 'task.returned',
        entityType: 'task',
        entityId: task.id,
        previous: { columnId: task.placement.columnId },
        next: { boardId: task.placement.boardId, reason: 'reopened after board archival' },
      });
    } else {
      const targetKind = completed ? 'done' : `todo_${task.category}`;
      const column = (
        await tx.query<{ id: string }>(
          'SELECT id FROM board_columns WHERE board_id = $1 AND kind = $2',
          [task.placement.boardId, targetKind],
        )
      ).rows[0];
      if (column && column.id !== task.placement.columnId) {
        const last = await tx.query<{ rank: string }>(
          'SELECT rank FROM task_placements WHERE column_id = $1 AND is_current ORDER BY rank DESC LIMIT 1',
          [column.id],
        );
        await tx.query(
          'UPDATE task_placements SET column_id = $2, rank = $3 WHERE task_id = $1 AND is_current',
          [task.id, column.id, generateKeyBetween(last.rows[0]?.rank ?? null, null)],
        );
        // Every change of column is in the history, which is where column stays are read from.
        await recordActivity(tx, {
          projectId: task.projectId,
          actorId,
          action: 'task.moved',
          entityType: 'task',
          entityId: task.id,
          previous: { columnId: task.placement.columnId },
          next: { boardId: task.placement.boardId, columnId: column.id, reason },
        });
      }
    }
  }
  // Finished work is not waiting to be let onto a board; reopened work whose item is in the
  // active board's scope belongs on it, whether it never was there or was on a board since archived.
  if (completed) await settleRequests(tx, task.id, actorId, 'rejected', 'Task completed');
  else await placeIfInScope(tx, task.id, actorId, reason);
  // Capture the parent's scope at completion, before acceptance can remove the cards.
  // How the task originally entered a board is independent of its scope today.
  const board =
    completed && task.placement
      ? (
          await tx.query<{ id: string; included: boolean }>(
            `SELECT w.id, EXISTS (SELECT 1 FROM workboard_scope s WHERE s.board_id=w.id AND s.item_id=$3) AS included
       FROM workboards w WHERE w.project_id=$1 AND w.id=$2 AND w.state='active'`,
            [task.projectId, task.placement.boardId, task.itemId],
          )
        ).rows[0]
      : undefined;
  await recordActivity(tx, {
    projectId: task.projectId,
    actorId,
    action: completed ? 'task.completed' : 'task.reopened',
    entityType: 'task',
    entityId: task.id,
    previous: { completed: task.completed },
    next: completed
      ? {
          completed,
          reason,
          itemId: task.itemId,
          boardId: board?.id ?? null,
          scopeAtCompletion: board ? (board.included ? 'in' : 'out') : 'off_board',
        }
      : { completed, reason },
  });
  await recalculateItemState(tx, task.itemId, actorId, reason);
}

export const taskRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.ctx;

  app.get(
    '/projects/:projectId/backlog/:itemId/tasks',
    projectRoute('project.view', {
      id: 'listItemTasks',
      summary: 'The tasks of a Backlog item',
      description: 'Archived tasks are included, last.',
      response: z.array(schema.Task),
    }),
    async (req): Promise<Task[]> => {
      const { itemId } = req.params as { itemId: string };
      const projectId = req.access!.project.id;
      if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw notFound('Backlog item not found');
      const item = await db.query('SELECT 1 FROM backlog_items WHERE project_id = $1 AND id = $2', [
        projectId,
        itemId,
      ]);
      if (!item.rowCount) throw notFound('Backlog item not found');
      const res = await db.query<TaskRow>(
        `${taskSelect} WHERE t.project_id = $1 AND t.item_id = $2 ORDER BY t.archived_at NULLS FIRST, t.created_at`,
        [projectId, itemId],
      );
      return res.rows.map(toTask);
    },
  );

  // D3: any member may create tasks under an existing item. D8 (revised): when the parent item is
  // in the active Workboard's scope, the new task is placed in its To Do column right away.
  app.post(
    '/projects/:projectId/backlog/:itemId/tasks',
    projectRoute('task.work', {
      id: 'createTask',
      summary: 'Add a task to a Backlog item',
      description:
        'When the item is in the active Workboard’s scope, the task is placed in its category’s To Do column at once. A Done item returns to Open.',
      body: createSchema,
      response: { status: 201, schema: schema.Task },
    }),
    async (req, reply) => {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid task', z.flattenError(parsed.error));
      const input = parsed.data;
      const { itemId } = req.params as { itemId: string };
      const projectId = req.access!.project.id;
      const actorId = req.user!.id;

      const taskId = await withTransaction(db, async (tx) => {
        // Membership changes lock the project first, then the membership and affected tasks.
        if (input.assigneeId)
          await tx.query('SELECT 1 FROM projects WHERE id=$1 FOR SHARE', [projectId]);
        // Lock the board before the parent so archival/scope removal cannot pass
        // the auto-placement check.
        const lockedBoard = await tx.query<{ id: string }>(
          "SELECT id FROM workboards WHERE project_id = $1 AND state = 'active' FOR UPDATE",
          [projectId],
        );
        const item = await tx.query<{ archived_at: Date | null }>(
          'SELECT archived_at FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE',
          [projectId, itemId],
        );
        if (!item.rows[0]) throw notFound('Backlog item not found');
        if (item.rows[0].archived_at)
          throw conflict('Restore the backlog item before adding tasks to it.');
        if (input.assigneeId) await assertAssignable(tx, projectId, input.assigneeId);
        const created = await tx.query<{ id: string }>(
          `INSERT INTO tasks (project_id, item_id, category, title, description, assignee_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            projectId,
            itemId,
            input.category,
            input.title,
            input.description,
            input.assigneeId ?? null,
          ],
        );
        const id = created.rows[0]!.id;
        await recordActivity(tx, {
          projectId,
          actorId,
          action: 'task.created',
          entityType: 'task',
          entityId: id,
          next: {
            itemId,
            category: input.category,
            title: input.title,
            assigneeId: input.assigneeId ?? null,
          },
        });
        const scoped = await tx.query<{ board_id: string }>(
          `SELECT s.board_id FROM workboard_scope s JOIN workboards w ON w.id = s.board_id
            WHERE s.item_id = $1 AND w.state = 'active'`,
          [itemId],
        );
        if (scoped.rows[0]) {
          if (scoped.rows[0].board_id !== lockedBoard.rows[0]?.id) {
            throw conflict('The active Workboard changed. Try creating the task again.');
          }
          await placeTask(
            tx,
            scoped.rows[0].board_id,
            { id, category: input.category },
            actorId,
            false,
          );
          await recordActivity(tx, {
            projectId,
            actorId,
            action: 'task.placed',
            entityType: 'task',
            entityId: id,
            next: { boardId: scoped.rows[0].board_id, reason: 'created under an item in scope' },
          });
        }
        await recalculateItemState(tx, itemId, actorId, 'task created');
        return id;
      });
      return reply.status(201).send(await fetchTask(db, projectId, taskId));
    },
  );

  app.get(
    '/projects/:projectId/tasks/:taskId',
    projectRoute('project.view', {
      id: 'getTask',
      summary: 'A task with its item, checklist, comments, attachments, and links',
      response: schema.TaskDetail,
    }),
    async (req): Promise<TaskDetail> => {
      const { taskId } = req.params as { taskId: string };
      const task = await fetchDetail(db, req.access!.project.id, taskId);
      if (!task) throw notFound('Task not found');
      return task;
    },
  );

  app.patch(
    '/projects/:projectId/tasks/:taskId',
    projectRoute('task.work', {
      id: 'updateTask',
      summary: 'Edit a task',
      description:
        'Send only what changes, with the version it was read at. labelIds replaces all of its labels. Moving it to another item (itemId) or archiving it needs the backlog.manage permission; its category can change only while it is not on a Workboard.',
      body: updateSchema,
      response: schema.TaskDetail,
    }),
    async (req) => {
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid task update', z.flattenError(parsed.error));
      const {
        version,
        itemId: newItemId,
        archived,
        assigneeId,
        coverAttachmentId,
        labelIds,
        dueDate,
        blocked,
        blockedReason,
        ...fields
      } = parsed.data;
      const { taskId } = req.params as { taskId: string };
      const projectId = req.access!.project.id;
      const actorId = req.user!.id;
      if (newItemId !== undefined) requireDirector(req, 'move a task to another backlog item');
      if (archived !== undefined) requireDirector(req, 'archive or restore a task');

      await withTransaction(db, async (tx) => {
        if (assigneeId) await tx.query('SELECT 1 FROM projects WHERE id=$1 FOR SHARE', [projectId]);
        // Serialize deletion/restoration with placement, moves, scope changes and archival.
        const boards = await tx.query<{ id: string; state: string }>(
          `SELECT w.id, w.state FROM workboards w WHERE w.project_id = $1
             AND (w.state = 'active' OR EXISTS (
               SELECT 1 FROM task_placements p WHERE p.board_id = w.id AND p.task_id = $2 AND p.is_current
             )) ORDER BY w.id FOR UPDATE OF w`,
          [projectId, taskId],
        );
        await tx.query('SELECT 1 FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
        const current = await fetchTask(tx, projectId, taskId);
        if (!current) throw notFound('Task not found');
        if (current.placement && !boards.rows.some((b) => b.id === current.placement!.boardId)) {
          throw conflict('The task’s Workboard changed. Reload and try again.');
        }
        if (current.version !== version) {
          throw conflict('The task was changed by someone else. Reload and try again.', {
            currentVersion: current.version,
          });
        }
        if (
          fields.category !== undefined &&
          fields.category !== current.category &&
          current.placement
        ) {
          throw conflict('Category cannot be changed while the task is on a Workboard.');
        }
        // Only a new assignee is checked: an edit that leaves the task with whoever has it goes
        // through whatever became of them since.
        if (assigneeId && assigneeId !== current.assignee?.id)
          await assertAssignable(tx, projectId, assigneeId);
        if (coverAttachmentId) {
          const cover = await tx.query<{ content_type: string }>(
            'SELECT content_type FROM attachments WHERE task_id = $1 AND id = $2',
            [taskId, coverAttachmentId],
          );
          if (!cover.rows[0]) throw badRequest('The cover must be an attachment of this task.');
          if (!PREVIEW_IMAGE_TYPES.has(cover.rows[0].content_type))
            throw badRequest('The cover must be a PNG, JPEG, GIF, or WebP image.');
        }
        if (newItemId !== undefined && newItemId !== current.itemId) {
          const target = await tx.query<{ archived_at: Date | null; state: string }>(
            'SELECT archived_at,state FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE',
            [projectId, newItemId],
          );
          if (!target.rows[0]) throw notFound('Target backlog item not found');
          if (target.rows[0].archived_at) throw conflict('The target backlog item is archived.');
          if (
            current.completed &&
            !archived &&
            target.rows[0].state === 'done' &&
            current.placement &&
            boards.rows.some((b) => b.id === current.placement!.boardId && b.state === 'active')
          ) {
            const reason = 'moved to accepted item';
            await returnTask(tx, taskId, reason);
            await recordActivity(tx, {
              projectId,
              actorId,
              action: 'task.returned',
              entityType: 'task',
              entityId: taskId,
              previous: { columnId: current.placement.columnId },
              next: { boardId: current.placement.boardId, reason },
            });
          }
        }

        const next = {
          title: fields.title ?? current.title,
          description: fields.description ?? current.description,
          category: fields.category ?? current.category,
          assignee_id: assigneeId === undefined ? (current.assignee?.id ?? null) : assigneeId,
          item_id: newItemId ?? current.itemId,
          archived_at: archived === undefined ? current.archived : archived,
          cover_attachment_id:
            coverAttachmentId === undefined ? current.coverAttachmentId : coverAttachmentId,
          due_date: dueDate === undefined ? current.dueDate : dueDate,
          blocked: blocked ?? current.blocked,
          blocked_reason: '',
        };
        // A reason belongs to a block: it is kept while the task is blocked and goes with it.
        if (next.blocked) next.blocked_reason = blockedReason ?? current.blockedReason;
        if (next.blocked && current.completed)
          throw conflict('A completed task cannot be blocked. Reopen it first.');
        let labelsAfter = current.labels.map((l) => l.id);
        if (labelIds !== undefined) {
          const known = await tx.query<{ id: string }>(
            'SELECT id FROM project_labels WHERE project_id = $1 AND id = ANY($2::uuid[])',
            [projectId, labelIds],
          );
          if (known.rowCount !== new Set(labelIds).size)
            throw badRequest('A label does not belong to this project.');
          labelsAfter = known.rows.map((l) => l.id);
          await tx.query(
            'DELETE FROM task_labels WHERE task_id = $1 AND NOT (label_id = ANY($2::uuid[]))',
            [taskId, labelsAfter],
          );
          await tx.query(
            `INSERT INTO task_labels (task_id, label_id) SELECT $1, unnest($2::uuid[])
             ON CONFLICT DO NOTHING`,
            [taskId, labelsAfter],
          );
        }
        if (archived === true && !current.archived) {
          await returnTask(tx, taskId, 'task deleted');
          const rejected = await tx.query<{ id: string; board_id: string }>(
            `UPDATE work_requests SET status = 'rejected', decided_by = $2, decided_at = now(),
               decision_note = 'Task deleted', version = version + 1
             WHERE task_id = $1 AND status = 'pending' RETURNING id, board_id`,
            [taskId, actorId],
          );
          for (const request of rejected.rows) {
            await recordActivity(tx, {
              projectId,
              actorId,
              action: 'request.rejected',
              entityType: 'work_request',
              entityId: request.id,
              next: { boardId: request.board_id, taskId, note: 'Task deleted' },
            });
          }
        }
        if (archived === false && current.archived) {
          const parent = await tx.query<{ archived_at: Date | null }>(
            'SELECT archived_at FROM backlog_items WHERE id = $1 FOR UPDATE',
            [next.item_id],
          );
          if (parent.rows[0]?.archived_at) throw conflict('Restore the backlog item first.');
        }
        await tx.query(
          `UPDATE tasks SET title = $2, description = $3, category = $4, assignee_id = $5, item_id = $6,
                            archived_at = CASE WHEN $7::boolean THEN coalesce(archived_at, now()) ELSE NULL END,
                            cover_attachment_id = $8, due_date = $9::date, blocked = $10,
                            blocked_reason = $11, version = version + 1, updated_at = now()
            WHERE id = $1`,
          [
            taskId,
            next.title,
            next.description,
            next.category,
            next.assignee_id,
            next.item_id,
            next.archived_at,
            next.cover_attachment_id,
            next.due_date,
            next.blocked,
            next.blocked_reason,
          ],
        );
        // A task that changes hands starts unordered on its new assignee's "My tasks".
        if (next.assignee_id !== (current.assignee?.id ?? null))
          await tx.query('DELETE FROM my_task_ranks WHERE task_id = $1', [taskId]);
        const action =
          newItemId !== undefined && newItemId !== current.itemId
            ? 'task.reparented'
            : archived !== undefined && archived !== current.archived
              ? archived
                ? 'task.archived'
                : 'task.restored'
              : 'task.updated';
        await recordActivity(tx, {
          projectId,
          actorId,
          action,
          entityType: 'task',
          entityId: taskId,
          previous: {
            title: current.title,
            category: current.category,
            assigneeId: current.assignee?.id ?? null,
            itemId: current.itemId,
            archived: current.archived,
            placement: current.placement,
            coverAttachmentId: current.coverAttachmentId,
            labelIds: current.labels.map((l) => l.id),
            dueDate: current.dueDate,
            blocked: current.blocked,
          },
          next: {
            title: next.title,
            category: next.category,
            assigneeId: next.assignee_id,
            itemId: next.item_id,
            archived: next.archived_at,
            coverAttachmentId: next.cover_attachment_id,
            labelIds: labelsAfter,
            dueDate: next.due_date,
            blocked: next.blocked,
            blockedReason: next.blocked_reason,
          },
        });
        if (next.description !== current.description)
          await notifyOfMentions(tx, {
            projectId,
            actorId,
            taskId,
            itemId: next.item_id,
            text: next.description,
            before: current.description,
          });
        // A task restored, or moved under another item, may now belong to an item in scope.
        if (!next.archived_at)
          await placeIfInScope(
            tx,
            taskId,
            actorId,
            action === 'task.restored'
              ? 'restored under an item in scope'
              : 'moved under an item in scope',
          );
        // Section 12: reparenting and archival recalculate readiness for every affected item.
        await recalculateItemState(tx, current.itemId, actorId, action);
        if (next.item_id !== current.itemId)
          await recalculateItemState(tx, next.item_id, actorId, action);
      });
      return fetchDetail(db, projectId, taskId);
    },
  );

  for (const [verb, completed] of [
    ['complete', true],
    ['reopen', false],
  ] as const) {
    // Both directions require the completion permission (R2: leaving Done needs the same right).
    app.post(
      `/projects/:projectId/tasks/:taskId/${verb}`,
      projectRoute('task.complete', {
        id: `${verb}Task`,
        summary: completed ? 'Complete a task' : 'Reopen a completed task',
        description: completed
          ? 'On a Workboard, the card moves to Done. When every task of its item is complete, the item becomes Ready for Review.'
          : 'On a Workboard, the card moves back out of Done. An item that was Ready for Review or Done returns to Open, and an acceptance no longer stands.',
        response: schema.TaskDetail,
      }),
      async (req) => {
        const { taskId } = req.params as { taskId: string };
        const projectId = req.access!.project.id;
        await withTransaction(db, async (tx) => {
          if (!completed)
            await tx.query('SELECT 1 FROM projects WHERE id=$1 FOR SHARE', [projectId]);
          // Serialize completion with board moves and archival, before locking the task.
          // Include its archived board so reopening can safely close that placement.
          const lockedBoards = await tx.query<{ id: string }>(
            `SELECT w.id FROM workboards w WHERE w.project_id = $1
               AND (w.state = 'active' OR EXISTS (
                 SELECT 1 FROM task_placements p WHERE p.board_id = w.id AND p.task_id = $2 AND p.is_current
               )) ORDER BY w.id FOR UPDATE OF w`,
            [projectId, taskId],
          );
          await tx.query('SELECT 1 FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
          const task = await fetchTask(tx, projectId, taskId);
          if (!task) throw notFound('Task not found');
          if (
            task.placement &&
            !lockedBoards.rows.some((board) => board.id === task.placement!.boardId)
          ) {
            throw conflict('The task’s Workboard changed. Reload and try again.');
          }
          if (task.archived) throw conflict('Restore the task before changing its completion.');
          await setTaskCompleted(tx, task, completed, req.user!.id, `task ${verb}`);
        });
        return fetchDetail(db, projectId, taskId);
      },
    );
  }
};
