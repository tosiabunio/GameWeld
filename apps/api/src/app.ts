import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, {
  LogController,
  type FastifyError,
  type FastifyInstance,
  type FastifyPluginAsync,
} from 'fastify';
import path from 'node:path';
import pg from 'pg';
import type { CustomFetch } from 'openid-client';
import { deleteExpiredSessions, registerAuth, servedOverHttps } from './auth.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { isPersona } from './demo.ts';
import { DemoReset } from './demoReset.ts';
import { LiveHub } from './live.ts';
import { ApiDescription, checkResponses, publicRoute } from './openapi.ts';
import { COSTLY, isLoopback, RateLimiter } from './rateLimit.ts';
import { requestContext } from './requestContext.ts';
import { FilesystemStorage, type Storage } from './storage.ts';
import { inspectAttachments, sweepAttachments } from './services/attachmentCleanup.ts';
import { currentVersion } from './migrate.ts';
import { acceptanceRoutes } from './routes/acceptance.ts';
import { adminRoutes } from './routes/admin.ts';
import { avatarRoutes } from './routes/avatars.ts';
import { backlogRoutes } from './routes/backlog.ts';
import { checklistRoutes } from './routes/checklist.ts';
import { claudeRoutes } from './routes/claude.ts';
import { collabRoutes } from './routes/collab.ts';
import { boardRoutes } from './routes/board.ts';
import { historyRoutes } from './routes/history.ts';
import { labelRoutes } from './routes/labels.ts';
import { liveRoutes } from './routes/live.ts';
import { mcpRoutes } from './routes/mcp.ts';
import { memberRoutes } from './routes/members.ts';
import { myTaskRoutes } from './routes/myTasks.ts';
import { notificationRoutes } from './routes/notifications.ts';
import { overviewRoutes } from './routes/overview.ts';
import { productionRoutes } from './routes/production.ts';
import { projectRoutes } from './routes/projects.ts';
import { requestRoutes } from './routes/requests.ts';
import { searchRoutes } from './routes/search.ts';
import { taskRoutes } from './routes/tasks.ts';
import { tokenRoutes } from './routes/tokens.ts';
import { transferRoutes } from './routes/transfer.ts';
import { userRoutes } from './routes/users.ts';
import { HttpError } from './errors.ts';
import { z } from 'zod';

export interface AppContext {
  config: Config;
  db: Db;
  storage: Storage;
  live: LiveHub;
  /** Brings a demonstration instance back to its sample data; null unless DEMO_RESET_HOURS. */
  demoReset: DemoReset | null;
  /** Replaces the network for sign-in providers in tests. */
  oidcFetch?: CustomFetch;
  logStream?: { write: (line: string) => void };
}

export function createContext(
  config: Config,
  db: Db,
  extras: Pick<AppContext, 'oidcFetch' | 'logStream'> = {},
): AppContext {
  return {
    ...extras,
    config,
    db,
    storage: new FilesystemStorage(config.attachmentsDir),
    live: new LiveHub(config.databaseUrl, db, (message, error) =>
      console.error(message, error ?? ''),
    ),
    demoReset:
      config.demoResetHours === null
        ? null
        : new DemoReset(db, config.attachmentsDir, config.demoResetHours, console.log),
  };
}

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
}

export async function buildApp(
  ctx: AppContext,
  beforeRoutes?: (app: FastifyInstance) => void,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: ctx.logStream ? { stream: ctx.logStream } : ctx.config.appEnv !== 'test',
    trustProxy: ctx.config.trustedProxies.length ? ctx.config.trustedProxies : false,
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.decorate('ctx', ctx);
  // Only the route template is safe to log. A raw URL can contain OIDC codes or search terms.
  app.addHook('onResponse', async (req, reply) => {
    req.log.info(
      {
        reqId: req.id,
        method: req.method,
        route: req.routeOptions.url ?? 'unmatched',
        statusCode: reply.statusCode,
      },
      'request completed',
    );
  });
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, {
    limits: { files: 1, fileSize: ctx.config.attachmentMaxBytes },
  });
  // Which browser tab a change came from travels with the request, so that the live event the
  // change causes can name it and that tab need not load what it already has.
  app.addHook('onRequest', (req, _reply, done) => {
    const header = req.headers['x-client-id'];
    const clientId = typeof header === 'string' && /^[\w-]{1,64}$/.test(header) ? header : null;
    requestContext.run({ clientId, token: null }, done);
  });
  // Sessions past their time go when the instance starts and every hour after. A failure waits
  // for the next hour; the timer does not keep the process alive.
  const sweepSessions = () =>
    deleteExpiredSessions(ctx.db).catch((err: unknown) =>
      app.log.error(err, 'expired sessions could not be deleted'),
    );
  app.addHook('onReady', async () => void sweepSessions());
  const sessionSweep = setInterval(() => void sweepSessions(), 60 * 60 * 1000);
  sessionSweep.unref();
  // Recover interrupted uploads and retry file deletions, including after a restart.
  const sweepFiles = () =>
    sweepAttachments(app).catch((err: unknown) =>
      app.log.error(err, 'could not process pending attachment deletions'),
    );
  app.addHook('onReady', sweepFiles);
  const fileSweep = setInterval(() => void sweepFiles(), 60_000);
  fileSweep.unref();
  const fileAudit = setInterval(
    () => {
      void inspectAttachments(app).catch((err: unknown) =>
        app.log.error(err, 'could not check attachment storage'),
      );
    },
    24 * 60 * 60 * 1000,
  );
  fileAudit.unref();
  // Before the server waits for requests in flight: a stream is one, and never ends by itself.
  app.addHook('preClose', () => {
    clearInterval(sessionSweep);
    clearInterval(fileSweep);
    clearInterval(fileAudit);
    ctx.demoReset?.stop();
    ctx.live.stop();
  });
  const description = new ApiDescription();
  description.collect(app);
  // The test suite holds every response to the description of its route.
  if (ctx.config.appEnv === 'test') checkResponses(app);
  beforeRoutes?.(app);

  // What the browser is told about every answer: to take its type as given, to show the app in
  // no frame, to load scripts only from the instance, and, where it is served over HTTPS, to
  // come back that way. A route that sends a file sets a stricter policy of its own, which stays.
  // A stream the server writes itself (live updates, MCP) does not pass here.
  const https = servedOverHttps(ctx.config);
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'same-origin');
    if (!reply.hasHeader('content-security-policy'))
      reply.header('content-security-policy', CONTENT_SECURITY_POLICY);
    if (https) reply.header('strict-transport-security', 'max-age=31536000');
  });

  // Must precede route registration: child contexts inherit the handler that exists at that time.
  app.setErrorHandler((err: FastifyError | HttpError | pg.DatabaseError, req, reply) => {
    // Input the database cannot hold is the caller's mistake, not a failure of the server.
    const refused = err instanceof pg.DatabaseError ? UNSTORABLE_INPUT[err.code ?? ''] : undefined;
    if (refused) return reply.status(refused.status).send({ message: refused.message });
    const status = ('statusCode' in err ? err.statusCode : undefined) ?? 500;
    if (status >= 500)
      req.log.error(
        {
          route: req.routeOptions.url,
          reason: err instanceof pg.DatabaseError ? 'database' : 'internal',
        },
        'request failed',
      );
    return reply.status(status).send({
      message: status >= 500 ? 'Internal error' : err.message,
      ...(err instanceof HttpError && err.details !== undefined ? { details: err.details } : {}),
    });
  });

  app.get(
    '/api/health',
    publicRoute({
      id: 'getHealth',
      summary: 'Whether the instance is up, and its database schema version',
      tag: 'Instance',
      response: z.object({
        ok: z.literal(true),
        env: z.string(),
        schemaVersion: z.string().nullable(),
      }),
    }),
    async () => ({
      ok: true as const,
      env: ctx.config.appEnv,
      schemaVersion: await currentVersion(ctx.db),
    }),
  );
  app.get(
    '/api/openapi.json',
    publicRoute({
      id: 'getOpenApi',
      summary: 'This description of the API',
      tag: 'Instance',
      response: { content: 'application/json', description: 'An OpenAPI 3.1 document' },
    }),
    async () => description.document(ctx.config.publicUrl),
  );

  // Not a group of its own: it signs in every request, and its routes name their own tag.
  await registerAuth(app);
  // While the demo goes back to its sample data, personas and persona sign-ins from outside the
  // server are turned away; the scripts that make the data come from the server itself. Teams
  // carry on.
  app.addHook('onRequest', async (req, reply) => {
    if (!ctx.demoReset?.resetting) return;
    if (isLoopback(req.socket.remoteAddress) && !req.headers['x-forwarded-for']) return;
    if (req.routeOptions.url !== '/api/auth/mock/sign-in' && !(req.user && isPersona(req.user)))
      return;
    return reply
      .status(503)
      .header('retry-after', '60')
      .send({ message: 'The demo is going back to its sample data. Try again in a minute.' });
  });
  // Those nobody invited, visitors not signed in and the demo's personas, may ask only so much
  // in a minute. Teams are not limited, nor are requests from the server itself.
  const limiter =
    ctx.config.rateLimitPerMinute === null ? null : new RateLimiter(ctx.config.rateLimitPerMinute);
  if (limiter)
    app.addHook('onRequest', async (req, reply) => {
      if (!req.url.startsWith('/api/')) return;
      if (req.user && !isPersona(req.user)) return;
      if (isLoopback(req.socket.remoteAddress) && !req.headers['x-forwarded-for']) return;
      const { costly, doc } = req.routeOptions.config;
      const wait = limiter.take(req.ip, costly || doc?.upload ? COSTLY : 1);
      if (wait === 0) return;
      return reply
        .status(429)
        .header('retry-after', String(wait))
        .send({ message: 'Too many requests from your address. Try again in a minute.' });
    });
  app.decorateRequest('access', null);
  // Each group of routes, and the name the API's description lists it under.
  const groups: [FastifyPluginAsync, string][] = [
    [projectRoutes, 'Projects'],
    [memberRoutes, 'Members'],
    [userRoutes, 'Members'],
    [tokenRoutes, 'API tokens'],
    [notificationRoutes, 'Notifications'],
    [liveRoutes, 'Live updates'],
    [avatarRoutes, 'Profile'],
    [backlogRoutes, 'Backlog'],
    [overviewRoutes, 'Overview'],
    [productionRoutes, 'Overview'],
    [taskRoutes, 'Tasks'],
    [checklistRoutes, 'Tasks'],
    [labelRoutes, 'Labels'],
    [transferRoutes, 'Import and export'],
    [searchRoutes, 'Search'],
    [myTaskRoutes, 'My tasks'],
    [boardRoutes, 'Workboards'],
    [acceptanceRoutes, 'Backlog'],
    [requestRoutes, 'Out-of-scope requests'],
    [collabRoutes, 'Comments, links, and attachments'],
    [historyRoutes, 'History'],
    [mcpRoutes, 'MCP'],
    [claudeRoutes, 'Claude Code'],
    [adminRoutes, 'Administration'],
  ];
  for (const [routes, tag] of groups) await app.register(tagged(routes, tag), { prefix: '/api' });

  if (ctx.config.webDist) {
    const root = path.resolve(ctx.config.webDist);
    await app.register(fastifyStatic, { root, wildcard: false });
    // Single-page application fallback for everything that is not an API route.
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ message: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}

/**
 * The application loads its own scripts, styles, and pictures and talks to its own API. Styles
 * may be inline, as some set by scripts are; pictures may be data and blob addresses, as the
 * icon and a picture being cropped are.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * PostgreSQL's refusals of a value it was given, by SQLSTATE, and what they mean to the caller.
 * Request bodies are checked before they get that far; what remains is an id in the address that
 * is not a UUID, a date that passed the shape but not the calendar, and the NUL character, which
 * text cannot hold.
 */
const UNSTORABLE_INPUT: Record<string, { status: number; message: string }> = {
  '22P02': { status: 404, message: 'Not found' },
  '22007': { status: 400, message: 'Not a date' },
  '22008': { status: 400, message: 'Not a date' },
  '22021': { status: 400, message: 'Text cannot contain the NUL character.' },
};

/** A group of routes, each listed under the tag in the API's description unless it names its own. */
function tagged(routes: FastifyPluginAsync, tag: string): FastifyPluginAsync {
  return async (scope) => {
    scope.addHook('onRoute', (route) => {
      route.config = { ...route.config, tag };
    });
    await scope.register(routes);
  };
}
