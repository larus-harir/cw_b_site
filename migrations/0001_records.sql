PRAGMA foreign_keys = ON;

CREATE TABLE years (
  year INTEGER PRIMARY KEY CHECK(year BETWEEN 1900 AND 9999)
);
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE(space, name)
);
CREATE TABLE tags (name TEXT PRIMARY KEY);
CREATE TABLE records (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('memo','writing','study_project','study_note','source','work','review','photo','album','goal','reflection','goal_log','tracker','entry','scripture','project','space','space_entry')),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  year INTEGER REFERENCES years(year),
  happened_on TEXT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
  favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX records_kind_live ON records(kind, deleted_at, updated_at DESC);
CREATE INDEX records_year_live ON records(year, deleted_at, updated_at DESC);
CREATE INDEX records_recent ON records(deleted_at, pinned DESC, updated_at DESC);
CREATE TABLE record_versions (
  record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  PRIMARY KEY(record_id, version)
);
CREATE TABLE record_tags (
  record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  tag TEXT NOT NULL REFERENCES tags(name) ON DELETE CASCADE,
  PRIMARY KEY(record_id, tag)
);
CREATE INDEX record_tags_tag ON record_tags(tag);
CREATE TABLE record_links (
  source_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  CHECK(source_id <> target_id),
  PRIMARY KEY(source_id, target_id)
);
CREATE INDEX record_links_target ON record_links(target_id);
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size > 0),
  digest TEXT NOT NULL UNIQUE,
  thumbnail INTEGER NOT NULL DEFAULT 0 CHECK(thumbnail IN (0,1)),
  created_at TEXT NOT NULL,
  gc_at TEXT
);
CREATE TABLE record_assets (
  record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  position INTEGER NOT NULL,
  PRIMARY KEY(record_id, asset_id)
);
CREATE INDEX record_assets_asset ON record_assets(asset_id);
CREATE TABLE album_items (
  album_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  PRIMARY KEY(album_id, photo_id),
  UNIQUE(album_id, position)
);
CREATE INDEX album_items_photo ON album_items(photo_id);

CREATE TABLE writings (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  stage TEXT
);

CREATE TABLE study_projects (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  topic TEXT,
  objective TEXT,
  start_on TEXT,
  end_on TEXT,
  status TEXT,
  pages REAL,
  total REAL,
  goal_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX study_projects_goal_id ON study_projects(goal_id);

CREATE TABLE study_notes (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  topic TEXT,
  source_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX study_notes_project_id ON study_notes(project_id);
CREATE INDEX study_notes_source_id ON study_notes(source_id);

CREATE TABLE study_sources (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  author TEXT,
  edition TEXT,
  pages TEXT,
  url TEXT
);
CREATE INDEX study_sources_project_id ON study_sources(project_id);

CREATE TABLE media_items (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  creator TEXT,
  release_year REAL,
  genre TEXT,
  url TEXT,
  status TEXT,
  credits TEXT
);

CREATE TABLE media_reviews (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  work_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  rating REAL,
  highlight TEXT,
  repeat_view TEXT
);
CREATE INDEX media_reviews_work_id ON media_reviews(work_id);

CREATE TABLE photos (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  location TEXT,
  camera TEXT,
  lens TEXT,
  film TEXT,
  iso REAL
);

CREATE TABLE photo_albums (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  album_type TEXT,
  cover_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX photo_albums_cover_id ON photo_albums(cover_id);

CREATE TABLE goals (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  status TEXT,
  method TEXT,
  current REAL,
  target REAL,
  progress REAL,
  position REAL,
  completed_on TEXT,
  reason TEXT
);

CREATE TABLE goal_logs (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  goal_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  value REAL
);
CREATE INDEX goal_logs_goal_id ON goal_logs(goal_id);

CREATE TABLE trackers (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  tracker_type TEXT,
  unit TEXT,
  target REAL,
  goal_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX trackers_goal_id ON trackers(goal_id);

CREATE TABLE tracker_entries (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  tracker_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  value REAL
);
CREATE INDEX tracker_entries_tracker_id ON tracker_entries(tracker_id);

CREATE TABLE scripture_progress (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  book TEXT,
  chapter REAL,
  goal_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX scripture_progress_goal_id ON scripture_progress(goal_id);

CREATE TABLE personal_projects (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  status TEXT,
  url TEXT,
  goal_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX personal_projects_goal_id ON personal_projects(goal_id);

CREATE TABLE spaces (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  icon TEXT,
  show_home TEXT
);

CREATE TABLE space_entries (
  record_id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  space_id TEXT REFERENCES records(id) ON DELETE SET NULL
);
CREATE INDEX space_entries_space_id ON space_entries(space_id);

CREATE TABLE settings (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  sections TEXT NOT NULL CHECK(json_valid(sections)),
  public_enabled INTEGER NOT NULL DEFAULT 0 CHECK(public_enabled IN (0,1))
);
INSERT INTO settings VALUES (1, '["yearly","recent","study","culture","photography","favorites","spaces"]', 0);

-- Public handlers only query this snapshot and the public object namespace.
CREATE TABLE publications (
  slug TEXT PRIMARY KEY,
  record_id TEXT NOT NULL UNIQUE REFERENCES records(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('writing','review','photo')),
  visibility TEXT NOT NULL CHECK(visibility IN ('public','unlisted')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_key TEXT,
  published_at TEXT NOT NULL
);
CREATE INDEX publications_list ON publications(visibility, published_at DESC);
CREATE TABLE backup_logs (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK(channel IN ('daily','external','manual','restore')),
  status TEXT NOT NULL CHECK(status IN ('success','failure')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX backup_logs_latest ON backup_logs(channel, created_at DESC);
CREATE TABLE write_guard (ok INTEGER NOT NULL CHECK(ok = 1));
