# cw_b_site

개인 홈페이지이자 메모장, 서재, 사진 작업실입니다. 새 기록은 개인 영역에 저장됩니다. 글, 감상 기록, 사진은 공개 기능을 켠 뒤 원하는 기록만 공유할 수 있습니다.

## 시작하기

Node.js 24와 npm이 필요합니다. 테스트에 Python 3.11+와 Chromium을 사용합니다.

```sh
npm ci
cp -n .dev.vars.example .dev.vars
npm run db:migrate
npm run dev
```

브라우저에서 `http://127.0.0.1:3000/app`을 엽니다. 설치 마이그레이션이 2027년 목표 14개와 연결된 철학 프로젝트 3개를 한 번 등록합니다. `npm run db:seed`는 마이그레이션 상태를 재확인하므로 삭제한 초기 기록을 되살리지 않습니다. 새 프론트엔드 코드가 필요할 때 `npm run watch`를 다른 터미널에서 실행할 수 있습니다.

## 검증

```sh
npx playwright install chromium
npm run test:all
```

Playwright는 별도의 임시 D1/R2 환경 다섯 개를 만듭니다. 이미 설치된 Linux Chromium은 로컬에서 자동 사용합니다. 개발 D1/R2 상태는 `.wrangler/state`에 유지됩니다.

| 작업 | 명령 |
| --- | --- |
| 빌드 | `npm run build` |
| 단위 테스트 | `npm test` |
| 통합 테스트 | `npm run test:e2e` |
| 파일 분할 백업 | `npm run backup -- SITE NEW_DIRECTORY` |
| 별도 로컬 복원 | `npm run restore -- BACKUP_DIRECTORY NEW_DIRECTORY` |
| 운영 배포 | GitHub Actions의 Deploy to Cloudflare 또는 계정 설정 후 `npm run deploy` |

- [시스템 구조](ARCHITECTURE.md)
- [데이터베이스](DATABASE.md)
- [배포 및 비용](DEPLOYMENT.md)
- [백업·복원](BACKUP_RESTORE.md)
- [보안](SECURITY.md)
- [사용 안내](USER_GUIDE.md)
- [개발·검증 현황](DEVELOPMENT_STATUS.md)
