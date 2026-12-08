import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import catalog from '../library/catalog.json';
import { mightContain, readingProgress, signature, signatureBytes, trigramBits, type Chapter, type Edition } from '../shared/reader';

test('each pinned edition has its complete chapter assets and a matching search index and version', () => {
  expect(catalog.editions).toHaveLength(7);
  for (const item of catalog.editions) {
    const path = resolve('public/reader-corpus', item.id);
    const edition = JSON.parse(readFileSync(resolve(path, 'edition.json'), 'utf8')) as Edition;
    const search = readFileSync(resolve(path, 'search.bin'));
    expect(search.length).toBe(edition.chapters.length * signatureBytes);
    const hash = createHash('sha256');
    for (const [index, chapter] of edition.chapters.entries()) {
      const bytes = readFileSync(resolve(path, chapter.id + '.json'));
      hash.update(bytes);
      const parsed = JSON.parse(bytes.toString()) as Chapter;
      expect(parsed.paragraphs.length).toBe(chapter.paragraphCount);
      const first = parsed.paragraphs[0].slice(0, 27);
      expect(mightContain(trigramBits(first), search, index * signatureBytes)).toBe(true);
    }
    expect(hash.digest('hex')).toBe(item.version);
    expect(edition.version).toBe(item.version);
    expect(edition.chapters.length).toBeGreaterThan(75);
    if (item.id === 'montaigne-fr') {
      const distinct = new Set(edition.chapters.map(chapter => /^Livre I{1,3}, chapitre [0-9]+/.exec(chapter.title)?.[0]).filter(Boolean));
      expect(distinct.size).toBe(107);
    }
  }
});

test('indexes composed Unicode and estimates progress without treating the last chapter opening as completion', () => {
  const bits = signature(['한글을 읽고', 'Éléments']);
  expect(mightContain(trigramBits('한글을'), bits, 0)).toBe(true);
  expect(mightContain(trigramBits('E\u0301LE\u0301'), bits, 0)).toBe(true);
  expect(mightContain(trigramBits('kein Treffer'), bits, 0)).toBe(false);
  const chapters = [
    { id: '1', title: '서문', characters: 500, paragraphCount: 5 },
    { id: '2', title: '끝', characters: 500, paragraphCount: 5 },
  ];
  expect(readingProgress(chapters, { chapter: '2', paragraph: 0 })).toBe(60);
  expect(readingProgress(chapters, { chapter: '2', paragraph: 4 })).toBe(100);
});
