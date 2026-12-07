CREATE TABLE publication_cleanup (
  image_key TEXT PRIMARY KEY,
  queued_at TEXT NOT NULL
);
CREATE INDEX publication_cleanup_age ON publication_cleanup(queued_at);

CREATE TRIGGER publication_queue_replaced_image
AFTER UPDATE OF image_key ON publications
WHEN OLD.image_key IS NOT NULL AND OLD.image_key IS NOT NEW.image_key
BEGIN
  INSERT OR IGNORE INTO publication_cleanup VALUES (OLD.image_key, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TRIGGER publication_queue_withdrawn_image
AFTER DELETE ON publications
WHEN OLD.image_key IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO publication_cleanup VALUES (OLD.image_key, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
