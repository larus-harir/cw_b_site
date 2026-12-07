INSERT INTO publications(slug, record_id, kind, visibility, title, body, image_key, published_at)
SELECT 'beeffeed-0000-4000-8000-000000000027', id, 'writing', 'public', '비공개 전환 QA', '보존할 스냅샷 본문',
  NULL, '2026-12-01T00:00:00.000Z' FROM records WHERE kind='goal' ORDER BY id LIMIT 1;
INSERT INTO publication_details(slug, kind) VALUES ('beeffeed-0000-4000-8000-000000000027','goal');
