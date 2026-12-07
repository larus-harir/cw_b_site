CREATE TABLE r2_usage (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  bytes INTEGER NOT NULL DEFAULT 0,
  objects INTEGER NOT NULL DEFAULT 0,
  pending_bytes INTEGER NOT NULL DEFAULT 0,
  pending_objects INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  measured_at TEXT
);
INSERT INTO r2_usage(singleton) VALUES (1);
