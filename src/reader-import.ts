import { strFromU8, unzipSync } from 'fflate';
import { signature, signatureBytes } from '../shared/reader';

type ImportChapter = { title: string; paragraphs: string[] };
const paragraphLimit = 60_000;
const maxText = 4 * 1024 * 1024;
const maxFile = 4 * 1024 * 1024;
const chapterLimit = 260;

function plainSections(content: string, format: string, title: string) {
  if (/html?$/i.test(format)) {
    const template = document.createElement('template');
    template.innerHTML = content;
    template.content.querySelectorAll('script,style,noscript,iframe,object,embed,svg,math,form,nav').forEach(node => node.remove());
    const sections: ImportChapter[] = [{ title, paragraphs: [] }];
    const tags = 'h1,h2,h3,h4,p,blockquote,li,pre,td,div,section,article';
    const elements = template.content.querySelectorAll(tags);
    for (const node of elements) {
      if (node.querySelector(tags)) continue;
      const value = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!value) continue;
      if (/^H[1-4]$/.test(node.tagName)) sections.push({ title: value, paragraphs: [] });
      else sections.at(-1)!.paragraphs.push(value);
    }
    if (!sections.some(section => section.paragraphs.length)) {
      sections[0].paragraphs.push(template.content.textContent?.trim() ?? '');
    }
    return sections;
  }
  const sections: ImportChapter[] = [{ title, paragraphs: [] }];
  const cleaned = content.replaceAll('\r\n', '\n');
  const blocks = cleaned.split(/\n[\t ]*\n|(?=^#{1,4}[ \t])/m);
  for (const block of blocks) {
    const heading = /^#{1,4}\s+(.+?)\n?$/s.exec(block.trim());
    if (heading && !heading[1].includes('\n')) sections.push({ title: heading[1], paragraphs: [] });
    else if (block.trim()) sections.at(-1)!.paragraphs.push(block.trim());
  }
  return sections;
}

function resolveMember(base: string, relative: string) {
  const url = new URL(relative, 'https://epub.invalid/' + base);
  if (url.origin !== 'https://epub.invalid' || url.search || url.hash) throw new Error('외부 본문을 참조하는 EPUB은 가져올 수 없습니다.');
  return decodeURIComponent(url.pathname.slice(1));
}

function epubSections(data: Uint8Array, title: string) {
  let expanded = 0;
  let entries = 0;
  const files = unzipSync(data, { filter: item => {
    expanded += item.originalSize;
    if (++entries > 700 || expanded > 20 * 1024 * 1024) throw new Error('EPUB 내부 파일의 크기 또는 수가 너무 큽니다.');
    if (/^(?:META-INF\/[^/]+\.xml|[^?#]+\.(?:opf|xhtml|html|htm)|mimetype)$/i.test(item.name)) return true;
    return false;
  } });
  const get = (name: string) => files[name] ? strFromU8(files[name]) : '';
  if (get('mimetype').trim() !== 'application/epub+zip' || get('META-INF/encryption.xml')) {
    throw new Error('DRM이 없는 EPUB 파일을 선택해 주세요.');
  }
  const readXml = (name: string) => {
    const source = get(name);
    if (!source || /<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('EPUB 목차 파일을 읽을 수 없습니다.');
    const value = new DOMParser().parseFromString(source, 'application/xml');
    if (value.getElementsByTagName('parsererror').length) throw new Error('EPUB 목차 형식을 확인해 주세요.');
    return value;
  };
  const container = readXml('META-INF/container.xml');
  const packagePath = container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path');
  if (!packagePath) throw new Error('EPUB 판본 정보를 찾을 수 없습니다.');
  const packageDoc = readXml(resolveMember('', packagePath));
  const manifest = new Map(Array.from(packageDoc.getElementsByTagNameNS('*', 'item')).map(item =>
    [item.getAttribute('id'), item.getAttribute('href')]));
  const spine = Array.from(packageDoc.getElementsByTagNameNS('*', 'itemref'));
  if (!spine.length || spine.length > chapterLimit) throw new Error('EPUB의 본문 항목 수를 확인해 주세요.');
  return spine.flatMap(item => {
    const path = manifest.get(item.getAttribute('idref'));
    if (!path) throw new Error('EPUB 내부 본문이 누락되었습니다.');
    const entry = get(resolveMember(packagePath, path));
    if (!entry) throw new Error('EPUB 내부 본문이 누락되었습니다.');
    return plainSections(entry, 'html', title);
  });
}

export async function parseBook(file: File, title: string) {
  const format = file.name.split('.').at(-1)?.toLowerCase() ?? '';
  if (!['epub','html','htm','txt','md','markdown'].includes(format) || file.size > maxFile) {
    throw new Error('4 MiB 이하의 DRM 없는 EPUB, TXT, Markdown 또는 HTML을 선택해 주세요.');
  }
  const sections = format === 'epub' ? epubSections(new Uint8Array(await file.arrayBuffer()), title)
    : plainSections(await file.text(), format, title);
  const chapters: ImportChapter[] = [];
  for (const section of sections) {
    const paragraphs = section.paragraphs.filter(value => value.trim());
    if (!paragraphs.length) continue;
    let current: ImportChapter = { title: section.title.slice(0, 300), paragraphs: [] };
    let loaded = 0;
    for (const paragraph of paragraphs) for (let cursor = 0; cursor < paragraph.length; cursor += paragraphLimit) {
      const piece = paragraph.slice(cursor, cursor + paragraphLimit);
      if (loaded + piece.length > paragraphLimit || current.paragraphs.length >= 2900) {
        chapters.push(current);
        current = { title: section.title.slice(0, 284) + ' · 계속', paragraphs: [] };
        loaded = 0;
      }
      current.paragraphs.push(piece);
      loaded += piece.length;
    }
    if (current.paragraphs.length) chapters.push(current);
  }
  if (!chapters.length || chapters.length > chapterLimit || new Blob([JSON.stringify(chapters)]).size > maxText) {
    throw new Error('본문이 비어 있거나 가져오기 한도(260절, 4 MiB)를 초과했습니다.');
  }
  const search = new Uint8Array(chapters.length * signatureBytes);
  chapters.forEach((chapter, index) => search.set(signature(chapter.paragraphs), index * signatureBytes));
  return { chapters, search: new Blob([search]) };
}
