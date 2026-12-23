import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import type { CustomFetch } from 'openid-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAdmin } from '../src/admin.ts';
import { ownDatabase, signInAsTeamMember, startApp, type TestContext } from './helpers.ts';

/**
 * Google sign-in (T1) against a stand-in for Google: its discovery document, token endpoint, and
 * signing keys answer through the fetch the provider is given, with ID tokens signed by a key
 * made for the test. Everything between the browser and the database is the real code.
 */
const ISSUER = 'https://accounts.google.com';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';

interface Person {
  sub: string;
  email: string;
  email_verified?: boolean;
  hd?: string | null;
  name?: string;
}

class FakeGoogle {
  private readonly key: KeyObject;
  private readonly jwk: Record<string, unknown>;
  private readonly codes = new Map<string, { person: Person; nonce: string }>();
  reachable = true;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    this.key = privateKey;
    this.jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' };
  }

  /** What Google does when the person picks an account: remembers who, answers with a code. */
  issueCode(person: Person, nonce: string): string {
    const code = randomUUID();
    this.codes.set(code, { person, nonce });
    return code;
  }

  private idToken(person: Person, nonce: string): string {
    const enc = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const input = `${enc({ alg: 'RS256', kid: 'test', typ: 'JWT' })}.${enc({
      iss: ISSUER,
      aud: CLIENT_ID,
      azp: CLIENT_ID,
      iat: now,
      exp: now + 3600,
      nonce,
      email_verified: true,
      hd: 'example.com',
      ...person,
    })}`;
    return `${input}.${sign('sha256', Buffer.from(input), this.key).toString('base64url')}`;
  }

  fetch: CustomFetch = async (url, options) => {
    if (!this.reachable) throw new TypeError('fetch failed');
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const { pathname, origin } = new URL(url);
    if (origin === ISSUER && pathname === '/.well-known/openid-configuration')
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/o/oauth2/v2/auth`,
        token_endpoint: 'https://oauth2.googleapis.com/token',
        jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    if (pathname === '/oauth2/v3/certs') return json({ keys: [this.jwk] });
    if (pathname === '/token') {
      const code = new URLSearchParams(String(options.body)).get('code') ?? '';
      const grant = this.codes.get(code);
      if (!grant) return json({ error: 'invalid_grant' }, 400);
      this.codes.delete(code);
      return json({
        access_token: 'access',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: this.idToken(grant.person, grant.nonce),
      });
    }
    return json({ error: 'not_found' }, 404);
  };
}

describe('Google sign-in (T1)', () => {
  let t: TestContext;
  let google: FakeGoogle;
  let logs = '';
  let director: string;
  let databaseUrl: string;
  let projectId: string;
  const run = randomUUID().slice(0, 8);
  const address = (name: string) => `${name}-${run}@example.com`;

  beforeAll(async () => {
    google = new FakeGoogle();
    // A database of its own: one test here takes admin away from everyone, to see the initial
    // admin become one, and other test files, running at the same time, have admins of theirs.
    databaseUrl = await ownDatabase('gameweld_google_sign_in');
    t = await startApp(
      {
        DATABASE_URL: databaseUrl,
        PUBLIC_URL: 'http://localhost:8090',
        GOOGLE_CLIENT_ID: CLIENT_ID,
        GOOGLE_CLIENT_SECRET: 'secret',
        INITIAL_ADMIN_EMAIL: address('Owner'),
      },
      {
        oidcFetch: google.fetch,
        logStream: {
          write: (line) => {
            logs += line;
          },
        },
      },
    );
    director = (await signInAsTeamMember(t, `lead-${run}@example.com`)).cookie;
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: director },
      payload: { name: 'Invitations' },
    });
    projectId = created.json().id;
  });
  afterAll(async () => {
    await t.close();
  });

  /** The whole round trip: start, the person choosing an account at Google, the callback. */
  async function signIn(
    person: Person,
    tamper: { state?: string; dropCookie?: boolean; mailboxCode?: string } = {},
  ): Promise<{ location: string; cookie: string | null }> {
    const url = '/api/auth/google/start';
    const { mailboxCode } = tamper;
    const start = mailboxCode
      ? await t.app.inject({ method: 'POST', url, payload: { mailboxCode } })
      : await t.app.inject({ method: 'GET', url });
    expect(start.statusCode, start.body).toBe(mailboxCode ? 200 : 302);
    const to = new URL(mailboxCode ? start.json().url : (start.headers.location as string));
    if (mailboxCode) expect(to.href).not.toContain(mailboxCode);
    expect(to.origin + to.pathname).toBe(`${ISSUER}/o/oauth2/v2/auth`);
    expect(to.searchParams.get('redirect_uri')).toBe(
      'http://localhost:8090/api/auth/google/callback',
    );
    expect(to.searchParams.get('code_challenge_method')).toBe('S256');
    const flow = start.cookies.find((c) => c.name === 'gw_oidc')!;

    const code = google.issueCode(person, to.searchParams.get('nonce')!);
    const query = new URLSearchParams({
      code,
      state: tamper.state ?? to.searchParams.get('state')!,
    });
    const back = await t.app.inject({
      method: 'GET',
      url: `/api/auth/google/callback?${query}`,
      headers: tamper.dropCookie ? {} : { cookie: `gw_oidc=${flow.value}` },
    });
    expect(back.statusCode).toBe(302);
    expect(logs).not.toContain(code);
    expect(logs).not.toContain(query.get('state')!);
    const session = back.cookies.find((c) => c.name === 'gw_session' && c.value);
    return {
      location: back.headers.location as string,
      cookie: session ? `gw_session=${session.value}` : null,
    };
  }

  async function me(cookie: string) {
    return (await t.app.inject({ method: 'GET', url: '/api/me', headers: { cookie } })).json();
  }

  it('lists Google among the providers', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/auth/providers' });
    expect(res.json().oidc).toEqual([{ id: 'google', label: 'Google' }]);
  });

  it('refuses someone who was not invited, and makes no account for them', async () => {
    const email = address('stranger');
    const res = await signIn({ sub: `stranger-${run}`, email });
    expect(res.cookie).toBeNull();
    await t.app.inject({
      method: 'GET',
      url: '/api/projects/' + projectId + '/search?q=fictional-sensitive-phrase',
      headers: { cookie: director },
    });
    expect(logs).toContain('"route":"/api/auth/google/callback"');
    expect(logs).toContain('"reqId":');
    expect(logs).toContain('"reason":"not_invited"');
    expect(logs).not.toContain('fictional-sensitive-phrase');
    expect(logs).not.toContain(email);
    expect(res.location).toBe(`/?auth_error=not_invited&email=${encodeURIComponent(email)}`);
    const users = await t.db.query('SELECT 1 FROM users WHERE email = $1', [email]);
    expect(users.rowCount).toBe(0);
  });

  it('turns an invitation into a membership on the first sign-in with that address', async () => {
    const email = address('artist');
    const invited = await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/members`,
      headers: { cookie: director },
      payload: { email: email.toUpperCase(), roles: ['developer'], canAccept: true },
    });
    expect(invited.statusCode).toBe(202);
    expect(invited.json()).toMatchObject({
      email,
      roles: ['developer'],
      invitedBy: `lead-${run}`,
    });

    // A verified Google Workspace account.
    const res = await signIn({ sub: `artist-${run}`, email, name: 'Ada Artist' });
    expect(res.location).toBe('/');
    expect(await me(res.cookie!)).toMatchObject({
      displayName: 'Ada Artist',
      email,
      provider: 'google',
      isAdmin: false,
    });

    const project = await t.app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}`,
      headers: { cookie: res.cookie! },
    });
    expect(project.statusCode).toBe(200);
    expect(project.json().roles).toEqual(['developer']);
    expect(project.json().permissions['item.accept']).toBe(true);
    expect(project.json().invitations).toEqual([]);

    const history = await t.db.query<{ action: string; actor: string }>(
      `SELECT a.action, u.display_name AS actor FROM activity a JOIN users u ON u.id = a.actor_id
        WHERE a.project_id = $1 AND a.action IN ('member.invited', 'member.added') ORDER BY a.id`,
      [projectId],
    );
    expect(history.rows).toEqual([
      { action: 'member.invited', actor: `lead-${run}` },
      { action: 'member.added', actor: `lead-${run}` },
    ]);
  });

  it('recognises the same Google account after its address changes', async () => {
    const first = await signIn({ sub: `artist-${run}`, email: address('artist') });
    const renamed = await signIn({ sub: `artist-${run}`, email: address('ada') });
    expect(await me(renamed.cookie!)).toMatchObject({
      id: (await me(first.cookie!)).id,
      email: address('ada'),
    });
    const old = address('artist');
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/members`,
      headers: { cookie: director },
      payload: { email: old, roles: ['tester'] },
    });
    expect(invite.statusCode).toBe(202);
    const replacement = await signIn({ sub: `new-artist-${run}`, email: old });
    const another = await me(replacement.cookie!);
    expect(another.id).not.toBe((await me(first.cookie!)).id);
    expect(another.isAdmin).toBe(false);
    for (const [cookie, role] of [
      [renamed.cookie!, 'developer'],
      [replacement.cookie!, 'tester'],
    ] as const) {
      const project = await t.app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}`,
        headers: { cookie },
      });
      expect(project.json().roles).toEqual([role]);
    }
  });

  it('refuses another subject at an admin address, including a change from a known subject', async () => {
    const email = address('protected');
    const admin = await signInAsTeamMember(t, email, { admin: true });
    const other = await signInAsTeamMember(t, address('other'));
    const { rows } = await t.db.query('SELECT subject FROM identities WHERE user_id = $1', [
      other.id,
    ]);
    for (const sub of [randomUUID(), rows[0].subject]) {
      const result = await signIn({ sub, email });
      expect(result.cookie).toBeNull();
      expect(result.location).toBe('/?auth_error=account_conflict');
    }
    expect((await me(other.cookie)).isAdmin).toBe(false);
    expect((await me(admin.cookie)).isAdmin).toBe(true);
    expect(
      (await t.db.query('SELECT 1 FROM identities WHERE user_id = $1', [admin.id])).rowCount,
    ).toBe(1);
  });

  it('admits only one of two simultaneous first sign-ins claiming the same invitation', async () => {
    const email = `mail-${run}@gmail.com`;
    await t.db.query('INSERT INTO instance_invitations (email, is_admin) VALUES ($1, true)', [
      email,
    ]);
    const results = await Promise.all(
      [1, 2].map(() => signIn({ sub: randomUUID(), email, hd: null })),
    );
    expect(results.filter((result) => result.cookie)).toHaveLength(1);
    expect(results.map((result) => result.location)).toContain('/?auth_error=account_conflict');
    expect((await t.db.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount).toBe(1);
  });

  it('requires a current, single-use mailbox code for an external address and protects both invitations', async () => {
    const email = address('external');
    const person = { sub: randomUUID(), email, hd: null };
    const issue = async () => {
      const lines: string[] = [];
      await runAdmin(t.db, ['mailbox-code', email], (line) => lines.push(line));
      return lines.at(-1)!;
    };
    await t.db.query('INSERT INTO instance_invitations (email, is_admin) VALUES ($1, true)', [
      email,
    ]);
    await t.db.query(
      "INSERT INTO project_invitations (email, project_id, roles) VALUES ($1, $2, '{developer}')",
      [email, projectId],
    );
    expect((await signIn(person)).location).toBe('/?auth_error=mailbox_required');
    const expired = await issue();
    await t.db.query('UPDATE mailbox_codes SET expires_at = now() WHERE email = $1', [email]);
    expect((await signIn(person, { mailboxCode: expired })).cookie).toBeNull();
    const mailboxCode = await issue();
    const wrong = await signIn({ ...person, email: address('another') }, { mailboxCode });
    expect(wrong.cookie).toBeNull();
    expect((await t.db.query('SELECT 1 FROM users WHERE email = $1', [email])).rowCount).toBe(0);
    const result = await signIn(person, { mailboxCode });
    const user = await me(result.cookie!);
    expect(user).toMatchObject({ email, isAdmin: true });
    expect(
      (
        await t.db.query(
          'SELECT 1 FROM project_memberships WHERE user_id = $1 AND project_id = $2',
          [user.id, projectId],
        )
      ).rowCount,
    ).toBe(1);
    expect((await signIn(person, { mailboxCode })).cookie).toBeNull();
    expect((await me((await signIn(person)).cookie!)).id).toBe(user.id);
  });

  it('does not grant new rights to a previously confirmed external mailbox without a fresh code', async () => {
    const admin = await signInAsTeamMember(t, address('inviter'), { admin: true });
    const email = address('returning');
    const person = { sub: randomUUID(), email, hd: null };
    const code = async () => {
      const lines: string[] = [];
      await runAdmin(t.db, ['mailbox-code', email], (line) => lines.push(line));
      return lines.at(-1)!;
    };
    await t.db.query(
      'INSERT INTO instance_invitations (email, can_create_projects) VALUES ($1, true)',
      [email],
    );
    const first = await signIn(person, { mailboxCode: await code() });
    expect((await me(first.cookie!)).isAdmin).toBe(false);
    const invite = await t.app.inject({
      method: 'POST',
      url: '/api/admin/invitations',
      headers: { cookie: admin.cookie },
      payload: { email, as: 'admin' },
    });
    expect(invite.statusCode).toBe(202);
    const unconfirmed = await signIn(person);
    expect((await me(unconfirmed.cookie!)).isAdmin).toBe(false);
    const confirmed = await signIn(person, { mailboxCode: await code() });
    expect((await me(confirmed.cookie!)).isAdmin).toBe(true);
  });

  it('does not accept an identity attached by an earlier automatic merge', async () => {
    const email = address('merged');
    const user = await signInAsTeamMember(t, email, { admin: true });
    const { rows } = await t.db.query('SELECT subject FROM identities WHERE user_id = $1', [
      user.id,
    ]);
    const secondary = randomUUID();
    await t.db.query(
      `INSERT INTO identities (provider, subject, user_id, email, created_at)
       VALUES ('google', $1, $2, $3, now() + interval '1 minute')`,
      [secondary, user.id, email],
    );
    expect((await signIn({ sub: secondary, email })).cookie).toBeNull();
    const original = await signIn({ sub: rows[0].subject, email });
    expect((await me(original.cookie!)).id).toBe(user.id);
  });

  it('refuses a new account whose address the provider has not verified', async () => {
    const email = address('unverified');
    await t.app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/members`,
      headers: { cookie: director },
      payload: { email, roles: ['tester'] },
    });
    const res = await signIn({ sub: `unverified-${run}`, email, email_verified: false });
    expect(res.cookie).toBeNull();
    expect(res.location).toMatch(/^\/\?auth_error=email_unverified/);
  });

  it('lets the initial admin in without an invitation, as admin while there is none', async () => {
    await t.db.query('UPDATE users SET is_admin = false');
    expect(
      (await signIn({ sub: randomUUID(), email: address('owner'), hd: null })).cookie,
    ).toBeNull();
    const res = await signIn({ sub: `owner-${run}`, email: address('owner') });
    expect(await me(res.cookie!)).toMatchObject({ email: address('owner'), isAdmin: true });
    expect((await signIn({ sub: randomUUID(), email: address('owner') })).cookie).toBeNull();
  });

  it('sends a cancelled sign-in back quietly', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/auth/google/callback?error=access_denied&state=x',
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  it('refuses a callback that does not match the browser that started it', async () => {
    const person = { sub: `artist-${run}`, email: address('ada') };
    expect((await signIn(person, { dropCookie: true })).location).toBe('/?auth_error=expired');
    const forged = await signIn(person, { state: 'forged' });
    expect(forged.cookie).toBeNull();
    expect(forged.location).toBe('/?auth_error=failed');
  });

  it('says so when Google cannot be reached', async () => {
    const fresh = await startApp(
      {
        DATABASE_URL: databaseUrl,
        PUBLIC_URL: 'http://localhost:8090',
        GOOGLE_CLIENT_ID: CLIENT_ID,
        GOOGLE_CLIENT_SECRET: 'secret',
      },
      { oidcFetch: google.fetch },
    );
    google.reachable = false;
    try {
      const res = await fresh.app.inject({ method: 'GET', url: '/api/auth/google/start' });
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe('/?auth_error=unavailable');
    } finally {
      google.reachable = true;
      await fresh.close();
    }
  });
});
