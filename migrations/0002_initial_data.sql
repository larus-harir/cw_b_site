INSERT INTO years(year) VALUES (2027);

INSERT INTO categories(id, space, name) VALUES
  ('00000000-0000-4000-8000-000000000101','yearly','자격증'),
  ('00000000-0000-4000-8000-000000000102','yearly','문화 · 감상'),
  ('00000000-0000-4000-8000-000000000103','yearly','사진 · 기록'),
  ('00000000-0000-4000-8000-000000000104','yearly','철학 · 인문학'),
  ('00000000-0000-4000-8000-000000000105','yearly','개인 개발'),
  ('00000000-0000-4000-8000-000000000106','yearly','건강'),
  ('00000000-0000-4000-8000-000000000107','yearly','재정'),
  ('00000000-0000-4000-8000-000000000108','yearly','종교'),
  ('00000000-0000-4000-8000-000000000111','culture','음악 및 앨범'),
  ('00000000-0000-4000-8000-000000000112','culture','영화 및 드라마'),
  ('00000000-0000-4000-8000-000000000113','culture','책 및 문학'),
  ('00000000-0000-4000-8000-000000000114','culture','공연'),
  ('00000000-0000-4000-8000-000000000115','culture','전시'),
  ('00000000-0000-4000-8000-000000000116','culture','기타 문화생활'),
  ('00000000-0000-4000-8000-000000000121','photography','필름 사진'),
  ('00000000-0000-4000-8000-000000000122','photography','디지털 사진'),
  ('00000000-0000-4000-8000-000000000123','photography','탐조');

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000001','goal','SQLD 취득',2027,'00000000-0000-4000-8000-000000000101',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000001','예정','체크',1);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000002','goal','정보처리기사 실기 합격 및 자격증 취득',2027,'00000000-0000-4000-8000-000000000101',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000002','예정','체크',2);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000003','goal','앨범·영화·책 감상 및 감상평 기록',2027,'00000000-0000-4000-8000-000000000102',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000003','예정','체크',3);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000004','goal','필름 및 디지털 사진 아카이빙',2027,'00000000-0000-4000-8000-000000000103',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000004','예정','체크',4);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000005','goal','개인 사진집 제작',2027,'00000000-0000-4000-8000-000000000103',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000005','예정','체크',5);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000006','goal','임마누엘 칸트 — 순수이성비판 정독 및 탐구',2027,'00000000-0000-4000-8000-000000000104',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000006','예정','체크',6);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000007','goal','프리드리히 니체 — 차라투스트라는 이렇게 말했다 정독 및 탐구',2027,'00000000-0000-4000-8000-000000000104',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000007','예정','체크',7);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000008','goal','미셸 드 몽테뉴 — 수상록 정독 및 탐구',2027,'00000000-0000-4000-8000-000000000104',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000008','예정','체크',8);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000009','goal','개인 감상 및 사진 아카이빙 웹사이트 제작',2027,'00000000-0000-4000-8000-000000000105',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000009','예정','체크',9);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000010','goal','체중 100kg 미만 달성',2027,'00000000-0000-4000-8000-000000000106',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000010','예정','체크',10);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000011','goal','90kg대 체중 안착 및 유지',2027,'00000000-0000-4000-8000-000000000106',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000011','예정','체크',11);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000012','goal','월 카드값 70만원 수준으로 안정화',2027,'00000000-0000-4000-8000-000000000107',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000012','예정','체크',12);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000013','goal','독립을 위한 목돈 마련',2027,'00000000-0000-4000-8000-000000000107',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000013','예정','체크',13);

INSERT INTO records(id,kind,title,year,category_id,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000014','goal','성경 일독',2027,'00000000-0000-4000-8000-000000000108',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO goals(record_id,status,method,position) VALUES ('00000000-0000-4000-8000-000000000014','예정','체크',14);

INSERT INTO records(id,kind,title,year,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000036','study_project','임마누엘 칸트 — 순수이성비판',2027,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO study_projects(record_id,status,goal_id) VALUES ('00000000-0000-4000-8000-000000000036','예정','00000000-0000-4000-8000-000000000006');

INSERT INTO records(id,kind,title,year,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000037','study_project','프리드리히 니체 — 차라투스트라는 이렇게 말했다',2027,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO study_projects(record_id,status,goal_id) VALUES ('00000000-0000-4000-8000-000000000037','예정','00000000-0000-4000-8000-000000000007');

INSERT INTO records(id,kind,title,year,created_at,updated_at) VALUES ('00000000-0000-4000-8000-000000000038','study_project','미셸 드 몽테뉴 — 수상록',2027,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO study_projects(record_id,status,goal_id) VALUES ('00000000-0000-4000-8000-000000000038','예정','00000000-0000-4000-8000-000000000008');
