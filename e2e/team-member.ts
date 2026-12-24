import type { BrowserContext } from '@playwright/test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';

const databaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://gameweld:gameweld@localhost:5433/gameweld_test';

/** An account as Google sign-in leaves one; with a context, that context is signed in as it. */
export async function teamMember(
  email: string,
  { admin = false, context = null as BrowserContext | null },
) {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    const user = await db.query<{ id: string }>(
      'INSERT INTO users (display_name, email, is_admin) VALUES ($1, $2, $3) RETURNING id',
      [email.split('@')[0], email, admin],
    );
    const id = user.rows[0]!.id;
    await db.query(
      `INSERT INTO identities (provider, subject, user_id, email) VALUES ('google', $1, $2, $3)`,
      [randomUUID(), id, email],
    );
    if (!context) return;
    const token = randomBytes(32).toString('base64url');
    await db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
      [createHash('sha256').update(token).digest('hex'), id],
    );
    await context.addCookies([{ name: 'gw_session', value: token, url: 'http://localhost:3100' }]);
  } finally {
    await db.end();
  }
}
