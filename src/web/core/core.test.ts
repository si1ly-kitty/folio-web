import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyFilters,
  applySorts,
  computeColumnAggregation,
  exportDatabaseRowsToCsv,
  formatPropertyValue,
  getAllowedOperatorsForType,
  getRowCellValue,
  groupRowsByColumn,
  parseCsvText,
} from './databaseEngine';
import { evaluateFormulaColumn, evaluateFormulaExpression } from './formulaEngine';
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
  buildSidebarTree,
  collectDescendantIds,
  computeBacklinks,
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



