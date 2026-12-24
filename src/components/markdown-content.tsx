'use client';

import 'katex/dist/katex.min.css';
import katex from 'katex';

export { Streamdown } from 'streamdown';
export { CitationTextRenderer } from '@/components/citation-text-renderer';

export function MathBlock({ content }: { content: string }) {
  let html: string;
  try {
    html = katex.renderToString(content, {
      displayMode: true,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return <code className="bg-muted px-1 rounded">{content}</code>;
  }
  return <div dangerouslySetInnerHTML={{ __html: html }} className="katex-display my-4" />;
}
