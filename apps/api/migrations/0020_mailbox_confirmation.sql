-- A code is sent manually to an external mailbox. It grants no access on its own.
CREATE TABLE mailbox_codes (
  email      text PRIMARY KEY CHECK (email = lower(email)),
  code_hash  text NOT NULL,
  expires_at timestamptz NOT NULL
);

-- Earlier versions updated identities.email on rename but still routed invitations
-- to the old users.email. Retire that address until the next verified sign-in.
UPDATE users u SET email = NULL
 WHERE u.email IS NOT NULL AND EXISTS (
   SELECT 1 FROM identities i
    WHERE i.user_id = u.id AND i.provider = 'google'
      AND lower(i.email) IS DISTINCT FROM lower(u.email)
 );
CREATE INDEX users_contact_email_idx ON users (lower(email));

-- Only addresses hosted by the provider can receive new grants immediately.
-- Previous versions never recorded Workspace's hd claim. Recheck on next sign-in.
ALTER TABLE users ADD COLUMN email_needs_confirmation boolean NOT NULL DEFAULT false;
UPDATE users u SET email_needs_confirmation = true
 WHERE lower(u.email) NOT LIKE '%@gmail.com' AND EXISTS (
   SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider = 'google'
 );

-- Old sessions and API tokens identify only the user. On accounts which were merged
-- automatically there is no way to tell which identity received each credential.
DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM identities GROUP BY user_id HAVING count(*) > 1);
DELETE FROM api_tokens WHERE user_id IN (SELECT user_id FROM identities GROUP BY user_id HAVING count(*) > 1);
