# 백업과 복원

## 보존 체계

1. 운영 기록은 D1, 첨부 원본은 비공개 R2에 저장합니다.
2. D1의 Time Travel로 제공업체가 지원하는 시점 복구를 사용할 수 있습니다. Free 보존 기간은 7일입니다. Time Travel은 R2 객체를 복구하지 않습니다.
3. Worker Cron은 03:20 KST에 DB 백업을 `backups/daily/`에 저장합니다. Cloudflare R2 Lifecycle의 이 접두사에 30일 만료를 적용할 수 있습니다. DB 전용 백업에는 첨부 목록과 해시가 포함되며 바이너리는 주간 또는 수동 전체 백업에서 가져옵니다.
4. GitHub Actions의 주간 백업은 파일을 스트리밍하여 내려받고, SHA-256을 검증한 뒤 age로 암호화하여 별도 S3 호환 저장소에 올립니다. 업로드 후 다시 읽은 암호문과 로컬 암호문의 해시를 비교합니다. 다른 제공업체나 다른 저장 위치에서 12주 이상 보관하는 것을 기본 운영 정책으로 정할 수 있습니다.

설정은 DB에서 읽은 마지막 성공·실패 결과를 표시합니다. 트리거 자체가 중단되거나 인증이 만료되면 앱에 결과가 오지 않을 수 있으므로 GitHub Actions 실패 알림과 마지막 성공 시간을 함께 확인합니다.

## 설정 및 내보내기

- 화면 **Settings → 저장소 및 백업 → 전체 내보내기**에서 ZIP을 받습니다. 웹 백업은 메모리 보호를 위해 총 내용 18 MiB 이하입니다. 더 큰 백업은 분할 다운로드를 사용합니다.
- `manifest.json`에 포맷, 버전, 생성 시간, 파일별 바이트 수, SHA-256이 있습니다. `database/records.json`은 관계형 테이블을 그대로 보존하며 `database/database.sql`은 스키마를 생성한 새 SQLite 환경용입니다. 기록실별 Markdown과 `assets/` 하위 원본·썸네일·공개 사진이 포함됩니다. 인증 비밀은 저장하지 않습니다.
- 주간 외부 백업은 Worker 시크릿 `BACKUP_TOKEN`에 강한 32자 이상의 토큰을 등록하고, GitHub 시크릿 `CW_BACKUP_TOKEN`에 같은 값을 설정합니다. 별도 저장소의 최대한 제한된 접근 키를 `CW_S3_ACCESS_KEY_ID`, `CW_S3_SECRET_ACCESS_KEY`에 넣습니다. 변수로 `CW_HOST`, `CW_AGE_RECIPIENT`, `CW_S3_ENDPOINT`, `CW_S3_PREFIX` (`s3://bucket/prefix`), `CW_S3_REGION`, `CW_EXTERNAL_BACKUP_ENABLED=true`를 설정합니다. 복호화 개인 키는 GitHub 밖에 보관합니다.
- 로컬에서 토큰을 안전하게 환경에 주입한 다음 `npm run backup -- https://운영호스트 새백업디렉터리`를 실행할 수 있습니다. 예외가 발생하면 검증된 manifest를 생성하지 않습니다. 개별 파일은 스트리밍하며 DB 인덱스는 D1의 응답 및 Worker 메모리 내에 들어야 합니다.

## 복원 점검

**운영 데이터베이스를 대상에 지정하지 않습니다.** 먼저 원본 운영 데이터와 백업을 그대로 보존합니다.

웹 ZIP은 별도 빈 D1과 빈 R2로 연결한 환경에서 `0001_records.sql`만 적용합니다. Settings에서 백업 파일을 미리보기 검증한 후 확인 문구를 입력합니다. 복원 전 빈 대상의 백업을 별도 키에 생성하고, 기존 객체 충돌 및 관계형 제약을 검사합니다. 기록 또는 원본 파일이 하나라도 등록된 DB는 복원 요청을 거절합니다. 공개 사이트는 비활성으로 복원됩니다. 초기 데이터 마이그레이션을 다시 실행하기 전에 대상의 마이그레이션 이력을 검토합니다.

분할 백업 또는 외부 백업은 별도 디렉터리에 풉니다. age 백업은 개인 키로 먼저 복호화합니다. 신뢰할 수 있는 백업만 작업 디렉터리에 풉니다.

```sh
age --decrypt -i /secure/path/backup-key -o backup.tar backup.tar.age
tar -tf backup.tar
tar -xf backup.tar
python3 scripts/restore-local.py cw_b_site_backup --verify-only
npm run restore -- cw_b_site_backup 별도복원폴더
```

복원 결과는 `database.sqlite`와 `objects/`에 생깁니다. `foreign_key_check`, 백업 파일의 SHA-256, 관계형 스키마를 확인합니다. 운영 위치로 옮겨야 할 때는 검증한 SQLite/객체를 새 DB와 새 버킷에 가져오고 별도 사이트에서 로그인, 기록, 파일 관계, 이미지 응답을 확인한 뒤 바인딩 전환을 결정합니다. 분할 백업에서 Cloudflare의 새 운영 리소스로 반입하는 과정은 운영자의 검토가 필요합니다.
