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


def restore(root, destination, verify_only):
    data, files = verified_data(root)
    required = {}
    for asset in data["assets"]:
        required[f"private/{asset['id']}"] = asset["digest"]
        if asset["thumbnail"]:
            required[f"thumb/{asset['id']}"] = None
    for item in data["publications"]:
        if item["image_key"]:
            required[item["image_key"]] = None
    for key, digest in required.items():
        if not re.fullmatch(r"(private|thumb|published)/[\da-f-]{36}", key):
            raise ValueError("객체 식별자가 올바르지 않음")
        entry = files.get("assets/" + key)
        if not entry or digest and entry["sha256"] != digest:
            raise ValueError("DB와 백업 객체의 연결이 올바르지 않음")
    if verify_only:
        print(f"검증 완료: 기록 {len(data['records'])}개, 객체 {len(required)}개")
        return
    if destination.exists():
        raise FileExistsError("복원 대상은 새 경로여야 합니다")
    destination.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=".cw-restore-", dir=destination.parent))
    try:
        database = staging / "database.sqlite"
        with sqlite3.connect(database) as db:
            migrations = Path(__file__).resolve().parent.parent / "migrations"
            db.executescript((migrations / "0001_records.sql").read_text())
            db.execute("BEGIN")
            db.execute("PRAGMA defer_foreign_keys=ON")
            db.execute("DELETE FROM settings")
            table_names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")} - {"write_guard"}
            if set(data) != table_names:
                raise ValueError("DB 테이블 불일치")
            for table, rows in data.items():
                cols = [row[1] for row in db.execute(f'PRAGMA table_info("{table}")')]
                sql = f'INSERT INTO "{table}" (' + ",".join(f'"{col}"' for col in cols) + ") VALUES (" + ",".join("?" for _ in cols) + ")"
                for row in rows:
                    if set(row) != set(cols):
                        raise ValueError("DB 열 불일치")
                    db.execute(sql, [row[col] for col in cols])
            db.execute("UPDATE settings SET public_enabled=0")
            if db.execute("PRAGMA foreign_key_check").fetchall():
                raise ValueError("외래 키 검증 실패")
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
