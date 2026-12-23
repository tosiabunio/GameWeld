import type { FastifyInstance } from 'fastify';
import { coverKey } from '../covers.ts';
import { withTransaction } from '../db.ts';

/**
 * The queue row is the authority after a lost COMMIT response. A committed upload has
 * removed it, a rolled-back deletion never added it. Lock before checking the attachment
 * so concurrent publishers and other workers cannot race the filesystem operations.
 */
export async function cleanAttachment(app: FastifyInstance, key: string): Promise<void> {
  const { db, storage } = app.ctx;
  try {
    await withTransaction(db, async (tx) => {
      const job = await tx.query(
        'SELECT 1 FROM attachment_cleanup WHERE storage_key = $1 FOR UPDATE SKIP LOCKED',
        [key],
      );
      if (!job.rowCount) return;
      const live = await tx.query('SELECT 1 FROM attachments WHERE storage_key = $1', [key]);
      if (!live.rowCount) {
        try {
          await storage.delete(key);
          await storage.delete(coverKey(key));
        } catch (err) {
          app.log.error({ err, key }, 'attachment cleanup will retry');
          await tx.query(
            "UPDATE attachment_cleanup SET retry_at = now() + interval '5 minutes' WHERE storage_key = $1",
            [key],
          );
          return;
        }
      }
      await tx.query('DELETE FROM attachment_cleanup WHERE storage_key = $1', [key]);
    });
  } catch (err) {
    // Cleanup must neither turn a committed deletion into a 500 nor mask an upload failure.
    app.log.error({ err, key }, 'attachment cleanup deferred');
  }
}

export async function sweepAttachments(app: FastifyInstance): Promise<void> {
  const jobs = await app.ctx.db.query<{ storage_key: string }>(
    'SELECT storage_key FROM attachment_cleanup WHERE retry_at <= now() ORDER BY retry_at LIMIT 100',
  );
  for (const job of jobs.rows) await cleanAttachment(app, job.storage_key);
}

/** Report legacy discrepancies and storage loss. Only the durable queue authorizes deletion.
 * Walk directory entries, not file contents. A day's grace excludes new and in-flight writes. */
export async function inspectAttachments(app: FastifyInstance) {
  const { db, storage } = app.ctx;
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const known = await db.query<{ storage_key: string }>(
    'SELECT storage_key FROM attachments WHERE created_at < $1',
    [new Date(cutoff)],
  );
  const missing = new Set(known.rows.map((row) => row.storage_key));
  const orphans: string[] = [];
  for await (const { key, modified } of storage.originals()) {
    if (missing.delete(key)) continue;
    const timestamp = await modified().catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err;
      return null;
    });
    if (timestamp !== null && timestamp < cutoff) orphans.push(key);
  }
  // A concurrent deletion or a queued cleanup is expected, not a discrepancy.
  if (missing.size || orphans.length) {
    const current = await db.query<{ storage_key: string }>(
      'SELECT storage_key FROM attachments WHERE storage_key = ANY($1::text[])',
      [[...missing]],
    );
    const unmatched = await db.query<{ storage_key: string }>(
      `SELECT key AS storage_key FROM unnest($1::text[]) AS key
       WHERE NOT EXISTS (SELECT 1 FROM attachments WHERE storage_key = key)
         AND NOT EXISTS (SELECT 1 FROM attachment_cleanup WHERE storage_key = key)`,
      [orphans],
    );
    for (const { storage_key } of current.rows)
      app.log.error({ key: storage_key }, 'attachment missing from storage');
    for (const { storage_key } of unmatched.rows)
      app.log.warn({ key: storage_key }, 'unreferenced attachment in storage');
  }
}
