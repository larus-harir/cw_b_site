export const publicKinds = ['writing', 'review', 'photo', 'album', 'study_project', 'study_note'] as const;

export const publicMediaGroups = {
  music: ['음악', '앨범', '음반', 'music', 'album'],
  film: ['영화', '드라마', 'film', 'movie'],
  book: ['책', '도서', '문학', '독서', 'book'],
  performance: ['공연', '연극', '뮤지컬', '콘서트', 'performance', 'concert'],
  exhibition: ['전시', 'exhibition'],
} as const;

export const publicCategories = {
  writing: '글', music: '음악', film: '영화', book: '책', photo: '사진',
  performance: '공연', exhibition: '전시', study: '학습', review: '기타 감상',
} as const;
export type PublicCategory = keyof typeof publicCategories;
export type PublicHome = { categories: PublicCategory[]; introduction: string; showEmpty: boolean };
export const defaultPublicHome: PublicHome = {
  categories: ['writing', 'music', 'film', 'book', 'photo'], introduction: '', showEmpty: true,
};

export function publicHomeFromJSON(value: unknown): PublicHome {
  let settings: Partial<PublicHome> | null;
  try { settings = typeof value === 'string' ? JSON.parse(value) : null; } catch { settings = null; }
  if (!settings || !Array.isArray(settings.categories)) return defaultPublicHome;
  return {
    categories: [...new Set(settings.categories.filter(key => Object.hasOwn(publicCategories, key)))],
    introduction: typeof settings.introduction === 'string' ? settings.introduction.slice(0, 240) : '',
    showEmpty: settings.showEmpty === true,
  };
}
