#!/usr/bin/env bash
set -euo pipefail
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export CW_WORKER_SECRETS_FILE="$scratch/worker-secrets.json"
export GITHUB_OUTPUT="${GITHUB_OUTPUT:-$scratch/provision-results}"
node scripts/provision-production.mjs
node scripts/provision-r2.mjs
if [[ "${CW_BACKUP_BEFORE:-false}" == true ]] && ! grep -qx 'created=true' "$GITHUB_OUTPUT"; then
  echo '배포 전 운영 D1 스냅샷을 비공개 R2에서 검증합니다.'
  bash scripts/verify-production-backup.sh
fi
npx wrangler d1 migrations apply DB --config wrangler.production.json --remote
npx wrangler d1 execute DB --config wrangler.production.json --remote --json \
  --command "SELECT count(*) AS restricted FROM publications WHERE restricted_at IS NOT NULL" |
  node --input-type=module -e 'import {readFileSync} from "node:fs"; const [query] = JSON.parse(readFileSync(0, "utf8")); console.log("원본과 공개본을 보존한 비공개 전환 건수", query.results[0].restricted);'
if grep -qx 'created=true' "$GITHUB_OUTPUT"; then
  npx wrangler d1 execute DB --config wrangler.production.json --remote --json \
    --command "SELECT (SELECT count(*) FROM records WHERE kind='goal' AND year=2027) AS goals, (SELECT count(*) FROM study_projects WHERE goal_id IS NOT NULL) AS studies, (SELECT public_enabled FROM settings) AS public_enabled" |
    node --input-type=module -e 'import assert from "node:assert/strict"; import {readFileSync} from "node:fs"; const [query] = JSON.parse(readFileSync(0, "utf8")); assert.deepEqual(query.results[0], {goals: 14, studies: 3, public_enabled: 0}); console.log("2027년 초기 목표 및 공개 기본값 검증 완료");'
fi
bucket="$(node --input-type=module -e 'import {readFileSync} from "node:fs"; process.stdout.write(JSON.parse(readFileSync("wrangler.production.json")).r2_buckets[0].bucket_name);')"
smoke_object="$bucket/_cw_deploy_check/$(node -p 'crypto.randomUUID()')"
printf 'cw_b_site storage check\n' > "$scratch/object"
npx wrangler r2 object put "$smoke_object" --config wrangler.production.json --remote --file "$scratch/object" \
  --content-type text/plain
object_status=0
npx wrangler r2 object get "$smoke_object" --config wrangler.production.json --remote --file "$scratch/received" || object_status=$?
if [ "$object_status" = 0 ]; then cmp "$scratch/object" "$scratch/received" || object_status=$?; fi
npx wrangler r2 object delete "$smoke_object" --config wrangler.production.json --remote
test "$object_status" = 0
echo '운영 R2 임시 객체 쓰기, 읽기 및 제거 검증 완료'

if [[ "${CW_PREPARE_ONLY:-false}" == true ]]; then
  echo '운영 DB 및 R2 준비 완료. Worker 배포는 생략했습니다.'
  exit 0
fi
npx wrangler deploy --config wrangler.production.json --secrets-file "$CW_WORKER_SECRETS_FILE"
if [[ "$GITHUB_OUTPUT" == "$scratch/provision-results" ]]; then
  CW_HOST="$(sed -n 's/^host=//p' "$GITHUB_OUTPUT")" CW_AUTH_MODE="$(sed -n 's/^auth=//p' "$GITHUB_OUTPUT")" node scripts/smoke-production.mjs
fi
