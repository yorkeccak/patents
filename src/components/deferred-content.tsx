'use client';

import type { ComponentProps } from 'react';
import type { StreamdownProps } from 'streamdown';
import type { CitationTextRenderer as CitationTextRendererType } from '@/components/citation-text-renderer';
import type { PatentChart as PatentChartType } from '@/components/financial-chart';
import { deferredComponent } from '@/lib/deferred-component';

// Markdown, math and chart rendering is only needed once a conversation starts,
// so it is kept out of the first page load.
const loadMarkdown = () => import('@/components/markdown-content');

export const Markdown = deferredComponent<StreamdownProps>(
  () => loadMarkdown().then((m) => m.Streamdown),
  ({ children }) => <div className="whitespace-pre-wrap">{children}</div>
);

export const MathBlock = deferredComponent<{ content: string }>(
  () => loadMarkdown().then((m) => m.MathBlock),
  ({ content }) => <code className="bg-muted px-1 rounded">{content}</code>
);

export const CitationTextRenderer = deferredComponent<ComponentProps<typeof CitationTextRendererType>>(
  () => loadMarkdown().then((m) => m.CitationTextRenderer),
  ({ text }) => <div className="whitespace-pre-wrap">{text}</div>
);

export const PatentChart = deferredComponent<ComponentProps<typeof PatentChartType>>(
  () => import('@/components/financial-chart').then((m) => m.PatentChart),
  () => <div className="h-[500px] w-full" />
);

export function preloadMarkdown() {
  return Promise.all([Markdown.preload(), MathBlock.preload(), CitationTextRenderer.preload()]);
}
