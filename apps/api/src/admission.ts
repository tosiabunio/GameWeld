import type { ProjectRole } from '@gameweld/domain';
import { recordActivity } from './activity.ts';
import { withTransaction, type Db, type Queryable } from './db.ts';
import type { OidcClaims } from './oidc.ts';

export type Refusal = 'not_invited' | 'email_unverified' | 'account_conflict' | 'mailbox_required';

export type Admission = { userId: string } | { refused: Refusal; email: string | null };

/** Match an address for an immediate grant only while it belongs to a single account
 * whose provider hosts the mailbox. Hold the contact stable until the grant commits. */
export async function invitationRecipient(tx: Queryable, email: string): Promise<string | null> {
  const { rows } = await tx.query<{ id: string; email_needs_confirmation: boolean }>(
    'SELECT id, email_needs_confirmation FROM users WHERE lower(email) = $1 FOR NO KEY UPDATE',
    [email],
  );
  return rows.length === 1 && !rows[0]!.email_needs_confirmation ? rows[0]!.id : null;
}

/** A provider and subject identify an account. A verified mailbox can claim invitations,
 * never an existing account. A change of address must retire the old invitation address too. */
export async function admit(
  db: Db,
  provider: string,
  claims: OidcClaims,
  initialAdminEmail: string | null,
  mailboxCodeHash?: string,
): Promise<Admission> {
  const email = claims.emailVerified ? claims.email : null;
  return withTransaction(db, async (tx) => {
    // Serialize the short admission decisions, including two first sign-ins and admin bootstrap.
    await tx.query('SELECT pg_advisory_xact_lock(727002)');
    const {
      rows: [known],
    } = await tx.query<{ id: string; email: string | null; original: boolean }>(
      `SELECT u.id, lower(u.email) AS email,
              NOT EXISTS (SELECT 1 FROM identities earlier WHERE earlier.user_id = u.id
                           AND (earlier.provider, earlier.subject) <> (i.provider, i.subject)
                           AND earlier.created_at <= i.created_at) AS original
         FROM identities i JOIN users u ON u.id = i.user_id
        WHERE i.provider = $1 AND i.subject = $2 FOR NO KEY UPDATE OF u`,
      [provider, claims.subject],
    );
    // Earlier releases automatically attached secondary identities by address.
    if (known && !known.original) return { refused: 'account_conflict', email: null };

    const hosted =
      provider === 'google' && (!!email?.endsWith('@gmail.com') || !!claims.hostedDomain);
    let confirmed = false;
    if (email) {
      const other = await tx.query(
        'SELECT 1 FROM users WHERE lower(email) = $1 AND id IS DISTINCT FROM $2::uuid',
        [email, known?.id ?? null],
      );
      if (other.rowCount) {
        if (known) await tx.query('UPDATE users SET email = NULL WHERE id = $1', [known.id]);
        return { refused: 'account_conflict', email: null };
      }
      // Google may have verified third-party mail years ago. A fresh code proves control
      // now. Consume it atomically, only for the address in the verified ID token.
      confirmed = hosted;
      if (!confirmed && mailboxCodeHash) {
        const used = await tx.query(
          'DELETE FROM mailbox_codes WHERE email = $1 AND code_hash = $2 AND expires_at > now()',
          [email, mailboxCodeHash],
        );
        confirmed = !!used.rowCount;
      }
    }

    let userId: string;
    if (known) {
      userId = known.id;
      // A returning subject keeps access to its own work even without a verified mailbox.
      // An unchanged contact alone cannot redeem invitations or bootstrap an admin.
      const contact = confirmed || email === known.email ? email : null;
      await tx.query(
        `UPDATE users SET email = $2, email_needs_confirmation = $3 WHERE id = $1
           AND (email, email_needs_confirmation) IS DISTINCT FROM ($2::text, $3::boolean)`,
        [userId, contact, !hosted],
      );
      await tx.query('UPDATE identities SET email = $3 WHERE provider = $1 AND subject = $2', [
        provider,
        claims.subject,
        email,
      ]);
      if (email && !confirmed && (known.email !== email || mailboxCodeHash))
        return { refused: 'mailbox_required', email: null };
    } else {
      if (!email) return { refused: 'email_unverified', email: claims.email };
      const invited = await tx.query(
        `SELECT 1 FROM project_invitations WHERE email = $1
         UNION ALL SELECT 1 FROM instance_invitations WHERE email = $1`,
        [email],
      );
      if (!invited.rowCount && email !== initialAdminEmail)
        return { refused: 'not_invited', email };
      if (!confirmed) return { refused: 'mailbox_required', email: null };
      const created = await tx.query<{ id: string }>(
        'INSERT INTO users (display_name, email, email_needs_confirmation) VALUES ($1, $2, $3) RETURNING id',
        [claims.name ?? email.split('@')[0]!, email, !hosted],
      );
      userId = created.rows[0]!.id;
      await tx.query(
        'INSERT INTO identities (provider, subject, user_id, email) VALUES ($1, $2, $3, $4)',
        [provider, claims.subject, userId, email],
      );
    }

    if (confirmed && email) {
      await claimInvitations(tx, userId, email);
      await claimInstanceInvitation(tx, userId, email);
      if (email === initialAdminEmail)
        await tx.query(
          `UPDATE users SET is_admin = true
            WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin)`,
          [userId],
        );
    }
    return { userId };
  });
}

/** Turns every pending invitation for the address into a membership of that user. */
export async function claimInvitations(
  tx: Queryable,
  userId: string,
  email: string,
): Promise<void> {
  const invitations = await tx.query<{
    project_id: string;
    roles: ProjectRole[];
    can_accept: boolean;
    invited_by: string | null;
  }>(
    `DELETE FROM project_invitations WHERE email = $1
     RETURNING project_id, roles::text[] AS roles, can_accept, invited_by`,
    [email],
  );
  for (const inv of invitations.rows) {
    const inserted = await tx.query(
      `INSERT INTO project_memberships (project_id, user_id, roles, can_accept)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [inv.project_id, userId, inv.roles, inv.can_accept],
    );
    if (!inserted.rowCount) continue;
    await recordActivity(tx, {
      projectId: inv.project_id,
      actorId: inv.invited_by,
      action: 'member.added',
      entityType: 'user',
      entityId: userId,
      next: { roles: inv.roles, canAccept: inv.can_accept, invited: true },
    });
  }
}

/** Turns an admin's invitation for the address into admin or the right to create projects. */
export async function claimInstanceInvitation(
  tx: Queryable,
  userId: string,
  email: string,
): Promise<void> {
  await tx.query(
    `WITH inv AS (DELETE FROM instance_invitations WHERE email = $2
                  RETURNING is_admin, can_create_projects)
     UPDATE users u SET is_admin = u.is_admin OR inv.is_admin,
                        can_create_projects = u.can_create_projects OR inv.can_create_projects
       FROM inv WHERE u.id = $1`,
    [userId, email],
  );
}
