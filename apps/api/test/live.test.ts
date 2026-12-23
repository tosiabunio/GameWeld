import { hashToken } from '../src/auth.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ownDatabase,
  signInAs,
  signInAsTeamMember,
  startApp,
  type TestContext,
} from './helpers.ts';

// Other test files use the same personas and database at the same time, so a stream also carries
// their projects' events: every expectation here names this file's own project.

/** Reads server-sent events from a real connection; app.inject would wait for the end of the stream. */
class Stream {
  events: Record<string, unknown>[] = [];
  ended = false;
  private abort = new AbortController();
  private constructor() {}

  static async open(base: string, cookie: string, bearer?: string): Promise<Stream> {
    const stream = new Stream();
    const res = await fetch(`${base}/api/events`, {
      headers: { cookie, ...(bearer ? { authorization: 'Bearer ' + bearer } : {}) },
      signal: stream.abort.signal,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    void (async () => {
      const decoder = new TextDecoder();
      let pending = '';
      try {
        for await (const chunk of res.body!) {
          pending += decoder.decode(chunk as Uint8Array, { stream: true });
          const frames = pending.split('\n\n');
          pending = frames.pop()!;
          for (const frame of frames)
            if (frame.startsWith('data: ')) stream.events.push(JSON.parse(frame.slice(6)));
        }
      } catch {
        // Aborted at the end of the test.
      } finally {
        stream.ended = true;
      }
    })();
    return stream;
  }

  /** Waits for an event that matches, among those not yet taken. */
  async next(matches: (e: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
    for (let i = 0; i < 100; i++) {
      const at = this.events.findIndex(matches);
      if (at !== -1) return this.events.splice(at, 1)[0]!;
      await new Promise((done) => setTimeout(done, 20));
    }
    throw new Error(`no matching event among ${JSON.stringify(this.events)}`);
  }

  close() {
    this.abort.abort();
  }
}

describe('live updates', () => {
  let t: TestContext;
  let base: string;
  let director: string;
  let developer: string;
  let tester: string;
  let projectId: string;
  let itemId: string;

  const post = (cookie: string, url: string, payload: object, clientId?: string) =>
    fetch(`${base}/api${url}`, {
      method: 'POST',
      headers: {
        cookie,
        'content-type': 'application/json',
        ...(clientId ? { 'x-client-id': clientId } : {}),
      },
      body: JSON.stringify(payload),
    });

  /** A request whose answer the test does not read: read to its end, so its connection is free. */
  const sent = async (cookie: string, url: string, payload: object) => {
    await (await post(cookie, url, payload)).text();
  };

  beforeAll(async () => {
    t = await startApp();
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const address = t.app.server.address() as { port: number };
    base = `http://127.0.0.1:${address.port}`;
    director = await signInAs(t.app, 'director');
    developer = await signInAs(t.app, 'developer');
    tester = await signInAs(t.app, 'tester');
    projectId = (await (await post(director, '/projects', { name: 'Live' })).json()).id;
    await post(director, `/projects/${projectId}/members`, {
      email: 'developer@gameweld.local',
      roles: ['developer'],
    });
    itemId = (
      await (
        await post(director, `/projects/${projectId}/backlog`, {
          title: 'Live item',
          category: 'must',
        })
      ).json()
    ).id;
  });
  afterAll(async () => {
    // fetch keeps its connections for a few seconds after the last answer, and closing the
    // server would wait for them.
    t.app.server.closeAllConnections();
    await t.close();
  });

  it('closes only the affected stream on sign-out, token revocation and expiry', async () => {
    const other = await signInAs(t.app, 'developer');
    const expiring = await signInAs(t.app, 'developer');
    const created = await post(other, '/me/tokens', {
      name: 'Stream ' + Date.now(),
      access: 'read',
    });
    expect(created.status).toBe(201);
    const { secret, token } = await created.json();
    const browser = await Stream.open(base, other);
    const bearer = await Stream.open(base, other, secret);
    const short = await Stream.open(base, expiring);
    const waiting = await Stream.open(base, developer);
    try {
      const logout = await post(other, '/auth/sign-out', {});
      expect(logout.status).toBe(204);
      await expect.poll(() => browser.ended).toBe(true);
      expect(bearer.ended).toBe(false);
      const revoked = await fetch(base + '/api/me/tokens/' + token.id, {
        method: 'DELETE',
        headers: { cookie: developer },
      });
      expect(revoked.status).toBe(204);
      await expect.poll(() => bearer.ended).toBe(true);
      await t.db.query(
        "UPDATE sessions SET expires_at=now()+interval '200 milliseconds' WHERE token_hash=$1",
        [hashToken(expiring.split('=')[1]!)],
      );
      await expect.poll(() => short.ended).toBe(true);
      await sent(director, '/projects/' + projectId + '/backlog', {
        title: 'Still listening',
        category: 'must',
      });
      await waiting.next((e) => e.p === projectId && e.a === 'item.created');
      expect(waiting.ended).toBe(false);
    } finally {
      for (const stream of [browser, bearer, short, waiting]) stream.close();
    }
  });

  it('needs a session', async () => {
    expect((await fetch(`${base}/api/events`)).status).toBe(401);
  });

  it('tells a project’s members that something changed, once it is committed, and nobody else', async () => {
    const member = await Stream.open(base, developer);
    const outsider = await Stream.open(base, tester);
    try {
      const created = await post(
        director,
        `/projects/${projectId}/backlog/${itemId}/tasks`,
        { title: 'Seen live', category: 'code' },
        'tab-1',
      );
      const taskId = (await created.json()).id;
      const event = await member.next((e) => e.p === projectId && e.a === 'task.created');
      // What changed and which tab did it, never the change itself: the browser loads it again
      // through the routes that check its permissions.
      expect(event).toEqual({ p: projectId, t: 'task', id: taskId, a: 'task.created', c: 'tab-1' });
      // The event follows the commit: what it points at is there to be read.
      const read = await fetch(`${base}/api/projects/${projectId}/tasks/${taskId}`, {
        headers: { cookie: developer },
      });
      expect(read.status).toBe(200);

      // A comment is not in the activity history and still announces itself.
      await post(developer, `/projects/${projectId}/tasks/${taskId}/comments`, { body: 'Hello' });
      expect(await member.next((e) => e.p === projectId && e.a === 'comment.added')).toMatchObject({
        id: taskId,
        c: null,
      });

      await new Promise((done) => setTimeout(done, 150));
      expect(outsider.events.filter((e) => e.p === projectId)).toEqual([]);
    } finally {
      member.close();
      outsider.close();
    }
  });

  it('rings the bell of whoever is notified, and starts telling a new member about the project', async () => {
    const dev = await Stream.open(base, developer);
    const newcomer = await Stream.open(base, tester);
    try {
      const me = await (await fetch(`${base}/api/me`, { headers: { cookie: developer } })).json();
      await post(director, `/projects/${projectId}/backlog/${itemId}/tasks`, {
        title: 'Yours',
        category: 'code',
        assigneeId: me.id,
      });
      expect(await dev.next((e) => e.n === true)).toEqual({ n: true });

      await post(director, `/projects/${projectId}/members`, {
        email: 'tester@gameweld.local',
        roles: ['tester'],
      });
      expect(await newcomer.next((e) => e.p === projectId && e.t === 'user')).toMatchObject({
        p: projectId,
        a: 'member.added',
      });
      await post(director, `/projects/${projectId}/backlog/${itemId}/tasks`, {
        title: 'Seen by the newcomer',
        category: 'code',
      });
      expect(await newcomer.next((e) => e.p === projectId && e.a === 'task.created')).toMatchObject(
        { p: projectId },
      );
    } finally {
      dev.close();
      newcomer.close();
    }
  });

  it('tells whoever creates a project about it from the start, in the tab they already had open', async () => {
    const creator = await Stream.open(base, director);
    try {
      const made = (
        await (await post(director, '/projects', { name: 'Made while listening' })).json()
      ).id as string;
      await sent(director, `/projects/${made}/members`, {
        email: 'developer@gameweld.local',
        roles: ['developer'],
      });
      const item = await (
        await post(director, `/projects/${made}/backlog`, { title: 'First', category: 'must' })
      ).json();
      // A teammate's change in the new project reaches the creator without a reload.
      await sent(developer, `/projects/${made}/backlog/${item.id}/tasks`, {
        title: 'By a teammate',
        category: 'code',
      });
      expect(await creator.next((e) => e.p === made && e.a === 'task.created')).toMatchObject({
        p: made,
        t: 'task',
      });
    } finally {
      creator.close();
    }
  });
});

describe('live updates for admins', () => {
  let t: TestContext;
  let base: string;

  beforeAll(async () => {
    // A database of its own: other test files count on the shared one having no admin.
    t = await startApp({ DATABASE_URL: await ownDatabase('gameweld_live_admins') });
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(t.app.server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    t.app.server.closeAllConnections();
    await t.close();
  });

  it('refreshes lost permissions before resync after a database listener disconnect', async () => {
    const lead = await signInAsTeamMember(t, 'reconnect-lead@example.com');
    const watcher = await signInAsTeamMember(t, 'reconnect-watcher@example.com');
    const send = (url: string, payload: object) =>
      t.app.inject({ method: 'POST', url, headers: { cookie: lead.cookie }, payload });
    const p = (await send('/api/projects', { name: 'Reconnect' })).json().id;
    await send('/api/projects/' + p + '/members', {
      email: 'reconnect-watcher@example.com',
      roles: ['developer'],
    });
    const stream = await Stream.open(base, watcher.cookie);
    try {
      const hub = t.app.ctx.live as unknown as { listener: { end: () => Promise<void> } };
      await hub.listener.end();
      // Change membership while LISTEN is down, without an event to repair the cached scope.
      await t.db.query('DELETE FROM project_memberships WHERE project_id=$1 AND user_id=$2', [
        p,
        watcher.id,
      ]);
      await expect.poll(() => stream.events.some((e) => e.resync), { timeout: 5000 }).toBe(true);
      await send('/api/projects/' + p + '/backlog', {
        title: 'Hidden after resync',
        category: 'must',
      });
      await t.db.query("SELECT pg_notify('gameweld_events',$1)", [
        JSON.stringify({ u: [watcher.id] }),
      ]);
      await stream.next((e) => e.n === true);
      expect(stream.events.some((e) => e.p === p)).toBe(false);
    } finally {
      stream.close();
    }
  }, 10000);

  it('tells an admin about every project, member or not, and stops when they are admin no longer', async () => {
    const send = async (cookie: string, method: string, url: string, payload: object) => {
      const res = await fetch(`${base}/api${url}`, {
        method,
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status, url).toBeLessThan(300);
      return (await res.json()) as { id: string };
    };
    const admin = await signInAsTeamMember(t, 'watching@example.com', { admin: true });
    const second = await signInAsTeamMember(t, 'second@example.com', { admin: true });
    const lead = await signInAsTeamMember(t, 'lead@example.com');
    const project = (await send(lead.cookie, 'POST', '/projects', { name: 'Not the admin’s' })).id;
    const add = (title: string) =>
      send(lead.cookie, 'POST', `/projects/${project}/backlog`, { title, category: 'must' });

    const watching = await Stream.open(base, admin.cookie);
    try {
      await add('Seen by the admin');
      expect(await watching.next((e) => e.p === project && e.a === 'item.created')).toMatchObject({
        p: project,
      });

      await send(second.cookie, 'PATCH', `/admin/people/${admin.id}`, { isAdmin: false });
      await watching.next((e) => e.t === 'user' && e.a === 'admin.updated');
      watching.events.length = 0;
      await add('Not for them any more');
      await new Promise((done) => setTimeout(done, 150));
      expect(watching.events.filter((e) => e.p === project)).toEqual([]);
    } finally {
      watching.close();
    }
  });
});
