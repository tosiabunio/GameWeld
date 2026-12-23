import { todoKindFor, type ColumnKind, type TaskCategory } from '@gameweld/domain';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { recordActivity } from '../activity.ts';
import type { Queryable } from '../db.ts';
import { conflict, notFound } from '../errors.ts';

/** Placement helpers shared by the board, request, and task routes. */

export async function rankAtEndOfColumn(tx: Queryable, columnId: string): Promise<string> {
  const last = await tx.query<{ rank: string }>(
    'SELECT rank FROM task_placements WHERE column_id = $1 AND is_current ORDER BY rank DESC LIMIT 1',
    [columnId],
  );
  return generateKeyBetween(last.rows[0]?.rank ?? null, null);
}

export async function columnOfKind(
  tx: Queryable,
  boardId: string,
  kind: ColumnKind,
): Promise<{ id: string }> {
  const res = await tx.query<{ id: string }>(
    'SELECT id FROM board_columns WHERE board_id = $1 AND kind = $2',
    [boardId, kind],
  );
  if (!res.rows[0]) throw new Error(`board ${boardId} has no ${kind} column`);
  return res.rows[0];
}

/**
 * A request is only ever waiting for a task that still needs it. When the task gets onto the
 * board another way, or stops being work to place (finished, or its item archived), its pending
 * requests are decided here, with a note saying why, rather than left for a Director to find.
 */
export async function settleRequests(
  tx: Queryable,
  taskId: string | string[],
  actorId: string | null,
  status: 'approved' | 'rejected',
  note: string,
): Promise<void> {
  const settled = await tx.query<{
    task_id: string;
    id: string;
    board_id: string;
    project_id: string;
  }>(
    `UPDATE work_requests r SET status = $3, decided_by = $2, decided_at = now(),
            decision_note = $4, version = r.version + 1
       FROM tasks t
      WHERE r.task_id = ANY($1::uuid[]) AND t.id = r.task_id AND r.status = 'pending'
  RETURNING r.id, r.task_id, r.board_id, t.project_id`,
    [Array.isArray(taskId) ? taskId : [taskId], actorId, status, note],
  );
  for (const request of settled.rows) {
    await recordActivity(tx, {
      projectId: request.project_id,
      actorId,
      action: status === 'approved' ? 'request.approved' : 'request.rejected',
      entityType: 'work_request',
      entityId: request.id,
      next: { taskId: request.task_id, boardId: request.board_id, note },
    });
  }
}

/** Place a newly scoped item's unplaced tasks in creation order under the board lock. */
export async function placeScopeTasks(
  tx: Queryable,
  boardId: string,
  tasks: { id: string; category: TaskCategory }[],
  actorId: string,
) {
  if (!tasks.length) return;
  const columns = await tx.query<{ id: string; kind: ColumnKind; last: string | null }>(
    `SELECT c.id,c.kind,(SELECT max(rank) FROM task_placements p WHERE p.column_id=c.id AND p.is_current) AS last
     FROM board_columns c WHERE c.board_id=$1 AND c.deleted_at IS NULL AND c.kind IN ('todo_code','todo_assets','todo_content')`,
    [boardId],
  );
  const ids: string[] = [],
    columnIds: string[] = [],
    ranks: string[] = [];
  for (const column of columns.rows) {
    const group = tasks.filter((task) => todoKindFor(task.category) === column.kind);
    const keys = generateNKeysBetween(column.last, null, group.length);
    for (const [i, task] of group.entries()) {
      ids.push(task.id);
      columnIds.push(column.id);
      ranks.push(keys[i]!);
    }
  }
  if (ids.length !== tasks.length) throw new Error('Missing To Do column');
  await tx.query(
    `INSERT INTO task_placements (task_id,board_id,column_id,rank,placed_by,entered_as_exception)
    SELECT task_id,$1,column_id,rank,$2,false FROM unnest($3::uuid[],$4::uuid[],$5::text[]) AS cards(task_id,column_id,rank)`,
    [boardId, actorId, ids, columnIds, ranks],
  );
  await settleRequests(tx, ids, actorId, 'approved', 'Its item is in scope');
}

/**
 * The rule that keeps tasks from being stranded: an unfinished task of an item in the active
 * Workboard's scope is on that board. Creating the task there is one way to get into that
 * state; reopening it, moving it under the item, and restoring it are others, and each calls
 * this after its change. Returns the board the task was placed on, if it was.
 */
export async function placeIfInScope(
  tx: Queryable,
  taskId: string,
  actorId: string,
  reason: string,
): Promise<string | null> {
  const found = (
    await tx.query<{ board_id: string; project_id: string; category: TaskCategory }>(
      `SELECT w.id AS board_id, t.project_id, t.category
         FROM tasks t
         JOIN workboard_scope s ON s.item_id = t.item_id
         JOIN workboards w ON w.id = s.board_id AND w.state = 'active'
        WHERE t.id = $1 AND NOT t.completed AND t.archived_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM task_placements p WHERE p.task_id = t.id AND p.is_current)`,
      [taskId],
    )
  ).rows[0];
  if (!found) return null;
  await placeTask(tx, found.board_id, { id: taskId, category: found.category }, actorId, false);
  await recordActivity(tx, {
    projectId: found.project_id,
    actorId,
    action: 'task.placed',
    entityType: 'task',
    entityId: taskId,
    next: { boardId: found.board_id, reason },
  });
  return found.board_id;
}

/**
 * Places an unplaced task in its category's To Do column. A Director placing a task whose item is
 * outside scope is recorded as an approved exception (Section 9), so the Requests history shows it.
 */
export async function placeTask(
  tx: Queryable,
  boardId: string,
  task: { id: string; category: TaskCategory },
  actorId: string,
  exception: boolean,
  options: { recordApproval?: boolean } = { recordApproval: true },
) {
  const column = await columnOfKind(tx, boardId, todoKindFor(task.category));
  await tx.query(
    `INSERT INTO task_placements (task_id, board_id, column_id, rank, placed_by, entered_as_exception)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [task.id, boardId, column.id, await rankAtEndOfColumn(tx, column.id), actorId, exception],
  );
  // A task that is on the board because its item is in scope needs nobody's leave any more.
  // (A Director approving a request records that decision themselves.)
  if (!exception && options.recordApproval)
    await settleRequests(tx, task.id, actorId, 'approved', 'Its item is in scope');
  if (exception && options.recordApproval) {
    // Any pending request for this task is superseded by the direct placement.
    await tx.query(
      `UPDATE work_requests SET status = 'approved', decided_by = $3, decided_at = now(), decision_note = 'placed directly by a Game Director'
        WHERE task_id = $1 AND board_id = $2 AND status = 'pending'`,
      [task.id, boardId, actorId],
    );
    await tx.query(
      `INSERT INTO work_requests (task_id, board_id, requester_id, reason, status, decided_by, decided_at, decision_note)
       SELECT $1, $2, $3, 'placed directly', 'approved', $3, now(), 'placed directly by a Game Director'
        WHERE NOT EXISTS (SELECT 1 FROM work_requests WHERE task_id = $1 AND board_id = $2 AND status = 'approved' AND decided_at > now() - interval '1 second')`,
      [task.id, boardId, actorId],
    );
  }
}
/**
 * Accepted work is finished work, and an archived item is nobody's work: the item leaves the
 * scope of every active Workboard and all its tasks leave with it, including ones that entered
 * as out-of-scope exceptions. The tasks keep their completion flag (R1) and their placement
 * history (R5). Archived Workboards are history and stay as they were. Returns what left each
 * board, for the activity record.
 */
export async function clearItemFromBoards(
  tx: Queryable,
  projectId: string,
  itemId: string,
  reason: 'item accepted' | 'item archived',
): Promise<{ boardId: string; wasInScope: boolean; removedTasks: number }[]> {
  const boards = await tx.query<{ id: string }>(
    `SELECT id FROM workboards WHERE project_id = $1 AND state = 'active' ORDER BY id`,
    [projectId],
  );
  const left = [];
  for (const board of boards.rows) {
    const scope = await tx.query(
      'DELETE FROM workboard_scope WHERE board_id = $1 AND item_id = $2',
      [board.id, itemId],
    );
    const placements = await tx.query(
      `UPDATE task_placements p
          SET is_current = false, removed_at = now(), removed_reason = $3,
              last_column_id = p.column_id
         FROM tasks t
        WHERE p.task_id = t.id AND t.item_id = $2 AND p.board_id = $1 AND p.is_current`,
      [board.id, itemId, reason],
    );
    if (scope.rowCount || placements.rowCount)
      left.push({
        boardId: board.id,
        wasInScope: Boolean(scope.rowCount),
        removedTasks: placements.rowCount ?? 0,
      });
  }
  return left;
}

/** Closes the current placement (R5: the column is recorded, the position is discarded). */
export async function returnTask(tx: Queryable, taskId: string | string[], reason: string) {
  await tx.query(
    `UPDATE task_placements SET is_current = false, removed_at = now(), removed_reason = $2, last_column_id = column_id
      WHERE task_id = ANY($1::uuid[]) AND is_current`,
    [Array.isArray(taskId) ? taskId : [taskId], reason],
  );
}

/**
 * Section 12: an archived item keeps no cards on the board, so none of its tasks may enter one,
 * by placement or by an out-of-scope request. Call with the active board locked, as archiving an
 * item does, so the two cannot pass each other.
 */
export async function assertItemNotArchived(
  tx: Queryable,
  projectId: string,
  itemId: string,
): Promise<void> {
  const item = (
    await tx.query<{ archived_at: Date | null }>(
      'SELECT archived_at FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE',
      [projectId, itemId],
    )
  ).rows[0];
  if (!item) throw notFound('Backlog item not found');
  if (item.archived_at) throw conflict('The task’s backlog item is archived. Restore it first.');
}
