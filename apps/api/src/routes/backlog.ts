import {
  ITEM_STATES,
  MOSCOW_CATEGORIES,
  type BacklogItem,
  type BacklogItemDetail,
  type DonePage,
  type ItemLink,
  type ItemState,
  type MoscowCategory,
} from '@gameweld/domain';
import type { FastifyPluginAsync } from 'fastify';
import { generateKeyBetween } from 'fractional-indexing';
import { z } from 'zod';
import { recordActivity } from '../activity.ts';
import { rankForMove } from '../services/ranking.ts';
import { projectRoute } from '../authz.ts';
import { withTransaction, type Queryable } from '../db.ts';
import { badRequest, conflict, notFound } from '../errors.ts';
import { linkUrl } from '../input.ts';
import { notifyOfMentions } from '../services/notifications.ts';
import { clearItemFromBoards, settleRequests } from '../services/placement.ts';
import { PREVIEW_IMAGE_TYPES } from '../storage.ts';
import * as schema from '../schemas.ts';
import { fetchAcceptances, fetchItemComments } from './acceptance.ts';
import { fetchAttachments, fetchDependencies } from './collab.ts';

const createSchema = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(50_000).default(''),
  category: z.enum(MOSCOW_CATEGORIES),
});

const updateSchema = z.object({
  version: z.number().int(),
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().max(50_000).optional(),
  archived: z.boolean().optional(),
  coverAttachmentId: z.uuid().nullable().optional(),
});

const moveSchema = z.object({
  category: z.enum(MOSCOW_CATEGORIES),
  afterId: z.uuid().nullish(),
  beforeId: z.uuid().nullish(),
});

const linkSchema = z.object({
  url: linkUrl,
  label: z.string().trim().max(200).default(''),
});

interface ItemRow {
  id: string;
  project_id: string;
  title: string;
  description: string;
  category: MoscowCategory;
  rank: string;
  state: ItemState;
  archived_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  task_total: string;
  task_completed: string;
  task_facets: BacklogItem['taskFacets'];
  board_id: string | null;
  board_name: string | null;
  cover_attachment_id: string | null;
  accepted_at: Date | null;
}

/**
 * An item with its tasks counted in one pass over them, the active Workboard whose scope holds
 * it, and its current acceptance. Archived Workboards keep their scope, so an item can be in the
 * scope of several boards; only the active one counts, and the item stays one row.
 */
const itemSelect = `
  SELECT b.id, b.project_id, b.title, b.description, b.category, b.rank, b.state, b.archived_at,
         b.version, b.created_at, b.updated_at, b.cover_attachment_id,
         tc.total AS task_total, tc.completed AS task_completed,
         coalesce(tc.facets, '[]') AS task_facets,
         w.id AS board_id, w.name AS board_name, acc.accepted_at
    FROM backlog_items b
    CROSS JOIN LATERAL (
      SELECT count(*) AS total, count(*) FILTER (WHERE t.completed) AS completed,
             jsonb_agg(DISTINCT jsonb_build_object('assigneeId', t.assignee_id, 'category', t.category)) AS facets
        FROM tasks t WHERE t.item_id = b.id AND t.archived_at IS NULL) tc
    LEFT JOIN LATERAL (
      SELECT w.id, w.name FROM workboard_scope s JOIN workboards w ON w.id = s.board_id
       WHERE s.item_id = b.id AND w.state = 'active' LIMIT 1) w ON true
    LEFT JOIN acceptances acc
      ON acc.item_id = b.id AND acc.invalidated_at IS NULL AND b.state = 'done'`;

const ITEM_STATE_LIST = new RegExp(`^(${ITEM_STATES.join('|')})(,(${ITEM_STATES.join('|')}))*$`);

const listQuery = z.object({
  state: z
    .string()
    .regex(ITEM_STATE_LIST)
    .optional()
    .describe(
      'Only items in these states, comma-separated: open, ready_for_review, done. Every state unless given.',
    ),
  acceptedSince: schema
    .moment()
    .optional()
    .describe(
      'Only items accepted as Done at or after this time; items that are not Done are left out.',
    ),
  acceptedBefore: schema
    .moment()
    .optional()
    .describe(
      'Only items accepted as Done before this time; items that are not Done are left out.',
    ),
});

const doneQuery = z.object({
  beforeAt: z.iso.datetime({ offset: true }).optional(),
  beforeId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  acceptedSince: schema.moment().optional(),
  text: z.string().trim().max(500).optional(),
  assignee: z.union([z.uuid(), z.literal('none')]).optional(),
  type: schema.TaskCategory.optional(),
});

async function donePage(
  db: Queryable,
  projectId: string,
  q: z.output<typeof doneQuery>,
): Promise<DonePage> {
  const params: unknown[] = [projectId];
  const param = (v: unknown) => '$' + params.push(v);
  const filters = ['true'];
  if (q.text) filters.push(`strpos(lower(b.title), lower(${param(q.text)}))>0`);
  if (q.acceptedSince) filters.push(`acc.accepted_at>=${param(q.acceptedSince)}::timestamptz`);
  if (q.assignee || q.type) {
    const tasks = ['t.item_id=b.id', 't.archived_at IS NULL'];
    if (q.assignee)
      tasks.push(
        q.assignee === 'none' ? 't.assignee_id IS NULL' : `t.assignee_id=${param(q.assignee)}`,
      );
    if (q.type) tasks.push(`t.category=${param(q.type)}`);
    filters.push(`EXISTS (SELECT 1 FROM tasks t WHERE ${tasks.join(' AND ')})`);
  }
  // Keep the database's microseconds in the cursor. Only hydrate descriptions, counts
  // and task facets for the chosen page, even when searching the entire history.
  const cursor = q.beforeAt
    ? `AND (stamp,id)<(${param(q.beforeAt)}::timestamptz,${param(q.beforeId)}::uuid)`
    : '';
  const {
    rows: [counts],
  } = await db.query<{ total: number; matched: number; page: { id: string; stamp: string }[] }>(
    `WITH candidates AS MATERIALIZED (
       SELECT b.id,coalesce(acc.accepted_at,b.updated_at) AS stamp,(${filters.join(' AND ')}) AS matches
       FROM backlog_items b LEFT JOIN acceptances acc ON acc.item_id=b.id AND acc.invalidated_at IS NULL
       WHERE b.project_id=$1 AND b.archived_at IS NULL AND b.state='done'
     ), page AS (
       SELECT id,stamp FROM candidates WHERE matches ${cursor} ORDER BY stamp DESC,id DESC LIMIT ${param(q.limit + 1)}
     )
     SELECT count(*)::int AS total,(count(*) FILTER(WHERE matches))::int AS matched,
       (SELECT coalesce(json_agg(json_build_object('id',id,'stamp',to_char(stamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY stamp DESC,id DESC),'[]') FROM page) AS page
     FROM candidates`,
    params,
  );
  const { total, matched, page } = counts!;
  const ids = page.slice(0, q.limit).map((row) => row.id);
  const last = page[q.limit - 1];
  const next = last && page.length > q.limit ? { beforeAt: last.stamp, beforeId: last.id } : null;
  if (!ids.length) return { total, matched, items: [], next: null };
  const items = await db.query<ItemRow>(
    `${itemSelect} WHERE b.project_id=$1 AND b.id=ANY($2::uuid[]) ORDER BY array_position($2::uuid[],b.id)`,
    [projectId, ids],
  );
  return { total, matched, items: items.rows.map(toItem), next };
}

function toItem(r: ItemRow): BacklogItem {
  return {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    description: r.description,
    category: r.category,
    rank: r.rank,
    state: r.state,
    archived: r.archived_at !== null,
    version: r.version,
    taskCounts: { total: Number(r.task_total), completed: Number(r.task_completed) },
    taskFacets: r.task_facets,
    activeBoard: r.board_id && r.board_name ? { id: r.board_id, name: r.board_name } : null,
    coverAttachmentId: r.cover_attachment_id,
    acceptedAt: r.accepted_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

async function fetchItem(
  db: Queryable,
  projectId: string,
  itemId: string,
): Promise<BacklogItem | null> {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return null;
  const res = await db.query<ItemRow>(`${itemSelect} WHERE b.project_id = $1 AND b.id = $2`, [
    projectId,
    itemId,
  ]);
  return res.rows[0] ? toItem(res.rows[0]) : null;
}

async function fetchLinks(db: Queryable, itemId: string): Promise<ItemLink[]> {
  const res = await db.query<{ id: string; url: string; label: string }>(
    'SELECT id, url, label FROM links WHERE item_id = $1 ORDER BY created_at',
    [itemId],
  );
  return res.rows;
}

/** Rank after the last open item in a category, or the first rank when the category is empty. */
async function rankAtEnd(
  tx: Queryable,
  projectId: string,
  category: MoscowCategory,
): Promise<string> {
  const last = await tx.query<{ rank: string }>(
    `SELECT rank FROM backlog_items WHERE project_id = $1 AND category = $2 AND state = 'open' AND archived_at IS NULL
      ORDER BY rank DESC LIMIT 1`,
    [projectId, category],
  );
  return generateKeyBetween(last.rows[0]?.rank ?? null, null);
}

export const backlogRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.ctx;
  const base = '/projects/:projectId/backlog';

  app.get(
    base,
    projectRoute('project.view', {
      id: 'listBacklog',
      summary: 'The Backlog: every item that is not archived',
      description:
        'Ordered by category and rank. Open items sit in their MoSCoW category; items Ready for Review and Done have their own lanes in the app. Done only grows, so a script that needs part of it asks for the states it wants and, for Done, a time range of acceptance, such as state=done&acceptedSince=2026-09-01.',
      query: listQuery,
      response: z.array(schema.BacklogItem),
    }),
    async (req): Promise<BacklogItem[]> => {
      const parsed = listQuery.safeParse(req.query);
      if (!parsed.success) throw badRequest('Invalid backlog query', z.flattenError(parsed.error));
      const q = parsed.data;
      const params: unknown[] = [req.access!.project.id];
      const param = (value: unknown) => `$${params.push(value)}`;
      const where = ['b.project_id = $1', 'b.archived_at IS NULL'];
      if (q.state) where.push(`b.state = ANY(${param(q.state.split(','))}::item_state[])`);
      if (q.acceptedSince) where.push(`acc.accepted_at >= ${param(q.acceptedSince)}::timestamptz`);
      if (q.acceptedBefore) where.push(`acc.accepted_at < ${param(q.acceptedBefore)}::timestamptz`);
      const res = await db.query<ItemRow>(
        `${itemSelect} WHERE ${where.join(' AND ')} ORDER BY b.category, b.rank, b.id`,
        params,
      );
      return res.rows.map(toItem);
    },
  );

  app.get(
    `${base}/done`,
    projectRoute('project.view', {
      id: 'listDone',
      summary: 'One page of accepted items, newest first, with matching and overall counts',
      description:
        'Filters apply across the full Done history. Pass beforeAt and beforeId from next together to fetch the following page.',
      query: doneQuery,
      response: schema.DonePage,
    }),
    async (req) => {
      const parsed = doneQuery.safeParse(req.query);
      if (!parsed.success) throw badRequest('Invalid Done query', z.flattenError(parsed.error));
      const q = parsed.data;
      if (Boolean(q.beforeAt) !== Boolean(q.beforeId))
        throw badRequest('Pass both parts of the Done cursor.');
      return withTransaction(db, (tx) => donePage(tx, req.access!.project.id, q), 'snapshot');
    },
  );

  app.post(
    base,
    projectRoute('backlog.manage', {
      id: 'createItem',
      summary: 'Add an item to the Backlog',
      description: 'It goes to the end of its category.',
      body: createSchema,
      response: { status: 201, schema: schema.BacklogItem },
    }),
    async (req, reply) => {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid backlog item', z.flattenError(parsed.error));
      const input = parsed.data;
      const projectId = req.access!.project.id;

      const itemId = await withTransaction(db, async (tx) => {
        await tx.query('SELECT 1 FROM projects WHERE id = $1 FOR NO KEY UPDATE', [projectId]);
        const rank = await rankAtEnd(tx, projectId, input.category);
        const created = await tx.query<{ id: string }>(
          `INSERT INTO backlog_items (project_id, title, description, category, rank)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [projectId, input.title, input.description, input.category, rank],
        );
        const id = created.rows[0]!.id;
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'item.created',
          entityType: 'backlog_item',
          entityId: id,
          next: { title: input.title, category: input.category },
        });
        return id;
      });
      return reply.status(201).send(await fetchItem(db, projectId, itemId));
    },
  );

  app.get(
    `${base}/:itemId`,
    projectRoute('project.view', {
      id: 'getItem',
      summary: 'A Backlog item with its links, attachments, dependencies, acceptance, and comments',
      description: 'Its tasks are listed by listItemTasks.',
      response: schema.BacklogItemDetail,
    }),
    async (req): Promise<BacklogItemDetail> => {
      const { itemId } = req.params as { itemId: string };
      const item = await fetchItem(db, req.access!.project.id, itemId);
      if (!item) throw notFound('Backlog item not found');
      const [links, acceptanceHistory, comments, attachments, deps] = await Promise.all([
        fetchLinks(db, item.id),
        fetchAcceptances(db, item.id),
        fetchItemComments(db, item.id),
        fetchAttachments(db, { itemId: item.id }),
        fetchDependencies(db, item.id),
      ]);
      return {
        ...item,
        links,
        attachments,
        dependsOn: deps.dependsOn,
        dependents: deps.dependents,
        acceptance:
          item.state === 'done'
            ? (acceptanceHistory.find((a) => a.invalidatedAt === null) ?? null)
            : null,
        acceptanceHistory,
        comments,
      };
    },
  );

  app.patch(
    `${base}/:itemId`,
    projectRoute('backlog.manage', {
      id: 'updateItem',
      summary: 'Edit a Backlog item, archive or restore it, or set its cover',
      description:
        'An item whose unfinished tasks are on the active Workboard cannot be archived until they are resolved.',
      body: updateSchema,
      response: schema.BacklogItem,
    }),
    async (req) => {
      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success)
        throw badRequest('Invalid backlog item update', z.flattenError(parsed.error));
      const { version, archived, coverAttachmentId, ...fields } = parsed.data;
      const { itemId } = req.params as { itemId: string };
      const projectId = req.access!.project.id;

      await withTransaction(db, async (tx) => {
        // Archiving takes the item off the active board; lock the board before the item, as the
        // routes that place tasks do.
        if (archived === true)
          await tx.query(
            `SELECT 1 FROM workboards WHERE project_id = $1 AND state = 'active' FOR UPDATE`,
            [projectId],
          );
        if (coverAttachmentId) {
          const cover = await tx.query<{ content_type: string }>(
            'SELECT content_type FROM attachments WHERE item_id = $1 AND id = $2',
            [itemId, coverAttachmentId],
          );
          if (!cover.rows[0]) throw badRequest('The cover must be an attachment of this item.');
          if (!PREVIEW_IMAGE_TYPES.has(cover.rows[0].content_type))
            throw badRequest('The cover must be a PNG, JPEG, GIF, or WebP image.');
        }
        const locked = await tx.query<ItemRow>(
          `SELECT * FROM backlog_items WHERE project_id = $1 AND id = $2 FOR UPDATE`,
          [projectId, itemId],
        );
        const current = locked.rows[0];
        if (!current) throw notFound('Backlog item not found');
        if (current.version !== version) {
          throw conflict('The item was changed by someone else. Reload and try again.', {
            currentVersion: current.version,
          });
        }
        if (archived === true && current.archived_at === null) {
          // Section 12: unfinished board tasks must be resolved before the parent is archived.
          const placed = await tx.query(
            `SELECT 1 FROM task_placements p JOIN tasks t ON t.id = p.task_id
              WHERE t.item_id = $1 AND p.is_current AND NOT t.completed LIMIT 1`,
            [itemId],
          );
          if (placed.rowCount)
            throw conflict(
              'Return or finish the tasks placed on a Workboard before archiving this item.',
            );
        }
        const next = {
          title: fields.title ?? current.title,
          description: fields.description ?? current.description,
          archived_at:
            archived === undefined
              ? current.archived_at
              : archived
                ? (current.archived_at ?? new Date())
                : null,
        };
        await tx.query(
          `UPDATE backlog_items SET title = $3, description = $4, archived_at = $5,
                  cover_attachment_id = CASE WHEN $6::boolean THEN $7::uuid ELSE cover_attachment_id END,
                  version = version + 1, updated_at = now()
            WHERE project_id = $1 AND id = $2`,
          [
            projectId,
            itemId,
            next.title,
            next.description,
            next.archived_at,
            coverAttachmentId !== undefined,
            coverAttachmentId ?? null,
          ],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action:
            archived === undefined ? 'item.updated' : archived ? 'item.archived' : 'item.restored',
          entityType: 'backlog_item',
          entityId: itemId,
          previous: {
            title: current.title,
            description: current.description,
            archived: current.archived_at !== null,
          },
          next: {
            title: next.title,
            description: next.description,
            archived: next.archived_at !== null,
          },
        });
        if (next.description !== current.description)
          await notifyOfMentions(tx, {
            projectId,
            actorId: req.user!.id,
            taskId: null,
            itemId,
            text: next.description,
            before: current.description,
          });
        if (archived === true && current.archived_at === null) {
          // An archived item is nobody's work. It must not keep a place in the scope, leave its
          // finished cards on the board, or leave requests waiting for a Director to find.
          const actorId = req.user!.id;
          for (const board of await clearItemFromBoards(tx, projectId, itemId, 'item archived')) {
            await recordActivity(tx, {
              projectId,
              actorId,
              action: 'scope.removed',
              entityType: 'backlog_item',
              entityId: itemId,
              next: {
                boardId: board.boardId,
                reason: 'item archived',
                wasInScope: board.wasInScope,
                removedTasks: board.removedTasks,
              },
            });
          }
          const waiting = await tx.query<{ task_id: string }>(
            `SELECT DISTINCT r.task_id FROM work_requests r JOIN tasks t ON t.id = r.task_id
              WHERE t.item_id = $1 AND r.status = 'pending'`,
            [itemId],
          );
          for (const row of waiting.rows)
            await settleRequests(tx, row.task_id, actorId, 'rejected', 'Backlog item archived');
        }
      });
      return fetchItem(db, projectId, itemId);
    },
  );

  app.post(
    `${base}/:itemId/move`,
    projectRoute('backlog.manage', {
      id: 'moveItem',
      summary: 'Reorder an open item, or move it to another category',
      description:
        'The item goes between afterId and beforeId among the open items of the category; with neither, to the end.',
      body: moveSchema,
      response: schema.BacklogItem,
    }),
    async (req) => {
      const parsed = moveSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid move', z.flattenError(parsed.error));
      const { category, afterId, beforeId } = parsed.data;
      const { itemId } = req.params as { itemId: string };
      const projectId = req.access!.project.id;

      await withTransaction(db, async (tx) => {
        // Serialize every reorder in the project so concurrent moves see each other's ranks.
        await tx.query('SELECT 1 FROM projects WHERE id = $1 FOR NO KEY UPDATE', [projectId]);
        const current = (
          await tx.query<ItemRow>('SELECT * FROM backlog_items WHERE project_id = $1 AND id = $2', [
            projectId,
            itemId,
          ])
        ).rows[0];
        if (!current || current.archived_at) throw notFound('Backlog item not found');
        if (current.state !== 'open')
          throw conflict('Only open items can be reordered; this item is awaiting review or done.');
        const lane = await tx.query<{ id: string; rank: string }>(
          `SELECT id, rank FROM backlog_items
        WHERE project_id = $1 AND category = $2 AND state = 'open' AND archived_at IS NULL
        ORDER BY rank, id`,
          [projectId, category],
        );
        const rank = await rankForMove(lane.rows, itemId, afterId, beforeId, (id, key) =>
          tx.query('UPDATE backlog_items SET rank=$2 WHERE id=$1', [id, key]),
        );
        await tx.query(
          `UPDATE backlog_items SET category = $3, rank = $4, version = version + 1, updated_at = now()
            WHERE project_id = $1 AND id = $2`,
          [projectId, itemId, category, rank],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: current.category === category ? 'item.reordered' : 'item.recategorized',
          entityType: 'backlog_item',
          entityId: itemId,
          previous: { category: current.category, rank: current.rank },
          next: { category, rank },
        });
      });
      return fetchItem(db, projectId, itemId);
    },
  );

  app.post(
    `${base}/:itemId/links`,
    projectRoute('backlog.manage', {
      id: 'addItemLink',
      summary: 'Add a link to a Backlog item',
      body: linkSchema,
      response: { status: 201, schema: schema.ItemLink },
    }),
    async (req, reply) => {
      const parsed = linkSchema.safeParse(req.body);
      if (!parsed.success) throw badRequest('Invalid link', z.flattenError(parsed.error));
      const { itemId } = req.params as { itemId: string };
      const projectId = req.access!.project.id;
      const item = await fetchItem(db, projectId, itemId);
      if (!item) throw notFound('Backlog item not found');

      const link = await withTransaction(db, async (tx) => {
        const created = await tx.query<{ id: string; url: string; label: string }>(
          `INSERT INTO links (project_id, item_id, url, label, created_by) VALUES ($1, $2, $3, $4, $5)
           RETURNING id, url, label`,
          [projectId, itemId, parsed.data.url, parsed.data.label, req.user!.id],
        );
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'item.link_added',
          entityType: 'backlog_item',
          entityId: itemId,
          next: parsed.data,
        });
        return created.rows[0]!;
      });
      return reply.status(201).send(link);
    },
  );

  app.delete(
    `${base}/:itemId/links/:linkId`,
    projectRoute('backlog.manage', {
      id: 'removeItemLink',
      summary: 'Remove a link from a Backlog item',
      response: null,
    }),
    async (req, reply) => {
      const { itemId, linkId } = req.params as { itemId: string; linkId: string };
      const projectId = req.access!.project.id;
      if (!/^[0-9a-f-]{36}$/i.test(linkId)) throw notFound('Link not found');
      await withTransaction(db, async (tx) => {
        const deleted = await tx.query<{ url: string; label: string }>(
          'DELETE FROM links WHERE project_id = $1 AND item_id = $2 AND id = $3 RETURNING url, label',
          [projectId, itemId, linkId],
        );
        if (!deleted.rowCount) throw notFound('Link not found');
        await recordActivity(tx, {
          projectId,
          actorId: req.user!.id,
          action: 'item.link_removed',
          entityType: 'backlog_item',
          entityId: itemId,
          previous: deleted.rows[0],
        });
      });
      return reply.status(204).send();
    },
  );
};
