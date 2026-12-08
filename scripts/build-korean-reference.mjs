import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { signature } from '../shared/reader.ts';

const corpus = 'public/reader-corpus';
const sha = value => createHash('sha256').update(value).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const editions = [
  ['kant-b','kant-ko-b'],
  ['kant-a','kant-ko-a'],
  ['nietzsche-de','nietzsche-ko'],
  ['montaigne-fr','montaigne-ko'],
];
const catalog = read('library/catalog.json');
catalog.editions = catalog.editions.filter(item => !item.reference);

for (const [sourceId, targetId] of editions) {
  const source = read(corpus + '/' + sourceId + '/edition.json');
  const draft = read('library/korean-reference/' + targetId + '.json');
  if (draft.sourceVersion !== source.version) throw new Error(targetId + ': verify the translation against the new source version');
  const sourcePath = corpus + '/' + sourceId;
  const output = corpus + '/' + targetId;
  const reference = {
    editionId: source.id, version: source.version, language: source.language, label: source.label,
    totalSections: source.chapters.length, translatedSections: Object.keys(draft.chapters).length,
  };
  if (!reference.translatedSections) throw new Error(targetId + ': empty edition');
  const chapters = [];
  const signatures = [];
  const bodies = [];
  mkdirSync(output, { recursive: true });
  for (const chapter of source.chapters) {
    const translation = draft.chapters[chapter.id];
    if (!translation) continue;
    const original = read(sourcePath + '/' + chapter.id + '.json');
    const referenceText = translation.referenceText;
    if (referenceText && (source.id !== 'montaigne-fr' ||
      !/^https:\/\/fr\.wikisource\.org\/w\/index\.php\?title=Essais\/Livre_I\/Chapitre_\d+&oldid=\d+$/.test(referenceText.source) ||
      referenceText.paragraphs.some(text => !text?.trim()))) {
      throw new Error(targetId + '/' + chapter.id + ': verify the pinned Wikisource chapter');
    }
    const sourceParagraphs = referenceText?.paragraphs ?? original.paragraphs;
    if (!translation.title?.trim() || translation.paragraphs.length !== sourceParagraphs.length ||
      translation.paragraphs.some((text, index) => !text?.trim() || text === sourceParagraphs[index])) {
      throw new Error(targetId + '/' + chapter.id + ': each source paragraph requires a Korean translation');
    }
    const notes = original.notes ?? [];
    if (notes.length !== (translation.notes?.length ?? 0) || translation.notes?.some(text => !text?.trim())) {
      throw new Error(targetId + '/' + chapter.id + ': source notes and Korean notes must match');
    }
    const document = JSON.stringify({ paragraphs: translation.paragraphs,
      notes: notes.map((note, index) => ({ ...note, text: translation.notes[index] })),
      ...(original.citations ? { citations: original.citations } : {}),
      ...(referenceText ? { referenceText } : {}),
    });
    chapters.push({ ...chapter, title: translation.title, source: referenceText?.source ?? chapter.source, paragraphCount: translation.paragraphs.length, characters: translation.paragraphs.join('').length,
      anchorVersion: sha(source.version + ':' + chapter.id + ':' + document) });
    bodies.push(Buffer.from(document));
    signatures.push(signature(translation.paragraphs));
  }
  if (chapters.length !== reference.translatedSections) throw new Error(targetId + ': unknown chapter in translation input');
  const edition = { id: targetId, bookId: source.bookId, label: draft.label, language: 'ko', translator: 'AI 참고 번역',
    year: source.year, source: source.source, acquired: draft.acquired, license: draft.license,
    coverage: draft.coverage, version: sha(Buffer.concat(bodies)), reference };
  for (const [index, chapter] of chapters.entries()) writeFileSync(output + '/' + chapter.id + '.json', bodies[index]);
  writeFileSync(output + '/search.bin', Buffer.concat(signatures));
  writeFileSync(output + '/edition.json', JSON.stringify({ ...edition, chapters }));
  catalog.editions.push(edition);
  console.log(edition.id, chapters.length + '/' + source.chapters.length, 'sections');
}
writeFileSync('library/catalog.json', JSON.stringify(catalog, null, 2) + '\n');
