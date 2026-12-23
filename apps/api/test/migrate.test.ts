import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createPool } from '../src/db.ts';
import { currentVersion, migrate } from '../src/migrate.ts';

describe('migration runner', () => {
  it('retires stale contacts and revokes credentials only on merged accounts during upgrade', async () => {
    const db = createPool(process.env.TEST_DATABASE_URL!);
    const tx = await db.connect();
    try {
      await tx.query('BEGIN');
      await tx.query('CREATE SCHEMA mailbox_upgrade');
      await tx.query('SET LOCAL search_path TO mailbox_upgrade, public');
      const apply = async (version: string) =>
        tx.query(await readFile(new URL(`../migrations/${version}.sql`, import.meta.url), 'utf8'));
      await apply('0001_mvp_schema');
      await apply('0009_notifications');
      await apply('0013_api_tokens');
      await tx.query(`
        INSERT INTO users (display_name, email) VALUES
          ('renamed', 'old@example.com'), ('merged', 'merged@example.com'), ('regular', 'regular@gmail.com');
        INSERT INTO identities (provider, subject, user_id, email)
          SELECT 'google', display_name, id, CASE WHEN display_name = 'renamed' THEN 'new@example.com' ELSE email END FROM users;
        INSERT INTO identities (provider, subject, user_id, email)
          SELECT 'google', 'other', id, email FROM users WHERE display_name = 'merged';
        INSERT INTO sessions (token_hash, user_id, expires_at) SELECT display_name, id, now() + interval '1 day' FROM users;
        INSERT INTO api_tokens (user_id, name, token_hash, access) SELECT id, 'test', display_name, 'read' FROM users;
      `);
      await apply('0020_mailbox_confirmation');
      expect(
        (await tx.query('SELECT email, email_needs_confirmation FROM users ORDER BY display_name'))
          .rows,
      ).toEqual([
        { email: 'merged@example.com', email_needs_confirmation: true },
        { email: 'regular@gmail.com', email_needs_confirmation: false },
        { email: null, email_needs_confirmation: false },
      ]);
      for (const table of ['sessions', 'api_tokens']) {
        expect(
          (await tx.query(`SELECT token_hash FROM ${table} ORDER BY token_hash`)).rows,
        ).toEqual([{ token_hash: 'regular' }, { token_hash: 'renamed' }]);
      }
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
      await db.end();
    }
  });

  it('is idempotent and reports the current version', async () => {
    const db = createPool(process.env.TEST_DATABASE_URL!);
    try {
      const again = await migrate(db);
      expect(again.applied).toEqual([]);
      expect(again.current).toBe('0022_live_and_demo_limits');
      expect(await currentVersion(db)).toBe('0022_live_and_demo_limits');
    } finally {
      await db.end();
    }
  });
});
