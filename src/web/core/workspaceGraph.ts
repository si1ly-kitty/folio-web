import type { BacklinkEntry, DatabaseSchema, PageRecord, RichDocNode, SearchHit } from '../types';
import { extractPlainTextFromDoc, extractWikilinkTargets } from './markdownCodec';

export interface SidebarTreeNode {
  page: PageRecord;
  children: SidebarTreeNode[];
}

export function buildSidebarTree(pages: Record<string, PageRecord>): SidebarTreeNode[] {
  const activePages = Object.values(pages).filter(
    (p) => p.trashedAt === null && p.databaseId === null
  );

  const byParent = new Map<string | null, PageRecord[]>();
  for (const page of activePages) {
    const parentKey = page.parentId && pages[page.parentId]?.trashedAt === null ? page.parentId : null;
    const list = byParent.get(parentKey) ?? [];
    list.push(page);
    byParent.set(parentKey, list);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  const buildBranch = (parentId: string | null, seen: Set<string>): SidebarTreeNode[] => {
    const items = byParent.get(parentId) ?? [];
    return items
      .filter((p) => !seen.has(p.id))
      .map((page) => {
        const nextSeen = new Set(seen);
        nextSeen.add(page.id);
        return {
          page,
          children: buildBranch(page.id, nextSeen),
        };
      });
  };

  return buildBranch(null, new Set());
}

export function getBreadcrumbChain(
  pages: Record<string, PageRecord>,
  pageId: string
): PageRecord[] {
  const chain: PageRecord[] = [];
  const seen = new Set<string>();
  let cursor: PageRecord | undefined = pages[pageId];

  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.unshift(cursor);
    const parentRef: string | null = cursor.parentId ?? cursor.databaseId;
    cursor = parentRef ? pages[parentRef] : undefined;
  }

  return chain;
}

export function collectDescendantIds(
  pages: Record<string, PageRecord>,
  rootId: string
): string[] {
  const result: string[] = [];
  const queue: string[] = [rootId];
  const seen = new Set<string>([rootId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const p of Object.values(pages)) {
      if ((p.parentId === current || p.databaseId === current) && !seen.has(p.id)) {
        seen.add(p.id);
        result.push(p.id);
        queue.push(p.id);
      }
    }
  }

  return result;
}

export function computeBacklinks(
  pages: Record<string, PageRecord>,
  targetPageId: string
): BacklinkEntry[] {
  const target = pages[targetPageId];
  if (!target) return [];
  const targetTitleLower = target.title.trim().toLowerCase();
  const entries: BacklinkEntry[] = [];
  const addedSources = new Set<string>();

  for (const page of Object.values(pages)) {
    if (page.trashedAt !== null || page.id === targetPageId) continue;
    const links = extractWikilinkTargets(page.content);
    for (const link of links) {
      const idMatches = link.pageId && link.pageId === targetPageId;
      const titleMatches =
        !link.pageId && targetTitleLower && link.title.trim().toLowerCase() === targetTitleLower;
      if ((idMatches || titleMatches) && !addedSources.has(page.id)) {
        addedSources.add(page.id);
        entries.push({
          sourcePageId: page.id,
          sourceTitle: page.title || 'Untitled',
          sourceIcon: page.icon || '📄',
          snippet: link.context || page.title,
        });
      }
    }
  }

  return entries.sort((a, b) => a.sourceTitle.localeCompare(b.sourceTitle));
}

export interface SearchWorkspaceOptions {
  kind?: 'all' | 'page' | 'database' | 'canvas';
  favoritesOnly?: boolean;
  tag?: string;
  dateRange?: 'all' | 'today' | 'week' | 'month';
}

export function extractPageTags(page: PageRecord): string[] {
  const tags = new Set<string>();
  for (const prop of page.pageProperties) {
    if (prop.type === 'multiSelect' && Array.isArray(prop.value)) {
      for (const v of prop.value) {
        if (typeof v === 'string' && v.trim()) tags.add(v.trim());
      }
    } else if (prop.type === 'select' && typeof prop.value === 'string' && prop.value.trim()) {
      tags.add(prop.value.trim());
    }
  }
  for (const [key, val] of Object.entries(page.dbValues)) {
    if (key.startsWith('_')) continue;
    if (Array.isArray(val)) {
      for (const v of val) {
        if (typeof v === 'string' && v.trim() && !v.startsWith('row-') && !v.startsWith('page-')) {
          tags.add(v.trim());
        }
      }
    }
  }
  return Array.from(tags);
}

function extractHeadings(doc: RichDocNode | undefined): string[] {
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

export function fuzzySubsequenceScore(haystack: string, needle: string): number {
  const cleanNeedle = needle.replace(/\s+/g, '').toLowerCase();
  if (!cleanNeedle || cleanNeedle.length > haystack.length) return 0;
  const hay = haystack.toLowerCase();
  let hi = 0;
  let score = 0;
  let consecutive = 0;

  for (let ni = 0; ni < cleanNeedle.length; ni += 1) {
    const ch = cleanNeedle[ni];
    const found = hay.indexOf(ch, hi);
    if (found === -1) return 0;
    if (found === hi) {
      consecutive += 1;
      score += 4 + consecutive * 2;
    } else {
      consecutive = 0;
      const isBoundary = found === 0 || /[\s/_-]/.test(hay[found - 1]);
      score += isBoundary ? 5 : 1;
    }
    hi = found + 1;
  }

  return score;
}

export function searchWorkspace(
  pages: Record<string, PageRecord>,
  query: string,
  options?: SearchWorkspaceOptions
): SearchHit[] {
  const q = query.trim().toLowerCase();
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const active = Object.values(pages).filter((p) => {
    if (p.trashedAt !== null) return false;
    if (options?.kind && options.kind !== 'all' && p.kind !== options.kind) return false;
    if (options?.favoritesOnly && !p.favorite) return false;
    if (options?.dateRange && options.dateRange !== 'all') {
      const cutoff =
        options.dateRange === 'today'
          ? now - dayMs
          : options.dateRange === 'week'
          ? now - 7 * dayMs
          : now - 30 * dayMs;
      if (p.updatedAt < cutoff) return false;
    }
    if (options?.tag && options.tag.trim()) {
      const tagNeedle = options.tag.trim().toLowerCase();
      const pageTags = extractPageTags(p);
      if (!pageTags.some((t) => t.toLowerCase() === tagNeedle)) return false;
    }
    return true;
  });

  if (!q) {
    return active
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 18)
      .map((p) => {
        const crumbs = getBreadcrumbChain(pages, p.id);
        return {
          pageId: p.id,
          title: p.title || 'Untitled',
          icon: p.icon || (p.kind === 'database' ? '🗂️' : p.kind === 'canvas' ? '🎨' : '📄'),
          kind: p.kind,
          breadcrumb: crumbs
            .slice(0, -1)
            .map((c) => c.title || 'Untitled')
            .join(' / '),
          snippet: extractPlainTextFromDoc(p.content).slice(0, 96),
          tags: extractPageTags(p),
          updatedAt: p.updatedAt,
          score: 1,
        };
      });
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const hits: SearchHit[] = [];

  for (const page of active) {
    const titleLower = (page.title || 'Untitled').toLowerCase();
    const plainBody = extractPlainTextFromDoc(page.content);
    const bodyLower = plainBody.toLowerCase();
    const headings = extractHeadings(page.content);
    const tags = extractPageTags(page);
    const propText = [
      ...page.pageProperties.map((pr) => `${pr.name} ${String(pr.value ?? '')}`),
      ...Object.entries(page.dbValues)
        .filter(([k]) => !k.startsWith('_'))
        .map(([, v]) => String(v ?? '')),
    ]
      .join(' ')
      .toLowerCase();

    const crumbs = getBreadcrumbChain(pages, page.id);
    const breadcrumb = crumbs
      .slice(0, -1)
      .map((c) => c.title || 'Untitled')
      .join(' / ');
    const combined = `${titleLower} ${breadcrumb.toLowerCase()} ${bodyLower} ${propText}`;

    const exactTokensMatch = tokens.every((tok) => combined.includes(tok));
    const fuzzyTitleScore = !exactTokensMatch ? fuzzySubsequenceScore(titleLower, q) : 0;
    const matchedHeading =
      headings.find((h) => h.toLowerCase().includes(q)) ??
      headings.find((h) => tokens.every((tok) => h.toLowerCase().includes(tok))) ??
      headings.find((h) => fuzzySubsequenceScore(h, q) >= q.length * 3);

    if (!exactTokensMatch && fuzzyTitleScore === 0 && !matchedHeading) {
      continue;
    }

    let score = 0;
    if (titleLower === q) score += 120;
    else if (titleLower.startsWith(q)) score += 80;
    else if (titleLower.includes(q)) score += 50;
    else if (tokens.every((tok) => titleLower.includes(tok))) score += 40;
    else if (fuzzyTitleScore > 0) score += Math.min(38, Math.max(12, fuzzyTitleScore));

    if (matchedHeading) {
      score += 28;
    }

    let snippet = plainBody.slice(0, 110);
    const phraseIdx = bodyLower.indexOf(q);
    const firstTokIdx = phraseIdx !== -1 ? phraseIdx : bodyLower.indexOf(tokens[0]);
    if (firstTokIdx !== -1) {
      score += phraseIdx !== -1 ? 30 : 20;
      const matchLen = phraseIdx !== -1 ? q.length : tokens[0].length;
      const start = Math.max(0, firstTokIdx - 32);
      const end = Math.min(plainBody.length, firstTokIdx + matchLen + 78);
      snippet =
        (start > 0 ? '…' : '') +
        plainBody.slice(start, end) +
        (end < plainBody.length ? '…' : '');
    }

    if (propText.includes(q) || tokens.some((tok) => propText.includes(tok))) {
      score += 15;
      if (firstTokIdx === -1 && propText.trim()) {
        const cleanProps = [
          ...page.pageProperties
            .filter((pr) => pr.value !== null && pr.value !== '')
            .map((pr) => `${pr.name}: ${String(pr.value)}`),
          ...Object.entries(page.dbValues)
            .filter(([k, v]) => !k.startsWith('_') && v !== null && v !== '')
            .map(([, v]) => String(v)),
        ].join(' · ');
        if (cleanProps) snippet = cleanProps.slice(0, 110);
      }
    }
    if (firstTokIdx === -1 && breadcrumb.toLowerCase().includes(q) && !snippet) {
      snippet = breadcrumb;
    }
    if (score === 0) score = 10;

    hits.push({
      pageId: page.id,
      title: page.title || 'Untitled',
      icon: page.icon || (page.kind === 'database' ? '🗂️' : page.kind === 'canvas' ? '🎨' : '📄'),
      kind: page.kind,
      breadcrumb,
      snippet,
      matchedHeading,
      tags,
      updatedAt: page.updatedAt,
      score,
    });
  }

  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

export type KnowledgeGraphEdgeKind = 'wikilink' | 'hierarchy' | 'relation';

export interface KnowledgeGraphNode {
  id: string;
  title: string;
  icon: string;
  kind: 'page' | 'database' | 'canvas';
  isDatabaseRow: boolean;
  tags: string[];
  degree: number;
  isOrphan: boolean;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: KnowledgeGraphEdgeKind;
}

export interface KnowledgeGraphData {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  orphanIds: string[];
  allTags: string[];
}

export function buildKnowledgeGraph(
  pages: Record<string, PageRecord>,
  databases: Record<string, DatabaseSchema>
): KnowledgeGraphData {
  const activePages = Object.values(pages).filter((p) => p.trashedAt === null);
  const titleToId = new Map<string, string>();
  const allTagSet = new Set<string>();

  for (const p of activePages) {
    const key = p.title.trim().toLowerCase();
    if (key && !titleToId.has(key)) titleToId.set(key, p.id);
    for (const tag of extractPageTags(p)) allTagSet.add(tag);
  }

  const edgeKeys = new Set<string>();
  const edges: KnowledgeGraphEdge[] = [];
  const linkDegree = new Map<string, number>();
  const totalDegree = new Map<string, number>();

  const addEdge = (source: string, target: string, kind: KnowledgeGraphEdgeKind) => {
    if (!source || !target || source === target) return;
    if (!pages[source] || pages[source].trashedAt !== null) return;
    if (!pages[target] || pages[target].trashedAt !== null) return;
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: key, source, target, kind });
    totalDegree.set(source, (totalDegree.get(source) ?? 0) + 1);
    totalDegree.set(target, (totalDegree.get(target) ?? 0) + 1);
    if (kind === 'wikilink' || kind === 'relation') {
      linkDegree.set(source, (linkDegree.get(source) ?? 0) + 1);
      linkDegree.set(target, (linkDegree.get(target) ?? 0) + 1);
    }
  };

  for (const page of activePages) {
    // 1. Parent-child hierarchy edges
    if (page.parentId && pages[page.parentId]?.trashedAt === null) {
      addEdge(page.parentId, page.id, 'hierarchy');
    }

    // 2. Wikilink edges
    const wikilinks = extractWikilinkTargets(page.content);
    for (const link of wikilinks) {
      const targetId =
        (link.pageId && pages[link.pageId] ? link.pageId : '') ||
        titleToId.get(link.title.trim().toLowerCase()) ||
        '';
      if (targetId) {
        addEdge(page.id, targetId, 'wikilink');
      }
    }

    // 3. Database relation edges
    if (page.databaseId && databases[page.databaseId]) {
      const schema = databases[page.databaseId];
      for (const col of schema.columns) {
        if (col.type !== 'relation') continue;
        const raw = page.dbValues[col.id];
        const linkedIds = Array.isArray(raw) ? raw : typeof raw === 'string' && raw ? [raw] : [];
        for (const targetId of linkedIds) {
          if (typeof targetId === 'string') {
            addEdge(page.id, targetId, 'relation');
          }
        }
      }
    }
  }

  const orphanIds: string[] = [];
  const nodes: KnowledgeGraphNode[] = activePages.map((page) => {
    const degree = totalDegree.get(page.id) ?? 0;
    const semanticDegree = linkDegree.get(page.id) ?? 0;
    const isOrphan = !page.databaseId && semanticDegree === 0;
    if (isOrphan) orphanIds.push(page.id);
    return {
      id: page.id,
      title: page.title || 'Untitled',
      icon: page.icon || (page.kind === 'database' ? '🗂️' : page.kind === 'canvas' ? '🎨' : '📄'),
      kind: page.kind,
      isDatabaseRow: Boolean(page.databaseId),
      tags: extractPageTags(page),
      degree,
      isOrphan,
    };
  });

  return {
    nodes,
    edges,
    orphanIds,
    allTags: Array.from(allTagSet).sort((a, b) => a.localeCompare(b)),
  };
}

export type TreeDropPosition = 'before' | 'inside' | 'after';

/**
 * Reorder or nest a sidebar page relative to a target page with cycle protection.
 */
export function reparentOrReorderPage(
  pages: Record<string, PageRecord>,
  draggedId: string,
  targetId: string,
  position: TreeDropPosition
): Record<string, PageRecord> {
  if (draggedId === targetId) return pages;
  const dragged = pages[draggedId];
  const target = pages[targetId];
  if (!dragged || !target || dragged.databaseId !== null || target.databaseId !== null) {
    return pages;
  }

  // Prevent dropping a page into itself or any of its own descendants
  const descendants = new Set(collectDescendantIds(pages, draggedId));
  if (descendants.has(targetId)) {
    return pages;
  }

  const nextParentId = position === 'inside' ? target.id : target.parentId;
  const siblings = Object.values(pages)
    .filter(
      (p) =>
        p.trashedAt === null &&
        p.databaseId === null &&
        p.parentId === nextParentId &&
        p.id !== draggedId
    )
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

  let insertIndex = siblings.length;
  if (position !== 'inside') {
    const targetIdx = siblings.findIndex((s) => s.id === targetId);
    if (targetIdx !== -1) {
      insertIndex = position === 'before' ? targetIdx : targetIdx + 1;
    }
  }

  const nextPages: Record<string, PageRecord> = { ...pages };
  const updatedDragged: PageRecord = {
    ...dragged,
    parentId: nextParentId,
    updatedAt: Date.now(),
  };

  const reordered = [...siblings];
  reordered.splice(insertIndex, 0, updatedDragged);

  reordered.forEach((item, idx) => {
    nextPages[item.id] = {
      ...(item.id === draggedId ? updatedDragged : item),
      order: idx,
    };
  });

  return nextPages;
}

