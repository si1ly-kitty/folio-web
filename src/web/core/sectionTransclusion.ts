import type { PageRecord, RichDocNode } from '../types';
import { extractPlainTextFromDoc } from './markdownCodec';

export interface PageHeadingSection {
  headingText: string;
  level: number;
  nodes: RichDocNode[];
  plainText: string;
}

/**
 * Splits a page's RichDocNode content into named sections headed by H1/H2/H3 headings.
 * A section includes every subsequent block until the next heading of equal or higher level.
 */
export function extractPageSections(page: PageRecord): PageHeadingSection[] {
  const blocks = page.content?.content ?? [];
  const sections: PageHeadingSection[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const node = blocks[i];
    if (node.type !== 'heading') continue;
    const level = Number(node.attrs?.level ?? 1);
    const headingText = extractPlainTextFromDoc(node).trim();
    if (!headingText) continue;

    const bodyNodes: RichDocNode[] = [];
    for (let j = i + 1; j < blocks.length; j += 1) {
      const next = blocks[j];
      if (next.type === 'heading' && Number(next.attrs?.level ?? 1) <= level) {
        break;
      }
      bodyNodes.push(next);
    }

    const plainText = extractPlainTextFromDoc({ type: 'doc', content: bodyNodes }).trim();
    sections.push({
      headingText,
      level,
      nodes: bodyNodes,
      plainText,
    });
  }

  return sections;
}

/**
 * Resolves a live section embed by target page ID and optional heading title.
 * If `heading` is omitted or empty, returns a preview of the page's top-level content.
 */
export function resolveSectionEmbed(
  pages: Record<string, PageRecord>,
  targetPageId: string,
  heading?: string
): {
  page: PageRecord;
  headingText: string | null;
  nodes: RichDocNode[];
  plainText: string;
  missingHeading: boolean;
} | null {
  const page = pages[targetPageId];
  if (!page || page.trashedAt !== null) return null;

  const cleanHeading = (heading ?? '').trim();
  if (!cleanHeading) {
    const nodes = (page.content?.content ?? []).slice(0, 8);
    return {
      page,
      headingText: null,
      nodes,
      plainText: extractPlainTextFromDoc({ type: 'doc', content: nodes }).trim(),
      missingHeading: false,
    };
  }

  const sections = extractPageSections(page);
  const match = sections.find(
    (s) => s.headingText.toLowerCase() === cleanHeading.toLowerCase()
  );
  if (!match) {
    return {
      page,
      headingText: cleanHeading,
      nodes: [],
      plainText: '',
      missingHeading: true,
    };
  }

  return {
    page,
    headingText: match.headingText,
    nodes: match.nodes,
    plainText: match.plainText,
    missingHeading: false,
  };
}
