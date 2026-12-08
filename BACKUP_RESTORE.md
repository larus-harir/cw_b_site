# 백업과 복원

## 운영 보존 체계

1. 운영 기록은 D1, 원본과 파생 이미지는 비공개 R2에 저장합니다.
2. D1 Time Travel은 Free 기준 7일의 시점 복구를 제공합니다. 원본 파일은 D1 복구의 범위에 포함되지 않습니다.
3. Worker Cron은 매일 03:20 KST에 관계형 DB의 JSON 스냅샷을 `backups/daily/`에 씁니다. 체크섬과 저장된 객체를 확인한 뒤에 성공을 기록합니다. 운영 배포는 이 접두사에만 30일 만료 규칙을 추가합니다. 첨부 원본은 주간 전체 백업 또는 별도 전체 백업에서 복원합니다. D1 응답·Worker CPU·메모리 제한을 넘는 데이터에서는 일일 작업이 실패를 기록할 수 있습니다. 개인 데이터가 커지면 Time Travel과 별도의 네이티브 D1 내보내기를 함께 사용하고 성공 시간을 모니터링합니다.
4. 배포 워크플로의 `verify_backup` 옵션은 인증 테이블을 제외한 운영 D1 SQL을 내보내고 외래 키를 검사합니다. 비공개 R2에 저장한 SQL을 다시 받아 SHA-256을 비교하고 실제 성공 시간을 기록합니다.
5. 주간 작업은 일관된 네이티브 D1 스냅샷을 만든 뒤 허용 목록에 속한 앱 테이블을 내보냅니다. 파일은 인증된 API에서 개별 스트리밍하고 원본 SHA-256을 DB와 비교합니다. 복원 프로그램으로 관계와 파일 목록을 점검한 뒤 tar를 age로 암호화해 외부 S3로 바로 스트리밍합니다. 다시 다운로드한 암호문과 SHA-256이 같을 때만 `.sha256` 확인 파일을 올리고 성공을 기록합니다.

Settings는 채널별 마지막 성공과 실패를 한국 시간으로 표시합니다. **DB 백업 실행**을 누르면 예약 작업과 같은 생성·저장 검증을 즉시 실행합니다. 외부 스케줄이 비활성화되거나 토큰이 만료되면 사이트까지 결과가 전달되지 않을 수 있습니다. GitHub Actions 상태와 마지막 성공 시간을 함께 확인합니다. 공개 저장소에서 장기간 활동이 없으면 GitHub가 스케줄을 비활성화할 수 있습니다. [GitHub 스케줄](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [D1 내보내기](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

## 주간 외부 백업 연결

1. 운영 R2와 별개인 S3 호환 제공업체에 비공개 버킷을 준비합니다. Backblaze B2도 사용할 수 있습니다. 지정 버킷 또는 접두사에 필요한 읽기·쓰기 권한만 가진 키를 발급하고, 버킷에 암호화 백업과 체크섬 확인 파일을 함께 12주 보존하도록 정책을 설정합니다.
2. 오프라인에 보관할 age 키를 생성합니다. GitHub에는 복호화 키 없이 공개 수신자만 넣습니다. production 환경 변수는 `CW_AGE_RECIPIENT`, `CW_S3_ENDPOINT`(HTTPS), `CW_S3_PREFIX`(`s3://버킷/접두사`), `CW_S3_REGION`입니다. 시크릿은 `CW_S3_ACCESS_KEY_ID`, `CW_S3_SECRET_ACCESS_KEY`, `CW_BACKUP_TOKEN`입니다. 백업 토큰은 최소 32자이며 프로덕션에 재배포할 때 Worker로 전달됩니다. 선택적으로 제한된 D1 내보내기 권한의 `CW_D1_BACKUP_API_TOKEN`을 줄 수 있습니다. 이때 `CW_HOST`를 명시하면 Worker 서브도메인 조회 권한이 필요하지 않습니다.
3. 토큰 연결 후 **Deploy to Cloudflare**로 다시 배포합니다. 저장소 수준 **Actions variables**에 `CW_EXTERNAL_BACKUP_ENABLED=true`를 추가한 뒤 [Encrypted external backup](https://github.com/larus-harir/cw_b_site/actions/workflows/backup.yml)을 한 번 수동 실행합니다. 이후 월요일 04:10 KST에 예약됩니다.

다운로드 전용 URL이 포함될 수 있는 Wrangler D1 로그는 임시 폴더에만 둡니다. 원본 SQL은 Actions 아티팩트로 올리지 않으며, 패스키 자료·세션·인증 시크릿은 외부 보존본에 넣지 않습니다. 수신자는 보관된 `.sha256` 확인 파일과 일치하는 보존본만 복구에 사용합니다.

## 대용량 내보내기

Settings ZIP은 18 MiB까지 지원합니다. 사진이 많은 경우 별도의 파일 스트림을 사용합니다. 주간 작업은 Worker의 ZIP과 DB 응답 크기 제한을 우회하며, 암호문 복사본을 러너 디스크에 두지 않습니다. 작업용 파일을 저장할 디스크는 여전히 필요합니다. GitHub 러너 저장공간에 가까워지면 더 큰 개인 장치나 관리하는 러너에서 같은 스크립트를 실행합니다.

```sh
# 관리자가 신뢰하는 D1 내보내기 SQL을 비공개 로컬 폴더에 저장한 경우
npm run backup -- https://운영주소 새백업디렉터리 /secure/source.sql
# 원본 객체 다운로드를 줄이려면 앞서 검증·복호화한 전체 백업 디렉터리를 네 번째 인수로 지정
npm run backup -- https://운영주소 새백업디렉터리 /secure/source.sql /secure/previous
```

`CW_BACKUP_TOKEN`을 안전하게 환경 변수에 주입합니다. SQL을 생략하는 기존 방식은 작은 DB에 적합합니다. 이전 디렉터리에서 재사용하는 원본도 매번 DB의 SHA-256과 크기를 확인합니다. 검증 가능한 복원 단위를 유지하기 위해 외부 저장소에는 주마다 독립된 전체 보존본을 올립니다.

## 복원과 이전

운영 DB와 버킷에는 아래 복원 명령을 실행하지 않습니다. 파일을 다시 업로드할 때는 새 비공개 버킷을 사용합니다.

- **작은 ZIP**은 새 D1과 R2를 연결하고 마이그레이션 `0001`, `0003`, `0004`, `0005`, `0006`만 적용한 검증 환경에서 복원합니다. Settings에서 무결성 미리보기를 열고 확인 문구를 입력합니다. DB나 파일 관계가 이미 있는 대상은 가져오기 요청을 거절합니다.
- **전체 보존본**은 확인 파일의 SHA-256을 먼저 검증한 뒤, 로컬 새 경로에 복호화하고 풉니다.

```sh
sha256sum --check 백업파일.tar.age.sha256
age --decrypt -i /secure/path/backup-key -o backup.tar 백업파일.tar.age
tar -tf backup.tar
tar -xf backup.tar
npm run restore -- cw_b_site_backup 새복원폴더
```

복원 프로그램은 파일 목록, 크기, SHA-256과 SQLite 외래 키를 확인하고 `database.sqlite`, `objects/`, `cloudflare-import.sql`을 만듭니다. 공개 기능은 꺼진 상태로 복원됩니다. 작업실 공개 설정, 한국어 메모·글·감상·학습 노트와 목표, 링크, 정렬된 앨범, 일정, 공개 스냅샷과 공개 이미지 순서가 보존됩니다. 새 환경에서 소유자 패스키는 다시 등록합니다.

Cloudflare로 반입하려면 새 검증 D1과 새 비공개 R2가 필요합니다. 마이그레이션 전의 새 D1 UUID를 검증 구성에 지정하고, 스키마와 복원 이력을 포함한 생성물 `cloudflare-import.sql`을 `wrangler d1 execute DB --config <검증용 설정> --remote --file <복원폴더>/cloudflare-import.sql`로 넣습니다. 새 R2에 `objects/` 이하 경로를 그대로 올리고 S3 클라이언트로 다시 받아 SHA-256을 확인합니다. 이 상태를 검증 인스턴스에서 확인한 뒤 운영 바인딩 변경을 결정합니다. 복원 과정에서 이미 복원한 초기 데이터와 해당 마이그레이션 이력을 함께 등록하므로 후속 배포에서 초기 목표를 다시 넣지 않습니다.

ZIP이나 분할 보존본의 `manifest.json`은 형식·버전·파일 목록·SHA-256을 제공합니다. SQLite 외 서비스로 이전할 때는 UTF-8 Markdown과 `database/records.json`을 읽고 실제 파일 경로를 재사용할 수 있습니다.

피드·캘린더가 추가되기 전에 생성한 v1 백업을 복원할 수 있습니다. 예전 단일 이미지의 공유 주소를 유지하며, 기존 백업에 없던 일정 및 다중 이미지 테이블은 빈 상태에서 시작합니다. 새 백업의 분리 파일 내보내기는 선택한 공개 이미지 사본도 함께 저장합니다.

원전 서재의 주석, 책갈피, 읽기 설정, 진행 위치, 탐구 노트 연결은 DB 백업과 전체 내보내기에 포함됩니다. 사용자가 올린 전자책의 추출 본문과 원본은 전체 백업의 `assets/reader/`에 포함되며 복원 시 D1 메타데이터에 있는 크기와 해시를 함께 대조합니다. 기본 원전의 고정 사본은 저장소의 `public/reader-corpus/`와 해당 릴리스 커밋에서 복원합니다. 이전 백업에 원전 서재 테이블이 없으면 빈 서재 기록으로 복원됩니다.
