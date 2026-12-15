import type { DatabaseSchema, PageRecord, WorkspaceData } from '../types';
import { COVER_PRESETS } from './palette';
import { STARTER_CSS_SNIPPETS, STARTER_CUSTOM_COMMANDS } from './snippetSandbox';

export function createSeedWorkspace(): WorkspaceData {
  const now = Date.now();
  const hour = 3600 * 1000;
  const day = 24 * hour;

  const inlineReadingDbId = 'db-reading-list';
  const roadmapDbId = 'db-product-roadmap';

  const databases: Record<string, DatabaseSchema> = {
    [roadmapDbId]: {
      id: roadmapDbId,
      title: 'Product Roadmap',
      columns: [
        { id: 'title', name: 'Initiative', type: 'title', width: 250 },
        {
          id: 'status',
          name: 'Status',
          type: 'status',
          width: 145,
          options: [
            { id: 'st-backlog', name: 'Backlog', color: 'gray' },
            { id: 'st-progress', name: 'In Progress', color: 'blue' },
            { id: 'st-review', name: 'In Review', color: 'yellow' },
            { id: 'st-done', name: 'Done', color: 'green' },
          ],
        },
        {
          id: 'priority',
          name: 'Priority',
          type: 'select',
          width: 115,
          options: [
            { id: 'pr-high', name: 'High', color: 'red' },
            { id: 'pr-med', name: 'Medium', color: 'orange' },
            { id: 'pr-low', name: 'Low', color: 'gray' },
          ],
        },
        {
          id: 'tags',
          name: 'Area',
          type: 'multiSelect',
          width: 170,
          options: [
            { id: 'ar-editor', name: 'Editor', color: 'purple' },
            { id: 'ar-db', name: 'Databases', color: 'blue' },
            { id: 'ar-sync', name: 'Local Sync', color: 'green' },
            { id: 'ar-ux', name: 'Design', color: 'pink' },
          ],
        },
        { id: 'points', name: 'Effort (d)', type: 'number', width: 105, format: 'number' },
        {
          id: 'weight',
          name: 'Score',
          type: 'formula',
          width: 95,
          format: 'number',
          formula: 'if(prop("Priority") == "High", prop("Effort (d)") * 2, prop("Effort (d)"))',
        },
        { id: 'due', name: 'Target Date', type: 'date', width: 130 },
        { id: 'shipped', name: 'Verified', type: 'checkbox', width: 90 },
        {
          id: 'refs',
          name: 'Reading Refs',
          type: 'relation',
          width: 190,
          relationDatabaseId: inlineReadingDbId,
        },
        {
          id: 'refCount',
          name: 'Refs #',
          type: 'rollup',
          width: 85,
          rollupRelationColumnId: 'refs',
          rollupTargetColumnId: 'title',
          rollupAggregation: 'count',
        },
      ],
      views: [
        {
          id: 'view-roadmap-table',
          name: 'All Initiatives',
          type: 'table',
          filters: [],
          sorts: [{ id: 'sort-1', columnId: 'status', direction: 'asc' }],
          quickFilters: [
            {
              id: 'qf-high-priority',
              label: 'High Priority',
              filter: { columnId: 'priority', operator: 'is', value: 'High' },
            },
            {
              id: 'qf-in-progress',
              label: 'In Progress',
              filter: { columnId: 'status', operator: 'is', value: 'In Progress' },
            },
          ],
          activeQuickFilterId: null,
          visiblePropertyIds: [
            'title',
            'status',
            'priority',
            'tags',
            'points',
            'weight',
            'due',
            'shipped',
            'refs',
            'refCount',
          ],
          aggregations: {
            title: 'count',
            points: 'sum',
            weight: 'sum',
            shipped: 'percentChecked',
            refCount: 'sum',
          },
        },
        {
          id: 'view-roadmap-board',
          name: 'Status Board',
          type: 'board',
          filters: [],
          sorts: [],
          groupByColumnId: 'status',
          visiblePropertyIds: ['priority', 'tags', 'points', 'due'],
        },
        {
          id: 'view-roadmap-timeline',
          name: 'Timeline',
          type: 'timeline',
          filters: [],
          sorts: [],
          dateColumnId: 'due',
          visiblePropertyIds: ['status', 'priority', 'due'],
        },
        {
          id: 'view-roadmap-chart',
          name: 'Effort Chart',
          type: 'chart',
          filters: [],
          sorts: [],
          chartType: 'bar',
          chartGroupByColumnId: 'status',
          chartMetricColumnId: 'points',
          chartMetricAggregation: 'sum',
          visiblePropertyIds: ['status', 'points'],
        },
        {
          id: 'view-roadmap-gallery',
          name: 'Milestone Gallery',
          type: 'gallery',
          filters: [],
          sorts: [],
          visiblePropertyIds: ['status', 'priority', 'due'],
          cardCover: 'cover',
        },
        {
          id: 'view-roadmap-pivot',
          name: 'Pivot Summary',
          type: 'pivot',
          filters: [],
          sorts: [],
          pivotRowColumnId: 'status',
          pivotColColumnId: 'priority',
          pivotMetricColumnId: 'points',
          pivotAggregation: 'sum',
          visiblePropertyIds: ['status', 'priority', 'points'],
        },
        {
          id: 'view-roadmap-form',
          name: 'Intake Form',
          type: 'form',
          filters: [],
          sorts: [],
          visiblePropertyIds: ['title', 'status', 'priority', 'tags', 'points', 'due'],
        },
      ],
      automations: [
        {
          id: 'auto-roadmap-verify',
          name: 'Auto-verify completed items',
          enabled: true,
          triggerType: 'propertyEquals',
          triggerColumnId: 'status',
          triggerValue: 'Done',
          actionType: 'setProperty',
          actionColumnId: 'shipped',
          actionValue: true,
        },
      ],
      macros: [
        {
          id: 'macro-add-sprint-item',
          name: 'Add Sprint Task',
          icon: '🚀',
          color: 'blue',
          description: 'Creates a new High-priority In Progress initiative and logs it to Today’s Daily Note.',
          steps: [
            {
              id: 'step-create-sprint',
              type: 'createRow',
              rowTitle: 'New Sprint Initiative',
              rowIcon: '⚡',
              setValues: {
                status: 'In Progress',
                priority: 'High',
                tags: ['Editor'],
                points: 3,
                shipped: false,
              },
            },
            {
              id: 'step-log-sprint',
              type: 'appendDailyLog',
              logText: 'Kicked off a new Sprint Initiative in Product Roadmap.',
            },
          ],
        },
        {
          id: 'macro-promote-review',
          name: 'Complete Review Items',
          icon: '✅',
          color: 'green',
          description: 'Moves all In Review rows to Done (triggering auto-verification).',
          steps: [
            {
              id: 'step-update-review',
              type: 'updateMatchingRows',
              matchColumnId: 'status',
              matchValue: 'In Review',
              setValues: {
                status: 'Done',
                shipped: true,
              },
            },
          ],
        },
      ],
      templates: [
        {
          id: 'tpl-feature-spec',
          name: 'Feature Spec',
          icon: '✨',
          values: {
            status: 'Backlog',
            priority: 'High',
            tags: ['Editor'],
            points: 5,
            shipped: false,
          },
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Problem & Goal' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Describe the user pain point and measurable offline outcome.' }] },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Acceptance Checklist' }] },
              {
                type: 'taskList',
                content: [
                  { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Works 100% offline with zero network calls' }] }] },
                  { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Unit tests and keyboard shortcuts verified' }] }] },
                ],
              },
            ],
          },
        },
        {
          id: 'tpl-bug-investigation',
          name: 'Bug Investigation',
          icon: '🐞',
          values: {
            status: 'In Progress',
            priority: 'High',
            tags: ['Databases'],
            points: 2,
            shipped: false,
          },
          content: {
            type: 'doc',
            content: [
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Reproduction Steps' }] },
              {
                type: 'orderedList',
                attrs: { start: 1 },
                content: [
                  { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Step 1...' }] }] },
                ],
              },
              { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Root Cause & Fix' }] },
              { type: 'paragraph', content: [] },
            ],
          },
        },
      ],
      activeViewId: 'view-roadmap-table',
      rowIds: [
        'row-rm-1',
        'row-rm-2',
        'row-rm-3',
        'row-rm-4',
        'row-rm-5',
        'row-rm-6',
      ],
    },
    [inlineReadingDbId]: {
      id: inlineReadingDbId,
      title: 'Quick Reference Queue',
      columns: [
        { id: 'title', name: 'Resource', type: 'title', width: 240 },
        {
          id: 'kind',
          name: 'Format',
          type: 'select',
          width: 120,
          options: [
            { id: 'k-book', name: 'Book', color: 'brown' },
            { id: 'k-paper', name: 'Paper', color: 'blue' },
            { id: 'k-guide', name: 'Spec', color: 'purple' },
          ],
        },
        {
          id: 'state',
          name: 'Status',
          type: 'status',
          width: 130,
          options: [
            { id: 'rs-queued', name: 'To Read', color: 'gray' },
            { id: 'rs-reading', name: 'Reading', color: 'blue' },
            { id: 'rs-finished', name: 'Finished', color: 'green' },
          ],
        },
        { id: 'done', name: 'Notes Done', type: 'checkbox', width: 100 },
      ],
      views: [
        {
          id: 'view-read-table',
          name: 'Table',
          type: 'table',
          filters: [],
          sorts: [],
          visiblePropertyIds: ['title', 'kind', 'state', 'done'],
          aggregations: { title: 'count', done: 'percentChecked' },
        },
        {
          id: 'view-read-board',
          name: 'Board',
          type: 'board',
          filters: [],
          sorts: [],
          groupByColumnId: 'state',
          visiblePropertyIds: ['kind', 'done'],
        },
      ],
      activeViewId: 'view-read-table',
      rowIds: ['row-read-1', 'row-read-2', 'row-read-3'],
    },
  };

  const pages: Record<string, PageRecord> = {
    'page-welcome': {
      id: 'page-welcome',
      parentId: null,
      databaseId: null,
      kind: 'page',
      title: 'Welcome to Folio',
      icon: '🧭',
      cover: { type: 'image', value: COVER_PRESETS[0].value, positionY: 50 },
      favorite: true,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [
        { id: 'pp-1', name: 'Status', type: 'select', value: 'Active', color: 'green' },
        { id: 'pp-2', name: 'Workspace', type: 'text', value: '100% Local & Offline' },
        { id: 'pp-3', name: 'Tags', type: 'multiSelect', value: ['Guide', 'Knowledge Base'], color: 'blue' },
      ],
      dbValues: {},
      content: {
        type: 'doc',
        content: [
          {
            type: 'callout',
            attrs: { icon: '🔒', color: 'gray' },
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Private by architecture. ', marks: [{ type: 'bold' }] },
                  {
                    type: 'text',
                    text: 'Every page, block, cover, and database stays on your device in IndexedDB—with zero accounts, zero cloud servers, and zero AI prompts.',
                  },
                ],
              },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Try the Notion Block Canvas' }],
          },
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: true },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Type ' },
                      { type: 'text', text: '/', marks: [{ type: 'code' }] },
                      { type: 'text', text: ' anywhere to open the Slash Command menu (headings, callouts, toggles, code, inline databases).' },
                    ],
                  },
                ],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Highlight any phrase to reveal the floating formatting bar (bold, italic, color, links, or Turn Into).' },
                    ],
                  },
                ],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Hover any block edge and drag the ' },
                      { type: 'text', text: '⋮⋮', marks: [{ type: 'bold' }] },
                      { type: 'text', text: ' handle to reorder blocks or click it to duplicate, recolor, or convert.' },
                    ],
                  },
                ],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Press ' },
                      { type: 'text', text: 'Ctrl+K', marks: [{ type: 'code' }] },
                      { type: 'text', text: ' to jump instantaneously across pages, or type ' },
                      { type: 'text', text: '[[', marks: [{ type: 'code' }] },
                      { type: 'text', text: ' to link pages with automatic backlinks.' },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Explore the linked workspace hubs: ' },
              {
                type: 'wikilink',
                attrs: { pageId: 'page-roadmap', title: 'Product Roadmap', icon: '🚀' },
              },
              { type: 'text', text: ' and ' },
              {
                type: 'wikilink',
                attrs: { pageId: 'page-engineering', title: 'Engineering Notes', icon: '🛠️' },
              },
              { type: 'text', text: '.' },
            ],
          },
          {
            type: 'toggle',
            attrs: { summary: 'Keyboard Shortcuts & Local Folder Sync', open: false },
            content: [
              {
                type: 'bulletList',
                content: [
                  {
                    type: 'listItem',
                    content: [
                      {
                        type: 'paragraph',
                        content: [
                          { type: 'text', text: 'Ctrl+K / Cmd+K', marks: [{ type: 'code' }] },
                          { type: 'text', text: ' — Instant Quick Search across all pages and database items' },
                        ],
                      },
                    ],
                  },
                  {
                    type: 'listItem',
                    content: [
                      {
                        type: 'paragraph',
                        content: [
                          { type: 'text', text: 'Ctrl+\\', marks: [{ type: 'code' }] },
                          { type: 'text', text: ' — Collapse or expand the left workspace sidebar' },
                        ],
                      },
                    ],
                  },
                  {
                    type: 'listItem',
                    content: [
                      {
                        type: 'paragraph',
                        content: [
                          { type: 'text', text: 'Local Sync', marks: [{ type: 'bold' }] },
                          { type: 'text', text: ' — Mirror your workspace directly to a local folder as clean Markdown + JSON files from the sidebar.' },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: 'syncedBlock',
            attrs: { syncId: 'sync-offline-pledge', title: 'Workspace Principles' },
          },
          {
            type: 'heading',
            attrs: { level: 3 },
            content: [{ type: 'text', text: 'Inline Database Example' }],
          },
          {
            type: 'inlineDatabase',
            attrs: { databaseId: inlineReadingDbId, title: 'Quick Reference Queue' },
          },
          {
            type: 'paragraph',
            content: [],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 5 * day,
      updatedAt: now - 15 * 60 * 1000,
      order: 0,
    },

    'page-roadmap': {
      id: 'page-roadmap',
      parentId: null,
      databaseId: null,
      kind: 'database',
      title: 'Product Roadmap',
      icon: '🚀',
      cover: { type: 'image', value: COVER_PRESETS[1].value, positionY: 45 },
      favorite: true,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: true,
      pageProperties: [],
      dbValues: { _linkedDatabaseId: roadmapDbId },
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      trashedAt: null,
      createdAt: now - 4 * day,
      updatedAt: now - 2 * hour,
      order: 1,
    },

    'page-engineering': {
      id: 'page-engineering',
      parentId: null,
      databaseId: null,
      kind: 'page',
      title: 'Engineering Notes',
      icon: '🛠️',
      cover: { type: 'image', value: COVER_PRESETS[3].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [
        { id: 'pe-1', name: 'Owner', type: 'text', value: 'Core Systems' },
        { id: 'pe-2', name: 'Tags', type: 'multiSelect', value: ['Architecture', 'Local-First'], color: 'purple' },
        { id: 'pe-3', name: 'Reviewed', type: 'checkbox', value: true },
      ],
      dbValues: {},
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Architecture notes linked back to ' },
              {
                type: 'wikilink',
                attrs: { pageId: 'page-welcome', title: 'Welcome to Folio', icon: '🧭' },
              },
              { type: 'text', text: ' and tracked inside ' },
              {
                type: 'wikilink',
                attrs: { pageId: 'page-roadmap', title: 'Product Roadmap', icon: '🚀' },
              },
              { type: 'text', text: '.' },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Storage Invariants' }],
          },
          {
            type: 'blockquote',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Every mutation writes optimistically to memory and flushes cleanly to IndexedDB so reloads never drop keystrokes.',
                  },
                ],
              },
            ],
          },
          {
            type: 'codeBlock',
            attrs: { language: 'typescript' },
            content: [
              {
                type: 'text',
                text: `interface LocalSnapshot {\n  version: number;\n  pages: Record<string, PageRecord>;\n  databases: Record<string, DatabaseSchema>;\n}`,
              },
            ],
          },
          {
            type: 'syncedBlock',
            attrs: { syncId: 'sync-offline-pledge', title: 'Workspace Principles' },
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Study Flashcards' }],
          },
          {
            type: 'toggle',
            attrs: { summary: 'What storage engine powers Folio offline? #flashcard', open: false },
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Multi-store IndexedDB with incremental per-page dirty writes and optional local folder Markdown mirroring.',
                  },
                ],
              },
            ],
          },
          {
            type: 'toggle',
            attrs: {
              summary: 'How does Zero-Knowledge Vault Encryption protect local notes? #flashcard',
              open: false,
            },
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'PBKDF2-HMAC-SHA256 (310,000 iterations) derives an AES-256-GCM key entirely in-browser via Web Crypto API.',
                  },
                ],
              },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 3 * day,
      updatedAt: now - 5 * hour,
      order: 2,
    },

    'page-storage-arch': {
      id: 'page-storage-arch',
      parentId: 'page-engineering',
      databaseId: null,
      kind: 'page',
      title: 'Local Storage Architecture',
      icon: '📦',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'mono',
      smallText: false,
      fullWidth: false,
      pageProperties: [
        { id: 'ps-1', name: 'Layer', type: 'select', value: 'Persistence', color: 'blue' },
      ],
      dbValues: {},
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Sub-page under ' },
              {
                type: 'wikilink',
                attrs: { pageId: 'page-engineering', title: 'Engineering Notes', icon: '🛠️' },
              },
              { type: 'text', text: ' documenting IndexedDB + File System Access API folder mirroring.' },
            ],
          },
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Primary store: IndexedDB object store with atomic put() commits.' }] }],
              },
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mirror format: Portable Markdown with YAML frontmatter + workspace JSON manifest.' }] }],
              },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 2 * day,
      updatedAt: now - 8 * hour,
      order: 0,
    },

    'page-journal': {
      id: 'page-journal',
      parentId: null,
      databaseId: null,
      kind: 'page',
      title: 'Weekly Journal',
      icon: '📓',
      cover: { type: 'image', value: COVER_PRESETS[2].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'serif',
      smallText: false,
      fullWidth: false,
      pageProperties: [
        { id: 'pj-1', name: 'Cadence', type: 'select', value: 'Weekly', color: 'yellow' },
        { id: 'pj-2', name: 'Updated', type: 'date', value: '2026-12-12' },
      ],
      dbValues: {},
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'This page uses the Serif typography preset—try switching between Default, Serif, and Mono in the top-right ••• menu.',
              },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Focus for This Week' }],
          },
          {
            type: 'bulletList',
            content: [
              {
                type: 'listItem',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Consolidate design notes and archive stale drafts.' }] }],
              },
              {
                type: 'listItem',
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      { type: 'text', text: 'Review active milestones on ' },
                      {
                        type: 'wikilink',
                        attrs: { pageId: 'page-roadmap', title: 'Product Roadmap', icon: '🚀' },
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'Review weekly goals & archive completed notes @weekly @2026-12-21 #habits',
                      },
                    ],
                  },
                ],
              },
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: 'Back up encrypted offline workspace snapshot @monthly @2026-12-28 #ops',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 3 * day,
      updatedAt: now - 1 * day,
      order: 3,
    },

    // Product Roadmap Database Row Pages
    'row-rm-1': {
      id: 'row-rm-1',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      kind: 'page',
      title: 'WYSIWYG Block Editor & Drag Handles',
      icon: '✨',
      cover: { type: 'image', value: COVER_PRESETS[0].value, positionY: 45 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'Done',
        priority: 'High',
        tags: ['Editor', 'Design'],
        points: 5,
        due: '2026-12-10',
        shipped: true,
        refs: ['row-read-3'],
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Core Tiptap block canvas with left-gutter drag handles, slash commands, toggles, callouts, and floating formatting toolbar.' },
            ],
          },
          {
            type: 'taskList',
            content: [
              { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Slash command keyboard navigation' }] }] },
              { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Drag-to-reorder top-level blocks' }] }] },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 4 * day,
      updatedAt: now - 3 * hour,
      order: 0,
    },

    'row-rm-2': {
      id: 'row-rm-2',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      kind: 'page',
      title: 'Multi-View Databases & Side-Peek',
      icon: '🗂️',
      cover: { type: 'image', value: COVER_PRESETS[1].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'In Progress',
        priority: 'High',
        tags: ['Databases', 'Design'],
        points: 8,
        due: '2026-12-16',
        shipped: false,
        refs: ['row-read-2'],
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Table, Kanban Board, and Gallery views sharing one typed schema, with instant Side-Peek rich-text editing for every row.' },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 4 * day,
      updatedAt: now - 2 * hour,
      order: 1,
    },

    'row-rm-3': {
      id: 'row-rm-3',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      blockedByRowIds: ['row-rm-1'],
      kind: 'page',
      title: 'Local Folder Sync (Markdown + JSON)',
      icon: '💾',
      cover: { type: 'image', value: COVER_PRESETS[2].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'In Progress',
        priority: 'High',
        tags: ['Local Sync'],
        points: 4,
        due: '2026-12-18',
        shipped: false,
        refs: ['row-read-1'],
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Uses the File System Access API to mirror pages as standard YAML-frontmatter Markdown files on disk alongside IndexedDB persistence.' },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 3 * day,
      updatedAt: now - 4 * hour,
      order: 2,
    },

    'row-rm-4': {
      id: 'row-rm-4',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      parentRowId: 'row-rm-3',
      blockedByRowIds: ['row-rm-2'],
      kind: 'page',
      title: 'Wikilink Graph & Inline Backlinks',
      icon: '🔗',
      cover: { type: 'image', value: COVER_PRESETS[3].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'In Review',
        priority: 'Medium',
        tags: ['Editor'],
        points: 3,
        due: '2026-12-14',
        shipped: true,
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Type [[ to link any page or database; incoming references appear cleanly in the collapsible strip under page properties.' },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 3 * day,
      updatedAt: now - 6 * hour,
      order: 3,
    },

    'row-rm-5': {
      id: 'row-rm-5',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      kind: 'page',
      title: 'Custom Print & PDF Stylesheet',
      icon: '🖨️',
      cover: { type: 'gradient', value: COVER_PRESETS[4].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'Backlog',
        priority: 'Low',
        tags: ['Design'],
        points: 2,
        due: '2026-12-24',
        shipped: false,
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Clean @media print layout hiding sidebar and top chrome so browser Print-to-PDF produces clean editorial sheets.' },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 2 * day,
      updatedAt: now - 1 * day,
      order: 4,
    },

    'row-rm-6': {
      id: 'row-rm-6',
      parentId: 'page-roadmap',
      databaseId: roadmapDbId,
      kind: 'page',
      title: 'Database Formula Rollups',
      icon: '🧮',
      cover: { type: 'gradient', value: COVER_PRESETS[5].value, positionY: 50 },
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: {
        status: 'Backlog',
        priority: 'Medium',
        tags: ['Databases'],
        points: 6,
        due: '2026-12-29',
        shipped: false,
        refs: ['row-read-1', 'row-read-2'],
      },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Expand column footer math with cross-column expressions and relational rollups.' },
            ],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 1 * day,
      updatedAt: now - 12 * hour,
      order: 5,
    },

    // Inline Quick Reference Database Rows
    'row-read-1': {
      id: 'row-read-1',
      parentId: 'page-welcome',
      databaseId: inlineReadingDbId,
      kind: 'page',
      title: 'Local-First Software: You Own Your Data',
      icon: '📖',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: { kind: 'Paper', state: 'Finished', done: true },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Key takeaways: zero network latency, offline-first durability, and long-term data longevity.' }],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 3 * day,
      updatedAt: now - 3 * day,
      order: 0,
    },
    'row-read-2': {
      id: 'row-read-2',
      parentId: 'page-welcome',
      databaseId: inlineReadingDbId,
      kind: 'page',
      title: 'Designing Data-Intensive Applications',
      icon: '📚',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: { kind: 'Book', state: 'Reading', done: false },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Chapters on storage engines, B-Trees, LSM trees, and crash recovery.' }],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 2 * day,
      updatedAt: now - 2 * day,
      order: 1,
    },
    'row-read-3': {
      id: 'row-read-3',
      parentId: 'page-welcome',
      databaseId: inlineReadingDbId,
      kind: 'page',
      title: 'ProseMirror System Guide',
      icon: '📐',
      cover: null,
      favorite: false,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: false,
      pageProperties: [],
      dbValues: { kind: 'Spec', state: 'To Read', done: false },
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Document schema design, immutable transactions, and custom node views.' }],
          },
        ],
      },
      trashedAt: null,
      createdAt: now - 1 * day,
      updatedAt: now - 1 * day,
      order: 2,
    },

    'page-canvas-arch': {
      id: 'page-canvas-arch',
      parentId: 'page-welcome',
      databaseId: null,
      kind: 'canvas',
      title: 'Architecture Canvas',
      icon: '🎨',
      cover: null,
      favorite: true,
      locked: false,
      fontStyle: 'default',
      smallText: false,
      fullWidth: true,
      pageProperties: [],
      dbValues: {},
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      canvas: {
        nodes: [
          {
            id: 'cn-1',
            type: 'page',
            x: 80,
            y: 80,
            width: 240,
            height: 132,
            text: '',
            color: 'blue',
            pageId: 'page-welcome',
          },
          {
            id: 'cn-2',
            type: 'sticky',
            x: 410,
            y: 64,
            width: 230,
            height: 150,
            text: 'Local-First Core\n• IndexedDB v2 multi-store\n• Zero cloud / Zero accounts\n• AES-256-GCM vault lock',
            color: 'yellow',
          },
          {
            id: 'cn-3',
            type: 'page',
            x: 410,
            y: 265,
            width: 240,
            height: 132,
            text: '',
            color: 'green',
            pageId: 'page-engineering',
          },
          {
            id: 'cn-4',
            type: 'shape',
            x: 730,
            y: 155,
            width: 210,
            height: 118,
            text: 'Offline Databases\nTable · Board · Timeline\nChart · Gallery · Form',
            color: 'purple',
            shape: 'rounded',
          },
        ],
        edges: [
          { id: 'ce-1', fromNodeId: 'cn-1', toNodeId: 'cn-2', label: 'Persists via' },
          { id: 'ce-2', fromNodeId: 'cn-2', toNodeId: 'cn-3', label: 'Spec' },
          { id: 'ce-3', fromNodeId: 'cn-2', toNodeId: 'cn-4', label: 'Drives' },
        ],
        strokes: [],
      },
      trashedAt: null,
      createdAt: now - 1 * day,
      updatedAt: now - 1 * hour,
      order: 0,
    },
  };

  return {
    version: 1,
    workspaceName: 'Folio Workspace',
    pages,
    databases,
    syncedBlocks: {
      'sync-offline-pledge': {
        id: 'sync-offline-pledge',
        title: 'Workspace Principles',
        markdown:
          'Local-first durability: edits sync live across every page referencing this Synced Block — zero cloud servers, zero accounts, zero AI prompts.',
        updatedAt: now - 30 * 60 * 1000,
      },
    },
    flashcardProgress: {},
    dailyActivity: {
      '2026-12-10': 4,
      '2026-12-11': 7,
      '2026-12-12': 5,
      '2026-12-13': 9,
      '2026-12-14': 6,
    },
    activePageId: 'page-welcome',
    themeMode: 'auto',
    themePreset: 'default',
    accentColor: '',
    writingGoalWords: 500,
    cssSnippets: STARTER_CSS_SNIPPETS.map((s) => ({ ...s })),
    customCommands: STARTER_CUSTOM_COMMANDS.map((c) => ({ ...c })),
    scratchpadText:
      'Quick offline scratchpad — jot fleeting ideas, paste snippets, or promote to a full Folio page anytime.',
    autoBackupEnabled: true,
  };
}
