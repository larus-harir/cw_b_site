# 원전 서재 자료

확보일은 2026년 12월 8일입니다. 수록 본문은 아래 전자본에서 추출한 텍스트이며 삽화와 서비스 안내는 읽기 본문과 분리합니다. 문단 공백과 HTML 표현을 리더용으로 정리했습니다.

| 작품 | 판본 | 범위 | 출처와 이용 조건 |
|---|---|---|---|
| 순수이성비판 | 독일어 1781년 A판 | 전문 | 칸트 원저 퍼블릭 도메인. Gerd Bouillon 전사에 바탕을 둔 [전자본 6342](https://www.gutenberg.org/ebooks/6342) |
| 순수이성비판 | 독일어 1787년 B판 | 전문 | 칸트 원저 퍼블릭 도메인. Gerd Bouillon 전사에 바탕을 둔 [전자본 6343](https://www.gutenberg.org/ebooks/6343) |
| 순수이성비판 | J. M. D. Meiklejohn 영어 번역, 1855년 | 서문 두 편과 본문 전문, 출처 각주 81개 | 번역자 1902년 사망. [전자본 4280](https://www.gutenberg.org/ebooks/4280) |
| 차라투스트라는 이렇게 말했다 | 독일어 원전, 1883–1885년 | 4부 전문 | 니체 원저 퍼블릭 도메인. Peter Bellen 전사의 [전자본 7205](https://www.gutenberg.org/ebooks/7205) |
| 차라투스트라는 이렇게 말했다 | Thomas Common 영어 번역, 1909년 | 4부 전문과 전자본 부록 | 번역자 1919년 사망. [전자본 1998](https://www.gutenberg.org/ebooks/1998) |
| 수상록 | 프랑스어 보르도본, 1588–1592년 | 3권 107장과 독자에게 | 원저 퍼블릭 도메인. [위키문헌 기여자](https://fr.wikisource.org/wiki/Essais/exemplaire_de_Bordeaux,_1588-1592)의 전사는 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)입니다. 각 장의 원본 페이지와 편집 이력은 판본의 출처 링크에서 확인할 수 있습니다. 이 저장소의 해당 전사본에도 동일 라이선스를 적용합니다. |
| 수상록 | Charles Cotton 영어 번역, William Carew Hazlitt 편집, 1877년 | 3권 전문, 편집 서문과 서한 | 역자 1687년, 편집자 1913년 사망. [전자본 3600](https://www.gutenberg.org/ebooks/3600) |

Gutenberg 목록의 권리 표시와 역사적 저자·번역자 정보를 대조했습니다. [Project Gutenberg 이용 조건](https://www.gutenberg.org/policy/permission.html)에서 이용 지역에 따른 권리 확인 및 명칭 사용 조건을 안내합니다.

에테르 라이브러리의 한국어 완역은 **CC BY-NC 4.0**이지만 전문 열람과 EPUB 다운로드에 계정이 필요합니다. 이 배포에서 이용 가능한 한국어 전문은 확보하지 못했습니다. 권한을 확보한 파일은 기존 작품의 비공개 판본 추가로 보관할 수 있습니다. [에테르 라이브러리 판권 및 접근 조건](https://etherxync.com/library/books/thus-spoke-zarathustra/)

칸트 독일어 원전 전자본에는 일관된 학술 A/B 쪽수 표지가 없어 확인 가능한 판본·장·절과 출처 위치를 인용에 사용합니다. 니체는 부와 장 제목, 몽테뉴 보르도본은 권과 장을 표시합니다. 니체의 독일어와 Common 번역에서 확인한 서설과 첫 장은 병렬 보기에서 자동 대응합니다. 다른 장은 사용자가 직접 선택합니다.

## 재현 및 갱신

`scripts/build-reader-corpus.py`는 각 HTML과 위키문헌 EPUB에서 판본을 생성합니다. Python과 lxml이 필요합니다. Gutenberg 입력은 각 책의 `/cache/epub/<번호>/pg<번호>-images.html` 파일이며, 보르도본은 위키문헌 표제 페이지의 EPUB 내보내기입니다. 원본 SHA-256은 `source-checksums.txt`에 기록했습니다. 최초 배포에서 추출한 판본은 저장소에 고정되어 운영 빌드가 외부 사이트의 상태에 의존하지 않습니다.

문단의 위치 기준은 판본 ID, 판본 SHA-256, 장·절 ID, 0부터 시작하는 문단 번호와 UTF-16 오프셋입니다. 내용이 달라지는 재전사본이나 개정본은 새 판본 ID로 추가하고 기존 버전을 보존합니다. DB·R2 백업은 개인 자료, 주석, 위치, 탐구 노트 연결과 사용자 설정을 보관하며, 고정 원전 데이터의 복구 출처는 이 저장소입니다.
