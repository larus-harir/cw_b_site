#!/usr/bin/env bash
set -euo pipefail
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export CW_WORKER_SECRETS_FILE="$scratch/worker-secrets.json"
export GITHUB_OUTPUT="${GITHUB_OUTPUT:-$scratch/provision-results}"
node scripts/provision-production.mjs
npx wrangler d1 migrations apply DB --config wrangler.production.json --remote
if grep -qx 'created=true' "$GITHUB_OUTPUT"; then
  npx wrangler d1 execute DB --config wrangler.production.json --remote --json \
    --command "SELECT (SELECT count(*) FROM records WHERE kind='goal' AND year=2027) AS goals, (SELECT count(*) FROM study_projects WHERE goal_id IS NOT NULL) AS studies, (SELECT public_enabled FROM settings) AS public_enabled" |
    node --input-type=module -e 'import assert from "node:assert/strict"; import {readFileSync} from "node:fs"; const [query] = JSON.parse(readFileSync(0, "utf8")); assert.deepEqual(query.results[0], {goals: 14, studies: 3, public_enabled: 0}); console.log("2027년 초기 목표 및 공개 기본값 검증 완료");'
fi
npx wrangler deploy --config wrangler.production.json --secrets-file "$CW_WORKER_SECRETS_FILE"
if [[ "$GITHUB_OUTPUT" == "$scratch/provision-results" ]]; then
  CW_HOST="$(sed -n 's/^host=//p' "$GITHUB_OUTPUT")" CW_AUTH_MODE="$(sed -n 's/^auth=//p' "$GITHUB_OUTPUT")" node scripts/smoke-production.mjs
fi
