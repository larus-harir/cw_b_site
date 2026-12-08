export type Book = { id: string; title: string; author: string; projectId: string | null; goalId?: string | null };
export type ChapterInfo = { id: string; title: string; characters: number; paragraphCount: number; source?: string; parallel?: string; anchorVersion?: string };
export type ReferenceSource = {
  editionId: string; version: string; language: string; label: string; translatedSections: number; totalSections: number;
};
export type EditionInfo = {
  id: string; bookId: string; label: string; language: string; translator: string; year: string;
  source: string; license: string; acquired: string; coverage: string; version: string; originalName?: string; reference?: ReferenceSource;
};
export type Edition = EditionInfo & { chapters: ChapterInfo[] };
export function readerAnchorVersion(edition: Edition, chapterId: string) {
  const chapter = edition.chapters.find(item => item.id === chapterId);
  return chapter ? chapter.anchorVersion ?? edition.version : undefined;
}
export function isKorean(edition: Pick<EditionInfo, 'language'>) {
  return edition.language === 'ko' || edition.language.startsWith('ko-');
}
export type SourceNote = { label: string; text: string; role: 'author' | 'translator' | 'edition'; paragraph?: number };
export type Chapter = { paragraphs: string[]; notes?: SourceNote[]; citations?: Record<number, string>;
  referenceText?: { paragraphs: string[]; source: string } };
export type Position = { edition_id: string; book_id: string; version: string; chapter: string; paragraph: number; updated_at: string };
export type ShelfBook = Book & { editions: EditionInfo[]; position?: Position; progress: number; marks: number };
export const markTypes = ['메모','나의 생각','나의 해석','개념 정리','의문','비판 및 반론','참고문헌','번역 비교'] as const;
export type MarkType = typeof markTypes[number];
export type MarkStyle = 'highlight' | 'underline' | 'note' | 'bookmark';
export type Selection = { paragraph: number; start: number; end: number; quote: string };
export type Mark = Omit<Selection, 'quote'> & {
  id: string; book_id: string; edition_id: string; version: string; chapter: string;
  quote: string; before_text: string; after_text: string; style: MarkStyle;
  type: MarkType; body: string; updated_at: string; created_at: string;
};
export type Preferences = { size: number; line: number; width: number; palette: 'auto' | 'light' | 'dark' | 'paper'; serif: boolean };
export const readerDefaults: Preferences = { size: 19, line: 1.85, width: 68, palette: 'auto', serif: true };
export function readingProgress(chapters: ChapterInfo[], position?: Pick<Position, 'chapter' | 'paragraph'>) {
  if (!position) return 0;
  const index = chapters.findIndex(chapter => chapter.id === position.chapter);
  if (index < 0) return 0;
  const chapter = chapters[index];
  const previous = chapters.slice(0, index).reduce((sum, entry) => sum + entry.characters, 0);
  const ratio = Math.min(1, (position.paragraph + 1) / Math.max(1, chapter.paragraphCount));
  const total = chapters.reduce((sum, entry) => sum + entry.characters, 0);
  return total ? Math.round((previous + ratio * chapter.characters) / total * 100) : 0;
}

export function normalizedSearch(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

// A large chapter can be skipped if any query trigram is absent from its signature.
export const signatureBytes = 2048;
export function trigramBits(text: string) {
  const units = Array.from(normalizedSearch(text));
  const result: number[] = [];
  for (let index = 2; index < units.length; index++) {
    const a = units[index - 2].codePointAt(0)!;
    const b = units[index - 1].codePointAt(0)!;
    const c = units[index].codePointAt(0)!;
    result.push((a * 193 + b * 769 + c * 6151) & (signatureBytes * 8 - 1));
  }
  return result;
}
export function signature(paragraphs: string[]) {
  const result = new Uint8Array(signatureBytes);
  for (const paragraph of paragraphs) {
    for (const bit of trigramBits(paragraph)) result[bit >> 3] |= 1 << (bit & 7);
  }
  return result;
}
export function mightContain(bits: number[], index: Uint8Array, offset: number) {
  return bits.every(bit => index[offset + (bit >> 3)] & (1 << (bit & 7)));
}
