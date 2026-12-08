import type { Mark, Selection } from '../shared/reader';

function asElement(node: Node) {
  return node instanceof Element ? node : node.parentElement;
}

function textOffset(element: Element, node: Node, offset: number) {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.setEnd(node, offset);
  const fragment = range.cloneContents();
  fragment.querySelectorAll('[data-reader-marker]').forEach(marker => marker.remove());
  return fragment.textContent?.length ?? 0;
}

export function selectedText(root: HTMLElement, paragraphs: string[]): Selection | undefined {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  const first = asElement(range.startContainer)?.closest('[data-reader-paragraph]');
  const last = asElement(range.endContainer)?.closest('[data-reader-paragraph]');
  if (!first || first !== last || !root.contains(first)) return;
  const paragraph = Number(first.getAttribute('data-reader-paragraph'));
  const start = textOffset(first, range.startContainer, range.startOffset);
  const end = textOffset(first, range.endContainer, range.endOffset);
  const quote = paragraphs[paragraph]?.slice(start, end);
  if (quote?.trim() && quote.length <= 8000) return { paragraph, start, end, quote };
}

export function pieces(text: string, marks: Mark[]) {
  const boundaries = [...new Set([0, text.length, ...marks.filter(mark => mark.style !== 'bookmark')
    .flatMap(mark => [mark.start, mark.end])])].sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1];
    const active = marks.filter(mark => mark.style !== 'bookmark' && mark.start <= start && mark.end >= end);
    return { start, end, text: text.slice(start, end), active, ending: active.filter(mark => mark.end === end) };
  });
}
