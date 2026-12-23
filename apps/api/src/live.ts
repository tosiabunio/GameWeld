import type { ServerResponse } from 'node:http';
import pg from 'pg';
import type { Db, Queryable } from './db.ts';
import { requestContext } from './requestContext.ts';

/**
 * Live updates. A change announces itself with Postgres NOTIFY from inside its transaction, so
 * the announcement goes out only when the change is committed, and to every instance of the
 * application. Each instance listens on one connection and passes what concerns a viewer on to
 * their browser over server-sent events. The events say that something changed, not what: the
 * browser then loads the page's data again by the same routes as always, so there is one way of
 * reading a board and the permissions that guard it.
 */
const CHANNEL = 'gameweld_events';

export interface LiveEvent {
  /** The project something changed in. */
  p?: string;
  /** What changed: the activity's entity type, entity id, and action. */
  t?: string;
  id?: string;
  a?: string;
  /** The browser tab that made the change, which has the result already. */
  c?: string | null;
  /** Members who have a new notification. Not passed on to browsers. */
  u?: string[];
}

export async function emitLive(db: Queryable, event: LiveEvent): Promise<void> {
  const c = requestContext.getStore()?.clientId ?? null;
  await db.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify({ ...event, c })]);
}

/** The projects a viewer hears about: their own, or every one for an admin, who may open any. */
interface Scope {
  all: boolean;
  projects: Set<string>;
}

type Credential = { tokenId: string } | { sessionHash: string };
interface Viewer {
  credential: Credential;
  expiresAt: number | null;
  timer?: NodeJS.Timeout;
  userId: string;
  scope: Scope;
  res: ServerResponse;
}

const HEARTBEAT_MS = 25_000;
const RECONNECT_MS = 2_000;

export class LiveHub {
  private viewers = new Set<Viewer>();
  private listener: pg.Client | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private stopped = false;
  private listenedBefore = false;
  private queue: Promise<void> = Promise.resolve();
  /** Settles once the listening connection is up, or has failed and will be retried. */
  private ready: Promise<void> | null = null;

  constructor(
    private databaseUrl: string,
    private db: Db,
    private log: (message: string, error?: unknown) => void = () => undefined,
  ) {}

  // Preserve NOTIFY order even when refreshing a user's permissions requires I/O.
  private enqueue(work: () => Promise<void>) {
    const pending = this.queue.then(work);
    this.queue = pending.catch((error) => this.log('live updates: could not process event', error));
    return pending;
  }

  private close(viewer: Viewer) {
    this.viewers.delete(viewer);
    clearTimeout(viewer.timer);
    if (!viewer.res.writableEnded) viewer.res.end();
  }

  private async refresh(viewer: Viewer): Promise<boolean> {
    const { userId, credential } = viewer;
    try {
      const token = 'tokenId' in credential;
      const res = await this.db.query<{
        is_admin: boolean;
        projects: string[];
        expires_at: Date | null;
      }>(
        `SELECT u.is_admin,${token ? 'NULL' : 's.expires_at'} AS expires_at,
              ARRAY(SELECT m.project_id::text FROM project_memberships m WHERE m.user_id=u.id) AS projects
         FROM users u JOIN ${token ? 'api_tokens' : 'sessions'} s ON s.user_id=u.id
         WHERE u.id=$1 AND ${token ? 's.id=$2' : 's.token_hash=$2 AND s.expires_at>now()'}`,
        [userId, token ? credential.tokenId : credential.sessionHash],
      );
      const row = res.rows[0];
      if (row && !this.stopped && !viewer.res.destroyed && !viewer.res.writableEnded) {
        viewer.scope = { all: row.is_admin, projects: new Set(row.projects) };
        viewer.expiresAt = row.expires_at?.getTime() ?? null;
        clearTimeout(viewer.timer);
        // Long-lived sessions are checked again by the heartbeat before they expire.
        if (viewer.expiresAt !== null && viewer.expiresAt - Date.now() <= 2 * HEARTBEAT_MS)
          viewer.timer = setTimeout(
            () => this.close(viewer),
            Math.max(0, viewer.expiresAt - Date.now()),
          );
        return true;
      }
    } catch (error) {
      this.log('live updates: could not verify access', error);
    }
    this.close(viewer);
    return false;
  }

  /**
   * Starts streaming to one browser. The listening connection opens with the first viewer, and
   * the response starts only once it is up: a browser that has its headers is subscribed, so a
   * change made right after cannot slip through the gap.
   */
  async add(userId: string, credential: Credential, res: ServerResponse): Promise<void> {
    this.ready ??= this.listen();
    await this.ready;
    await this.enqueue(async () => {
      const viewer: Viewer = {
        userId,
        credential,
        res,
        scope: { all: false, projects: new Set() },
        expiresAt: null,
      };
      if (!(await this.refresh(viewer))) return;
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write('retry: 3000\n\n');
      this.viewers.add(viewer);
      res.on('close', () => this.close(viewer));
      this.heartbeat ??= setInterval(() => {
        void this.enqueue(async () => {
          await Promise.all(
            [...this.viewers].map(async (v) => {
              if (await this.refresh(v)) v.res.write(': ping\n\n');
            }),
          );
        });
      }, HEARTBEAT_MS);
    });
  }

  private async listen(): Promise<void> {
    if (this.stopped) return;
    const client = new pg.Client({ connectionString: this.databaseUrl });
    this.listener = client;
    const retry = (error?: unknown) => {
      if (this.listener !== client) return;
      this.listener = null;
      this.log('live updates: lost the listening connection, reconnecting', error);
      client.end().catch(() => undefined);
      if (!this.stopped) setTimeout(() => (this.ready = this.listen()), RECONNECT_MS);
    };
    client.on('error', retry);
    client.on('end', () => retry());
    client.on('notification', (message) => {
      if (message.channel !== CHANNEL || !message.payload) return;
      if (this.listener !== client) return;
      let event: LiveEvent & { recheck?: string };
      try {
        event = JSON.parse(message.payload) as LiveEvent;
      } catch (error) {
        this.log('live updates: unreadable event', error);
        return;
      }
      void this.enqueue(async () => {
        if (this.listener !== client) return;
        if (event.recheck) {
          await Promise.all(
            [...this.viewers].filter((v) => v.userId === event.recheck).map((v) => this.refresh(v)),
          );
        } else await this.dispatch(event);
      });
    });
    try {
      await client.connect();
      await this.enqueue(async () => {
        await client.query(`LISTEN ${CHANNEL}`);
        if (this.listenedBefore || this.viewers.size) {
          await Promise.all(
            [...this.viewers].map(async (v) => {
              if (await this.refresh(v)) send(v, { resync: true });
            }),
          );
        }
        this.listenedBefore = true;
      });
    } catch (error) {
      retry(error);
    }
  }

  private async dispatch(event: LiveEvent): Promise<void> {
    for (const viewer of this.viewers) {
      if (viewer.expiresAt !== null && viewer.expiresAt <= Date.now()) {
        this.close(viewer);
        continue;
      }
      // A change of membership, or of who is admin, changes what this viewer may hear about.
      if (event.t === 'user' && event.id === viewer.userId) {
        if (!(await this.refresh(viewer))) continue;
        send(viewer, { p: event.p, t: event.t, a: event.a, c: event.c ?? null });
        continue;
      }
      if (event.u?.includes(viewer.userId)) send(viewer, { n: true });
      if (event.p && event.t && (viewer.scope.all || viewer.scope.projects.has(event.p)))
        send(viewer, { p: event.p, t: event.t, id: event.id, a: event.a, c: event.c ?? null });
    }
  }

  /** Ends every stream, so that closing the server does not wait for them. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const v of this.viewers) this.close(v);
    this.viewers.clear();
    const client = this.listener;
    this.listener = null;
    await client?.end().catch(() => undefined);
  }
}

function send(viewer: Viewer, data: object): void {
  viewer.res.write(`data: ${JSON.stringify(data)}\n\n`);
}
