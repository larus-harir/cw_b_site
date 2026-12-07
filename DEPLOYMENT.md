# 운영 환경 구축

## Cloudflare 구성

1. Cloudflare에 등록된 도메인 또는 기존 도메인의 전용 호스트 이름을 준비합니다. Worker의 기본 `workers.dev` 및 미리보기 도메인은 배포 설정에서 꺼져 있습니다.
2. D1 `cw-b-site`와 R2 Standard 버킷 `cw-b-site-private`를 생성합니다. R2 공개 버킷 URL 및 공개 개발 URL을 끕니다.
3. Zero Trust Access에 Self-hosted 앱을 생성합니다. 운영 호스트의 `/app`과 `/app/*`, `/api/owner/*`를 보호하고 소유자 이메일만 Allow에 넣습니다. 정책에 Bypass를 추가하지 않습니다. `/public`, `/public/*`, `/api/public/*`, 정적 자산은 방문자에게 열어 둡니다. 외부 백업을 연결하면 `/api/backup/*`는 별도 강한 백업 토큰으로 인증합니다.
4. 대시보드나 Wrangler로 Worker 시크릿 `ACCESS_ISSUER` (`https://팀.cloudflareaccess.com`), `ACCESS_AUD` (정확한 Access 앱 AUD), `OWNER_EMAIL`을 등록합니다. 각 경로가 동일한 AUD를 사용하게 합니다. 운영에는 `LOCAL_OWNER`를 설정하지 않습니다.
5. GitHub의 production 환경에 `CLOUDFLARE_ACCOUNT_ID`, `CW_D1_ID`, `CW_HOST` 변수와 최소 권한의 `CLOUDFLARE_API_TOKEN` 시크릿을 구성합니다. 처음에는 Worker와 시크릿을 대시보드로 생성하거나 `wrangler secret put`을 사용합니다. 새 배포를 위해 직접 설정할 때는 아래 명령을 사용합니다.

```sh
# CW_D1_ID와 CW_HOST를 운영 리소스 값으로 설정한 상태에서 실행
node scripts/production-config.mjs
npx wrangler d1 migrations apply DB --config wrangler.production.json --remote
npm run deploy
```

GitHub의 **Deploy to Cloudflare**를 명시적으로 실행하면 빌드, 단위 테스트, 마이그레이션, 배포, 공개 응답 및 익명 API 차단을 확인합니다. 실제 소유자 로그인, 시각적 검증, Cron 상태 및 R2 쓰기 검증은 운영 사이트에서 별도로 확인해야 합니다. 배포 도메인과 운영 권한은 이 저장소에 저장하지 않습니다.

## 요금 및 한도

2026-12-07 Cloudflare 공식 문서에서 확인한 수치입니다. Workers Free는 일일 100,000 요청, 호출당 10ms CPU와 128MB 메모리입니다. D1 Free는 계정 5GB, DB당 500MB, 하루 행 읽기 500만 및 쓰기 10만, Time Travel 7일입니다. R2 Standard의 월간 무료 제공량은 10GB-month, Class A 100만, Class B 1,000만이며 인터넷 egress 요금은 없습니다. 무료 할당량을 초과하는 R2 사용량은 과금될 수 있습니다. 도메인과 외부 백업 저장소 요금은 별도입니다. Access는 사용자 수와 요금제를 운영 전에 확인합니다.

대용량 백업은 객체를 개별 스트리밍하는 운영 스크립트를 사용합니다. 워커의 요금제 한도 안에서 실제 데이터로 백업 성능을 확인하세요. 사진이 늘어나면 저장공간, 백업 크기, 사용량 경보를 검토합니다. 이 프로젝트는 요금제나 결제 수단을 변경하지 않습니다.

- [Workers 제한](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 제한](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 요금 및 할당량](https://developers.cloudflare.com/d1/platform/pricing/)
- [R2 요금](https://developers.cloudflare.com/r2/pricing/)
- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
