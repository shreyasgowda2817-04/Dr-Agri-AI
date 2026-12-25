import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useState } from 'react';

function safeLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password)
      return url.href;
  } catch {
    return '';
  }
  return '';
}
const Heading = ({ children }) => (
  <h3 className="font-bold text-[1.08em] leading-snug mt-4 mb-2 first:mt-0">
    {children}
  </h3>
);
const elements = {
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  p: ({ children }) => <p className="mb-2.5 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="list-disc ps-5 my-2.5 space-y-1 marker:text-emerald-600">
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal ps-6 my-2.5 space-y-1">
      {children}
    </ol>
  ),
  a: ({ href, children }) =>
    href ? (
      <a
        href={href}
        rel="noopener noreferrer nofollow"
        target="_blank"
        className="underline underline-offset-2"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => (
    <div className="max-w-full overflow-x-auto my-3" tabIndex={0}>
      <table className="text-left w-full [&_td]:p-2 [&_th]:p-2 [&_tr]:border-b">
        {children}
      </table>
    </div>
  ),
  pre: ({ children }) => (
    <pre className="overflow-auto p-2 rounded-lg bg-black/5">{children}</pre>
  ),
  hr: () => <hr className="my-3 opacity-30" />,
};
export function MarkdownRenderer({ content = '', pending = false }) {
  // Display completed blocks only. No link activation from an incomplete packet.
  let value = content.replace(/^([ \t]*)[•●]\s+/gm, '$1- ');
  if (pending) value = value.slice(0, value.lastIndexOf('\n') + 1);
  return (
    <div className="min-w-0 max-w-full text-[16px] leading-[1.6] [overflow-wrap:anywhere]">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        urlTransform={pending ? () => '' : safeLink}
        components={elements}
      >
        {value}
      </ReactMarkdown>
    </div>
  );
}
export function ExpandableResponse({ content, lang }) {
  const [expanded, set] = useState(false);
  const parts = content.split(/\n\s*\n/);
  const fold =
    content.length > 700 &&
    parts.length > 2 &&
    !/safety|danger|warning|ಎಚ್ಚರಿಕೆ|चेतावनी/i.test(content);
  return (
    <>
      <MarkdownRenderer
        content={fold && !expanded ? parts.slice(0, 2).join('\n\n') : content}
      />
      {fold && (
        <button
          className="font-bold underline"
          aria-expanded={expanded}
          onClick={() => set(!expanded)}
        >
          {lang(expanded ? 'Show less|ಕಡಿಮೆ|कम देखें' : 'Show more|ಇನ್ನಷ್ಟು|और देखें')}
        </button>
      )}
    </>
  );
}
