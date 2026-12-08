#!/usr/bin/env bash
set -euo pipefail
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
config=wrangler.production.json
bucket="$(node --input-type=module -e 'import {readFileSync} from "node:fs"; process.stdout.write(JSON.parse(readFileSync(process.argv[1])).r2_buckets[0].bucket_name);' "$config")"
name="deploy-$(node -p 'crypto.randomUUID()').sql"
object="$bucket/backups/daily/$name"
available_tables="$(npx wrangler d1 execute DB --config "$config" --remote --json   --command "SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'reader_%'")"
export CW_BACKUP_HAS_READER="$(node -e 'console.log(JSON.parse(process.argv[1])[0].results.length > 0 ? "yes" : "no")' "$available_tables")"
mapfile -t tables < <(node --input-type=module -e 'import {readFileSync} from "node:fs"; console.log(JSON.parse(readFileSync("shared/backup-tables.json","utf8")).filter(name => process.env.CW_BACKUP_HAS_READER === "yes" || !name.startsWith("reader_")).join("\n"))')
test "${#tables[@]}" -gt 0
# The export log can contain a presigned link to private data.
if ! npx wrangler d1 export DB --config "$config" --remote --output "$scratch/snapshot.sql" --table "${tables[@]}" > "$scratch/export.log" 2>&1; then
  echo '::error::운영 D1 백업 내보내기에 실패했습니다.'
  exit 1
fi
test -s "$scratch/snapshot.sql"
python3 - "$scratch/snapshot.sql" <<'PY'
import sqlite3, sys
from pathlib import Path
db = sqlite3.connect(':memory:')
db.executescript(Path(sys.argv[1]).read_text())
assert db.execute('PRAGMA foreign_key_check').fetchall() == []
assert db.execute('SELECT count(*) FROM settings').fetchone() == (1,)
assert db.execute('SELECT count(*) FROM sqlite_schema WHERE name LIKE "owner_%"').fetchone() == (0,)
PY
sha256sum "$scratch/snapshot.sql" | cut -d' ' -f1 > "$scratch/checksum"
npx wrangler r2 object put "$object" --config "$config" --remote --file "$scratch/snapshot.sql" --content-type application/sql
npx wrangler r2 object get "$object" --config "$config" --remote --file "$scratch/download.sql"
test "$(sha256sum "$scratch/download.sql" | cut -d' ' -f1)" = "$(cat "$scratch/checksum")"
npx wrangler r2 object put "$object.sha256" --config "$config" --remote --file "$scratch/checksum" --content-type text/plain
npx wrangler d1 execute DB --config "$config" --remote --command "
  INSERT INTO backup_logs(id,channel,status,message,created_at)
    VALUES (lower(hex(randomblob(16))), 'manual','success','운영 D1 백업을 R2에서 다시 내려받아 SHA-256을 확인했습니다.',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
  UPDATE r2_usage SET measured_at=NULL,revision=revision+1 WHERE singleton=1;"
printf '운영 D1 SQL 백업의 외래 키, R2 저장 및 SHA-256 비교 검증 완료\n'
