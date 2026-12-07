ALTER TABLE publications ADD COLUMN restricted_at TEXT;
ALTER TABLE settings ADD COLUMN public_home TEXT CHECK(public_home IS NULL OR json_valid(public_home));
ALTER TABLE settings ADD COLUMN focus_year INTEGER CHECK(focus_year IS NULL OR focus_year BETWEEN 1900 AND 9999);

UPDATE publications
SET restricted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE restricted_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM records r LEFT JOIN publication_details d ON d.slug=publications.slug
  WHERE r.id=publications.record_id AND r.deleted_at IS NULL
    AND r.kind IN ('writing','review','photo','album','study_project','study_note')
    AND r.kind=coalesce(d.kind,publications.kind)
);
