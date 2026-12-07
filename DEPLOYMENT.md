# 운영 배포와 비용

## 무료 주소 이용

Cloudflare의 무료 `workers.dev` 운영 주소를 기본으로 사용합니다. 등록된 패스키가 필요해 개인 화면과 API는 익명으로 접근할 수 없습니다. 루트 주소 `/`는 인스타그램 프로필에 연결할 수 있는 읽기 전용 공개 홈페이지입니다. `/public`도 공개 홈페이지로 유지되고 작업실은 `/app`에서 패스키 인증을 요구합니다. 공개 콘텐츠가 아직 없거나 기능이 꺼져 있으면 공개 홈페이지에는 빈 목록이 표시됩니다. 버전 미리보기 주소는 비활성화합니다.

기존 설정은 사용자 도메인과 Cloudflare Access를 전제로 `workers.dev`를 껐습니다. Cloudflare 공식 문서에는 `workers.dev`의 도메인·경로별 Access 구성도 안내되어 있습니다. 계정에 Zero Trust를 별도로 구성하지 않아도 시작할 수 있도록 기본값으로 WebAuthn 패스키를 사용하며, Access 모드는 선택할 수 있습니다. 전체 Worker에 Access를 적용하면 공개 페이지도 가려질 수 있으므로 Access 모드를 쓰는 경우 경로별 정책을 사용합니다. [Workers 주소](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [Worker의 Access 설정](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)

### 처음 한 번의 계정 연결

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 운영에 사용할 계정을 선택합니다. **Workers & Pages**에서 Account ID를 복사합니다. **My Profile → API Tokens → Create Token → Custom token**에서 이 계정에만 적용되는 토큰을 만듭니다. 권한은 **Account → Workers Scripts → Edit**, **Account → D1 → Edit**, **Account → Workers R2 Storage → Edit**입니다. 사용하려는 계정에 R2가 이미 활성화되어 있어야 합니다. Cloudflare가 결제수단 등록을 요구하면 계정 소유자가 직접 확인합니다.
2. [저장소의 Environments 설정](https://github.com/larus-harir/cw_b_site/settings/environments)에서 `production`을 선택하거나 만듭니다. Environment variable에 `CLOUDFLARE_ACCOUNT_ID`, Environment secrets에 `CLOUDFLARE_API_TOKEN`과 `CW_PASSKEY_SETUP_CODE`를 등록합니다. 등록 코드는 신뢰하는 자신의 기기에서 `openssl rand -hex 32`로 생성해 비밀번호 관리자에 보관합니다. 채팅, 이슈, 코드나 워크플로 로그에 값이 기록되지 않게 합니다.
3. [Deploy to Cloudflare](https://github.com/larus-harir/cw_b_site/actions/workflows/deploy.yml)의 **Run workflow → main**을 실행합니다. 필요한 범위에서 운영 D1 `cw-b-site-production`, Standard 비공개 R2 `cw-b-site-private-production`, 무료 주소를 구성합니다. 계정 서브도메인은 기존 이름을 재사용하고 아직 없으면 프로젝트 이름과 계정으로 생성합니다. `CW_WORKERS_SUBDOMAIN` 변수를 사용하면 최초 서브도메인 후보를 바꿀 수 있습니다. 이미 존재하는 계정 서브도메인을 변경하지 않습니다.
4. 성공한 Actions 실행의 **production** 링크에서 운영 주소를 엽니다. `/login`에서 등록 코드를 입력하고 패스키를 처음 등록합니다. 이후에는 등록된 기기의 생체인증, PIN 또는 보안 키로 로그인합니다. **Settings → 로그인 및 복구**에서 동기화된 패스키 또는 예비 보안 키를 준비합니다.

`prepare_only`를 고른 실행은 운영 저장소와 초기 데이터를 준비하고 Worker를 게시하지 않습니다. 패스키 코드를 추가한 뒤 배포할 때는 이 옵션을 끕니다.

워크플로는 R2의 공개 도메인 설정을 검사하고 일일 백업 접두사에만 30일 보존 규칙을 추가합니다. 기존 운영 리소스를 채택할 때만 `CW_D1_ID`, `CW_R2_BUCKET` 변수를 지정합니다. 배포마다 같은 DB를 사용하고 적용되지 않은 마이그레이션만 실행합니다. 새로 만든 DB에서 초기 목표 14개, 목표에 연결된 학습 프로젝트 3개와 공개 비활성을 배포 전에 확인합니다. 배포 후에는 운영 R2에 임시 객체를 쓰고 원본과 비교한 뒤 제거합니다. 공개 API, 익명 개인 HTML·API·파일 차단, 백업 API 인증을 확인합니다. 파일·레코드의 실제 쓰기, 로그인 및 Cron 검증은 소유자가 연결된 운영 사이트나 별도의 운영 검증 환경에서 진행합니다.

## 기존 도메인 또는 Access 운영

커스텀 도메인은 `CW_HOST`에 Cloudflare에 연결된 전용 호스트명을 지정합니다. 이 경로에서도 기본 인증은 동일한 패스키입니다. Access를 선택하면 `CW_AUTH_MODE=access`를 production 변수로 추가하고, Worker 호스트의 `/app`, `/app/*`, `/api/owner/*`를 하나의 Access 앱에 지정합니다. Allow는 소유자 이메일로 제한합니다. `ACCESS_ISSUER`, `ACCESS_AUD`, `OWNER_EMAIL`은 production 시크릿입니다. `/public`과 `/api/public/*`는 보호 경로에서 제외합니다. 커스텀 도메인 연결에는 계정 및 해당 존의 권한이 추가로 필요할 수 있습니다.

로컬 명령으로 같은 절차를 수행하려면 위 변수를 안전하게 환경 변수에 주입한 상태에서 `npm run deploy`를 실행합니다. `npm run dev`는 분리된 개발 D1/R2와 루프백 전용 개발 설정을 사용합니다. 개발 설정을 운영에 올리지 않습니다.

기존 환경에 배포할 때 워크플로의 **backup_before**를 선택하면 마이그레이션 및 Worker 배포 전에 현재 DB의 SQL 사본을 비공개 R2에 저장하고 SHA-256과 관계 무결성을 검사합니다. 아직 운영에 적용되지 않은 테이블을 새 백업 형식이 요구할 때는 이전 버전의 스키마 목록에 맞는 사본을 먼저 준비합니다.

## 운영 검수

운영 계정 연결 뒤 처음 확인할 항목입니다.

1. 시크릿 창에서 작업실·첨부 접근이 차단되고, 루트 `/`가 로그인 없이 열리는지 확인합니다.
2. 소유자 로그인 후 2027년 목표와 탐구 프로젝트 수를 확인합니다. 한국어 메모, 감상 기록, 학습 노트와 테스트 사진을 작성한 뒤 다른 기기에서 확인합니다. 출력된 로그에는 원본 내용이 들어가지 않아야 합니다.
3. 테스트용 글이나 사진으로 공개와 철회를 확인합니다. 운영 공개 기능은 검수가 필요할 때 소유자가 켭니다.
4. 첫 일일 백업의 성공 시간과 S3 외부 백업의 검증된 체크섬을 확인합니다. 새 배포 후 기록과 기존 패스키가 유지되는지 확인합니다. 임의의 기존 기록으로 복원하지 않습니다.

## 무료 할당량과 운영 비용

| 서비스 | 무료 범위와 확인 사항 |
| --- | --- |
| Workers | 100,000 요청/일, CPU 10ms/요청, 메모리 128MB. CPU 제한 또는 지속적인 사용량 초과 확인 후에만 Paid를 검토합니다. Paid 최소 월 US$5. |
| D1 | 계정 저장 5GB, DB당 500MB, 일일 행 읽기 500만·쓰기 10만, Time Travel 7일. 대시보드에서 DB 크기와 행 사용량을 확인합니다. |
| R2 Standard | 월 10GB-month, Class A 100만, Class B 1,000만. 초과 저장분은 월 US$0.015/GB-month이며 공개 전송 요금은 없습니다. 일일 백업과 썸네일도 용량을 사용합니다. |
| 인증·도메인 | 기본 WebAuthn에는 별도 인증 제공업체 구독 비용이 없습니다. `workers.dev`는 무료입니다. Access는 Cloudflare Zero Trust 요금표의 선택 플랜과 사용자 한도를 확인합니다. |
| GitHub Actions | 현재 공개 저장소의 표준 호스팅 러너는 무료입니다. 외부 백업은 러너 디스크에 복호화 가능한 작업 사본을 잠시 만들므로 최대 사용량을 모니터링합니다. |
| 외부 백업 예시 | Backblaze B2의 첫 10GB 무료와 이후 월 US$6.95/TB를 검토할 수 있습니다. 재다운로드 검증도 전송량에 포함되며 정책 한도를 확인합니다. 본인 기기의 별도 암호화 저장소는 구독 없이 운영할 수 있습니다. |

작업실 설정의 R2 용량에서 원본·파생 이미지·백업을 합한 버킷 사용량을 확인할 수 있습니다. 8GB부터 경고하고, 9GB에 도달하거나 업로드 결과가 9GB를 넘으면 새 이미지와 새 공개 이미지 저장을 막습니다. 여기서 GB는 10억 바이트입니다. 앱 외부에서 객체를 추가하면 설정에서 사용량을 다시 확인합니다. R2의 10GB-month 무료 제공량은 월간 저장 단위이므로 Cloudflare 사용량 화면에서 별도로 확인합니다. 80% 수준에서 용량 증가, 백업 보존 기간 및 사진 원본 크기를 점검합니다. 유료 전환이나 도메인 구입은 사용자 승인 후 진행합니다.

- [Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/) · [Workers 제한](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 요금](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [R2 요금](https://developers.cloudflare.com/r2/pricing/) · [Cloudflare Zero Trust 요금](https://www.cloudflare.com/plans/zero-trust-services/)
- [GitHub Actions 요금](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [Backblaze B2 요금](https://www.backblaze.com/cloud-storage/pricing)
