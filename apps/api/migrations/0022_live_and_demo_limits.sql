-- Revalidate only this user's streams. Do not send credentials over NOTIFY.
CREATE FUNCTION credential_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('gameweld_events', json_build_object('recheck', OLD.user_id)::text);
  RETURN OLD;
END
$$;
CREATE TRIGGER session_changed AFTER DELETE OR UPDATE OF expires_at, token_hash, user_id ON sessions
  FOR EACH ROW EXECUTE FUNCTION credential_changed();
CREATE TRIGGER api_token_changed AFTER DELETE OR UPDATE OF user_id, token_hash ON api_tokens
  FOR EACH ROW EXECUTE FUNCTION credential_changed();

-- A pending upload accounts for bytes until publication or successful cleanup.
ALTER TABLE attachment_cleanup ADD COLUMN demo_bytes bigint NOT NULL DEFAULT 0 CHECK (demo_bytes >= 0);
CREATE FUNCTION reserve_demo_bytes(key text, amount bigint, quota bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  used bigint;
BEGIN
  -- The SELECT after acquiring the lock sees the previous writer's commit.
  PERFORM pg_advisory_xact_lock(727003);
  SELECT (SELECT coalesce(sum(a.size_bytes),0) FROM attachments a JOIN projects p ON p.id=a.project_id WHERE p.demo)
       + (SELECT coalesce(sum(demo_bytes),0) FROM attachment_cleanup)
    INTO used;
  IF amount < 0 OR used + amount > quota THEN RETURN false; END IF;
  UPDATE attachment_cleanup SET demo_bytes=demo_bytes+amount WHERE storage_key=key;
  RETURN FOUND;
END
$$;

-- Deleted originals waiting for disk cleanup still consume space.
CREATE OR REPLACE FUNCTION queue_attachment_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO attachment_cleanup (storage_key, demo_bytes)
  VALUES (OLD.storage_key, CASE WHEN (SELECT demo FROM projects WHERE id=OLD.project_id) THEN OLD.size_bytes ELSE 0 END);
  RETURN OLD;
END
$$;
