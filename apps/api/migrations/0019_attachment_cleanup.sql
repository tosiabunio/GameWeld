-- Reserve the immutable key before writing a file. Publishing the attachment cancels
-- its cleanup in the same transaction. Deleting it (including cascades) schedules it again.
CREATE TABLE attachment_cleanup (
  storage_key text PRIMARY KEY,
  retry_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachment_cleanup_due_idx ON attachment_cleanup (retry_at);

CREATE FUNCTION queue_attachment_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO attachment_cleanup (storage_key) VALUES (OLD.storage_key);
  RETURN OLD;
END
$$;
CREATE TRIGGER attachment_deleted AFTER DELETE ON attachments
  FOR EACH ROW EXECUTE FUNCTION queue_attachment_cleanup();
