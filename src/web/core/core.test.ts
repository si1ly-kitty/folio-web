import test from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseButtonMacro } from '../types';

import {
  applyFilters,
  applySorts,
  computeChartSeries,
  computeColumnAggregation,
  computeTimelineItems,
  exportDatabaseRowsToCsv,
  formatPropertyValue,
  getAllowedOperatorsForType,
  getRowCellValue,
  groupRowsByColumn,
  parseCsvText,
} from './databaseEngine';
import {
  buildBulkImportFromEntries,
  cleanNotionExportTitle,
} from './bulkImporter';
import { parseMermaidDiagram } from './diagramEngine';
import { evaluateFormulaColumn, evaluateFormulaExpression } from './formulaEngine';
import { computeLineDiff, createSnapshotFromPage } from './historyEngine';
import {
  countWordsInDoc,
  exportPageToMarkdown,
  extractPlainTextFromDoc,
  extractWikilinkTargets,
  importMarkdownToPageDraft,
} from './markdownCodec';
import { createSeedWorkspace } from './seedWorkspace';
import { parsePlatformInfoJson } from './nativeBridge';
import {
  buildMarkdownMirrorMap,
  collectReferencedAssetIds,
  parseWorkspaceBackupImport,
} from './storage';
import {
  decryptVaultPayload,
  encryptVaultPayload,
  isEncryptedVaultEnvelope,
} from './vaultCrypto';
import { applyDatabaseAutomations } from './automationEngine';
import {
  extractFlashcardsFromWorkspace,
  isFlashcardDue,
  reviewFlashcardSM2,
} from './flashcardEngine';
import {
  escapeHtml,
  exportPageToStandaloneHtml,
  isSafeExportUrl,
} from './htmlExporter';
import { extractPageSections, resolveSectionEmbed } from './sectionTransclusion';
import {
  buildActivityHeatmap,
  collectWorkspaceTasks,
  computeNextRecurringDate,
  parseTaskMetadata,
  toggleTaskInDoc,
} from './taskHubEngine';
import {
  compileEnabledCssSnippets,
  normalizeCommandSlug,
  normalizeCustomSlashCommand,
  sanitizeCustomCss,
} from './snippetSandbox';
import { WorkspaceSearchIndex } from './searchIndex';
import { executeDatabaseMacro, MAX_MACRO_STEPS } from './macroEngine';
import {
  buildDatabaseSchemaGraph,
  computeMultiSeriesChart,
  computePivotTable,
} from './pivotEngine';
import {
  buildKnowledgeGraph,
  buildSidebarTree,
  collectDescendantIds,
  computeBacklinks,
  fuzzySubsequenceScore,
  getBreadcrumbChain,
  reparentOrReorderPage,
  searchWorkspace,
} from './workspaceGraph';

test('seed workspace integrity and sidebar tree hierarchy', () => {
  const ws = createSeedWorkspace();
  assert.ok(ws.pages[ws.activePageId], 'activePageId exists in workspace');

  const tree = buildSidebarTree(ws.pages);
  assert.equal(tree.length, 4, '4 root entries (Welcome, Product Roadmap, Engineering Notes, Weekly Journal)');

  const engNode = tree.find((n) => n.page.id === 'page-engineering');
  assert.ok(engNode, 'Engineering Notes present at root');
  assert.equal(engNode.children.length, 1, 'Local Storage Architecture nested under Engineering Notes');
  assert.equal(engNode.children[0].page.id, 'page-storage-arch');

  const crumbs = getBreadcrumbChain(ws.pages, 'page-storage-arch');
  assert.deepEqual(
    crumbs.map((c) => c.title),
    ['Engineering Notes', 'Local Storage Architecture']
  );

  const descendants = collectDescendantIds(ws.pages, 'page-engineering');
  assert.deepEqual(descendants, ['page-storage-arch']);
});

test('database engine filters, sorts, groups, and aggregates accurately', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const rows = db.rowIds.map((id) => ws.pages[id]);

  // Filter: Priority is High
  const highOnly = applyFilters(rows, db.columns, [
    { id: 'f1', columnId: 'priority', operator: 'is', value: 'High' },
  ]);
  assert.equal(highOnly.length, 3);

  // Filter: Checked rows
  const verifiedOnly = applyFilters(rows, db.columns, [
    { id: 'f2', columnId: 'shipped', operator: 'isChecked', value: '' },
  ]);
  assert.equal(verifiedOnly.length, 2);

  // Sort: Effort descending
  const sortedDesc = applySorts(rows, db.columns, [
    { id: 's1', columnId: 'points', direction: 'desc' },
  ]);
  assert.equal(sortedDesc[0].dbValues.points, 8);
  assert.equal(sortedDesc[sortedDesc.length - 1].dbValues.points, 2);

  // Group by Status
  const statusCol = db.columns.find((c) => c.id === 'status');
  const groups = groupRowsByColumn(rows, statusCol);
  assert.deepEqual(
    groups.map((g) => g.label),
    ['Backlog', 'In Progress', 'In Review', 'Done']
  );
  assert.equal(groups.find((g) => g.label === 'In Progress')?.rows.length, 2);

  // Aggregations
  const pointsCol = db.columns.find((c) => c.id === 'points')!;
  const shippedCol = db.columns.find((c) => c.id === 'shipped')!;
  assert.equal(computeColumnAggregation(rows, pointsCol, 'sum'), '28');
  assert.equal(computeColumnAggregation(rows, pointsCol, 'min'), '2');
  assert.equal(computeColumnAggregation(rows, pointsCol, 'max'), '8');
  assert.equal(computeColumnAggregation(rows, shippedCol, 'percentChecked'), '33%');
});

test('markdown codec round-trips frontmatter, headings, checklists, code, and wikilinks', () => {
  const ws = createSeedWorkspace();
  const welcome = ws.pages['page-welcome'];
  const md = exportPageToMarkdown(welcome);

  assert.ok(md.startsWith('---\ntitle: Welcome to Folio\n'));
  assert.ok(md.includes('favorite: true'));
  assert.ok(md.includes('[[Product Roadmap]]'));
  assert.ok(md.includes('- [x] '));

  const imported = importMarkdownToPageDraft(
    `---\ntitle: Offline Spec\nicon: 🛠️\nfavorite: true\nlocked: true\n---\n\n# Overview\n\nLinked to [[Welcome to Folio]] with **bold** text.\n\n- [x] IndexedDB\n- [ ] Folder Sync\n`
  );
  assert.equal(imported.title, 'Offline Spec');
  assert.equal(imported.icon, '🛠️');
  assert.equal(imported.favorite, true);
  assert.equal(imported.locked, true);

  const links = extractWikilinkTargets(imported.content);
  assert.equal(links.length, 1);
  assert.equal(links[0].title, 'Welcome to Folio');
  assert.ok(countWordsInDoc(imported.content) >= 8);
});

test('backlink indexer and full-text search find cross-referenced pages', () => {
  const ws = createSeedWorkspace();
  const roadmapBacklinks = computeBacklinks(ws.pages, 'page-roadmap');
  const sourceIds = roadmapBacklinks.map((b) => b.sourcePageId);
  assert.ok(sourceIds.includes('page-welcome'));
  assert.ok(sourceIds.includes('page-engineering'));
  assert.ok(sourceIds.includes('page-journal'));

  const hits = searchWorkspace(ws.pages, 'IndexedDB');
  assert.ok(hits.length >= 2);
  assert.ok(hits.some((h) => h.pageId === 'page-welcome'));
});

test('sidebar reparentOrReorderPage handles reordering, nesting, and cycle protection', () => {
  const ws = createSeedWorkspace();

  // 1. Reorder 'page-journal' before 'page-welcome' at root
  const reordered = reparentOrReorderPage(ws.pages, 'page-journal', 'page-welcome', 'before');
  const rootIds = buildSidebarTree(reordered).map((n) => n.page.id);
  assert.equal(rootIds[0], 'page-journal');
  assert.equal(rootIds[1], 'page-welcome');

  // 2. Nest 'page-journal' inside 'page-engineering'
  const nested = reparentOrReorderPage(ws.pages, 'page-journal', 'page-engineering', 'inside');
  assert.equal(nested['page-journal'].parentId, 'page-engineering');
  const engChildren = buildSidebarTree(nested)
    .find((n) => n.page.id === 'page-engineering')!
    .children.map((c) => c.page.id);
  assert.ok(engChildren.includes('page-journal'));

  // 3. Cycle protection: dragging 'page-engineering' into its own child 'page-storage-arch' is a no-op
  const cycleAttempt = reparentOrReorderPage(
    ws.pages,
    'page-engineering',
    'page-storage-arch',
    'inside'
  );
  assert.equal(cycleAttempt['page-engineering'].parentId, null);
  assert.equal(cycleAttempt['page-storage-arch'].parentId, 'page-engineering');
});

test('Qt 6 native bridge platform info parsing and Markdown mirror map generation', () => {
  const valid = parsePlatformInfoJson(
    JSON.stringify({
      runtime: 'qt6-webengine',
      appVersion: '1.0.0',
      os: 'Fedora Linux 42 (KDE Plasma)',
      desktop: 'KDE',
      workspaceDir: '/home/user/.local/share/FolioPKM/Folio/workspace',
      syncFolder: '/home/user/Documents/Folio',
    })
  );
  assert.ok(valid);
  assert.equal(valid.runtime, 'qt6-webengine');
  assert.equal(valid.workspaceDir, '/home/user/.local/share/FolioPKM/Folio/workspace');

  assert.equal(parsePlatformInfoJson('not-json'), null);
  assert.equal(parsePlatformInfoJson('{"runtime":"browser"}'), null);

  const ws = createSeedWorkspace();
  const filesMap = buildMarkdownMirrorMap(ws);
  assert.ok('Welcome to Folio.md' in filesMap);
  assert.ok(filesMap['Welcome to Folio.md'].includes('title: Welcome to Folio'));
});

test('inline plain text extraction avoids splitting formatted words and codec imports ordered lists, toggles, and safe links', () => {
  const splitDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Pri', marks: [{ type: 'bold' }] },
          { type: 'text', text: 'vate workspace' },
        ],
      },
    ],
  };
  assert.equal(extractPlainTextFromDoc(splitDoc), 'Private workspace');
  assert.equal(countWordsInDoc(splitDoc), 2);

  const md = [
    '# Checklist',
    '',
    '1. First step with [Docs](https://example.com) and [Bad](javascript:alert(1))',
    '2. Second ==highlighted== ~~old~~ <u>under</u>',
    '',
    '<details>',
    '<summary>Deep Dive</summary>',
    '',
    'Inside toggle',
    '',
    '</details>',
    '',
    '> 💡 Important tip',
  ].join('\n');

  const imported = importMarkdownToPageDraft(md, 'Checklist');
  const blocks = imported.content.content ?? [];
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[1]?.type, 'orderedList');
  assert.equal(blocks[2]?.type, 'toggle');
  assert.equal(blocks[2]?.attrs?.summary, 'Deep Dive');
  assert.equal(blocks[3]?.type, 'callout');
  assert.equal(blocks[3]?.attrs?.icon, '💡');

  const firstLiJson = JSON.stringify(blocks[1]);
  assert.ok(firstLiJson.includes('https://example.com'));
  assert.ok(!firstLiJson.includes('javascript:alert'));
});

test('database date filters, notContains, formatters, and multi-token workspace search', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const rows = db.rowIds.map((id) => ws.pages[id]);

  const afterDec15 = applyFilters(rows, db.columns, [
    { id: 'fd', columnId: 'due', operator: 'gt', value: '2026-12-15' },
  ]);
  assert.ok(afterDec15.length > 0);
  assert.ok(afterDec15.every((r) => String(r.dbValues.due) > '2026-12-15'));

  const notRoadmap = applyFilters(rows, db.columns, [
    { id: 'fnc', columnId: 'status', operator: 'notContains', value: 'Done' },
  ]);
  assert.ok(notRoadmap.every((r) => r.dbValues.status !== 'Done'));

  const originalOrder = rows.map((r) => r.id);
  const sorted = applySorts(rows, db.columns, [{ id: 's1', columnId: 'points', direction: 'desc' }]);
  assert.deepEqual(
    rows.map((r) => r.id),
    originalOrder,
    'applySorts does not mutate input array'
  );
  assert.notEqual(sorted[0].id, originalOrder[0]);

  assert.equal(
    formatPropertyValue(42.5, { id: 'p', name: 'Cost', type: 'number', format: 'currency' }),
    '$42.5'
  );
  assert.equal(
    formatPropertyValue(75, { id: 'p', name: 'Pct', type: 'number', format: 'percent' }),
    '75%'
  );

  // Multi-token search across title and body
  const multiHits = searchWorkspace(ws.pages, 'Engineering IndexedDB');
  assert.ok(multiHits.some((h) => h.pageId === 'page-storage-arch' || h.pageId === 'page-engineering'));
});

test('backup validation rejects malformed payloads and collects referenced folio-asset IDs', () => {
  assert.throws(() => parseWorkspaceBackupImport('{"pages":[],"databases":{}}'));
  assert.throws(() => parseWorkspaceBackupImport('{"pages":{"bad":{}},"databases":{}}'));

  const ws = createSeedWorkspace();
  ws.pages['page-welcome'].cover = {
    type: 'image',
    value: 'folio-asset://asset-cover-1',
    positionY: 50,
  };
  ws.pages['page-welcome'].content.content?.push({
    type: 'image',
    attrs: { src: 'folio-asset://asset-img-2', alt: 'Diagram' },
  });

  const referenced = collectReferencedAssetIds(ws);
  assert.deepEqual([...referenced].sort(), ['asset-cover-1', 'asset-img-2']);

  const parsed = parseWorkspaceBackupImport(
    JSON.stringify({
      ...ws,
      assets: {
        'asset-cover-1': { mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' },
      },
    })
  );
  assert.equal(parsed.workspace.pages['page-welcome'].title, 'Welcome to Folio');
  assert.ok(parsed.assets?.['asset-cover-1']);
});

test('markdown codec & assets support simpleTable, bookmark, tableOfContents, and custom page icon assets', () => {
  const md = [
    '| Feature | Status |',
    '| --- | --- |',
    '| Calendar view | Ready |',
    '| List view | Ready |',
    '',
    '[Bookmark: Folio Spec](https://example.com/spec)',
    '',
    '[TOC]',
  ].join('\n');

  const draft = importMarkdownToPageDraft(md, 'Parity Spec');
  const plain = extractPlainTextFromDoc(draft.content);
  assert.ok(plain.includes('Calendar view'));
  assert.ok(plain.includes('Folio Spec'));
  assert.ok(countWordsInDoc(draft.content) >= 5);

  const ws = createSeedWorkspace();
  ws.pages['page-welcome'].content = draft.content;
  ws.pages['page-welcome'].icon = 'folio-asset://asset-icon-9';

  const exported = exportPageToMarkdown(ws.pages['page-welcome']);
  assert.ok(exported.includes('| Feature | Status |'));
  assert.ok(exported.includes('| Calendar view | Ready |'));
  assert.ok(exported.includes('https://example.com/spec'));

  const referenced = collectReferencedAssetIds(ws);
  assert.ok(referenced.has('asset-icon-9'));
});

test('database engine supports computed timestamps, numeric is/isNot filters, hideEmptyGroups, and CSV round-trip', () => {
  const ws = createSeedWorkspace();
  const dbId = Object.keys(ws.databases)[0];
  const db = ws.databases[dbId];
  const activeRows = db.rowIds.map((id) => ws.pages[id]).filter(Boolean);
  assert.ok(activeRows.length >= 2);

  const createdCol = { id: 'col-created', name: 'Created', type: 'createdTime' as const };
  const valCreated = getRowCellValue(activeRows[0], createdCol);
  assert.equal(valCreated, activeRows[0].createdAt);
  assert.ok(formatPropertyValue(valCreated, createdCol).length > 0);

  assert.deepEqual(getAllowedOperatorsForType('checkbox'), ['isChecked', 'isUnchecked']);
  assert.ok(getAllowedOperatorsForType('number').includes('gt'));

  const numCol = { id: 'col-points', name: 'Points', type: 'number' as const };
  const r0 = { ...activeRows[0], dbValues: { ...activeRows[0].dbValues, 'col-points': 10 } };
  const r1 = { ...activeRows[1], dbValues: { ...activeRows[1].dbValues, 'col-points': 20 } };
  const exactTen = applyFilters([r0, r1], [numCol], [
    { id: 'f1', columnId: 'col-points', operator: 'is', value: '10.0' },
  ]);
  assert.equal(exactTen.length, 1);
  assert.equal(exactTen[0].id, r0.id);

  const statusCol = db.columns.find((c) => c.type === 'status' || c.type === 'select');
  if (statusCol) {
    const onlyFirst = activeRows.slice(0, 1);
    const hidden = groupRowsByColumn(onlyFirst, statusCol, { hideEmptyGroups: true });
    assert.ok(hidden.every((g) => g.rows.length > 0));
  }

  const csv = exportDatabaseRowsToCsv(db, activeRows);
  const parsed = parseCsvText(csv);
  assert.equal(parsed.length, activeRows.length + 1);
  assert.equal(parsed[0][0], db.columns[0].name);

  // Quotes, commas, and newlines inside CSV cells round-trip cleanly
  const tricky = parseCsvText('Name,Notes\r\n"Alpha, Inc.","Line 1\nLine ""2"""\r\n');
  assert.deepEqual(tricky, [
    ['Name', 'Notes'],
    ['Alpha, Inc.', 'Line 1\nLine "2"'],
  ]);
});

test('markdown codec round-trips columns, nested lists, colored callouts, multi-paragraph quotes, escaped table pipes, and YAML attrs', () => {
  const ws = createSeedWorkspace();
  const base = ws.pages['page-welcome'];
  const complexPage = {
    ...base,
    title: 'Spec: "Alpha" & #1',
    icon: '🧪',
    favorite: true,
    locked: true,
    fontStyle: 'serif' as const,
    smallText: true,
    fullWidth: true,
    cover: { type: 'gradient' as const, value: 'linear-gradient(120deg, #111 0%, #333 100%)', positionY: 35 },
    content: {
      type: 'doc',
      content: [
        {
          type: 'columnList',
          attrs: { widths: [60, 40] },
          content: [
            {
              type: 'column',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Left col' }] }],
            },
            {
              type: 'column',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Right col' }] }],
            },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Parent item' }] },
                {
                  type: 'bulletList',
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nested child' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'callout',
          attrs: { icon: '🧪', color: 'blue' },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Callout line 1' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Callout line 2' }] },
          ],
        },
        {
          type: 'blockquote',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Quote para 1' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'Quote para 2' }] },
          ],
        },
        {
          type: 'toggle',
          attrs: { summary: '', open: false },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hidden details' }] }],
        },
        {
          type: 'simpleTable',
          attrs: {
            hasHeader: false,
            rows: [
              ['Col A | 1', 'Col B'],
              ['x', 'y'],
            ],
          },
        },
        {
          type: 'image',
          attrs: { src: 'folio-asset://asset-img-1', alt: 'Diagram', width: 75, caption: 'Arch caption' },
        },
        {
          type: 'bookmark',
          attrs: { url: 'https://folio.local/docs', title: 'Folio Docs', description: 'Local docs' },
        },
        { type: 'tableOfContents' },
      ],
    },
  };

  const md = exportPageToMarkdown(complexPage);
  const reimported = importMarkdownToPageDraft(md, 'Fallback');

  assert.equal(reimported.title, 'Spec: "Alpha" & #1');
  assert.equal(reimported.fontStyle, 'serif');
  assert.equal(reimported.smallText, true);
  assert.equal(reimported.fullWidth, true);
  assert.equal(reimported.cover?.type, 'gradient');

  const nodes = reimported.content.content ?? [];
  const colList = nodes.find((n) => n.type === 'columnList');
  assert.ok(colList);
  assert.deepEqual(colList?.attrs?.widths, [60, 40]);
  assert.equal(colList?.content?.length, 2);

  const bList = nodes.find((n) => n.type === 'bulletList');
  const firstLi = bList?.content?.[0];
  assert.ok(firstLi?.content?.some((c) => c.type === 'bulletList'));

  const callout = nodes.find((n) => n.type === 'callout');
  assert.equal(callout?.attrs?.color, 'blue');
  assert.equal(callout?.attrs?.icon, '🧪');
  assert.equal(callout?.content?.length, 2);

  const quote = nodes.find((n) => n.type === 'blockquote');
  assert.equal(quote?.content?.length, 2);

  const toggle = nodes.find((n) => n.type === 'toggle');
  assert.equal(toggle?.attrs?.summary, '');

  const tbl = nodes.find((n) => n.type === 'simpleTable');
  assert.equal(tbl?.attrs?.hasHeader, false);
  assert.deepEqual((tbl?.attrs?.rows as string[][])[0], ['Col A | 1', 'Col B']);

  const img = nodes.find((n) => n.type === 'image');
  assert.equal(img?.attrs?.width, 75);
  assert.equal(img?.attrs?.caption, 'Arch caption');

  const bm = nodes.find((n) => n.type === 'bookmark');
  assert.equal(bm?.attrs?.description, 'Local docs');
  assert.ok(nodes.some((n) => n.type === 'tableOfContents'));
});

test('workspace search ignores internal _linkedDatabaseId and backup import sanitizes unsafe cover and links', () => {
  const ws = createSeedWorkspace();
  const dbPage = Object.values(ws.pages).find((p) => typeof p.dbValues._linkedDatabaseId === 'string');
  assert.ok(dbPage);
  const internalId = String(dbPage!.dbValues._linkedDatabaseId);
  const hitsInternal = searchWorkspace(ws.pages, internalId);
  assert.ok(!hitsInternal.some((h) => h.pageId === dbPage!.id && !h.title.toLowerCase().includes(internalId.toLowerCase())));

  const unsafeBackup = parseWorkspaceBackupImport(
    JSON.stringify({
      version: 1,
      workspaceName: 'Test',
      activePageId: 'p1',
      themeMode: 'auto',
      databases: {},
      pages: {
        p1: {
          id: 'p1',
          parentId: null,
          databaseId: null,
          kind: 'page',
          title: 'Safe Page',
          icon: 'javascript:alert(1)',
          cover: { type: 'image', value: 'url(https://evil.test/x)' },
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: {},
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Click',
                    marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
                  },
                ],
              },
              {
                type: 'image',
                attrs: { src: '//evil.example/tracker.png', alt: 'bad' },
              },
            ],
          },
          trashedAt: null,
          createdAt: 1,
          updatedAt: 1,
          order: 0,
        },
      },
    })
  );

  const sanitized = unsafeBackup.workspace.pages.p1;
  assert.equal(sanitized.cover, null);
  assert.equal(sanitized.icon, '');
  const linkMarks = sanitized.content.content?.[0]?.content?.[0]?.marks ?? [];
  assert.equal(linkMarks.length, 0);
  const imgSrc = sanitized.content.content?.[1]?.attrs?.src;
  assert.equal(imgSrc, '');
});

test('formulaEngine safely evaluates arithmetic, conditionals, functions, and guards circular or unsafe expressions', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const row1 = ws.pages['row-rm-1']; // Priority: High, Effort (d): 5, Verified: true
  assert.ok(db && row1);
  const ctx = { row: row1, columns: db.columns };

  assert.equal(evaluateFormulaExpression('2 + 3 * 4', ctx).value, 14);
  assert.equal(evaluateFormulaExpression('(2 + 3) * 4', ctx).value, 20);
  assert.equal(evaluateFormulaExpression('-5 + 8', ctx).value, 3);
  assert.equal(
    evaluateFormulaExpression(
      'if(prop("Priority") == "High", prop("Effort (d)") * 2, prop("Effort (d)"))',
      ctx
    ).value,
    10
  );
  assert.equal(
    evaluateFormulaExpression('round(prop("Effort (d)") / 3, 2)', ctx).value,
    1.67
  );
  assert.equal(
    evaluateFormulaExpression('concat(upper(prop("Priority")), ": ", prop("Effort (d)"))', ctx).value,
    'HIGH: 5'
  );
  assert.equal(
    evaluateFormulaExpression('contains(prop("Initiative"), "Editor")', ctx).value,
    true
  );
  assert.equal(
    evaluateFormulaExpression('dateBetween("2026-12-20", "2026-12-10", "days")', ctx).value,
    10
  );
  assert.equal(
    evaluateFormulaExpression('empty("") && !empty(prop("Initiative"))', ctx).value,
    true
  );

  // Division by zero and unknown/unsafe functions return clean errors without throwing
  const divZero = evaluateFormulaExpression('10 / 0', ctx);
  assert.ok(divZero.error && divZero.error.toLowerCase().includes('zero'));

  const unsafe = evaluateFormulaExpression('eval("1+1")', ctx);
  assert.ok(unsafe.error);

  // Circular reference detection across formula columns
  const cyclicCols = [
    ...db.columns,
    { id: 'fA', name: 'FA', type: 'formula' as const, width: 100, formula: 'prop("FB") + 1' },
    { id: 'fB', name: 'FB', type: 'formula' as const, width: 100, formula: 'prop("FA") + 1' },
  ];
  const cyclic = evaluateFormulaColumn(row1, cyclicCols[cyclicCols.length - 2], cyclicCols);
  assert.ok(cyclic.error && cyclic.error.toLowerCase().includes('circular'));
});

test('databaseEngine supports sorting, filtering, aggregating, and CSV exporting formula columns', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const rows = db.rowIds.map((id) => ws.pages[id]).filter(Boolean);
  const scoreCol = db.columns.find((c) => c.id === 'weight');
  assert.ok(scoreCol && scoreCol.type === 'formula');

  // High priority rows have Effort * 2
  const row1Score = getRowCellValue(ws.pages['row-rm-1'], scoreCol, db.columns);
  assert.equal(row1Score, 10);

  // Sort descending by Score formula column
  const sorted = applySorts(rows, db.columns, [{ id: 's-score', columnId: 'weight', direction: 'desc' }]);
  const firstScore = Number(getRowCellValue(sorted[0], scoreCol, db.columns));
  const lastScore = Number(getRowCellValue(sorted[sorted.length - 1], scoreCol, db.columns));
  assert.ok(firstScore >= lastScore);

  // Filter formula column > 6
  const filtered = applyFilters(rows, db.columns, [
    { id: 'f-score', columnId: 'weight', operator: 'gt', value: '6' },
  ]);
  assert.ok(filtered.length > 0);
  assert.ok(filtered.every((r) => Number(getRowCellValue(r, scoreCol, db.columns)) > 6));

  // Sum aggregation on formula column matches manual sum
  const expectedSum = rows.reduce((acc, r) => acc + Number(getRowCellValue(r, scoreCol, db.columns) ?? 0), 0);
  const agg = computeColumnAggregation(rows, scoreCol, 'sum', db.columns);
  assert.equal(agg, String(expectedSum));

  // CSV export includes evaluated Score values
  const csv = exportDatabaseRowsToCsv(db, rows);
  assert.ok(csv.includes('Score'));
  assert.ok(csv.includes(',10,'));
});

test('markdownCodec round-trips custom YAML pageProperties and string percentage image widths', () => {
  const ws = createSeedWorkspace();
  const welcome = ws.pages['page-welcome'];
  const pageWithCustomProps = {
    ...welcome,
    pageProperties: [
      { id: 'p1', name: 'Owner', type: 'text' as const, value: 'Local Team' },
      { id: 'p2', name: 'Tags', type: 'multiSelect' as const, value: ['Offline', 'Notes'] },
      { id: 'p3', name: 'Published', type: 'checkbox' as const, value: true },
      { id: 'p4', name: 'Due Date', type: 'date' as const, value: '2026-12-31' },
      { id: 'p5', name: 'Docs', type: 'url' as const, value: 'https://example.org/docs' },
    ],
    content: {
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: {
            src: 'https://example.org/diagram.png',
            alt: 'Architecture',
            width: '75%',
            caption: 'Offline flow',
          },
        },
        {
          type: 'image',
          attrs: {
            src: 'https://example.org/full.png',
            alt: 'Full width',
            width: '100%',
          },
        },
      ],
    },
  };

  const md = exportPageToMarkdown(pageWithCustomProps);
  assert.ok(md.includes('<!-- image: {"width":"75%","caption":"Offline flow"} -->'));
  assert.ok(!md.includes('"width":"100%"'));

  const imported = importMarkdownToPageDraft(md, 'Fallback');
  assert.ok(imported.pageProperties && imported.pageProperties.length === 5);

  const byName = Object.fromEntries(imported.pageProperties!.map((p) => [p.name, p]));
  assert.equal(byName.Owner.type, 'text');
  assert.equal(byName.Owner.value, 'Local Team');
  assert.equal(byName.Tags.type, 'multiSelect');
  assert.deepEqual(byName.Tags.value, ['Offline', 'Notes']);
  assert.equal(byName.Published.type, 'checkbox');
  assert.equal(byName.Published.value, true);
  assert.equal(byName['Due Date'].type, 'date');
  assert.equal(byName['Due Date'].value, '2026-12-31');
  assert.equal(byName.Docs.type, 'url');
  assert.equal(byName.Docs.value, 'https://example.org/docs');

  const img0 = imported.content.content?.[0];
  assert.equal(img0?.type, 'image');
  assert.equal(img0?.attrs?.width, '75%');
  assert.equal(img0?.attrs?.caption, 'Offline flow');
});

test('evaluateFormulaColumn memoizes immutable rows and invalidates on row or schema change', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const scoreCol = db.columns.find((c) => c.id === 'weight')!;
  const row = ws.pages[db.rowIds[0]];

  // Same immutable row & schema hits the WeakMap cache (exact object identity)
  const first = evaluateFormulaColumn(row, scoreCol, db.columns);
  const second = evaluateFormulaColumn(row, scoreCol, db.columns);
  assert.equal(first, second);
  assert.equal(first.value, 10);

  // Cloning the row with an updated Effort value invalidates and recalculates
  const effortCol = db.columns.find((c) => c.type === 'number')!;
  const updatedRow = {
    ...row,
    dbValues: { ...row.dbValues, [effortCol.id]: 8 },
  };
  const third = evaluateFormulaColumn(updatedRow, scoreCol, db.columns);
  assert.notEqual(third, first);
  assert.equal(third.value, 16);

  // Changing the formula expression on the column also invalidates for the same row
  const changedCol = { ...scoreCol, formula: 'prop("Effort (d)") * 3' };
  const fourth = evaluateFormulaColumn(row, changedCol, db.columns);
  assert.notEqual(fourth, first);
  assert.equal(fourth.value, 15);

  // Volatile date formulas (now()) bypass the cache
  const nowCol = { ...scoreCol, id: 'today-formula', formula: 'now()' };
  const n1 = evaluateFormulaColumn(row, nowCol, db.columns);
  const n2 = evaluateFormulaColumn(row, nowCol, db.columns);
  assert.notEqual(n1, n2);
  assert.equal(typeof n1.value, 'string');
});

test('groupRowsByColumn groups rows by checkbox and status with hideEmptyGroups support', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const rows = db.rowIds.map((id) => ws.pages[id]);
  const statusCol = db.columns.find((c) => c.id === 'status')!;
  const statusGroups = groupRowsByColumn(rows, statusCol, { hideEmptyGroups: true });
  assert.ok(statusGroups.length >= 2);
  assert.ok(statusGroups.every((g) => g.rows.length > 0));

  const checkboxCol = { id: 'shipped', name: 'Shipped', type: 'checkbox' as const };
  const rowsWithCheck = rows.map((r, i) => ({
    ...r,
    dbValues: { ...r.dbValues, shipped: i % 2 === 0 },
  }));
  const checkGroups = groupRowsByColumn(rowsWithCheck, checkboxCol);
  assert.equal(checkGroups.length, 2);
  assert.equal(checkGroups[0].label, 'Checked');
  assert.equal(checkGroups[1].label, 'Unchecked');
  assert.equal(checkGroups[0].rows.length + checkGroups[1].rows.length, rows.length);

  // All unchecked with hideEmptyGroups returns only Unchecked
  const allFalse = rows.map((r) => ({ ...r, dbValues: { ...r.dbValues, shipped: false } }));
  const nonEmptyCheck = groupRowsByColumn(allFalse, checkboxCol, { hideEmptyGroups: true });
  assert.equal(nonEmptyCheck.length, 1);
  assert.equal(nonEmptyCheck[0].label, 'Unchecked');
});

test('databaseEngine evaluates Relation & Rollup columns, Chart series, and Timeline Gantt items', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  assert.ok(db);
  const rows = db.rowIds.map((id) => ws.pages[id]).filter(Boolean);

  const relCol = db.columns.find((c) => c.type === 'relation');
  const rollupCol = db.columns.find((c) => c.type === 'rollup');
  assert.ok(relCol, 'Product Roadmap includes a Relation column');
  assert.ok(rollupCol, 'Product Roadmap includes a Rollup column');

  const firstRow = rows[0];
  const relVal = getRowCellValue(firstRow, relCol!, db.columns, ws.pages, ws.databases);
  assert.ok(Array.isArray(relVal) && relVal.length >= 1, 'First roadmap row links to a milestone');

  const rollupVal = getRowCellValue(firstRow, rollupCol!, db.columns, ws.pages, ws.databases);
  assert.ok(rollupVal !== null && rollupVal !== '', 'Rollup evaluates linked milestone value');

  const statusCol = db.columns.find((c) => c.id === 'status');
  const pointsCol = db.columns.find((c) => c.id === 'points');
  const chartCount = computeChartSeries(rows, statusCol, undefined, 'count', db.columns, ws.pages, ws.databases);
  assert.ok(chartCount.length >= 3);
  assert.equal(
    chartCount.reduce((acc, d) => acc + d.value, 0),
    rows.length
  );

  const chartSum = computeChartSeries(rows, statusCol, pointsCol, 'sum', db.columns, ws.pages, ws.databases);
  assert.equal(
    chartSum.reduce((acc, d) => acc + d.value, 0),
    28
  );

  const dueCol = db.columns.find((c) => c.id === 'due');
  const timeline = computeTimelineItems(rows, dueCol, undefined, db.columns);
  assert.equal(timeline.items.length, rows.length);
  assert.ok(timeline.totalDays >= 7);
  assert.ok(timeline.items.every((it) => it.endMs >= it.startMs));

  const csv = exportDatabaseRowsToCsv(db, rows, undefined, ws.pages, ws.databases);
  assert.ok(csv.includes(relCol!.name));
  assert.ok(csv.includes(rollupCol!.name));
});

test('diagramEngine safely parses flowchart, sequence, mindmap, and invalid Mermaid diagrams', () => {
  const flow = parseMermaidDiagram(`flowchart LR\n  A[Local DB] --> B{AES-256}\n  B -->|Unlock| C((Workspace))`);
  assert.equal(flow.kind, 'flowchart');
  if (flow.kind === 'flowchart') {
    assert.equal(flow.direction, 'LR');
    assert.equal(flow.nodes.length, 3);
    assert.equal(flow.nodes[2].label, 'Workspace');
    assert.equal(flow.edges.length, 2);
    assert.equal(flow.edges[1].label, 'Unlock');
  }

  const seq = parseMermaidDiagram(`sequenceDiagram\n  User->>Folio: Save Note\n  Folio-->>IndexedDB: Commit`);
  assert.equal(seq.kind, 'sequence');
  if (seq.kind === 'sequence') {
    assert.equal(seq.participants.length, 3);
    assert.equal(seq.messages.length, 2);
    assert.equal(seq.messages[1].dashed, true);
  }

  const mind = parseMermaidDiagram(`mindmap\n  root((Folio))\n    Editor\n      KaTeX\n    Databases`);
  assert.equal(mind.kind, 'mindmap');
  if (mind.kind === 'mindmap') {
    assert.ok(mind.nodes.length >= 4);
  }

  const empty = parseMermaidDiagram('   ');
  assert.equal(empty.kind, 'error');
});

test('vaultCrypto encrypts and decrypts payloads with PBKDF2-SHA256 + AES-256-GCM and rejects bad passphrases', async () => {
  const sample = JSON.stringify({ secret: 'offline-folio-note', count: 42 });
  const envelope = await encryptVaultPayload(sample, 'correct-horse-battery');
  assert.equal(isEncryptedVaultEnvelope(envelope), true);
  assert.equal(envelope.format, 'folio-encrypted-v1');
  assert.equal(envelope.kdf, 'PBKDF2-SHA256');
  assert.ok(envelope.iterations >= 250000);

  const decrypted = await decryptVaultPayload(envelope, 'correct-horse-battery');
  assert.equal(decrypted, sample);

  await assert.rejects(() => decryptVaultPayload(envelope, 'wrong-passphrase'));
  await assert.rejects(() => encryptVaultPayload(sample, '123'));
  assert.equal(isEncryptedVaultEnvelope({ format: 'bad' }), false);
});

test('historyEngine computes line diffs and builds page snapshots cleanly', () => {
  const diff = computeLineDiff('alpha\nbeta\ngamma', 'alpha\nbeta-edited\ngamma\ndelta');
  assert.ok(diff.some((d) => d.kind === 'same' && d.text === 'alpha'));
  assert.ok(diff.some((d) => d.kind === 'removed' && d.text === 'beta'));
  assert.ok(diff.some((d) => d.kind === 'added' && d.text === 'beta-edited'));
  assert.ok(diff.some((d) => d.kind === 'added' && d.text === 'delta'));

  const ws = createSeedWorkspace();
  const snap = createSnapshotFromPage(ws.pages['page-welcome'], 'Pre-release');
  assert.equal(snap.pageId, 'page-welcome');
  assert.equal(snap.label, 'Pre-release');
  assert.ok(snap.wordCount > 0);
  assert.equal(snap.title, 'Welcome to Folio');
  assert.equal(snap.content.type, 'doc');
});

test('bulkImporter strips Notion UUIDs, preserves folders, converts CSVs to databases, resolves wikilinks, and skips traversal paths', () => {
  assert.equal(
    cleanNotionExportTitle('Engineering Notes 0123456789abcdef0123456789abcdef.md'),
    'Engineering Notes'
  );
  assert.equal(cleanNotionExportTitle('Daily_Plan.md'), 'Daily_Plan');

  const result = buildBulkImportFromEntries(
    [
      {
        path: 'Export/Projects/Roadmap 0123456789abcdef0123456789abcdef.md',
        text: '# Roadmap\n\nSee [[Architecture]] for details.',
      },
      {
        path: 'Export/Projects/Architecture.md',
        text: '# Architecture\n\nOffline first.',
      },
      {
        path: 'Export/Tasks.csv',
        text: 'Name,Status,Points\nShip v2,Done,5\nWrite docs,In Progress,3',
      },
      {
        path: '../evil/escape.md',
        text: '# Should be skipped',
      },
    ],
    'Test Export'
  );

  assert.equal(result.skippedCount, 1);
  assert.ok(result.databases.length === 1, 'CSV converted into a DatabaseSchema');
  const importedRoadmap = result.pages.find((p) => p.title === 'Roadmap');
  const importedArch = result.pages.find((p) => p.title === 'Architecture');
  assert.ok(importedRoadmap && importedArch);
  const links = extractWikilinkTargets(importedRoadmap!.content);
  assert.equal(links.length, 1);
  assert.equal(links[0].pageId, importedArch!.id);
});

test('workspaceGraph supports fuzzy search with filters, heading matches, and Knowledge Graph edge building', () => {
  const ws = createSeedWorkspace();
  assert.ok(fuzzySubsequenceScore('Local Storage Architecture', 'lsa') > 0);
  assert.equal(fuzzySubsequenceScore('Welcome', 'zzz'), 0);

  const fuzzyHits = searchWorkspace(ws.pages, 'wlcfl');
  assert.ok(fuzzyHits.some((h) => h.pageId === 'page-welcome'));

  const dbOnly = searchWorkspace(ws.pages, '', { kind: 'database' });
  assert.ok(dbOnly.length >= 1);
  assert.ok(dbOnly.every((h) => h.kind === 'database'));

  const favOnly = searchWorkspace(ws.pages, '', { favoritesOnly: true });
  assert.ok(favOnly.length >= 1);
  assert.ok(favOnly.every((h) => ws.pages[h.pageId].favorite));

  const graph = buildKnowledgeGraph(ws.pages, ws.databases);
  assert.ok(graph.nodes.length >= 6);
  assert.ok(graph.edges.some((e) => e.kind === 'wikilink'));
  assert.ok(graph.edges.some((e) => e.kind === 'hierarchy'));
  assert.ok(graph.edges.some((e) => e.kind === 'relation'));
});

test('markdownCodec round-trips mathBlock, mermaidBlock, and syncedBlock cleanly', () => {
  const ws = createSeedWorkspace();
  const base = ws.pages['page-welcome'];
  const pageWithBlocks = {
    ...base,
    content: {
      type: 'doc',
      content: [
        {
          type: 'mathBlock',
          attrs: { latex: 'E = mc^2' },
        },
        {
          type: 'mermaidBlock',
          attrs: { code: 'flowchart LR\n  A[Start] --> B[End]' },
        },
        {
          type: 'syncedBlock',
          attrs: { syncId: 'sync-test-1', title: 'Shared Banner' },
        },
      ],
    },
  };

  const md = exportPageToMarkdown(pageWithBlocks);
  assert.ok(md.includes('$$'));
  assert.ok(md.includes('E = mc^2'));
  assert.ok(md.includes('```mermaid'));
  assert.ok(md.includes('<!-- synced-block:'));

  const imported = importMarkdownToPageDraft(md, 'Blocks');
  const nodes = imported.content.content ?? [];
  const math = nodes.find((n) => n.type === 'mathBlock');
  const mermaid = nodes.find((n) => n.type === 'mermaidBlock');
  const synced = nodes.find((n) => n.type === 'syncedBlock');

  assert.equal(math?.attrs?.latex, 'E = mc^2');
  assert.ok(String(mermaid?.attrs?.code ?? '').includes('A[Start] --> B[End]'));
  assert.equal(synced?.attrs?.syncId, 'sync-test-1');
  assert.equal(synced?.attrs?.title, 'Shared Banner');
});

test('taskHubEngine collects cross-page tasks, parses due/recurrence metadata, reschedules recurring items, and computes heatmap streaks', () => {
  const ws = createSeedWorkspace();
  const tasks = collectWorkspaceTasks(ws.pages);
  assert.ok(tasks.length >= 2, 'Seed workspace includes checklists across pages');
  assert.ok(tasks.some((t) => t.recurrence === 'weekly' || t.recurrence === 'monthly'));

  const meta = parseTaskMetadata('Backup vault @2026-12-14 @weekly #ops #local');
  assert.equal(meta.dueDate, '2026-12-14');
  assert.equal(meta.recurrence, 'weekly');
  assert.deepEqual(meta.tags, ['ops', 'local']);

  assert.equal(computeNextRecurringDate('2026-12-14', 'daily'), '2026-12-15');
  assert.equal(computeNextRecurringDate('2026-12-14', 'weekly'), '2026-12-21');
  assert.equal(computeNextRecurringDate('2026-12-14', 'monthly'), '2027-01-14');

  const doc = {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Weekly review @2026-12-14 @weekly' }] }],
          },
          {
            type: 'taskItem',
            attrs: { checked: false },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One-off task' }] }],
          },
        ],
      },
    ],
  };

  // Normal check-off
  const checkedNormal = toggleTaskInDoc(doc, 1, true);
  assert.equal(checkedNormal.content?.[0].content?.[1].attrs?.checked, true);

  // Recurring reschedule keeps checked=false and advances date by 7 days
  const rescheduled = toggleTaskInDoc(doc, 0, true, { rescheduleRecurring: true });
  const recurringItem = rescheduled.content?.[0].content?.[0];
  assert.equal(recurringItem?.attrs?.checked, false);
  assert.ok(extractPlainTextFromDoc(recurringItem!).includes('@2026-12-21'));

  // Activity heatmap streak calculation
  const nowMs = new Date(2026, 11, 14, 12, 0, 0).getTime();
  const heat = buildActivityHeatmap(
    {},
    {
      '2026-12-12': 2,
      '2026-12-13': 4,
      '2026-12-14': 3,
    },
    28,
    nowMs
  );
  assert.equal(heat.currentStreak, 3);
  assert.equal(heat.longestStreak, 3);
  assert.equal(heat.totalEvents, 9);
  assert.equal(heat.activeDays, 3);
});

test('flashcardEngine extracts study toggle cards and schedules SM-2 intervals accurately', () => {
  const ws = createSeedWorkspace();
  const cards = extractFlashcardsFromWorkspace(ws.pages, false);
  assert.ok(cards.length >= 2, 'Seed workspace includes starter flashcards');
  assert.ok(cards.every((c) => c.front.length > 0 && c.back.length > 0));

  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  assert.equal(isFlashcardDue(undefined, now), true);

  // First Good review -> 1 day interval, reps=1
  const r1 = reviewFlashcardSM2(undefined, 4, now);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.intervalDays, 1);
  assert.equal(isFlashcardDue(r1, now), false);
  assert.equal(isFlashcardDue(r1, now + 24 * 60 * 60 * 1000 + 1000), true);

  // Second Good review -> 6 day interval, reps=2
  const r2 = reviewFlashcardSM2(r1, 4, now + 24 * 60 * 60 * 1000);
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.intervalDays, 6);

  // Again resets repetitions to 0 and interval to 1 day while keeping easeFactor >= 1.3
  const rReset = reviewFlashcardSM2(r2, 0, now + 7 * 24 * 60 * 60 * 1000);
  assert.equal(rReset.repetitions, 0);
  assert.equal(rReset.intervalDays, 1);
  assert.ok(rReset.easeFactor >= 1.3);
});

test('automationEngine applies declarative database rules safely without mutating computed columns', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  assert.ok((db.automations ?? []).length >= 1, 'Roadmap seeds a starter automation rule');

  // Seeded automation triggers when status === 'Done'
  const res = applyDatabaseAutomations(
    db,
    { status: 'Done', priority: 'High', tags: ['Core'] },
    'status',
    false,
    '2026-12-14'
  );
  assert.ok(res.triggeredRules.length >= 1);

  // Custom rules: setTodayDate + appendTag + skip read-only formula column + skip disabled rule
  const customDb = {
    ...db,
    automations: [
      {
        id: 'a1',
        name: 'Stamp Due Date',
        enabled: true,
        triggerType: 'propertyEquals' as const,
        triggerColumnId: 'status',
        triggerValue: 'Done',
        actionType: 'setTodayDate' as const,
        actionColumnId: 'due',
      },
      {
        id: 'a2',
        name: 'Tag Shipped',
        enabled: true,
        triggerType: 'propertyEquals' as const,
        triggerColumnId: 'status',
        triggerValue: 'Done',
        actionType: 'appendTag' as const,
        actionColumnId: 'tags',
        actionValue: 'Shipped',
      },
      {
        id: 'a3',
        name: 'Disabled Rule',
        enabled: false,
        triggerType: 'rowCreated' as const,
        actionType: 'setProperty' as const,
        actionColumnId: 'priority',
        actionValue: 'Low',
      },
      {
        id: 'a4',
        name: 'Formula Guard',
        enabled: true,
        triggerType: 'propertyEquals' as const,
        triggerColumnId: 'status',
        triggerValue: 'Done',
        actionType: 'setProperty' as const,
        actionColumnId: 'weight', // formula column
        actionValue: 999,
      },
    ],
  };

  const out = applyDatabaseAutomations(
    customDb,
    { status: 'Done', tags: ['Core'] },
    'status',
    false,
    '2026-12-14'
  );
  assert.equal(out.nextValues.due, '2026-12-14');
  assert.deepEqual(out.nextValues.tags, ['Core', 'Shipped']);
  assert.equal(out.nextValues.weight, undefined);
  assert.deepEqual(out.triggeredRules, ['Stamp Due Date', 'Tag Shipped']);
});

test('sectionTransclusion extracts heading-bounded sections and resolves live embeds', () => {
  const ws = createSeedWorkspace();
  const welcome = ws.pages['page-welcome'];
  const sections = extractPageSections(welcome);
  assert.ok(sections.length >= 1, 'Welcome page has extractable heading sections');

  const first = sections[0];
  const resolved = resolveSectionEmbed(ws.pages, welcome.id, first.headingText);
  assert.ok(resolved);
  assert.equal(resolved!.missingHeading, false);
  assert.equal(resolved!.headingText, first.headingText);
  assert.ok(resolved!.nodes.length > 0);

  const missing = resolveSectionEmbed(ws.pages, welcome.id, 'Nonexistent Heading XYZ');
  assert.ok(missing);
  assert.equal(missing!.missingHeading, true);

  assert.equal(resolveSectionEmbed(ws.pages, 'missing-page-id', 'Intro'), null);
});

test('htmlExporter generates safe self-contained HTML, escapes XSS, strips javascript: links, and bundles sub-pages', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(isSafeExportUrl('https://example.org'), true);
  assert.equal(isSafeExportUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExportUrl('data:text/html,<script>alert(1)</script>'), false);

  const ws = createSeedWorkspace();
  const base = ws.pages['page-welcome'];
  const maliciousPage = {
    ...base,
    title: 'Safe <script>evil()</script> Title',
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Click me',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
            {
              type: 'text',
              text: ' and safe',
              marks: [{ type: 'link', attrs: { href: 'https://example.org/docs' } }],
            },
          ],
        },
        {
          type: 'mermaidBlock',
          attrs: { code: 'flowchart LR\n  A[Start] --> B[Finish]' },
        },
      ],
    },
  };

  const subPage = ws.pages['page-engineering'];
  const html = exportPageToStandaloneHtml(maliciousPage, {
    subPages: [subPage],
    syncedBlocks: ws.syncedBlocks,
    workspaceName: ws.workspaceName,
  });

  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(!html.includes('<script>evil()</script>'));
  assert.ok(html.includes('&lt;script&gt;evil()&lt;/script&gt;'));
  assert.ok(!html.includes('javascript:alert(1)'));
  assert.ok(html.includes('https://example.org/docs'));
  assert.ok(html.includes('<svg'), 'Mermaid diagram exported as inline SVG');
  assert.ok(html.includes(escapeHtml(subPage.title)), 'Sub-page bundled in exported HTML');
});

test('markdownCodec round-trips sectionEmbed, audioNote, and pdfEmbed blocks cleanly', () => {
  const ws = createSeedWorkspace();
  const base = ws.pages['page-welcome'];
  const pageWithMedia = {
    ...base,
    content: {
      type: 'doc',
      content: [
        {
          type: 'sectionEmbed',
          attrs: { pageId: 'page-engineering', heading: 'Local-First Core' },
        },
        {
          type: 'audioNote',
          attrs: { src: 'folio-asset://voice-123', title: 'Standup Memo', durationSec: 42 },
        },
        {
          type: 'pdfEmbed',
          attrs: { src: 'folio-asset://spec-456', title: 'Architecture Spec.pdf' },
        },
      ],
    },
  };

  const md = exportPageToMarkdown(pageWithMedia);
  assert.ok(md.includes('<!-- section-embed:'));
  assert.ok(md.includes('<!-- audio-note:'));
  assert.ok(md.includes('<!-- pdf-embed:'));

  const imported = importMarkdownToPageDraft(md, 'Media');
  const nodes = imported.content.content ?? [];
  const sec = nodes.find((n) => n.type === 'sectionEmbed');
  const aud = nodes.find((n) => n.type === 'audioNote');
  const pdf = nodes.find((n) => n.type === 'pdfEmbed');

  assert.equal(sec?.attrs?.pageId, 'page-engineering');
  assert.equal(sec?.attrs?.heading, 'Local-First Core');
  assert.equal(aud?.attrs?.src, 'folio-asset://voice-123');
  assert.equal(aud?.attrs?.durationSec, 42);
  assert.equal(pdf?.attrs?.src, 'folio-asset://spec-456');
  assert.equal(pdf?.attrs?.title, 'Architecture Spec.pdf');
});

test('snippetSandbox strips unsafe CSS primitives (@import, url(), expression(), </style>) and normalizes custom slash commands', () => {
  const malicious = `
    @import url("https://evil.example/leak.css");
    body { background: url(https://evil.example/beacon?x=1); width: expression(alert(1)); }
    </style><script>alert(1)</script>
    .ProseMirror p { line-height: 1.8; }
  `;
  const clean = sanitizeCustomCss(malicious);
  assert.ok(!/@import/i.test(clean));
  assert.ok(!/url\s*\(/i.test(clean));
  assert.ok(!/expression\s*\(/i.test(clean));
  assert.ok(!/<\/?style|<script/i.test(clean));
  assert.ok(clean.includes('.ProseMirror p'));
  assert.ok(clean.includes('line-height: 1.8;'));

  const compiled = compileEnabledCssSnippets([
    { id: 's1', name: 'Enabled', css: '.a { color: red; }', enabled: true, updatedAt: 1 },
    { id: 's2', name: 'Disabled', css: '.b { color: blue; }', enabled: false, updatedAt: 1 },
  ]);
  assert.ok(compiled.includes('.a { color: red; }'));
  assert.ok(!compiled.includes('.b { color: blue; }'));

  assert.equal(normalizeCommandSlug('/Daily Standup!!'), 'daily-standup');
  const cmd = normalizeCustomSlashCommand({
    command: '///Sprint Review',
    title: 'Sprint Review',
    markdown: '## Review\n- [ ] Demo',
  });
  assert.equal(cmd.command, 'sprint-review');
  assert.equal(cmd.title, 'Sprint Review');
});

test('WorkspaceSearchIndex incrementally caches unchanged pages and re-indexes only modified pages', () => {
  const ws = createSeedWorkspace();
  const idx = new WorkspaceSearchIndex();

  const firstSync = idx.sync(ws);
  assert.ok(firstSync.indexed > 0);
  assert.equal(firstSync.reused, 0);

  // Second sync with identical workspace reuses 100% of cached entries
  const secondSync = idx.sync(ws);
  assert.equal(secondSync.indexed, 0);
  assert.equal(secondSync.reused, firstSync.total);

  // Mutating a single page's updatedAt triggers incremental re-index of only that page
  const updatedWs = {
    ...ws,
    pages: {
      ...ws.pages,
      'page-welcome': {
        ...ws.pages['page-welcome'],
        title: 'Welcome to Folio Hyperfast',
        updatedAt: ws.pages['page-welcome'].updatedAt + 1000,
      },
    },
  };
  const thirdSync = idx.sync(updatedWs);
  assert.equal(thirdSync.indexed, 1);
  assert.equal(thirdSync.reused, firstSync.total - 1);

  const hits = idx.search(updatedWs, 'hyperfast');
  assert.equal(hits[0]?.pageId, 'page-welcome');

  const dbHits = idx.search(updatedWs, '', { kindFilter: 'database' });
  assert.ok(dbHits.length >= 1);
  assert.ok(dbHits.every((h) => h.kind === 'database'));
});

test('macroEngine runs declarative createRow, updateMatchingRows, appendDailyLog with formula guards and step caps', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  assert.ok(db);
  const initialRowCount = db.rowIds.length;

  const macro: DatabaseButtonMacro = {
    id: 'macro-test-1',
    name: 'Sprint Intake',
    icon: '🚀',
    steps: [
      {
        id: 'st-1',
        type: 'createRow' as const,
        rowTitle: 'QA Release Checklist',
        rowIcon: '✅',
        setValues: {
          status: 'In Progress',
          priority: 'High',
          points: 3,
          weight: 9999, // read-only formula column — must be ignored
        },
      },
      {
        id: 'st-2',
        type: 'updateMatchingRows' as const,
        matchColumnId: 'status',
        matchValue: 'Review',
        setValues: { status: 'Done' },
      },
      {
        id: 'st-3',
        type: 'appendDailyLog' as const,
        logText: 'Triggered Sprint Intake macro',
      },
    ],
  };

  const res = executeDatabaseMacro(macro, ws, db.id, { now: 1700000100000 });
  assert.equal(res.createdRowIds.length, 1);
  assert.equal(res.databases[db.id].rowIds.length, initialRowCount + 1);
  const createdRow = res.pages[res.createdRowIds[0]];
  assert.equal(createdRow.title, 'QA Release Checklist');
  assert.equal(createdRow.dbValues.points, 3);
  assert.equal(createdRow.dbValues.weight, undefined, 'Read-only formula column must not be mutated');
  assert.deepEqual(res.dailyLogLines, ['Triggered Sprint Intake macro']);

  // Enforces MAX_MACRO_STEPS cap cleanly
  const hugeMacro = {
    id: 'macro-cap',
    name: 'Bulk Create',
    icon: '⚡',
    steps: Array.from({ length: MAX_MACRO_STEPS + 10 }, (_, i) => ({
      id: `cap-${i}`,
      type: 'createRow' as const,
      rowTitle: `Item ${i}`,
    })),
  };
  const capped = executeDatabaseMacro(hugeMacro, ws, db.id, { now: 1700000200000 });
  assert.equal(capped.createdRowIds.length, MAX_MACRO_STEPS);
});

test('pivotEngine computes 2D pivot matrices, multi-series charts, and relational database ER schema graphs', () => {
  const ws = createSeedWorkspace();
  const db = ws.databases['db-product-roadmap'];
  const rows = db.rowIds.map((id) => ws.pages[id]).filter(Boolean);
  const statusCol = db.columns.find((c) => c.id === 'status');
  const priorityCol = db.columns.find((c) => c.id === 'priority');
  const pointsCol = db.columns.find((c) => c.id === 'points');

  const pivotCount = computePivotTable(
    rows,
    statusCol,
    priorityCol,
    undefined,
    'count',
    db.columns,
    ws.pages,
    ws.databases
  );
  assert.equal(pivotCount.grandTotal, rows.length);
  assert.equal(
    pivotCount.rowTotals.reduce((a, b) => a + b, 0),
    rows.length
  );
  assert.equal(
    pivotCount.colTotals.reduce((a, b) => a + b, 0),
    rows.length
  );

  const pivotSum = computePivotTable(
    rows,
    statusCol,
    priorityCol,
    pointsCol,
    'sum',
    db.columns,
    ws.pages,
    ws.databases
  );
  assert.equal(pivotSum.grandTotal, 28);

  const multiSeries = computeMultiSeriesChart(
    rows,
    statusCol,
    priorityCol,
    pointsCol,
    'sum',
    db.columns,
    ws.pages,
    ws.databases
  );
  assert.ok(multiSeries.series.length >= 2);
  assert.ok(multiSeries.buckets.length >= 2);
  assert.equal(
    multiSeries.buckets.reduce((acc, b) => acc + b.total, 0),
    28
  );

  const schemaGraph = buildDatabaseSchemaGraph(ws.databases, ws.pages);
  assert.ok(schemaGraph.nodes.length >= 2, 'Seed workspace has at least 2 databases');
  assert.ok(
    schemaGraph.edges.some((e) => e.kind === 'relation'),
    'Schema graph connects databases via Relation edge'
  );
  assert.ok(
    schemaGraph.edges.some((e) => e.kind === 'rollup'),
    'Schema graph includes Rollup edge'
  );
});

test('markdownCodec round-trips dashboardBlock and actionButton blocks cleanly', () => {
  const ws = createSeedWorkspace();
  const base = ws.pages['page-welcome'];
  const pageWithWidgets = {
    ...base,
    content: {
      type: 'doc',
      content: [
        {
          type: 'dashboardBlock',
          attrs: {
            title: 'Q4 Engineering KPIs',
            databaseId: 'db-product-roadmap',
            metricColumnId: 'points',
            groupByColumnId: 'status',
          },
        },
        {
          type: 'actionButton',
          attrs: {
            label: 'Add Sprint Task',
            icon: '🚀',
            actionKind: 'runMacro',
            databaseId: 'db-product-roadmap',
            macroId: 'macro-rm-1',
            logText: '',
          },
        },
      ],
    },
  };

  const md = exportPageToMarkdown(pageWithWidgets);
  assert.ok(md.includes('<!-- dashboard-block:'));
  assert.ok(md.includes('<!-- action-button:'));

  const imported = importMarkdownToPageDraft(md, 'Widgets');
  const nodes = imported.content.content ?? [];
  const dash = nodes.find((n) => n.type === 'dashboardBlock');
  const btn = nodes.find((n) => n.type === 'actionButton');

  assert.equal(dash?.attrs?.title, 'Q4 Engineering KPIs');
  assert.equal(dash?.attrs?.databaseId, 'db-product-roadmap');
  assert.equal(dash?.attrs?.metricColumnId, 'points');
  assert.equal(btn?.attrs?.label, 'Add Sprint Task');
  assert.equal(btn?.attrs?.actionKind, 'runMacro');
  assert.equal(btn?.attrs?.macroId, 'macro-rm-1');

  const plain = extractPlainTextFromDoc(pageWithWidgets.content);
  assert.ok(plain.includes('Q4 Engineering KPIs'));
  assert.ok(plain.includes('Add Sprint Task'));
});






