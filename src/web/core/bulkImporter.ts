import { unzipSync, strFromU8 } from 'fflate';
import type { DatabaseColumn, DatabaseSchema, PageRecord, PropertyValue } from '../types';
import { parseCsvText } from './databaseEngine';
import { importMarkdownToPageDraft } from './markdownCodec';

export interface ImportedFileEntry {
  path: string;
  text: string;
}

export interface BulkImportResult {
  pages: PageRecord[];
  databases: DatabaseSchema[];
  skippedCount: number;
  sourceLabel: string;
}

const MAX_IMPORT_FILES = 500;
const MAX_IMPORT_BYTES = 30 * 1024 * 1024; // 30 MB ZIP bomb safety cap

/**
 * Strips Notion's trailing 32-hex UUID suffix from exported filenames & folders
 * e.g. "Product Spec 4a1b2c3d4e5f67890123456789abcdef.md" -> "Product Spec"
 */
export function cleanNotionExportTitle(rawName: string): string {
  const withoutExt = rawName.replace(/\.(md|markdown|csv|txt)$/i, '');
  const strippedUuid = withoutExt.replace(/[\s_-]+[0-9a-f]{32}$/i, '').trim();
  return strippedUuid || withoutExt.trim() || 'Untitled';
}

function normalizeRelativePath(rawPath: string): string | null {
  const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('__MACOSX/') || clean.split('/').some((seg) => seg === '..' || seg.startsWith('.'))) {
    return null;
  }
  return clean;
}

export function extractFilesFromZipBytes(zipBytes: Uint8Array): {
  entries: ImportedFileEntry[];
  skippedCount: number;
} {
  let totalBytes = 0;
  let fileCount = 0;
  const unzipped = unzipSync(zipBytes, {
    filter(file) {
      if (file.name.endsWith('/')) return false;
      if (fileCount >= MAX_IMPORT_FILES) return false;
      if (totalBytes + file.originalSize > MAX_IMPORT_BYTES) return false;
      const lower = file.name.toLowerCase();
      if (!/\.(md|markdown|csv|txt)$/.test(lower)) return false;
      fileCount += 1;
      totalBytes += file.originalSize;
      return true;
    },
  });

  const entries: ImportedFileEntry[] = [];
  let skippedCount = 0;
  for (const [rawPath, bytes] of Object.entries(unzipped)) {
    const norm = normalizeRelativePath(rawPath);
    if (!norm) {
      skippedCount += 1;
      continue;
    }
    entries.push({ path: norm, text: strFromU8(bytes) });
  }
  return { entries, skippedCount };
}

function inferCsvColumnType(values: string[]): DatabaseColumn['type'] {
  const nonEmpty = values.map((v) => v.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return 'text';
  if (nonEmpty.every((v) => /^(true|false|yes|no|✓|x)$/i.test(v))) return 'checkbox';
  if (nonEmpty.every((v) => /^-?\$?\d[\d,]*(\.\d+)?%?$/.test(v))) return 'number';
  if (nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}$/.test(v))) return 'date';
  if (nonEmpty.every((v) => /^https?:\/\//i.test(v))) return 'url';
  const unique = new Set(nonEmpty);
  if (unique.size <= Math.min(8, Math.ceil(nonEmpty.length * 0.6)) && nonEmpty.every((v) => v.length <= 28)) {
    return 'select';
  }
  return 'text';
}

const SELECT_PALETTE = ['blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'red', 'gray'] as const;

export function buildBulkImportFromEntries(
  entries: ImportedFileEntry[],
  sourceLabel: string
): BulkImportResult {
  const now = Date.now();
  const pages: PageRecord[] = [];
  const databases: DatabaseSchema[] = [];
  let skippedCount = 0;

  // Strip a single common top-level wrapper folder (common in Notion/Obsidian ZIPs)
  const validEntries: Array<{ path: string; text: string }> = [];
  for (const e of entries) {
    const norm = normalizeRelativePath(e.path);
    if (!norm) {
      skippedCount += 1;
      continue;
    }
    validEntries.push({ path: norm, text: e.text });
  }

  const firstSegments = new Set(validEntries.map((e) => e.path.split('/')[0]));
  const stripRoot =
    firstSegments.size === 1 && validEntries.every((e) => e.path.includes('/'));

  const normalized = validEntries.map((e) => ({
    path: stripRoot ? e.path.split('/').slice(1).join('/') : e.path,
    text: e.text,
  }));

  const makeId = (prefix: string, idx: number) =>
    `${prefix}-${now.toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`;

  // Create virtual folder pages when nested paths exist
  const folderPageIds = new Map<string, string>();
  const ensureFolderPage = (folderPath: string): string | null => {
    if (!folderPath) return null;
    const existing = folderPageIds.get(folderPath);
    if (existing) return existing;
    const parts = folderPath.split('/');
    const parentPath = parts.slice(0, -1).join('/');
    const parentId = ensureFolderPage(parentPath);
    const folderTitle = cleanNotionExportTitle(parts[parts.length - 1]);
    const id = makeId('imp-dir', pages.length);
    folderPageIds.set(folderPath, id);
    pages.push({
      id,
      parentId,
      databaseId: null,
      kind: 'page',
      title: folderTitle,
      icon: '📁',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {},
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      trashedAt: null,
      createdAt: now,
      updatedAt: now,
      order: pages.length,
    });
    return id;
  };

  // Pass 1: Process Markdown files first (so a Markdown file matching a folder name becomes the folder page)
  const mdEntries = normalized.filter((e) => /\.(md|markdown|txt)$/i.test(e.path));
  const csvEntries = normalized.filter((e) => /\.csv$/i.test(e.path));

  // Map clean folder stem -> pageId when Notion exports "Parent 123.md" alongside "Parent 123/Child.md"
  const stemToPageId = new Map<string, string>();

  for (const entry of mdEntries) {
    const parts = entry.path.split('/');
    const fileName = parts[parts.length - 1];
    const dirPath = parts.slice(0, -1).join('/');
    const parentId = dirPath
      ? stemToPageId.get(dirPath.toLowerCase()) ?? ensureFolderPage(dirPath)
      : null;

    const fallbackTitle = cleanNotionExportTitle(fileName);
    const draft = importMarkdownToPageDraft(entry.text, fallbackTitle);
    const id = makeId('imp-pg', pages.length);
    const stemPath = entry.path.replace(/\.(md|markdown|txt)$/i, '').toLowerCase();
    stemToPageId.set(stemPath, id);
    folderPageIds.set(entry.path.replace(/\.(md|markdown|txt)$/i, ''), id);

    pages.push({
      id,
      parentId,
      databaseId: null,
      kind: 'page',
      title: draft.title || fallbackTitle,
      icon: draft.icon || '📄',
      cover: draft.cover ?? null,
      favorite: false,
      locked: false,
      fontStyle: draft.fontStyle ?? 'default',
      smallText: Boolean(draft.smallText),
      fullWidth: Boolean(draft.fullWidth),
      pageProperties: draft.pageProperties ?? [],
      dbValues: {},
      content: draft.content,
      trashedAt: null,
      createdAt: now,
      updatedAt: now,
      order: pages.length,
    });
  }

  // Pass 2: Convert CSV files into native Folio Databases
  for (const entry of csvEntries) {
    const matrix = parseCsvText(entry.text);
    if (matrix.length < 1 || matrix[0].length === 0) {
      skippedCount += 1;
      continue;
    }
    const headers = matrix[0].map((h, i) => h.trim() || `Column ${i + 1}`);
    const dataRows = matrix.slice(1).filter((r) => r.some((cell) => cell.trim() !== ''));

    const parts = entry.path.split('/');
    const fileName = parts[parts.length - 1];
    const dirPath = parts.slice(0, -1).join('/');
    const parentId = dirPath
      ? stemToPageId.get(dirPath.toLowerCase()) ?? ensureFolderPage(dirPath)
      : null;
    const dbTitle = cleanNotionExportTitle(fileName);

    const dbId = makeId('imp-db', databases.length);
    const hostPageId = makeId('imp-dbpg', pages.length);

    const columns: DatabaseColumn[] = headers.map((name, colIdx) => {
      if (colIdx === 0) {
        return { id: 'title', name, type: 'title', width: 240 };
      }
      const colVals = dataRows.map((r) => r[colIdx] ?? '');
      const inferred = inferCsvColumnType(colVals);
      const colId = `col-${colIdx}`;
      if (inferred === 'select') {
        const uniqueVals = Array.from(new Set(colVals.map((v) => v.trim()).filter(Boolean)));
        return {
          id: colId,
          name,
          type: 'select',
          width: 140,
          options: uniqueVals.map((v, i) => ({
            id: `opt-${colIdx}-${i}`,
            name: v,
            color: SELECT_PALETTE[i % SELECT_PALETTE.length],
          })),
        };
      }
      return {
        id: colId,
        name,
        type: inferred,
        width: inferred === 'number' || inferred === 'checkbox' ? 110 : 160,
      };
    });

    const rowIds: string[] = [];
    dataRows.forEach((rawRow, rIdx) => {
      const rowId = makeId(`imp-row-${databases.length}`, rIdx);
      rowIds.push(rowId);
      const dbValues: Record<string, PropertyValue> = {};
      columns.forEach((col, cIdx) => {
        if (col.type === 'title') return;
        const raw = (rawRow[cIdx] ?? '').trim();
        if (!raw) return;
        if (col.type === 'checkbox') {
          dbValues[col.id] = /^(true|yes|✓|x|1)$/i.test(raw);
        } else if (col.type === 'number') {
          const n = Number(raw.replace(/[$,%\s,]/g, ''));
          if (!Number.isNaN(n)) dbValues[col.id] = n;
        } else {
          dbValues[col.id] = raw;
        }
      });

      pages.push({
        id: rowId,
        parentId: null,
        databaseId: dbId,
        kind: 'page',
        title: (rawRow[0] ?? '').trim() || `Item ${rIdx + 1}`,
        icon: '📄',
        cover: null,
        favorite: false,
        locked: false,
        fontStyle: 'default',
        smallText: false,
        fullWidth: false,
        pageProperties: [],
        dbValues,
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
        trashedAt: null,
        createdAt: now,
        updatedAt: now,
        order: rIdx,
      });
    });

    const viewId = makeId('imp-view', databases.length);
    databases.push({
      id: dbId,
      title: dbTitle,
      columns,
      views: [
        {
          id: viewId,
          name: 'Table',
          type: 'table',
          filters: [],
          sorts: [],
          visiblePropertyIds: columns.map((c) => c.id),
          aggregations: { title: 'count' },
        },
      ],
      activeViewId: viewId,
      rowIds,
    });

    pages.push({
      id: hostPageId,
      parentId,
      databaseId: null,
      kind: 'database',
      title: dbTitle,
      icon: '🗂️',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: true,
      pageProperties: [],
      dbValues: { _linkedDatabaseId: dbId },
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      trashedAt: null,
      createdAt: now,
      updatedAt: now,
      order: pages.length,
    });
  }

  // Pass 3: Resolve [[wikilinks]] between imported pages by matching title
  const titleToPageId = new Map<string, string>();
  for (const p of pages) {
    if (p.databaseId === null && p.title.trim()) {
      titleToPageId.set(p.title.trim().toLowerCase(), p.id);
    }
  }
  const linkWalk = (node: PageRecord['content']): void => {
    if (node.type === 'wikilink' && node.attrs && !node.attrs.pageId && typeof node.attrs.title === 'string') {
      const targetId = titleToPageId.get(node.attrs.title.trim().toLowerCase());
      if (targetId) node.attrs.pageId = targetId;
    }
    if (node.content) {
      for (const child of node.content) linkWalk(child);
    }
  };
  for (const p of pages) {
    linkWalk(p.content);
  }

  return { pages, databases, skippedCount, sourceLabel };
}
