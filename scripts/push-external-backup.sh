#!/usr/bin/env bash
set -euo pipefail
umask 077
source_directory="$1"
object="$2"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
: "${CW_AGE_RECIPIENT:?age 공개 키가 필요합니다}"
[[ "${CW_S3_ENDPOINT:-}" == https://* && "${CW_S3_PREFIX:-}" == s3://* ]]
destination="${CW_S3_PREFIX%/}/$object"
mkfifo "$scratch/ciphertext"
sha256sum "$scratch/ciphertext" > "$scratch/expected" &
hash_pid=$!
# tar and ciphertext stream through the uploader without a second copy on runner disk.
if ! tar -C "$(dirname "$source_directory")" -cf - "$(basename "$source_directory")" |
  age -r "$CW_AGE_RECIPIENT" | tee "$scratch/ciphertext" |
  aws --endpoint-url "$CW_S3_ENDPOINT" s3 cp - "$destination" --only-show-errors; then
  wait "$hash_pid" || true
  exit 1
fi
wait "$hash_pid"
expected="$(cut -d ' ' -f1 < "$scratch/expected")"
actual="$(aws --endpoint-url "$CW_S3_ENDPOINT" s3 cp "$destination" - --only-show-errors | sha256sum | cut -d ' ' -f1)"
test "$expected" = "$actual"
printf '%s  %s\n' "$expected" "$object" |
  aws --endpoint-url "$CW_S3_ENDPOINT" s3 cp - "$destination.sha256" --only-show-errors
