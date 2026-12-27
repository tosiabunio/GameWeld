import { PRODUCTION_METRICS, PRODUCTION_VIEWS } from '@gameweld/domain';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { projectRoute } from '../authz.ts';
import { badRequest } from '../errors.ts';
import { calendarDate } from '../input.ts';
import { withTransaction } from '../db.ts';
import * as schema from '../schemas.ts';
import { metricView, production, readProduction } from '../services/productionOverview.ts';

const common = {
  weeks: z.enum(['4', '8', '12']).optional(),
  tz: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z][A-Za-z_0-9+/-]*$/)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
};
const reportQuery = z.strictObject({ ...common, view: z.enum(PRODUCTION_VIEWS) });
const detailsQuery = z.strictObject({
  ...common,
  metric: z.enum(PRODUCTION_METRICS),
  week: calendarDate.optional(),
  itemId: z.uuid().optional(),
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().max(2048).optional(),
});
export const productionRoutes: FastifyPluginAsync = async (app) => {
  const base = '/projects/:projectId/overview/production';
  const read = async (
    projectId: string,
    view: (typeof PRODUCTION_VIEWS)[number],
    q: { weeks?: string | undefined; tz?: string | undefined },
  ) => {
    try {
      const input = await withTransaction(
        app.ctx.db,
        (tx) => readProduction(tx, projectId, view, Number(q.weeks ?? 8), q.tz ?? 'UTC'),
        'snapshot',
      );
      return production(input, view);
    } catch (e) {
      if ((e as { code?: string }).code === '22023') throw badRequest('Invalid time zone');
      throw e;
    }
  };
  app.get(
    base,
    projectRoute('project.history', {
      id: 'getProductionOverview',
      summary: 'Production trends over complete local weeks and current queues',
      query: reportQuery,
      response: schema.ProductionReport,
    }),
    async (req) => {
      const parsed = reportQuery.safeParse(req.query);
      if (!parsed.success)
        throw badRequest('Invalid production query', z.flattenError(parsed.error));
      const { view, ...q } = parsed.data;
      return (await read(req.access!.project.id, view, q)).report();
    },
  );
  app.get(
    base + '/details',
    projectRoute('project.history', {
      id: 'getProductionDetails',
      summary: 'Layers and tasks behind a production metric, newest first',
      query: detailsQuery,
      response: schema.ProductionDetails,
    }),
    async (req) => {
      const parsed = detailsQuery.safeParse(req.query);
      if (!parsed.success) throw badRequest('Invalid detail query', z.flattenError(parsed.error));
      const { metric, ...q } = parsed.data;
      if (
        (metric === 'added_now') !== !!q.itemId ||
        (q.week && q.itemId) ||
        (q.q !== undefined && metric !== 'pace_candidates')
      )
        throw badRequest('Invalid metric filters');
      return (await read(req.access!.project.id, metricView(metric), q)).page(metric, q);
    },
  );
};
