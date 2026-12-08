# 데이터베이스

SQL 마이그레이션이 스키마의 기준입니다. `0001_records.sql`에서 테이블과 인덱스를 생성하고 `0002_initial_data.sql`에서 최초 데이터만 등록합니다.

```mermaid
erDiagram
  YEARS ||--o{ RECORDS : "연결"
  CATEGORIES ||--o{ RECORDS : "분류"
  RECORDS ||--o| GOALS : "유형 상세"
  RECORDS ||--o| STUDY_PROJECTS : "유형 상세"
  RECORDS ||--o| MEDIA_ITEMS : "유형 상세"
  RECORDS ||--o| MEDIA_REVIEWS : "유형 상세"
  RECORDS ||--o| PHOTOS : "유형 상세"
  RECORDS ||--o{ RECORD_VERSIONS : "이전 상태"
  RECORDS ||--o{ RECORD_TAGS : "태그 연결"
  TAGS ||--o{ RECORD_TAGS : "사용"
  RECORDS ||--o{ RECORD_LINKS : "관련 기록"
  RECORDS ||--o{ RECORD_ASSETS : "첨부"
  ASSETS ||--o{ RECORD_ASSETS : "객체"
  RECORDS ||--o{ ALBUM_ITEMS : "정렬된 사진"
  RECORDS ||--o| PUBLICATIONS : "공개 스냅샷"
  PUBLICATIONS ||--o| PUBLICATION_DETAILS : "공개 유형과 작품 정보"
  PUBLICATIONS ||--o{ PUBLICATION_IMAGES : "선택한 이미지"
  RECORDS |o--o{ CALENDAR_EVENTS : "일정의 관련 기록"
```

`records`는 제목, Markdown 원문, 연도, 활동일, 작성·수정 시간, 고정 및 즐겨찾기, 버전, 삭제 시간을 관리합니다. 소유권은 환경당 소유자 1명입니다. 패스키 모드에서는 인증 테이블이 기록과 분리되며, Access 모드에서는 검증된 소유자 이메일로 접근을 제한합니다. 시간은 UTC ISO로 저장하고 활동일은 날짜만 저장합니다. 화면은 Asia/Seoul 기준입니다.

`writings`, `study_projects`, `study_notes`, `study_sources`, `media_items`, `media_reviews`, `photos`, `photo_albums`, `goals`, `goal_logs`, `trackers`, `tracker_entries`, `scripture_progress`, `personal_projects`, `spaces`, `space_entries`는 유형별 속성을 보관합니다. 작품과 감상 기록은 1:N입니다. 목표 이월은 새 기록을 만들고 원본을 연결합니다. `settings`는 홈 순서와 공개 활성화를, `backup_logs`는 실제 백업 실행 결과를 보관합니다. `write_guard`는 충돌 시 배치를 롤백하는 제약 조건용 테이블입니다.

- 레코드 생성·수정, 연관 관계 동기화, 이전 버전 보관은 D1 트랜잭션에서 진행됩니다. 기대 버전이 다르면 HTTP 409입니다.
- 휴지통에 둔 기록은 기본 목록에서 제외되고 공개본이 철회됩니다. 영구 삭제는 연결을 제거하며 남은 관련 기록 자체는 보존합니다. 유형 상세의 nullable 참조는 해제됩니다. 이전 버전은 최대 100개까지 화면에서 볼 수 있습니다.
- 한국어 부분문자열 검색은 SQLite `instr`를 사용합니다. 유형, 연도 및 태그 조회에는 인덱스가 있습니다. 결과를 페이지 단위로 반환합니다. 본문이 크게 증가하면 이전 데이터 호환을 유지한 채 별도의 검색 인덱스를 추가할 수 있습니다.
- 파일 바이너리는 R2의 `private/<UUID>`, `thumb/<UUID>`, `published/<UUID>`에, 원본 식별 정보와 무결성은 `assets`에 저장됩니다. 기록에서 연결이 해제된 원본과 공개 이미지의 R2 객체는 보존합니다.
- `publications`는 원본 ID와 별개인 공유 UUID, 제목, 본문, 공개 상태, 공개 이미지의 키를 가집니다. 공개 API는 공개용 열만 반환합니다.

신규 마이그레이션 전 백업을 검증하고, 배포 전 별도 환경에서 적용을 검증합니다. 데이터 마이그레이션이 변경되면 내보내기와 가져오기 호환성을 함께 검토합니다.

`0003_passkeys.sql`은 공개 키·세션 해시·재사용 방지 자료를, `0004_publication_cleanup.sql`은 만료 대상 공개 객체 키를 관리합니다. 휴대용 백업에는 이 운영 테이블을 넣지 않습니다. D1의 네이티브 시점 복구에는 같은 DB의 운영 테이블도 포함되므로 복구 후 인증과 공개 설정을 다시 확인합니다.

`0005_r2_usage.sql`은 실제 버킷 측정값과 동시에 진행 중인 저장 예약을 보관합니다. 용량 정보는 별도 R2의 내용으로부터 다시 산정하므로 휴대용 데이터 백업에 포함하지 않습니다.

`0006_feed_calendar.sql`은 기존 공유 UUID와 단일 이미지 주소를 유지합니다. 추가된 `publication_details`에는 공개 피드에 복제하는 작품명, 창작자, 분류와 실제 유형을 저장합니다. `publication_images`에는 명시적으로 고른 공개 사본의 객체 키와 순서를 저장합니다. 원본 관계를 해제해도 이미 발행한 스냅샷은 소유자가 갱신하거나 철회할 때까지 보존됩니다.

`calendar_events`의 날짜와 시간은 한국 시간 기준의 날짜 및 시각입니다. 시작일과 종료일은 모두 포함합니다. 종일 일정은 시작·종료 시각이 비어 있습니다. 서버 생성·수정 시각은 UTC이며, 버전이 일치할 때만 수정과 삭제를 허용합니다. 선택적 관련 기록의 영구 삭제 시 일정은 보존하고 연결만 해제합니다.

`0007_public_boundary_and_dashboard.sql`은 `publications.restricted_at`과 `settings.public_home`, `settings.focus_year`를 추가합니다. 게시 허용 범위 밖의 기존 스냅샷에는 제한 시각을 기록하고 공유 UUID, 본문, 이미지 참조를 보존합니다. 홈 섹션 순서는 그대로 읽으며, 선택한 목표 연도와 공개 홈페이지 설정은 기존 전체 백업에 함께 저장합니다. 기존 백업은 누락된 새 열을 기본값으로 채운 뒤 독립된 환경으로 복원할 수 있습니다.

`0008_reader.sql`은 개인 작품·판본, 읽기 위치, 읽기 설정, 주석 및 탐구 노트 연결 테이블을 추가합니다. 고정 원전은 인증된 API가 내부 정적 자산에서 장·절 단위로 읽습니다. 개인 등록 파일은 읽기용 장·절, 검색 인덱스, 원본을 하나의 비공개 R2 객체에 쓰고 D1의 범위 정보로 필요한 구간만 조회합니다. 주석에는 판본 해시, 문단의 UTF-16 시작·종료 오프셋, 선택 문장과 앞뒤 문맥을 저장합니다. 판본 등록 시 새 ID를 발급하며 기존 판본에는 쓰지 않습니다.

한국어 참고 번역의 주석과 독서 위치는 별도의 번역판 ID와 절별 내용 해시에 연결합니다. 절이 추가되어 번역판 전체의 해시가 바뀌어도 작성한 절의 내용이 같으면 기록을 그대로 읽습니다. 기존 원전 및 사용자가 올린 판본은 기존 방식의 판본 해시를 사용합니다. 두 방식 모두 기존 D1 표와 백업 형식을 사용합니다.
