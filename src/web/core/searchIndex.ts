import type { PageRecord, RichDocNode, SearchHit, WorkspaceData } from '../types';
import { extractPageTags, getBreadcrumbChain } from './workspaceGraph';
import { extractPlainTextFromDoc } from './markdownCodec';

function extractHeadingsFromDoc(doc: RichDocNode | undefined): string[] {
  const headings: string[] = [];
  const walk = (node: RichDocNode | undefined): void => {
    if (!node) return;
    if (node.type === 'heading') {
      const text = extractPlainTextFromDoc(node).trim();
      if (text) headings.push(text);
    }
    if (node.content) {
      for (const child of node.content) walk(child);
    }
  };
  walk(doc);
  return headings;
}

interface IndexedPageEntry {
  pageId: string;
  updatedAt: number;
  title: string;
  titleLower: string;
  icon: string;
  kind: PageRecord['kind'];
  favorite: boolean;
  plainText: string;
  plainLower: string;
  headings: string[];
  headingsLower: string[];
  tags: string[];
  tagsLower: string[];
  breadcrumb: string;
  breadcrumbLower: string;
  tokenSet: Set<string>;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_#@.-]+/)
    .filter((t) => t.length >= 2);
}

/**
 * Incremental, per-page memoized search index.
 *
 * Invalidates and re-extracts TipTap AST plain text ONLY for pages whose
 * `updatedAt` timestamp or `parentId` changed since the last query — keeping
 * Ctrl+K search instant (<5ms) on workspaces with thousands of pages without
 * requiring CSP-blocked inline Web Workers.
 */
export class WorkspaceSearchIndex {
  private entries = new Map<string, IndexedPageEntry>();
  private parentSignature = new Map<string, string>();
  private lastBuildIndexedCount = 0;
  private lastBuildReusedCount = 0;

  public sync(workspace: WorkspaceData): { indexed: number; reused: number; total: number } {
    let indexed = 0;
    let reused = 0;
    const liveIds = new Set<string>();

    for (const page of Object.values(workspace.pages)) {
      if (page.trashedAt !== null) continue;
      liveIds.add(page.id);

      const pSig = `${page.parentId ?? ''}|${page.title}|${page.icon}|${page.favorite ? '1' : '0'}`;
      const existing = this.entries.get(page.id);
      if (
        existing &&
        existing.updatedAt === page.updatedAt &&
        this.parentSignature.get(page.id) === pSig
      ) {
        reused++;
        continue;
      }

      const plainText = extractPlainTextFromDoc(page.content);
      const headings = extractHeadingsFromDoc(page.content);
      const tags = extractPageTags(page);
      const breadcrumb = getBreadcrumbChain(workspace.pages, page.id)
        .slice(0, -1)
        .map((p) => p.title || 'Untitled')
        .join(' / ');

      const title = page.title || 'Untitled';
      const titleLower = title.toLowerCase();
      const plainLower = plainText.toLowerCase();
      const headingsLower = headings.map((h) => h.toLowerCase());
      const tagsLower = tags.map((t) => t.toLowerCase());
      const breadcrumbLower = breadcrumb.toLowerCase();

      const tokenSet = new Set<string>([
        ...tokenize(title),
        ...tokenize(plainText),
        ...headings.flatMap(tokenize),
        ...tags.flatMap(tokenize),
      ]);

      this.entries.set(page.id, {
        pageId: page.id,
        updatedAt: page.updatedAt,
        title,
        titleLower,
        icon: page.icon,
        kind: page.kind,
        favorite: page.favorite,
        plainText,
        plainLower,
        headings,
        headingsLower,
        tags,
        tagsLower,
        breadcrumb,
        breadcrumbLower,
        tokenSet,
      });
      this.parentSignature.set(page.id, pSig);
      indexed++;
    }

    // Evict trashed or deleted pages
    for (const id of Array.from(this.entries.keys())) {
      if (!liveIds.has(id)) {
        this.entries.delete(id);
        this.parentSignature.delete(id);
      }
    }

    this.lastBuildIndexedCount = indexed;
    this.lastBuildReusedCount = reused;
    return { indexed, reused, total: this.entries.size };
  }

  public getStats(): { total: number; lastIndexed: number; lastReused: number } {
    return {
      total: this.entries.size,
      lastIndexed: this.lastBuildIndexedCount,
      lastReused: this.lastBuildReusedCount,
    };
  }

  public search(
    workspace: WorkspaceData,
    rawQuery: string,
    options?: {
      tagFilter?: string;
      kindFilter?: 'all' | 'page' | 'database' | 'canvas';
      favoritesOnly?: boolean;
      updatedAfter?: number;
      limit?: number;
    }
  ): SearchHit[] {
    this.sync(workspace);
    const limit = options?.limit ?? 40;
    const tagFilterLower = options?.tagFilter?.trim().toLowerCase() ?? '';
    const kindFilter = options?.kindFilter ?? 'all';
    const favoritesOnly = Boolean(options?.favoritesOnly);
    const updatedAfter = options?.updatedAfter;

    let queryStr = rawQuery.trim().toLowerCase();
    let inlineTag = '';
    const tagMatch = /(?:^|\s)(?:tag:|#)([a-z0-9_-]+)/i.exec(queryStr);
    if (tagMatch) {
      inlineTag = tagMatch[1].toLowerCase();
      queryStr = queryStr.replace(tagMatch[0], ' ').trim();
    }
    const effectiveTag = tagFilterLower || inlineTag;
    const terms = queryStr.split(/\s+/).filter(Boolean);

    const hits: SearchHit[] = [];

    for (const entry of this.entries.values()) {
      if (kindFilter !== 'all' && entry.kind !== kindFilter) continue;
      if (favoritesOnly && !entry.favorite) continue;
      if (updatedAfter && entry.updatedAt < updatedAfter) continue;
      if (effectiveTag && !entry.tagsLower.some((t) => t.includes(effectiveTag))) {
        continue;
      }

      if (terms.length === 0) {
        hits.push({
          pageId: entry.pageId,
          title: entry.title,
          icon: entry.icon,
          kind: entry.kind,
          breadcrumb: entry.breadcrumb,
          snippet: entry.plainText.slice(0, 120),
          tags: entry.tags,
          updatedAt: entry.updatedAt,
          score: entry.updatedAt / 1e12,
        });
        continue;
      }

      let score = 0;
      let matchedAll = true;
      let matchedHeading: string | undefined;

      for (const term of terms) {
        let termMatched = false;

        if (entry.titleLower === term) {
          score += 120;
          termMatched = true;
        } else if (entry.titleLower.startsWith(term)) {
          score += 90;
          termMatched = true;
        } else if (entry.titleLower.includes(term)) {
          score += 65;
          termMatched = true;
        }

        const headingIdx = entry.headingsLower.findIndex((h) => h.includes(term));
        if (headingIdx >= 0) {
          score += 48;
          if (!matchedHeading) matchedHeading = entry.headings[headingIdx];
          termMatched = true;
        }

        if (entry.tagsLower.some((t) => t.includes(term))) {
          score += 42;
          termMatched = true;
        }

        if (entry.breadcrumbLower.includes(term)) {
          score += 20;
          termMatched = true;
        }

        if (entry.tokenSet.has(term)) {
          score += 32;
          termMatched = true;
        } else if (entry.plainLower.includes(term)) {
          score += 22;
          termMatched = true;
        }

        if (!termMatched) {
          matchedAll = false;
          break;
        }
      }

      if (!matchedAll || score <= 0) continue;

      let snippet = entry.plainText.slice(0, 130);
      if (terms[0]) {
        const idx = entry.plainLower.indexOf(terms[0]);
        if (idx >= 0) {
          const start = Math.max(0, idx - 36);
          const end = Math.min(entry.plainText.length, idx + 95);
          snippet =
            (start > 0 ? '…' : '') +
            entry.plainText.slice(start, end).trim() +
            (end < entry.plainText.length ? '…' : '');
        }
      }

      hits.push({
        pageId: entry.pageId,
        title: entry.title,
        icon: entry.icon,
        kind: entry.kind,
        breadcrumb: entry.breadcrumb,
        snippet,
        matchedHeading,
        tags: entry.tags,
        updatedAt: entry.updatedAt,
        score,
      });
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

export const sharedWorkspaceSearchIndex = new WorkspaceSearchIndex();
