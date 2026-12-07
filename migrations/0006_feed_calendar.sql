CREATE TABLE publication_details (
  slug TEXT PRIMARY KEY REFERENCES publications(slug) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('writing','review','photo','album','study_project','study_note','goal','space_entry')),
  work_title TEXT,
  work_type TEXT,
  creator TEXT
);

CREATE TABLE publication_images (
  slug TEXT NOT NULL REFERENCES publications(slug) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 19),
  image_key TEXT NOT NULL UNIQUE CHECK(image_key LIKE 'published/%'),
  asset_id TEXT NOT NULL,
  PRIMARY KEY(slug, position),
  UNIQUE(slug, asset_id)
);

CREATE TRIGGER publication_image_delete
AFTER DELETE ON publication_images
BEGIN
  INSERT OR IGNORE INTO publication_cleanup VALUES (OLD.image_key, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;

CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
  start_on TEXT NOT NULL,
  end_on TEXT NOT NULL CHECK(end_on >= start_on),
  start_time TEXT,
  end_time TEXT,
  location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  related_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(start_time IS NOT NULL OR end_time IS NULL),
  CHECK(start_on <> end_on OR end_time IS NULL OR start_time <= end_time)
);
CREATE INDEX calendar_events_dates ON calendar_events(start_on, end_on, start_time, id);

UPDATE settings SET sections=json_insert(sections, '$[#]', 'calendar_today', '$[#]', 'calendar_upcoming', '$[#]', 'calendar_mini')
WHERE NOT EXISTS (SELECT 1 FROM json_each(settings.sections) WHERE value LIKE 'calendar_%');
