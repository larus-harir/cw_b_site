import type { Root, RootContent } from 'hast';
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function publicImageIndex(url: string, slug: string | undefined) {
  const path = url.match(/^\/api\/public\/([\da-f-]{36})\/image(?:\/(\d{1,2}))?$/i);
  const index = Number(path?.[2] ?? 0);
  return path && path[1] === slug && index < 20 ? index : undefined;
}

function inlineImages(children: RootContent[], slug: string | undefined, indices: Set<number>) {
  for (const child of children) {
    if (child.type !== 'element') continue;
    if (child.tagName === 'img' && typeof child.properties.src === 'string') {
      const index = publicImageIndex(child.properties.src, slug);
      if (index !== undefined) indices.add(index);
    }
    inlineImages(child.children, slug, indices);
  }
}

export function Prose({ text, publicMode = false, publicSlug, renderGallery }: {
  text: string; publicMode?: boolean; publicSlug?: string;
  renderGallery?: (inline: ReadonlySet<number>) => ReactNode;
}) {
  const indices = new Set<number>();
  return <div className="prose"><Markdown skipHtml remarkPlugins={[remarkGfm]}
    rehypePlugins={renderGallery ? [() => (tree: Root) => {
      // The parsed tree includes resolved reference images and excludes Markdown code samples.
      inlineImages(tree.children, publicSlug, indices);
      tree.children.unshift({ type: 'element', tagName: 'div', properties: { dataPublicGallery: true }, children: [] });
    }] : undefined}
    urlTransform={(url, key) => {
      if (key === 'src' && publicMode) return publicImageIndex(url, publicSlug) === undefined ? '' : url;
      if (key === 'src') return !publicMode && /^\/api\/owner\/files\/[\da-f-]{36}(\?thumb=1)?$/i.test(url) ? url : '';
      if (url.startsWith('#')) return url;
      try {
        const parsed = new URL(url, window.location.origin);
        if (!['https:', 'http:'].includes(parsed.protocol)) return '';
        if (publicMode && (parsed.origin === window.location.origin || !/^https?:\/\//i.test(url))) return '';
        return parsed.href;
      } catch { return ''; }
    }}
    components={{
      div: ({ node, children }) => node?.properties.dataPublicGallery ? renderGallery?.(indices) : <div>{children}</div>,
      a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      img: ({ src, alt }) => src ? <img src={src} alt={alt ?? ''} loading="lazy" /> : null,
    }}>{text}</Markdown></div>;
}
