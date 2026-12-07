export const spaces = {
  memo: ['Memo', '메모', '짧은 생각과 아이디어를 기록하는 곳'],
  writing: ['Writing', '글쓰기', '생각을 다듬고 오래 남길 글을 쓰는 곳'],
  study: ['Study', '학습', '읽고 질문하며 탐구하는 곳'],
  culture: ['Culture', '문화', '보고 듣고 읽은 작품을 모으는 곳'],
  photography: ['Photography', '사진', '렌즈를 통해 남긴 장면들'],
  yearly: ['Yearly', '연간 목표', '한 해의 목표와 기억을 돌아보는 곳'],
  personal: ['Personal', '개인 관리', '건강과 재정, 읽기와 개인 프로젝트'],
  spaces: ['Spaces', '기타', '새로운 관심사에 자리를 내어 주는 곳'],
} as const;

export type Space = keyof typeof spaces;
type Field = { key: string; label: string; type?: 'number' | 'date' | 'select' | 'relation' | 'long' | 'url'; options?: readonly string[]; relation?: Kind; min?: number; max?: number };
type Definition = { space: Space; label: string; table?: string; publish?: boolean; fields: Field[] };
export const statuses = ['예정', '진행 중', '완료', '보류', '취소'] as const;
const field = (key: string, label: string, type?: Field['type'], extra?: Partial<Field>): Field => ({ key, label, type, ...extra });
export type Kind = 'memo' | 'writing' | 'study_project' | 'study_note' | 'source' | 'work' | 'review' | 'photo' | 'album' | 'goal' | 'reflection' | 'goal_log' | 'tracker' | 'entry' | 'scripture' | 'project' | 'space' | 'space_entry';
export const catalog: Record<Kind, Definition> = {
  memo: { space: 'memo', label: '메모', fields: [] },
  writing: { space: 'writing', label: '글', publish: true, table: 'writings', fields: [field('stage', '작성 상태', 'select', { options: ['초안', '작성 중', '완성'] })] },
  study_project: { publish: true, space: 'study', label: '학습 프로젝트', table: 'study_projects', fields: [
    field('topic', '주제'), field('objective', '학습 목표', 'long'), field('start_on', '시작일', 'date'), field('end_on', '완료일', 'date'),
    field('status', '상태', 'select', { options: statuses.slice(0, 4) }), field('pages', '읽은 분량', 'number', { min: 0 }),
    field('total', '전체 분량', 'number', { min: 0 }), field('goal_id', '연간 목표', 'relation', { relation: 'goal' }),
  ] },
  study_note: { publish: true, space: 'study', label: '탐구 노트', table: 'study_notes', fields: [
    field('project_id', '학습 프로젝트', 'relation', { relation: 'study_project' }), field('topic', '탐구 주제'),
    field('source_id', '참고문헌', 'relation', { relation: 'source' }),
  ] },
  source: { space: 'study', label: '참고문헌', table: 'study_sources', fields: [
    field('project_id', '학습 프로젝트', 'relation', { relation: 'study_project' }), field('author', '저자'), field('edition', '판본'),
    field('pages', '쪽수'), field('url', '참고 링크', 'url'),
  ] },
  work: { space: 'culture', label: '작품', table: 'media_items', fields: [
    field('creator', '아티스트 · 감독 · 저자'), field('release_year', '발매 · 개봉 · 출간 연도', 'number', { min: 0, max: 9999 }),
    field('genre', '장르'), field('url', '관련 링크', 'url'),
    field('status', '감상 상태', 'select', { options: ['보고 싶은 작품', '감상 중', '감상 완료'] }),
    field('credits', '작품별 추가 정보', 'long'),
  ] },
  review: { space: 'culture', label: '감상 기록', publish: true, table: 'media_reviews', fields: [
    field('work_id', '작품', 'relation', { relation: 'work' }), field('rating', '평점 (0~5)', 'number', { min: 0, max: 5 }),
    field('highlight', '인상 깊었던 부분', 'long'), field('repeat_view', '재감상', 'select', { options: ['첫 감상', '재감상'] }),
  ] },
  photo: { space: 'photography', label: '사진', publish: true, table: 'photos', fields: [
    field('location', '촬영 장소'), field('camera', '카메라'), field('lens', '렌즈'), field('film', '필름'),
    field('iso', '감도', 'number', { min: 0 }),
  ] },
  album: { publish: true, space: 'photography', label: '앨범 · 사진집', table: 'photo_albums', fields: [
    field('album_type', '구성', 'select', { options: ['앨범', '촬영 프로젝트', '사진집'] }),
    field('cover_id', '표지 사진', 'relation', { relation: 'photo' }),
  ] },
  goal: { publish: true, space: 'yearly', label: '목표', table: 'goals', fields: [
    field('status', '상태', 'select', { options: statuses }), field('method', '측정 방식', 'select', { options: ['체크', '수치'] }),
    field('current', '현재 수치', 'number'), field('target', '목표 수치', 'number', { min: 0.01 }),
    field('progress', '수동 진행률 (%)', 'number', { min: 0, max: 100 }), field('position', '표시 순서', 'number', { min: 0 }),
    field('completed_on', '완료일', 'date'), field('reason', '보류 및 취소 사유', 'long'),
  ] },
  goal_log: { space: 'yearly', label: '목표 진행 기록', table: 'goal_logs', fields: [
    field('goal_id', '목표', 'relation', { relation: 'goal' }), field('value', '진행 수치', 'number'),
  ] },
  reflection: { space: 'yearly', label: '연간 회고', fields: [] },
  tracker: { space: 'personal', label: '건강 · 재정 목표', table: 'trackers', fields: [
    field('tracker_type', '기록 유형', 'select', { options: ['건강', '재정'] }), field('unit', '단위 (kg, 원 등)'),
    field('target', '목표 수치', 'number'), field('goal_id', '연간 목표', 'relation', { relation: 'goal' }),
  ] },
  entry: { space: 'personal', label: '건강 · 재정 기록', table: 'tracker_entries', fields: [
    field('tracker_id', '건강 · 재정 목표', 'relation', { relation: 'tracker' }), field('value', '측정값', 'number'),
  ] },
  scripture: { space: 'personal', label: '성경 읽기', table: 'scripture_progress', fields: [
    field('book', '성경 권'), field('chapter', '읽은 장', 'number', { min: 1, max: 150 }),
    field('goal_id', '연간 목표', 'relation', { relation: 'goal' }),
  ] },
  project: { space: 'personal', label: '개인 프로젝트', table: 'personal_projects', fields: [
    field('status', '상태', 'select', { options: statuses }), field('url', '관련 링크', 'url'),
    field('goal_id', '연간 목표', 'relation', { relation: 'goal' }),
  ] },
  space: { space: 'spaces', label: '사용자 정의 공간', table: 'spaces', fields: [
    field('icon', '공간 아이콘 (이모지 등)'), field('show_home', '홈에 표시', 'select', { options: ['표시', '숨김'] }),
  ] },
  space_entry: { publish: true, space: 'spaces', label: '공간 기록', table: 'space_entries', fields: [
    field('space_id', '공간', 'relation', { relation: 'space' }),
  ] },
};

export const homeSections = ['yearly', 'recent', 'study', 'culture', 'photography', 'favorites', 'spaces', 'calendar_today', 'calendar_upcoming', 'calendar_mini'] as const;
export const kindList = Object.keys(catalog) as Kind[];
export const seoulDate = (date = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(date);
export const seoulYear = () => Number(seoulDate().slice(0, 4));
export const studyTemplate = '## 탐구 주제 및 질문\n\n## 원전과 출처\n\n## 개념과 논증\n\n## 관련 문헌과 참고 링크\n\n## 의문점과 반론\n\n## 비판적 검토와 나의 해석\n\n## 다음 탐구 방향\n';

export function goalProgress(detail: Record<string, string | number | null>) {
  if (detail.status === '완료') return 100;
  if (detail.method === '수치' && Number(detail.target) > 0) {
    return Math.round(Math.min(100, Math.max(0, Number(detail.current) / Number(detail.target) * 100)));
  }
  return Number(detail.progress ?? 0);
}
