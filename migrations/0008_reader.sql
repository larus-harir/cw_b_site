CREATE TABLE reader_books (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL,
  project_id TEXT REFERENCES records(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE reader_editions (
  id TEXT PRIMARY KEY, book_id TEXT NOT NULL, metadata TEXT NOT NULL CHECK(json_valid(metadata)),
  version TEXT NOT NULL, layout TEXT NOT NULL CHECK(json_valid(layout)),
  byte_size INTEGER NOT NULL CHECK(byte_size>0), digest TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX reader_editions_book ON reader_editions(book_id);

CREATE TABLE reader_positions (
  edition_id TEXT PRIMARY KEY, book_id TEXT NOT NULL, version TEXT NOT NULL,
  chapter TEXT NOT NULL, paragraph INTEGER NOT NULL CHECK(paragraph>=0), updated_at TEXT NOT NULL
);
CREATE INDEX reader_positions_book ON reader_positions(book_id, updated_at DESC);

CREATE TABLE reader_preferences (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  value TEXT NOT NULL CHECK(json_valid(value))
);

CREATE TABLE reader_marks (
  id TEXT PRIMARY KEY, book_id TEXT NOT NULL, edition_id TEXT NOT NULL, version TEXT NOT NULL,
  chapter TEXT NOT NULL, paragraph INTEGER NOT NULL CHECK(paragraph>=0),
  start INTEGER NOT NULL CHECK(start>=0), end INTEGER NOT NULL CHECK(end>=start),
  quote TEXT NOT NULL, before_text TEXT NOT NULL, after_text TEXT NOT NULL,
  style TEXT NOT NULL CHECK(style IN ('highlight','underline','note','bookmark')),
  type TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX reader_marks_edition_chapter ON reader_marks(edition_id, chapter, paragraph, start);
CREATE INDEX reader_marks_book_recent ON reader_marks(book_id, updated_at DESC);

CREATE TABLE reader_links (
  mark_id TEXT NOT NULL REFERENCES reader_marks(id) ON DELETE CASCADE,
  note_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  PRIMARY KEY(mark_id,note_id)
);
CREATE INDEX reader_links_note ON reader_links(note_id);
