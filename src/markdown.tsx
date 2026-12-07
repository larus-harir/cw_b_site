import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function Prose({ text, publicMode = false }: { text: string; publicMode?: boolean }) {
  return <div className="prose"><Markdown skipHtml remarkPlugins={[remarkGfm]}
    urlTransform={(url, key) => {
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
      a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
      img: ({ src, alt }) => src ? <img src={src} alt={alt ?? ''} loading="lazy" /> : null,
    }}>{text}</Markdown></div>;
}
