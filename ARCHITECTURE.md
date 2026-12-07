# 시스템 구조

React와 TypeScript로 작업실과 공개 사이트를 구현합니다. Vite가 빌드한 정적 자산과 Hono Worker API가 하나의 Cloudflare 배포 단위에 포함됩니다. Worker에서 HTML 접근을 검사한 뒤 작업실을 제공합니다. 브라우저는 `/api/owner/*`를 통해서만 D1과 R2에 기록하고 읽습니다.

```mermaid
flowchart LR
  Owner[소유자] --> Access[WebAuthn 패스키 또는 Cloudflare Access]
  Access --> API[Worker 소유자 API]
  API --> DB[(D1 기록)]
  API --> Private[(R2 원본 및 썸네일)]
  API --> Snapshot[(D1 공개 스냅샷)]
  API --> Published[(R2 공개 이미지)]
  Reader[공개 방문자] --> Public[Worker 공개 API]
  Public --> Snapshot
  Public --> Published
  Cron[Worker Cron] --> Daily[(R2 일일 DB 백업)]
  External[외부 백업 실행기] --> Backup[읽기 전용 백업 API]
  Backup --> DB
  Backup --> Private
  External --> S3[(다른 업체의 암호화 백업)]
```

- `shared/catalog.ts`는 기록 유형, 입력 필드, 홈 섹션의 공통 정의입니다. 새 유형에 독립적인 필드가 있다면 SQL 마이그레이션에 테이블을 추가하고 정의와 백업 스키마 버전을 갱신합니다.
- `src/`는 본문, 목록, 검색, 기록 관리 등을 담당합니다. 작성 중인 초안만 브라우저에 잠시 남길 수 있습니다. 저장 성공 응답과 버전 확인을 서버가 담당합니다.
- `server/records.ts`는 SQL 조회, 수정 조건과 관계 검증을 관리합니다. 메타데이터와 연관 변경은 하나의 D1 배치 트랜잭션으로 처리합니다.
- `server/files.ts`는 원본, 썸네일 및 검증을 담당합니다. 원본 SHA-256으로 중복을 제거합니다. 브라우저에서 640px 이내 WebP 미리보기를 생성합니다.
- `server/backup.ts`와 `scripts/`는 이식 가능한 파일 형식, 무결성 검증 및 별도 복원을 담당합니다.

D1은 SQLite SQL을 사용하고 백업에는 정규화된 JSON과 SQL, UTF-8 Markdown, 원본과 연관 관계를 포함합니다. 다른 SQLite 호스팅이나 PostgreSQL로 이전할 때는 JSON을 대상 스키마에 맞춰 넣고 S3 API를 지원하는 저장소로 객체를 복사할 수 있습니다. PostgreSQL은 D1용 SQLite SQL 문법을 변환해야 합니다.

작업실 캘린더 API는 날짜 조건이 붙은 일정과 월간 날짜별 개수를 D1에서 읽습니다. 공개 피드는 스냅샷 테이블의 유형, 게시일, 작품 정보와 공개 이미지 순서를 사용합니다. 원본 편집기는 자동 저장하며 공개본은 명시적인 게시 요청을 받아 별도로 갱신합니다.
