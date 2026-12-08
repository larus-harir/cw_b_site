"""Verify a portable export, then create a new SQLite DB and an object tree."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3
import tempfile


def verified_data(root):
    manifest = json.loads((root / "manifest.json").read_text())
    if manifest.get("format") != "cw_b_site" or manifest.get("version") != 1:
        raise ValueError("지원하지 않는 백업 형식")
    expected = manifest["files"]
    actual = {item.relative_to(root).as_posix() for item in root.rglob("*") if item.is_file()}
    if actual != set(expected) | {"manifest.json"}:
        raise ValueError("백업 파일 목록 불일치")
    for relative, entry in expected.items():
        path = root / relative
        if not path.resolve().is_relative_to(root.resolve()) or path.is_symlink():
            raise ValueError("백업 경로 검증 실패")
        with path.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        if path.stat().st_size != entry["bytes"] or digest != entry["sha256"]:
            raise ValueError("백업 파일 체크섬 불일치")
    return json.loads((root / "database/records.json").read_text()), expected


def sql_literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "CAST(X'" + value.encode("utf-8").hex() + "' AS TEXT)"


def write_import(db, tables, destination):
    """Build a single import for a new, unmigrated D1."""
    with destination.open("x", encoding="utf-8") as output:
        output.write("PRAGMA defer_foreign_keys=ON;\n")
        output.write("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, "
                     "applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);\n")
        schemas = ("0001_records.sql", *extra_schemas)
        for migration in schemas:
            output.write((migrations / migration).read_text())
            output.write("\n")
        output.write("DELETE FROM settings;\n")
        for table in tables:
            cursor = db.execute(f'SELECT * FROM "{table}"')
            columns = ",".join(f'"{entry[0]}"' for entry in cursor.description)
            for row in cursor:
                values = ",".join(map(sql_literal, row))
                output.write(f'INSERT INTO "{table}" ({columns}) VALUES ({values});\n')
        for migration in sorted((*schemas, "0002_initial_data.sql")):
            output.write("INSERT INTO d1_migrations(name) VALUES (" + sql_literal(migration) + ");\n")


migrations = Path(__file__).resolve().parent.parent / "migrations"
extra_schemas = ("0003_passkeys.sql", "0004_publication_cleanup.sql", "0005_r2_usage.sql", "0006_feed_calendar.sql", "0007_public_boundary_and_dashboard.sql", "0008_reader.sql")
new_tables = {"publication_details", "publication_images", "calendar_events"}



def restore_records(db, data):
    db.executescript((migrations / "0001_records.sql").read_text())
    for migration in extra_schemas:
        db.executescript((migrations / migration).read_text())
    db.execute("BEGIN")
    db.execute("PRAGMA defer_foreign_keys=ON")
    db.execute("DELETE FROM settings")
    table_names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")} - {"write_guard", "owner_passkeys", "owner_sessions", "owner_used_challenges", "publication_cleanup", "r2_usage"}
    if new_tables.isdisjoint(data):
        data.update({table: [] for table in sorted(new_tables)})
    reader_tables = {name for name in table_names if name.startswith("reader_")}
    if reader_tables.isdisjoint(data):
        data.update({table: [] for table in sorted(reader_tables)})
    if set(data) != table_names:
        raise ValueError("DB 테이블 불일치")
    for table, rows in data.items():
        cols = [row[1] for row in db.execute(f'PRAGMA table_info("{table}")')]
        sql = f'INSERT INTO "{table}" (' + ",".join(f'"{col}"' for col in cols) + ") VALUES (" + ",".join("?" for _ in cols) + ")"
        for row in rows:
            for column in {"settings": ("public_home", "focus_year"), "publications": ("restricted_at",)}.get(table, ()):
                row.setdefault(column, None)
            if set(row) != set(cols):
                raise ValueError("DB 열 불일치")
            db.execute(sql, [row[col] for col in cols])
    db.execute("UPDATE settings SET public_enabled=0")
    db.execute("""UPDATE publications SET restricted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE restricted_at IS NULL AND NOT EXISTS(
            SELECT 1 FROM records r LEFT JOIN publication_details d ON d.slug=publications.slug
            WHERE r.id=publications.record_id AND r.deleted_at IS NULL
              AND r.kind IN ('writing','review','photo','album','study_project','study_note')
              AND r.kind=coalesce(d.kind,publications.kind))""")
    if db.execute("PRAGMA foreign_key_check").fetchall():
        raise ValueError("외래 키 검증 실패")


def restore(root, destination, verify_only):
    data, files = verified_data(root)
    required = {}
    for asset in data["assets"]:
        key = f"private/{asset['id']}"
        required[key] = asset["digest"]
        if files.get("assets/" + key, {}).get("bytes") != asset["size"]:
            raise ValueError("원본 바이트 수 불일치")
        if asset["thumbnail"]:
            required[f"thumb/{asset['id']}"] = None
    for item in (*data["publications"], *data.get("publication_images", [])):
        if item["image_key"]:
            if not item["image_key"].startswith("published/"):
                raise ValueError("공개 이미지 경로가 올바르지 않음")
            required[item["image_key"]] = None
    for edition in data.get("reader_editions", []):
        key = f"reader/{edition['id']}"
        required[key] = edition["digest"]
        if files.get("assets/" + key, {}).get("bytes") != edition["byte_size"]:
            raise ValueError("판본 파일 바이트 수 불일치")
    for key, digest in required.items():
        if not re.fullmatch(r"(private|thumb|published|reader)/[\da-f-]{36}", key):
            raise ValueError("객체 식별자가 올바르지 않음")
        entry = files.get("assets/" + key)
        if not entry or digest and entry["sha256"] != digest:
            raise ValueError("DB와 백업 객체의 연결이 올바르지 않음")
    if verify_only:
        with sqlite3.connect(":memory:") as db:
            restore_records(db, data)
        print(f"검증 완료: 기록 {len(data['records'])}개, 객체 {len(required)}개")
        return
    if destination.exists():
        raise FileExistsError("복원 대상은 새 경로여야 합니다")
    destination.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".cw-restore-", dir=destination.parent))
    try:
        database = staging / "database.sqlite"
        with sqlite3.connect(database) as db:
            restore_records(db, data)
            write_import(db, data, staging / "cloudflare-import.sql")
        for key in required:
            target = staging / "objects" / key
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / "assets" / key, target)
        staging.rename(destination)
    except Exception:
        shutil.rmtree(staging)
        raise
    print(f"복원 완료: 기록 {len(data['records'])}개, 객체 {len(required)}개")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("backup", type=Path)
    parser.add_argument("new_directory", nargs="?", type=Path)
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    if not args.verify_only and args.new_directory is None:
        parser.error("새 복원 디렉터리가 필요합니다")
    restore(args.backup, args.new_directory, args.verify_only)
