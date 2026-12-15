import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NodeSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import { TextStyle } from '@tiptap/extension-text-style';
import { Color } from '@tiptap/extension-color';
import { Highlight } from '@tiptap/extension-highlight';
import { Typography } from '@tiptap/extension-typography';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bold,
  Bookmark,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Code,
  Columns2,
  Columns3,
  Copy,
  Eraser,
  FileText,
  GitBranch,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  ImageIcon,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Mic,
  Minus,
  Palette,
  Plus,
  Quote,
  RefreshCw,
  Replace,
  Search,
  Sigma,
  Strikethrough,
  Table,
  Table2,
  Trash2,
  Type,
  Underline as UnderlineIcon,
  X,
  Zap,
} from 'lucide-react';
import type { NotionColor, PageFontStyle, RichDocNode } from '../types';
import { importMarkdownToPageDraft } from '../core/markdownCodec';
import { NOTION_COLOR_ORDER, NOTION_COLORS } from '../core/palette';
import { saveAssetBlob } from '../core/storage';
import { useWorkspaceActions } from '../store/WorkspaceContext';
import { PageIcon } from '../components/common/EmojiPicker';
import {
  ActionButtonExtension,
  AudioNoteExtension,
  BlockColorExtension,
  BookmarkExtension,
  CalloutExtension,
  collectFindMatches,
  ColumnExtension,
  ColumnListExtension,
  DashboardBlockExtension,
  FindHighlightExtension,
  findHighlightPluginKey,
  InlineDatabaseExtension,
  KeyboardErgonomicsExtension,
  MathBlockExtension,
  MermaidBlockExtension,
  NotionCodeBlockExtension,
  NotionImageExtension,
  PdfEmbedExtension,
  SectionEmbedExtension,
  SimpleTableExtension,
  SyncedBlockExtension,
  TableOfContentsExtension,
  ToggleExtension,
  WikilinkExtension,
} from './extensions';

function normalizeSafeLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(javascript|data|vbscript):/i.test(trimmed) || trimmed.startsWith('//')) return null;
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getActiveBlockLabel(editor: Editor): string {
  if (editor.isActive('heading', { level: 1 })) return 'Heading 1';
  if (editor.isActive('heading', { level: 2 })) return 'Heading 2';
  if (editor.isActive('heading', { level: 3 })) return 'Heading 3';
  if (editor.isActive('taskList')) return 'To-do list';
  if (editor.isActive('bulletList')) return 'Bulleted list';
  if (editor.isActive('orderedList')) return 'Numbered list';
  if (editor.isActive('blockquote')) return 'Quote';
  if (editor.isActive('codeBlock')) return 'Code';
  return 'Text';
}

interface NotionEditorProps {
  pageId: string;
  content: RichDocNode;
  readOnly: boolean;
  fontStyle: PageFontStyle;
  smallText: boolean;
  onChange: (nextDoc: RichDocNode) => void;
  focusTrigger?: number;
  focusPosition?: 'start' | 'end';
  findTrigger?: number;
  findReplaceTrigger?: number;
}

type SlashCategory = 'Basic blocks' | 'Media & Embeds' | 'Database' | 'Layout' | 'Custom Templates';

interface SlashCommandItem {
  id: string;
  category: SlashCategory;
  label: string;
  description: string;
  shortcut?: string;
  keywords: string[];
  icon: React.ReactNode;
  run: (
    editor: Editor,
    triggerImageUpload: () => void,
    createDb: () => void,
    createSubPage: () => void,
    insertSynced: () => void
  ) => void;
}

interface HoveredBlockInfo {
  index: number;
  pos: number;
  nodeSize: number;
  top: number;
}

interface FloatingPos {
  top?: number;
  bottom?: number;
  left: number;
}

export const NotionEditor: React.FC<NotionEditorProps> = ({
  pageId,
  content,
  readOnly,
  fontStyle,
  smallText,
  onChange,
  focusTrigger,
  focusPosition = 'end',
  findTrigger,
  findReplaceTrigger,
}) => {
  const {
    createInlineDatabase,
    createPage,
    createSyncedBlock,
    selectPage,
    getAllActivePages,
    getCustomCommands,
    registerFlushHook,
    showToast,
  } = useWorkspaceActions();

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const activeSlashOptionRef = useRef<HTMLButtonElement | null>(null);
  const activeWikiOptionRef = useRef<HTMLButtonElement | null>(null);
  const latestPageIdRef = useRef(pageId);
  const onChangeRef = useRef(onChange);
  const dirtyRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);
  const lastEmittedDocRef = useRef<RichDocNode | null>(null);
  const prevPropContentRef = useRef<RichDocNode>(content);
  const dismissedSlashKeyRef = useRef<string | null>(null);
  const dismissedWikiKeyRef = useRef<string | null>(null);
  const manualSlashTargetPosRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);

  latestPageIdRef.current = pageId;
  onChangeRef.current = onChange;

  const [hoveredBlock, setHoveredBlock] = useState<HoveredBlockInfo | null>(null);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [dropIndicatorTop, setDropIndicatorTop] = useState<number | null>(null);
  const [dropColumnTarget, setDropColumnTarget] = useState<{
    index: number;
    top: number;
    height: number;
  } | null>(null);
  const editorRef = useRef<Editor | null>(null);

  // In-page Find & Replace bar state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [findStats, setFindStats] = useState<{ count: number; active: number }>({
    count: 0,
    active: 0,
  });

  // Slash Command menu state
  const [slashState, setSlashState] = useState<{
    open: boolean;
    query: string;
    from: number;
    to: number;
    pos: FloatingPos;
    activeIdx: number;
  }>({ open: false, query: '', from: 0, to: 0, pos: { top: 0, left: 0 }, activeIdx: 0 });

  // Wikilink [[ mention state
  const [wikiState, setWikiState] = useState<{
    open: boolean;
    query: string;
    from: number;
    to: number;
    pos: FloatingPos;
    activeIdx: number;
  }>({ open: false, query: '', from: 0, to: 0, pos: { top: 0, left: 0 }, activeIdx: 0 });

  // Selection Bubble Toolbar state
  const [bubbleState, setBubbleState] = useState<{
    open: boolean;
    pos: FloatingPos;
    subMenu: 'none' | 'turnInto' | 'color' | 'link';
  }>({ open: false, pos: { top: 0, left: 0 }, subMenu: 'none' });
  const [linkDraft, setLinkDraft] = useState('');

  const slashCommands = useMemo<SlashCommandItem[]>(
    () => [
      {
        id: 'text',
        category: 'Basic blocks',
        label: 'Text',
        description: 'Plain writing paragraph',
        keywords: ['paragraph', 'p', 'plain', 'text'],
        icon: <Type className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().setParagraph().run(),
      },
      {
        id: 'subpage',
        category: 'Basic blocks',
        label: 'Sub-page',
        description: 'Create a nested page linked inside this document',
        keywords: ['page', 'subpage', 'nested', 'child', 'doc'],
        icon: <FileText className="h-4 w-4" />,
        run: (_ed, _upload, _createDb, createSubPage) => createSubPage(),
      },
      {
        id: 'h1',
        category: 'Basic blocks',
        label: 'Heading 1',
        description: 'Large section heading',
        shortcut: '#',
        keywords: ['h1', 'heading', 'title', 'big'],
        icon: <Heading1 className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        id: 'h2',
        category: 'Basic blocks',
        label: 'Heading 2',
        description: 'Medium section heading',
        shortcut: '##',
        keywords: ['h2', 'heading', 'section'],
        icon: <Heading2 className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: 'h3',
        category: 'Basic blocks',
        label: 'Heading 3',
        description: 'Small subsection heading',
        shortcut: '###',
        keywords: ['h3', 'heading', 'sub'],
        icon: <Heading3 className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: 'todo',
        category: 'Basic blocks',
        label: 'To-do list',
        description: 'Track tasks with checkboxes',
        shortcut: '[]',
        keywords: ['todo', 'task', 'checkbox', 'check'],
        icon: <CheckSquare className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleTaskList().run(),
      },
      {
        id: 'bullet',
        category: 'Basic blocks',
        label: 'Bulleted list',
        description: 'Simple unordered list',
        shortcut: '-',
        keywords: ['bullet', 'list', 'ul', 'points'],
        icon: <List className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: 'numbered',
        category: 'Basic blocks',
        label: 'Numbered list',
        description: 'Ordered sequential list',
        shortcut: '1.',
        keywords: ['number', 'ordered', 'ol', 'list'],
        icon: <ListOrdered className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: 'toggle',
        category: 'Basic blocks',
        label: 'Toggle list',
        description: 'Collapsible section',
        shortcut: '>>',
        keywords: ['toggle', 'collapse', 'accordion', 'details'],
        icon: <ChevronRight className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'toggle',
              attrs: { summary: '', open: true },
              content: [{ type: 'paragraph' }],
            })
            .run(),
      },
      {
        id: 'callout',
        category: 'Basic blocks',
        label: 'Callout',
        description: 'Highlight key notes with an icon & tint',
        keywords: ['callout', 'note', 'info', 'tip', 'box'],
        icon: <Lightbulb className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              attrs: { icon: '💡', color: 'gray' },
              content: [{ type: 'paragraph' }],
            })
            .run(),
      },
      {
        id: 'quote',
        category: 'Basic blocks',
        label: 'Quote',
        description: 'Capture a quotation or excerpt',
        shortcut: '>',
        keywords: ['quote', 'blockquote', 'cite'],
        icon: <Quote className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().toggleBlockquote().run(),
      },
      {
        id: 'code',
        category: 'Basic blocks',
        label: 'Code block',
        description: 'Syntax-highlighted snippet with copy',
        shortcut: '```',
        keywords: ['code', 'snippet', 'pre', 'terminal', 'highlight'],
        icon: <Code className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'codeBlock',
              attrs: { language: 'typescript' },
            })
            .run(),
      },
      {
        id: 'divider',
        category: 'Basic blocks',
        label: 'Divider',
        description: 'Subtle hairline section separator',
        shortcut: '---',
        keywords: ['divider', 'hr', 'line', 'separator'],
        icon: <Minus className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
      {
        id: 'toc',
        category: 'Basic blocks',
        label: 'Table of contents',
        description: 'Live clickable outline of page headings',
        keywords: ['toc', 'outline', 'contents', 'headings', 'index'],
        icon: <ListTree className="h-4 w-4" />,
        run: (ed) => ed.chain().focus().insertContent({ type: 'tableOfContents' }).run(),
      },
      {
        id: 'image',
        category: 'Media & Embeds',
        label: 'Image (Local)',
        description: 'Embed an image file offline with caption',
        keywords: ['image', 'photo', 'picture', 'upload'],
        icon: <ImageIcon className="h-4 w-4" />,
        run: (_ed, triggerUpload) => triggerUpload(),
      },
      {
        id: 'bookmark',
        category: 'Media & Embeds',
        label: 'Web bookmark',
        description: 'Save a rich link card with title & notes',
        keywords: ['bookmark', 'link', 'url', 'web', 'embed', 'card'],
        icon: <Bookmark className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'bookmark',
              attrs: { url: '', title: '', description: '' },
            })
            .run(),
      },
      {
        id: 'math-equation',
        category: 'Media & Embeds',
        label: 'Equation (KaTeX)',
        description: 'Offline LaTeX math block rendered with KaTeX',
        shortcut: '$$',
        keywords: ['math', 'equation', 'latex', 'katex', 'formula', 'tex'],
        icon: <Sigma className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'mathBlock',
              attrs: { latex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}' },
            })
            .run(),
      },
      {
        id: 'mermaid-diagram',
        category: 'Media & Embeds',
        label: 'Diagram (Mermaid)',
        description: 'Offline Flowchart, Sequence, or Mindmap SVG',
        keywords: ['mermaid', 'diagram', 'flowchart', 'sequence', 'mindmap', 'chart', 'graph'],
        icon: <GitBranch className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'mermaidBlock',
              attrs: {
                code: 'flowchart LR\n  A[Local Edit] --> B{IndexedDB}\n  B --> C[Instant Sync]\n  B --> D[Markdown Export]',
              },
            })
            .run(),
      },
      {
        id: 'synced-block',
        category: 'Layout',
        label: 'Synced block',
        description: 'Reusable block synced live across pages',
        keywords: ['synced', 'sync', 'reuse', 'shared', 'mirror'],
        icon: <RefreshCw className="h-4 w-4 text-[#D44C47]" />,
        run: (_ed, _upload, _createDb, _createSubPage, insertSynced) => insertSynced(),
      },
      {
        id: 'section-embed',
        category: 'Media & Embeds',
        label: 'Section Embed ([[Page#Heading]])',
        description: 'Live transclusion of a heading section from another page',
        keywords: ['embed', 'transclude', 'section', 'heading', 'live', 'quote'],
        icon: <Link2 className="h-4 w-4 text-[var(--accent)]" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'sectionEmbed',
              attrs: { pageId: '', heading: '' },
            })
            .run(),
      },
      {
        id: 'audio-voice-note',
        category: 'Media & Embeds',
        label: 'Voice Note / Audio',
        description: 'Record offline microphone memo or upload local audio',
        keywords: ['voice', 'audio', 'mic', 'record', 'sound', 'memo'],
        icon: <Mic className="h-4 w-4 text-rose-500" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'audioNote',
              attrs: { src: '', title: 'Voice Note', durationSec: 0 },
            })
            .run(),
      },
      {
        id: 'pdf-viewer',
        category: 'Media & Embeds',
        label: 'PDF Viewer & Highlights',
        description: 'View local PDF offline and capture cited highlight quotes',
        keywords: ['pdf', 'document', 'highlight', 'quote', 'reader'],
        icon: <FileText className="h-4 w-4 text-red-500" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'pdfEmbed',
              attrs: { src: '', title: 'Local PDF Document' },
            })
            .run(),
      },
      {
        id: 'simple-table',
        category: 'Database',
        label: 'Simple table',
        description: 'Minimal inline tabular grid of cells',
        keywords: ['simple table', 'table', 'grid', 'cells', 'rows'],
        icon: <Table className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'simpleTable',
              attrs: {
                hasHeader: true,
                rows: [
                  ['Column 1', 'Column 2', 'Column 3'],
                  ['', '', ''],
                ],
              },
            })
            .run(),
      },
      {
        id: 'inline-db',
        category: 'Database',
        label: 'Database — Inline',
        description: 'Structured Table, Board, Gallery, List & Calendar',
        keywords: ['database', 'board', 'kanban', 'inline', 'db', 'calendar'],
        icon: <Table2 className="h-4 w-4" />,
        run: (_ed, _upload, createDb) => createDb(),
      },
      {
        id: 'dashboard-block',
        category: 'Database',
        label: 'Live Database Dashboard',
        description: 'Live cross-database KPI cards and status rollup chart',
        keywords: ['dashboard', 'kpi', 'metrics', 'chart', 'rollup', 'summary', 'analytics'],
        icon: <BarChart3 className="h-4 w-4 text-[var(--accent)]" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'dashboardBlock',
              attrs: { title: 'Live Database Dashboard', databaseId: '', metricColumnId: '', groupByColumnId: '' },
            })
            .run(),
      },
      {
        id: 'action-button',
        category: 'Database',
        label: 'Action Macro Button',
        description: 'One-click button to run a database macro or log to Daily Note',
        keywords: ['button', 'macro', 'action', 'automate', 'trigger', 'daily'],
        icon: <Zap className="h-4 w-4 text-amber-500" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'actionButton',
              attrs: {
                label: 'Log Quick Update',
                icon: '⚡',
                actionKind: 'dailyLog',
                databaseId: '',
                macroId: '',
                logText: '',
              },
            })
            .run(),
      },
      {
        id: 'columns-2',
        category: 'Layout',
        label: '2 columns',
        description: 'Resizable 2-column side-by-side layout',
        keywords: ['2', '2col', 'two', 'columns', 'col', 'layout', 'split'],
        icon: <Columns2 className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'columnList',
              content: [
                { type: 'column', content: [{ type: 'paragraph' }] },
                { type: 'column', content: [{ type: 'paragraph' }] },
              ],
            })
            .run(),
      },
      {
        id: 'columns-3',
        category: 'Layout',
        label: '3 columns',
        description: 'Resizable 3-column side-by-side layout',
        keywords: ['3', '3col', 'three', 'columns', 'col', 'layout', 'grid'],
        icon: <Columns3 className="h-4 w-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'columnList',
              content: [
                { type: 'column', content: [{ type: 'paragraph' }] },
                { type: 'column', content: [{ type: 'paragraph' }] },
                { type: 'column', content: [{ type: 'paragraph' }] },
              ],
            })
            .run(),
      },
    ],
    []
  );

  const filteredSlashCommands = useMemo(() => {
    const customItems: SlashCommandItem[] = slashState.open
      ? getCustomCommands().map((cmd) => ({
          id: `custom-${cmd.id}`,
          category: 'Custom Templates',
          label: cmd.title,
          description: cmd.description || `Insert /${cmd.command} template`,
          shortcut: `/${cmd.command}`,
          keywords: [cmd.command, cmd.title.toLowerCase(), 'custom', 'template', 'snippet'],
          icon: <span className="text-sm leading-none">{cmd.icon || '⚡'}</span>,
          run: (ed) => {
            const draft = importMarkdownToPageDraft(cmd.markdown, cmd.title);
            const blocks = draft.content.content;
            if (blocks && blocks.length > 0) {
              ed.chain().focus().insertContent(blocks).run();
            }
          },
        }))
      : [];

    const allItems = [...slashCommands, ...customItems];
    const q = slashState.query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q))
    );
  }, [slashCommands, slashState.open, slashState.query, getCustomCommands]);

  const filteredWikiPages = useMemo(() => {
    if (!wikiState.open) return [];
    const q = wikiState.query.trim().toLowerCase();
    const list = getAllActivePages();
    if (!q) return list.slice(0, 8);
    return list
      .filter((p) => (p.title || 'Untitled').toLowerCase().includes(q))
      .slice(0, 8);
  }, [getAllActivePages, wikiState.open, wikiState.query]);

  const flushEditorUpdate = useCallback(() => {
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const ed = editorRef.current;
    if (!dirtyRef.current || !ed || ed.isDestroyed) return;
    dirtyRef.current = false;
    const doc = ed.getJSON() as RichDocNode;
    lastEmittedDocRef.current = doc;
    onChangeRef.current(doc);
  }, []);

  const scheduleEditorUpdate = useCallback(() => {
    dirtyRef.current = true;
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
    }
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      flushEditorUpdate();
    }, 180);
  }, [flushEditorUpdate]);

  const insertImageFile = useCallback(
    async (file: File) => {
      const originPageId = latestPageIdRef.current;
      try {
        const assetUri = await saveAssetBlob(file);
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || latestPageIdRef.current !== originPageId) return;
        ed.chain()
          .focus()
          .setImage({ src: assetUri, alt: file.name || 'Image' })
          .run();
      } catch {
        showToast('Failed to save image locally');
      }
    },
    [showToast]
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          HTMLAttributes: {
            rel: 'noopener noreferrer',
            class: 'notion-link',
          },
        },
        underline: {},
      }),
      Placeholder.configure({
        includeChildren: true,
        showOnlyCurrent: true,
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') {
            return `Heading ${node.attrs.level ?? 1}`;
          }
          if (node.type.name === 'paragraph') {
            return "Press '/' for commands, or '[[' to link a page...";
          }
          return '';
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      NotionImageExtension.configure({ inline: false, allowBase64: true }),
      BlockColorExtension,
      Typography,
      CalloutExtension,
      ToggleExtension,
      NotionCodeBlockExtension,
      WikilinkExtension,
      InlineDatabaseExtension,
      SimpleTableExtension,
      BookmarkExtension,
      TableOfContentsExtension,
      MathBlockExtension,
      MermaidBlockExtension,
      SyncedBlockExtension,
      SectionEmbedExtension,
      AudioNoteExtension,
      PdfEmbedExtension,
      DashboardBlockExtension,
      ActionButtonExtension,
      ColumnExtension,
      ColumnListExtension,
      FindHighlightExtension,
      KeyboardErgonomicsExtension,
    ],
    content,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'notion-prosemirror focus:outline-none',
        spellcheck: 'true',
      },
      handleClick: (_view, _pos, event) => {
        if ((event.metaKey || event.ctrlKey) && event.target instanceof HTMLElement) {
          const anchor = event.target.closest('a.notion-link');
          if (anchor instanceof HTMLAnchorElement && anchor.href) {
            try {
              const parsed = new URL(anchor.href, window.location.origin);
              if (
                parsed.protocol === 'http:' ||
                parsed.protocol === 'https:' ||
                parsed.protocol === 'mailto:'
              ) {
                event.preventDefault();
                const link = document.createElement('a');
                link.href = parsed.href;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                document.body.appendChild(link);
                link.click();
                link.remove();
                return true;
              }
            } catch {
              // ignore invalid URLs
            }
          }
        }
        return false;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved || !event.dataTransfer) return false;
        const imageFile = Array.from(event.dataTransfer.files).find((f) =>
          f.type.startsWith('image/')
        );
        if (!imageFile) return false;
        event.preventDefault();
        void insertImageFile(imageFile);
        return true;
      },
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData;
        if (!clipboard) return false;

        // 1. Wayland / Desktop clipboard image paste -> store binary Blob in IndexedDB assets store
        const imageFile =
          Array.from(clipboard.files).find((f) => f.type.startsWith('image/')) ??
          Array.from(clipboard.items)
            .find((it) => it.kind === 'file' && it.type.startsWith('image/'))
            ?.getAsFile() ??
          null;

        if (imageFile) {
          event.preventDefault();
          void insertImageFile(imageFile);
          return true;
        }

        // 2. Smart Markdown paste (never inside codeBlock)
        const htmlText = clipboard.getData('text/html');
        const plainText = clipboard.getData('text/plain');
        if (
          plainText &&
          !htmlText &&
          !editorRef.current?.isActive('codeBlock') &&
          /(^|\n)(#{1,3}\s|-\s\[[ xX]\]\s|[-*]\s|\d+\.\s|>\s|```)/m.test(plainText)
        ) {
          const draft = importMarkdownToPageDraft(plainText, '');
          const blocks = draft.content.content;
          if (blocks && blocks.length > 0 && editorRef.current) {
            event.preventDefault();
            editorRef.current.chain().focus().insertContent(blocks).run();
            return true;
          }
        }

        return false;
      },
    },
    onBlur: () => {
      flushEditorUpdate();
      manualSlashTargetPosRef.current = null;
      setSlashState((s) => (s.open ? { ...s, open: false } : s));
      setWikiState((s) => (s.open ? { ...s, open: false } : s));
    },
    onUpdate: () => {
      scheduleEditorUpdate();
      setHoveredBlock((prev) => {
        if (!prev || !editorRef.current) return prev;
        const node = editorRef.current.state.doc.nodeAt(prev.pos);
        if (!node) return null;
        return node.nodeSize === prev.nodeSize ? prev : { ...prev, nodeSize: node.nodeSize };
      });
    },
  });

  editorRef.current = editor;

  useEffect(() => registerFlushHook(flushEditorUpdate), [registerFlushHook, flushEditorUpdate]);

  // Flush pending edits cleanly on unmount or page hide
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') flushEditorUpdate();
    };
    window.addEventListener('beforeunload', flushEditorUpdate);
    window.addEventListener('pagehide', flushEditorUpdate);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('beforeunload', flushEditorUpdate);
      window.removeEventListener('pagehide', flushEditorUpdate);
      document.removeEventListener('visibilitychange', onVis);
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current);
      }
      flushEditorUpdate();
    };
  }, [flushEditorUpdate]);

  // Sync content when switching pages OR when external reset/import replaces content
  const mountedPageIdRef = useRef<string>(pageId);
  useEffect(() => {
    if (!editor) return;
    const pageChanged = mountedPageIdRef.current !== pageId;
    const externalContentReplaced =
      content !== prevPropContentRef.current && content !== lastEmittedDocRef.current;
    prevPropContentRef.current = content;

    if (pageChanged || externalContentReplaced) {
      mountedPageIdRef.current = pageId;
      dirtyRef.current = false;
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      editor.commands.setContent(content, { emitUpdate: false });
      setHoveredBlock(null);
      setBlockMenuOpen(false);
      setSlashState((s) => ({ ...s, open: false }));
      setWikiState((s) => ({ ...s, open: false }));
      setBubbleState((s) => ({ ...s, open: false, subMenu: 'none' }));
      setFindOpen(false);
      setFindQuery('');
      setFindStats({ count: 0, active: 0 });
      manualSlashTargetPosRef.current = null;
    }
  }, [editor, pageId, content]);

  // Sync read-only / locked mode
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
    if (readOnly) {
      setSlashState((s) => ({ ...s, open: false }));
      setWikiState((s) => ({ ...s, open: false }));
      setBubbleState((s) => ({ ...s, open: false }));
      setBlockMenuOpen(false);
      setShowReplace(false);
    }
  }, [editor, readOnly]);

  // Focus editor when user hits Enter in Title or clicks bottom canvas spacer
  useEffect(() => {
    if (editor && focusTrigger && focusTrigger > 0 && !readOnly) {
      editor.commands.focus(focusPosition === 'start' ? 'start' : 'end');
    }
  }, [editor, focusTrigger, focusPosition, readOnly]);

  const scrollToMatchPos = useCallback(
    (from: number) => {
      if (!editor || editor.isDestroyed) return;
      try {
        const resolved = editor.view.domAtPos(from);
        const nodeEl =
          resolved.node instanceof HTMLElement ? resolved.node : resolved.node.parentElement;
        nodeEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {
        // Ignore transient DOM position errors
      }
    },
    [editor]
  );

  const syncFindHighlight = useCallback(
    (query: string, activeIndex?: number, scrollActive = false) => {
      if (!editor || editor.isDestroyed) return;
      const tr = editor.state.tr.setMeta(findHighlightPluginKey, {
        query,
        activeIndex,
      });
      editor.view.dispatch(tr);
      const pluginState = findHighlightPluginKey.getState(editor.state);
      const count = pluginState?.matches.length ?? 0;
      const active = pluginState?.activeIndex ?? 0;
      setFindStats({ count, active });
      if (scrollActive && pluginState && pluginState.matches[active]) {
        scrollToMatchPos(pluginState.matches[active].from);
      }
    },
    [editor, scrollToMatchPos]
  );

  // Open In-Page Find Bar when Cmd/Ctrl+F or TopBar Find is clicked
  useEffect(() => {
    if (!findTrigger || findTrigger <= 0 || !editor) return;
    const { from, to, empty } = editor.state.selection;
    let initial = findQuery;
    if (!empty && to - from <= 80) {
      const selectedText = editor.state.doc.textBetween(from, to, ' ').trim();
      if (selectedText && !selectedText.includes('\n')) {
        initial = selectedText;
      }
    }
    setFindOpen(true);
    setFindQuery(initial);
    syncFindHighlight(initial, 0, Boolean(initial));
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findTrigger]);

  // Open In-Page Find & Replace Bar when Cmd/Ctrl+H is pressed
  useEffect(() => {
    if (!findReplaceTrigger || findReplaceTrigger <= 0 || !editor) return;
    const { from, to, empty } = editor.state.selection;
    let initial = findQuery;
    if (!empty && to - from <= 80) {
      const selectedText = editor.state.doc.textBetween(from, to, ' ').trim();
      if (selectedText && !selectedText.includes('\n')) {
        initial = selectedText;
      }
    }
    setFindOpen(true);
    if (!readOnly) setShowReplace(true);
    setFindQuery(initial);
    syncFindHighlight(initial, 0, Boolean(initial));
    window.requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findReplaceTrigger]);

  // Refresh find counter on document edits while find bar is open
  useEffect(() => {
    if (!editor || !findOpen) return;
    const onDocUpdate = () => {
      const pluginState = findHighlightPluginKey.getState(editor.state);
      setFindStats({
        count: pluginState?.matches.length ?? 0,
        active: pluginState?.activeIndex ?? 0,
      });
    };
    editor.on('update', onDocUpdate);
    return () => {
      editor.off('update', onDocUpdate);
    };
  }, [editor, findOpen]);

  const closeFindBar = useCallback(() => {
    setFindOpen(false);
    setShowReplace(false);
    setFindStats({ count: 0, active: 0 });
    if (editor && !editor.isDestroyed) {
      editor.view.dispatch(
        editor.state.tr.setMeta(findHighlightPluginKey, { query: '', activeIndex: 0 })
      );
      if (!readOnly) editor.commands.focus();
    }
  }, [editor, readOnly]);

  // Capture Escape when Find bar is open so it closes before SidePeek or modals
  useEffect(() => {
    if (!findOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar();
      }
    };
    window.addEventListener('keydown', onEscape, { capture: true });
    return () => window.removeEventListener('keydown', onEscape, { capture: true });
  }, [findOpen, closeFindBar]);

  const stepFindMatch = (delta: 1 | -1) => {
    if (!editor || findStats.count === 0) return;
    const nextIdx = (findStats.active + delta + findStats.count) % findStats.count;
    syncFindHighlight(findQuery, nextIdx, true);
  };

  const handleReplaceCurrent = () => {
    if (!editor || readOnly || !findQuery.trim()) return;
    const pluginState = findHighlightPluginKey.getState(editor.state);
    const activeMatch = pluginState?.matches[pluginState.activeIndex];
    if (!activeMatch) return;
    const tr = editor.state.tr.insertText(replaceQuery, activeMatch.from, activeMatch.to);
    tr.setMeta(findHighlightPluginKey, { query: findQuery, activeIndex: pluginState.activeIndex });
    editor.view.dispatch(tr);
    const nextState = findHighlightPluginKey.getState(editor.state);
    setFindStats({
      count: nextState?.matches.length ?? 0,
      active: nextState?.activeIndex ?? 0,
    });
    if (nextState && nextState.matches[nextState.activeIndex]) {
      scrollToMatchPos(nextState.matches[nextState.activeIndex].from);
    }
  };

  const handleReplaceAll = () => {
    if (!editor || readOnly || !findQuery.trim()) return;
    const matches = collectFindMatches(editor.state.doc, findQuery);
    if (matches.length === 0) return;
    const tr = editor.state.tr;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const m = matches[i];
      tr.insertText(replaceQuery, m.from, m.to);
    }
    tr.setMeta(findHighlightPluginKey, { query: findQuery, activeIndex: 0 });
    editor.view.dispatch(tr);
    const nextState = findHighlightPluginKey.getState(editor.state);
    setFindStats({
      count: nextState?.matches.length ?? 0,
      active: nextState?.activeIndex ?? 0,
    });
    showToast(`Replaced ${matches.length} occurrence${matches.length === 1 ? '' : 's'}`);
  };

  const computePopupCoords = useCallback(
    (pos: number, alignCenter = false): FloatingPos => {
      if (!editor || !wrapperRef.current) return { top: 0, left: 0 };
      const coords = editor.view.coordsAtPos(pos);
      const rect = wrapperRef.current.getBoundingClientRect();
      const rawLeft = coords.left - rect.left;
      const menuWidth = alignCenter ? 140 : 288;
      const clampedLeft = Math.max(0, Math.min(rawLeft, Math.max(0, rect.width - menuWidth)));
      const spaceBelow = window.innerHeight - coords.bottom;
      const estimatedMenuHeight = 320;
      if (spaceBelow < estimatedMenuHeight && coords.top > estimatedMenuHeight) {
        return {
          bottom: rect.bottom - coords.top + 6,
          left: clampedLeft,
        };
      }
      return {
        top: coords.bottom - rect.top + 6,
        left: clampedLeft,
      };
    },
    [editor]
  );

  // Detect `/` slash commands, `[[` wikilinks, and floating selection toolbar
  useEffect(() => {
    if (!editor) return;

    const handleSelectionOrTransaction = () => {
      if (!editor.isEditable) {
        setBubbleState((s) => (s.open ? { ...s, open: false, subMenu: 'none' } : s));
        return;
      }

      const { state } = editor;
      const { from, to, empty } = state.selection;

      // 1. Floating Selection Bubble Toolbar
      if (
        !empty &&
        from < to &&
        !(state.selection instanceof NodeSelection) &&
        !editor.isActive('codeBlock') &&
        wrapperRef.current
      ) {
        const startCoords = editor.view.coordsAtPos(from);
        const endCoords = editor.view.coordsAtPos(to);
        const rect = wrapperRef.current.getBoundingClientRect();
        const midX = (startCoords.left + endCoords.right) / 2 - rect.left;
        const selectionTop = Math.min(startCoords.top, endCoords.top);
        const selectionBottom = Math.max(startCoords.bottom, endCoords.bottom);
        const placeBelow = selectionTop - 52 < 52;
        const topY = placeBelow ? selectionBottom - rect.top + 8 : selectionTop - rect.top - 48;
        const halfToolbar = Math.min(168, Math.max(80, rect.width / 2 - 8));
        const clampedLeft = Math.max(
          halfToolbar,
          Math.min(midX, Math.max(halfToolbar, rect.width - halfToolbar))
        );
        setBubbleState((prev) => ({
          open: true,
          pos: {
            top: topY,
            left: clampedLeft,
          },
          subMenu: prev.open ? prev.subMenu : 'none',
        }));
      } else {
        setBubbleState((prev) => (prev.open ? { ...prev, open: false, subMenu: 'none' } : prev));
      }

      // 2. Slash & Wikilink triggers only on collapsed selection inside textblock
      if (!empty) {
        setSlashState((s) => (s.open ? { ...s, open: false } : s));
        setWikiState((s) => (s.open ? { ...s, open: false } : s));
        return;
      }

      const $from = state.selection.$from;
      if ($from.parent.type.name === 'codeBlock') {
        manualSlashTargetPosRef.current = null;
        setSlashState((s) => (s.open ? { ...s, open: false } : s));
        setWikiState((s) => (s.open ? { ...s, open: false } : s));
        return;
      }

      if (manualSlashTargetPosRef.current !== null) {
        if (
          empty &&
          from === manualSlashTargetPosRef.current &&
          $from.parent.textContent === ''
        ) {
          const pos = computePopupCoords(from);
          setSlashState((prev) =>
            prev.open && prev.from === from && prev.to === from && prev.query === ''
              ? prev
              : { open: true, query: '', from, to: from, pos, activeIdx: 0 }
          );
          return;
        }
        manualSlashTargetPosRef.current = null;
      }

      const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');

      // Check `[[` trigger first
      const wikiMatch = /\[\[([^\[\]\n]{0,40})$/.exec(textBefore);
      if (wikiMatch) {
        const matchStart = from - wikiMatch[0].length;
        const tokenKey = `${matchStart}:${wikiMatch[1]}`;
        setSlashState((s) => (s.open ? { ...s, open: false } : s));
        if (dismissedWikiKeyRef.current === tokenKey) return;
        dismissedWikiKeyRef.current = null;
        const pos = computePopupCoords(from);
        setWikiState((prev) => {
          if (
            prev.open &&
            prev.from === matchStart &&
            prev.to === from &&
            prev.query === wikiMatch[1]
          ) {
            return prev;
          }
          return {
            open: true,
            query: wikiMatch[1],
            from: matchStart,
            to: from,
            pos,
            activeIdx: 0,
          };
        });
        return;
      } else {
        dismissedWikiKeyRef.current = null;
        setWikiState((s) => (s.open ? { ...s, open: false } : s));
      }

      // Check `/` trigger at start of line or after space (allows 1 space for queries like "/2 col")
      const slashMatch = /(?:^|\s)\/([a-zA-Z0-9-]{0,16}(?: [a-zA-Z0-9-]{0,12})?)$/.exec(textBefore);
      if (slashMatch) {
        const slashTokenLen = slashMatch[1].length + 1;
        const matchStart = from - slashTokenLen;
        const tokenKey = `${matchStart}:${slashMatch[1]}`;
        if (dismissedSlashKeyRef.current === tokenKey) return;
        dismissedSlashKeyRef.current = null;
        const pos = computePopupCoords(from);
        setSlashState((prev) => {
          if (
            prev.open &&
            prev.from === matchStart &&
            prev.to === from &&
            prev.query === slashMatch[1]
          ) {
            return prev;
          }
          return {
            open: true,
            query: slashMatch[1],
            from: matchStart,
            to: from,
            pos,
            activeIdx: 0,
          };
        });
      } else {
        dismissedSlashKeyRef.current = null;
        setSlashState((s) => (s.open ? { ...s, open: false } : s));
      }
    };

    editor.on('selectionUpdate', handleSelectionOrTransaction);
    editor.on('update', handleSelectionOrTransaction);
    return () => {
      editor.off('selectionUpdate', handleSelectionOrTransaction);
      editor.off('update', handleSelectionOrTransaction);
    };
  }, [editor, computePopupCoords]);

  const executeSlashCommand = useCallback(
    (item: SlashCommandItem) => {
      if (!editor) return;
      manualSlashTargetPosRef.current = null;
      editor
        .chain()
        .focus()
        .deleteRange({ from: slashState.from, to: slashState.to })
        .run();
      setSlashState((s) => ({ ...s, open: false }));

      const triggerUpload = () => {
        imageInputRef.current?.click();
      };
      const createDb = () => {
        const dbId = createInlineDatabase(latestPageIdRef.current, 'Inline Database');
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'inlineDatabase',
            attrs: { databaseId: dbId, title: 'Inline Database' },
          })
          .run();
      };
      const createSubPage = () => {
        const newId = createPage({
          parentId: latestPageIdRef.current,
          kind: 'page',
          title: 'Untitled',
          selectAfter: false,
        });
        editor
          .chain()
          .focus()
          .insertContent([
            { type: 'wikilink', attrs: { pageId: newId, title: 'Untitled', icon: '📄' } },
            { type: 'text', text: ' ' },
          ])
          .run();
        if (flushTimerRef.current !== null) {
          window.clearTimeout(flushTimerRef.current);
          flushTimerRef.current = null;
        }
        const nextDoc = editor.getJSON() as RichDocNode;
        lastEmittedDocRef.current = nextDoc;
        dirtyRef.current = false;
        onChangeRef.current(nextDoc);
        selectPage(newId);
      };

      const insertSynced = () => {
        const syncId = createSyncedBlock(
          'Synced Note',
          'Edits in this synced block update live across every page that links it.'
        );
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'syncedBlock',
            attrs: { syncId, title: 'Synced Note' },
          })
          .run();
      };

      item.run(editor, triggerUpload, createDb, createSubPage, insertSynced);
    },
    [
      editor,
      slashState.from,
      slashState.to,
      createInlineDatabase,
      createPage,
      createSyncedBlock,
      selectPage,
    ]
  );

  const insertWikilink = useCallback(
    (targetId: string, title: string, icon: string) => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: wikiState.from, to: wikiState.to })
        .insertContent([
          { type: 'wikilink', attrs: { pageId: targetId, title, icon } },
          { type: 'text', text: ' ' },
        ])
        .run();
      setWikiState((s) => ({ ...s, open: false }));
    },
    [editor, wikiState.from, wikiState.to]
  );

  useEffect(() => {
    if (slashState.open) {
      activeSlashOptionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [slashState.open, slashState.activeIdx]);

  useEffect(() => {
    if (wikiState.open) {
      activeWikiOptionRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [wikiState.open, wikiState.activeIdx]);

  // Keyboard navigation for Slash Menu & Wikilink Menu
  const handleKeyDownCapture = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (bubbleState.open && bubbleState.subMenu !== 'none' && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setBubbleState((s) => ({ ...s, subMenu: 'none' }));
      return;
    }

    if (slashState.open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setSlashState((s) => ({
          ...s,
          activeIdx: filteredSlashCommands.length
            ? (s.activeIdx + 1) % filteredSlashCommands.length
            : 0,
        }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setSlashState((s) => ({
          ...s,
          activeIdx: filteredSlashCommands.length
            ? (s.activeIdx - 1 + filteredSlashCommands.length) % filteredSlashCommands.length
            : 0,
        }));
      } else if (e.key === 'Enter') {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (filteredSlashCommands[slashState.activeIdx]) {
          e.preventDefault();
          e.stopPropagation();
          executeSlashCommand(filteredSlashCommands[slashState.activeIdx]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        manualSlashTargetPosRef.current = null;
        dismissedSlashKeyRef.current = `${slashState.from}:${slashState.query}`;
        setSlashState((s) => ({ ...s, open: false }));
      }
      return;
    }

    if (wikiState.open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setWikiState((s) => ({
          ...s,
          activeIdx: filteredWikiPages.length ? (s.activeIdx + 1) % filteredWikiPages.length : 0,
        }));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setWikiState((s) => ({
          ...s,
          activeIdx: filteredWikiPages.length
            ? (s.activeIdx - 1 + filteredWikiPages.length) % filteredWikiPages.length
            : 0,
        }));
      } else if (e.key === 'Enter') {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        e.stopPropagation();
        const chosen = filteredWikiPages[wikiState.activeIdx];
        if (chosen) {
          insertWikilink(chosen.id, chosen.title || 'Untitled', chosen.icon || '📄');
        } else if (wikiState.query.trim()) {
          const newId = createPage({
            title: wikiState.query.trim(),
            icon: '📄',
            selectAfter: false,
          });
          insertWikilink(newId, wikiState.query.trim(), '📄');
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissedWikiKeyRef.current = `${wikiState.from}:${wikiState.query}`;
        setWikiState((s) => ({ ...s, open: false }));
      }
    }
  };

  // Left-gutter block tracking for + and ⋮⋮ drag handle
  const getTopLevelBlocks = useCallback((): Array<{
    index: number;
    pos: number;
    nodeSize: number;
    el: HTMLElement;
  }> => {
    if (!editor) return [];
    const results: Array<{ index: number; pos: number; nodeSize: number; el: HTMLElement }> = [];
    editor.state.doc.forEach((node, offset, index) => {
      const dom = editor.view.nodeDOM(offset);
      if (dom instanceof HTMLElement) {
        results.push({ index, pos: offset, nodeSize: node.nodeSize, el: dom });
      }
    });
    return results;
  }, [editor]);

  const handleWrapperMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || !editor || !wrapperRef.current || blockMenuOpen) return;
    const clientY = e.clientY;
    const targetEl = e.target as HTMLElement | null;
    if (hoverRafRef.current !== null) return;

    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null;
      if (!editor || editor.isDestroyed || !wrapperRef.current) return;
      const pm = editor.view.dom;
      let blkEl = targetEl;
      while (blkEl && blkEl.parentElement !== pm) {
        blkEl = blkEl.parentElement;
      }
      if (!blkEl || blkEl.parentElement !== pm) {
        const pmRect = pm.getBoundingClientRect();
        const hit = document.elementFromPoint(pmRect.left + 8, clientY) as HTMLElement | null;
        blkEl = hit;
        while (blkEl && blkEl.parentElement !== pm) {
          blkEl = blkEl.parentElement;
        }
      }
      if (!blkEl || blkEl.parentElement !== pm) return;
      try {
        const rawPos = editor.view.posAtDOM(blkEl, 0);
        const $pos = editor.state.doc.resolve(rawPos);
        const pos = $pos.depth >= 1 ? $pos.before(1) : rawPos;
        const node = editor.state.doc.nodeAt(pos);
        if (!node) return;
        const index = $pos.index(0);
        const topOffset =
          blkEl.getBoundingClientRect().top - wrapperRef.current.getBoundingClientRect().top;
        setHoveredBlock((prev) =>
          prev && prev.index === index && Math.abs(prev.top - topOffset) <= 2
            ? prev
            : { index, pos, nodeSize: node.nodeSize, top: topOffset }
        );
      } catch {
        // Ignore transient DOM/position mismatches during rapid edits
      }
    });
  };

  const handleInsertBlockBelow = () => {
    if (!editor || !hoveredBlock) return;
    const insertPos = hoveredBlock.pos + hoveredBlock.nodeSize;
    manualSlashTargetPosRef.current = insertPos + 1;
    editor
      .chain()
      .focus()
      .insertContentAt(insertPos, { type: 'paragraph' })
      .setTextSelection(insertPos + 1)
      .run();
  };

  const reorderTopLevelBlock = (fromIdx: number, toIdx: number) => {
    if (!editor || fromIdx === toIdx) return;
    const { state, view } = editor;
    const items: Array<{ node: NonNullable<typeof state.doc.firstChild>; pos: number }> = [];
    state.doc.forEach((node, pos) => {
      items.push({ node, pos });
    });
    const moved = items[fromIdx];
    if (!moved) return;
    const targetInsertIdx = Math.max(
      0,
      Math.min(toIdx > fromIdx ? toIdx - 1 : toIdx, items.length - 1)
    );
    if (targetInsertIdx === fromIdx) return;

    let tr = state.tr.delete(moved.pos, moved.pos + moved.node.nodeSize);
    let insertPos = 0;
    for (let i = 0, remaining = 0; i < items.length; i++) {
      if (i === fromIdx) continue;
      if (remaining === targetInsertIdx) break;
      insertPos += items[i].node.nodeSize;
      remaining++;
    }
    tr = tr.insert(insertPos, moved.node);
    view.dispatch(tr);
    setHoveredBlock(null);
  };

  const mergeBlocksIntoColumns = (fromIdx: number, targetIdx: number) => {
    if (!editor || fromIdx === targetIdx) return;
    const { state, view } = editor;
    const items: Array<{ node: NonNullable<typeof state.doc.firstChild>; pos: number }> = [];
    state.doc.forEach((node, pos) => {
      items.push({ node, pos });
    });
    const dragged = items[fromIdx];
    const target = items[targetIdx];
    if (!dragged || !target || dragged.node.type.name === 'columnList') return;

    const { columnList, column } = state.schema.nodes;
    if (!columnList || !column) return;

    if (target.node.type.name === 'columnList' && target.node.childCount >= 4) {
      reorderTopLevelBlock(fromIdx, targetIdx + 1);
      return;
    }

    const mergedCols: Array<NonNullable<typeof state.doc.firstChild>> = [];
    if (target.node.type.name === 'columnList') {
      target.node.forEach((colNode) => {
        mergedCols.push(colNode);
      });
      mergedCols.push(column.create(null, [dragged.node]));
    } else {
      mergedCols.push(column.create(null, [target.node]));
      mergedCols.push(column.create(null, [dragged.node]));
    }

    const mergedNode = columnList.create(null, mergedCols);
    let tr = state.tr.delete(dragged.pos, dragged.pos + dragged.node.nodeSize);
    const mappedStart = tr.mapping.map(target.pos);
    const mappedEnd = tr.mapping.map(target.pos + target.node.nodeSize);
    tr = tr.replaceWith(mappedStart, mappedEnd, mergedNode);
    view.dispatch(tr);
    setHoveredBlock(null);
  };

  const handleDuplicateHoveredBlock = () => {
    if (!editor || !hoveredBlock) return;
    const node = editor.state.doc.nodeAt(hoveredBlock.pos);
    if (!node) return;
    editor
      .chain()
      .focus()
      .insertContentAt(hoveredBlock.pos + hoveredBlock.nodeSize, node.toJSON())
      .run();
    setBlockMenuOpen(false);
  };

  const handleDeleteHoveredBlock = () => {
    if (!editor || !hoveredBlock) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: hoveredBlock.pos, to: hoveredBlock.pos + hoveredBlock.nodeSize })
      .run();
    setBlockMenuOpen(false);
    setHoveredBlock(null);
  };

  const handleSetHoveredBlockColor = (color: NotionColor) => {
    if (!editor || !hoveredBlock) return;
    const { state, view } = editor;
    const node = state.doc.nodeAt(hoveredBlock.pos);
    if (!node) return;
    if (node.type.name === 'callout') {
      view.dispatch(
        state.tr.setNodeMarkup(hoveredBlock.pos, undefined, {
          ...node.attrs,
          color: color === 'default' ? 'gray' : color,
        })
      );
    } else if ('blockColor' in node.attrs) {
      view.dispatch(
        state.tr.setNodeMarkup(hoveredBlock.pos, undefined, {
          ...node.attrs,
          blockColor: color === 'default' ? null : color,
        })
      );
    }
    setBlockMenuOpen(false);
  };

  const handleTurnHoveredBlockInto = (
    target:
      | 'paragraph'
      | 'h1'
      | 'h2'
      | 'h3'
      | 'bullet'
      | 'ordered'
      | 'todo'
      | 'quote'
      | 'code'
      | 'callout'
      | 'toggle'
  ) => {
    if (!editor || !hoveredBlock) return;
    const node = editor.state.doc.nodeAt(hoveredBlock.pos);
    if (!node) return;
    const isSimpleTextBlock =
      node.type.name === 'paragraph' ||
      node.type.name === 'heading' ||
      node.type.name === 'codeBlock';

    if (isSimpleTextBlock && target !== 'callout' && target !== 'toggle') {
      const focusPos = Math.min(hoveredBlock.pos + 1, editor.state.doc.content.size);
      const chain = editor.chain().focus().setTextSelection(focusPos);
      switch (target) {
        case 'paragraph':
          chain.setParagraph().run();
          break;
        case 'h1':
          chain.setHeading({ level: 1 }).run();
          break;
        case 'h2':
          chain.setHeading({ level: 2 }).run();
          break;
        case 'h3':
          chain.setHeading({ level: 3 }).run();
          break;
        case 'bullet':
          chain.toggleBulletList().run();
          break;
        case 'ordered':
          chain.toggleOrderedList().run();
          break;
        case 'todo':
          chain.toggleTaskList().run();
          break;
        case 'quote':
          chain.toggleBlockquote().run();
          break;
        case 'code':
          chain.setNode('codeBlock', { language: '' }).run();
          break;
      }
      setBlockMenuOpen(false);
      return;
    }

    const plainText =
      node.type.name === 'toggle'
        ? [String(node.attrs.summary ?? '').trim(), node.textContent.trim()]
            .filter(Boolean)
            .join(' — ')
        : node.textContent;
    const inlineContent =
      isSimpleTextBlock && node.type.name !== 'codeBlock'
        ? node.toJSON().content ?? []
        : plainText
        ? [{ type: 'text', text: plainText }]
        : [];
    const range = { from: hoveredBlock.pos, to: hoveredBlock.pos + hoveredBlock.nodeSize };

    let replacement: Record<string, unknown>;
    switch (target) {
      case 'paragraph':
        replacement = { type: 'paragraph', content: inlineContent };
        break;
      case 'h1':
      case 'h2':
      case 'h3':
        replacement = {
          type: 'heading',
          attrs: { level: Number(target.slice(1)) },
          content: inlineContent,
        };
        break;
      case 'bullet':
        replacement = {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: inlineContent }] }],
        };
        break;
      case 'ordered':
        replacement = {
          type: 'orderedList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: inlineContent }] }],
        };
        break;
      case 'todo':
        replacement = {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: inlineContent }],
            },
          ],
        };
        break;
      case 'quote':
        replacement = {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: inlineContent }],
        };
        break;
      case 'code':
        replacement = {
          type: 'codeBlock',
          attrs: { language: '' },
          content: plainText ? [{ type: 'text', text: plainText }] : [],
        };
        break;
      case 'callout':
        replacement = {
          type: 'callout',
          attrs: { icon: '💡', color: 'gray' },
          content: [{ type: 'paragraph', content: inlineContent }],
        };
        break;
      case 'toggle':
        replacement = {
          type: 'toggle',
          attrs: { summary: plainText || 'Toggle heading', open: true },
          content: [{ type: 'paragraph' }],
        };
        break;
    }

    editor.chain().focus().deleteRange(range).insertContentAt(hoveredBlock.pos, replacement).run();
    setBlockMenuOpen(false);
  };

  const handleLocalImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    await insertImageFile(file);
  };

  const hoveredNode = editor && hoveredBlock ? editor.state.doc.nodeAt(hoveredBlock.pos) : null;
  const supportsBlockColor = Boolean(
    hoveredNode && (hoveredNode.type.name === 'callout' || 'blockColor' in hoveredNode.attrs)
  );
  const canTurnHoveredInto = Boolean(
    hoveredNode &&
      !hoveredNode.isAtom &&
      !['columnList', 'simpleTable', 'inlineDatabase', 'image', 'bookmark', 'tableOfContents', 'horizontalRule'].includes(
        hoveredNode.type.name
      )
  );
  const activeHoveredColor: NotionColor = hoveredNode
    ? ((hoveredNode.type.name === 'callout'
        ? hoveredNode.attrs.color
        : hoveredNode.attrs.blockColor) as NotionColor) || 'default'
    : 'default';
  const blockMenuFlipUp = Boolean(
    blockMenuOpen &&
      hoveredBlock &&
      wrapperRef.current &&
      wrapperRef.current.getBoundingClientRect().top + hoveredBlock.top + 360 > window.innerHeight
  );

  const fontClass =
    fontStyle === 'serif'
      ? 'font-serif-notion'
      : fontStyle === 'mono'
      ? 'font-mono-notion'
      : 'font-sans-notion';

  return (
    <div
      ref={wrapperRef}
      onMouseMove={handleWrapperMouseMove}
      onMouseLeave={() => {
        if (!blockMenuOpen && draggingIndex === null) setHoveredBlock(null);
      }}
      onDragOver={(e) => {
        if (draggingIndex === null || !wrapperRef.current || !editor) return;
        e.preventDefault();
        const blocks = getTopLevelBlocks();
        const wrapperRect = wrapperRef.current.getBoundingClientRect();
        const draggedBlock = blocks.find((b) => b.index === draggingIndex);
        const draggedNode = draggedBlock ? editor.state.doc.nodeAt(draggedBlock.pos) : null;
        const canMergeColumns = draggedNode?.type.name !== 'columnList';

        // Check right-edge horizontal drop to create up to a 4-column layout
        if (canMergeColumns) {
          for (const blk of blocks) {
            const targetNode = editor.state.doc.nodeAt(blk.pos);
            if (targetNode?.type.name === 'columnList' && targetNode.childCount >= 4) continue;
            const r = blk.el.getBoundingClientRect();
            if (
              blk.index !== draggingIndex &&
              e.clientY >= r.top &&
              e.clientY <= r.bottom &&
              e.clientX >= r.right - 72
            ) {
              setDropColumnTarget({
                index: blk.index,
                top: r.top - wrapperRect.top,
                height: Math.max(24, r.height),
              });
              setDropTargetIndex(null);
              setDropIndicatorTop(null);
              return;
            }
          }
        }

        setDropColumnTarget(null);
        let targetIdx = blocks.length;
        let lineTop = wrapperRect.height;

        for (const blk of blocks) {
          const r = blk.el.getBoundingClientRect();
          const mid = (r.top + r.bottom) / 2;
          if (e.clientY < mid) {
            targetIdx = blk.index;
            lineTop = r.top - wrapperRect.top - 2;
            break;
          } else {
            lineTop = r.bottom - wrapperRect.top + 2;
          }
        }
        if (targetIdx === draggingIndex || targetIdx === draggingIndex + 1) {
          setDropTargetIndex(null);
          setDropIndicatorTop(null);
          return;
        }
        setDropTargetIndex(targetIdx);
        setDropIndicatorTop(lineTop);
      }}
      onDrop={(e) => {
        if (draggingIndex === null) return;
        e.preventDefault();
        if (dropColumnTarget !== null) {
          mergeBlocksIntoColumns(draggingIndex, dropColumnTarget.index);
        } else if (dropTargetIndex !== null) {
          reorderTopLevelBlock(draggingIndex, dropTargetIndex);
        }
        setDraggingIndex(null);
        setDropTargetIndex(null);
        setDropIndicatorTop(null);
        setDropColumnTarget(null);
      }}
      onKeyDownCapture={handleKeyDownCapture}
      className={`relative min-h-[220px] ${fontClass} ${
        smallText ? 'text-[14px] leading-[1.5]' : 'text-[16px] leading-[1.5]'
      }`}
    >
      {/* Hidden local image uploader */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={handleLocalImageFile}
        className="hidden"
      />

      {/* In-Page Find & Replace Floating Bar (Cmd/Ctrl+F) */}
      {findOpen && (
        <div
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              closeFindBar();
            }
          }}
          className="fixed right-5 top-14 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 shadow-lg notion-popover"
        >
          <div className="flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => {
                const next = e.target.value;
                setFindQuery(next);
                syncFindHighlight(next, 0, true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  stepFindMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder="Find in page..."
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
            />
            <span className="shrink-0 tabular-nums text-[11px] text-[var(--muted-foreground)]">
              {findStats.count === 0 ? '0 / 0' : `${findStats.active + 1} / ${findStats.count}`}
            </span>
            <button
              type="button"
              onClick={() => stepFindMatch(-1)}
              disabled={findStats.count === 0}
              aria-label="Previous match"
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-35"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepFindMatch(1)}
              disabled={findStats.count === 0}
              aria-label="Next match"
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-35"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={() => setShowReplace((v) => !v)}
                aria-label="Toggle find and replace"
                title="Replace"
                className={`rounded p-1 transition-colors ${
                  showReplace
                    ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Replace className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={closeFindBar}
              aria-label="Close find bar"
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {showReplace && !readOnly && (
            <div className="mt-2 flex items-center gap-1.5 border-t border-[var(--border)] pt-2">
              <input
                type="text"
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    e.preventDefault();
                    handleReplaceCurrent();
                  }
                }}
                placeholder="Replace with..."
                className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleReplaceCurrent}
                disabled={findStats.count === 0}
                className="rounded border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
              >
                Replace
              </button>
              <button
                type="button"
                onClick={handleReplaceAll}
                disabled={findStats.count === 0}
                className="rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-medium text-white disabled:opacity-40"
              >
                All
              </button>
            </div>
          )}
        </div>
      )}

      {/* Horizontal 3px Notion Drop Indicator Line */}
      {draggingIndex !== null && dropIndicatorTop !== null && !dropColumnTarget && (
        <div
          style={{ top: dropIndicatorTop }}
          className="pointer-events-none absolute left-0 right-0 z-20 h-[3px] rounded-full bg-[#2383E2]"
        />
      )}

      {/* Vertical 3px Right-Edge Column Split Indicator */}
      {draggingIndex !== null && dropColumnTarget && (
        <div
          style={{ top: dropColumnTarget.top, height: dropColumnTarget.height }}
          className="pointer-events-none absolute right-0 z-20 w-[3px] rounded-full bg-[#2383E2]"
        />
      )}

      {/* Left-gutter + & ⋮⋮ Block Drag Handle (negative margin so prose aligns flush with title) */}
      {!readOnly && hoveredBlock && (
        <div
          style={{ top: Math.max(0, hoveredBlock.top + 2) }}
          className="absolute -left-2 sm:-left-11 z-20 flex items-center gap-0.5 transition-opacity duration-150"
        >
          <button
            type="button"
            title="Click to add block below"
            aria-label="Add block below"
            onClick={handleInsertBlockBelow}
            className="hidden sm:flex h-6 w-5 items-center justify-center rounded text-[var(--muted-foreground)]/70 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            draggable
            title="Drag to move · Click for block options"
            aria-label="Drag or configure block"
            onDragStart={(e) => {
              setDraggingIndex(hoveredBlock.index);
              setBlockMenuOpen(false);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(hoveredBlock.index));
            }}
            onDragEnd={() => {
              setDraggingIndex(null);
              setDropTargetIndex(null);
              setDropIndicatorTop(null);
              setDropColumnTarget(null);
            }}
            onClick={() => setBlockMenuOpen((v) => !v)}
            className="flex h-6 w-5 cursor-grab items-center justify-center rounded text-[var(--muted-foreground)]/70 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>

          {/* Block Actions Menu */}
          {blockMenuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setBlockMenuOpen(false)} />
              <div
                role="menu"
                aria-label="Block actions"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setBlockMenuOpen(false);
                  }
                }}
                className={`absolute left-0 z-40 max-h-[75vh] w-56 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 notion-popover text-xs ${
                  blockMenuFlipUp ? 'bottom-7' : 'top-7'
                }`}
              >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                Block Actions
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={handleDuplicateHoveredBlock}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const text = hoveredNode?.textContent?.trim() ?? '';
                  if (text) {
                    void navigator.clipboard
                      ?.writeText(text)
                      .then(() => showToast('Copied block text'))
                      .catch(() => showToast('Could not access clipboard'));
                  } else {
                    showToast('Block has no text to copy');
                  }
                  setBlockMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <ClipboardCopy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Copy block text</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={hoveredBlock.index === 0}
                onClick={() => {
                  reorderTopLevelBlock(hoveredBlock.index, hoveredBlock.index - 1);
                  setBlockMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
              >
                <ArrowUp className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Move up</span>
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!editor || hoveredBlock.index >= editor.state.doc.childCount - 1}
                onClick={() => {
                  reorderTopLevelBlock(hoveredBlock.index, hoveredBlock.index + 2);
                  setBlockMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
              >
                <ArrowDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Move down</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={handleDeleteHoveredBlock}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete block</span>
              </button>

              {supportsBlockColor && (
                <>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                    <Palette className="h-3 w-3" />
                    <span>Color</span>
                  </div>
                  <div className="mb-1 flex flex-wrap gap-1 px-2 py-1">
                    {NOTION_COLOR_ORDER.map((c) => (
                      <button
                        key={`blk-${c}`}
                        type="button"
                        role="menuitem"
                        title={NOTION_COLORS[c].label}
                        aria-label={`Set block color ${NOTION_COLORS[c].label}`}
                        onClick={() => handleSetHoveredBlockColor(c)}
                        className={`h-4 w-4 rounded-full border border-black/15 dark:border-white/20 ${NOTION_COLORS[c].dotClass} ${
                          activeHoveredColor === c ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    ))}
                  </div>
                </>
              )}

              {canTurnHoveredInto && (
                <>
                  <div className="my-1 border-t border-[var(--border)]" />
                  <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                    Turn into
                  </div>
                  {(
                    [
                      ['paragraph', 'Text', <Type key="t" className="h-3.5 w-3.5" />],
                      ['h1', 'Heading 1', <Heading1 key="h1" className="h-3.5 w-3.5" />],
                      ['h2', 'Heading 2', <Heading2 key="h2" className="h-3.5 w-3.5" />],
                      ['h3', 'Heading 3', <Heading3 key="h3" className="h-3.5 w-3.5" />],
                      ['todo', 'To-do list', <CheckSquare key="td" className="h-3.5 w-3.5" />],
                      ['bullet', 'Bulleted list', <List key="bl" className="h-3.5 w-3.5" />],
                      ['ordered', 'Numbered list', <ListOrdered key="ol" className="h-3.5 w-3.5" />],
                      ['toggle', 'Toggle list', <ChevronRight key="tg" className="h-3.5 w-3.5" />],
                      ['callout', 'Callout', <Lightbulb key="co" className="h-3.5 w-3.5" />],
                      ['quote', 'Quote', <Quote key="qt" className="h-3.5 w-3.5" />],
                      ['code', 'Code', <Code key="cd" className="h-3.5 w-3.5" />],
                    ] as const
                  ).map(([key, label, icon]) => (
                    <button
                      key={key}
                      type="button"
                      role="menuitem"
                      onClick={() => handleTurnHoveredBlockInto(key)}
                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                    >
                      <span className="text-[var(--muted-foreground)]">{icon}</span>
                      <span>{label}</span>
                    </button>
                  ))}
                </>
              )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Floating Selection Formatting Bubble Toolbar */}
      {editor && !readOnly && bubbleState.open && (
        <div
          style={bubbleState.pos}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).tagName !== 'INPUT') {
              e.preventDefault();
            }
          }}
          className="absolute z-30 -translate-x-1/2 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] px-1.5 py-1 notion-popover"
        >
          {/* Turn Into dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setBubbleState((s) => ({
                  ...s,
                  subMenu: s.subMenu === 'turnInto' ? 'none' : 'turnInto',
                }))
              }
              className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] whitespace-nowrap"
            >
              <span>{getActiveBlockLabel(editor)}</span>
              <ChevronDown className="h-3 w-3 text-[var(--muted-foreground)]" />
            </button>
            {bubbleState.subMenu === 'turnInto' && (
              <div className="absolute left-0 top-8 z-40 w-40 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1 notion-popover text-xs">
                {[
                  { label: 'Text', run: () => editor.chain().focus().setParagraph().run() },
                  { label: 'Heading 1', run: () => editor.chain().focus().toggleHeading({ level: 1 }).run() },
                  { label: 'Heading 2', run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
                  { label: 'Heading 3', run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
                  { label: 'To-do list', run: () => editor.chain().focus().toggleTaskList().run() },
                  { label: 'Bulleted list', run: () => editor.chain().focus().toggleBulletList().run() },
                  { label: 'Numbered list', run: () => editor.chain().focus().toggleOrderedList().run() },
                  {
                    label: 'Toggle list',
                    run: () => {
                      const { from, to } = editor.state.selection;
                      const selectedText = editor.state.doc.textBetween(from, to, ' ').trim();
                      editor
                        .chain()
                        .focus()
                        .insertContent({
                          type: 'toggle',
                          attrs: { summary: selectedText || 'Toggle heading', open: true },
                          content: [{ type: 'paragraph' }],
                        })
                        .run();
                    },
                  },
                  { label: 'Callout', run: () => editor.chain().focus().wrapIn('callout').run() },
                  { label: 'Quote', run: () => editor.chain().focus().toggleBlockquote().run() },
                  { label: 'Code', run: () => editor.chain().focus().setNode('codeBlock', { language: '' }).run() },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => {
                      opt.run();
                      setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                    }}
                    className="block w-full rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mx-0.5 h-4 w-px bg-[var(--border)]" />

          <button
            type="button"
            aria-label="Bold"
            title="Bold (Ctrl+B)"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
              editor.isActive('bold') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
            }`}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Italic"
            title="Italic (Ctrl+I)"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
              editor.isActive('italic') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
            }`}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Underline"
            title="Underline (Ctrl+U)"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
              editor.isActive('underline') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
            }`}
          >
            <UnderlineIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Strikethrough"
            title="Strikethrough (Ctrl+Shift+S)"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
              editor.isActive('strike') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
            }`}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Inline code"
            title="Inline code (Ctrl+E)"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
              editor.isActive('code') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
            }`}
          >
            <Code className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Clear formatting"
            title="Clear formatting"
            onClick={() => editor.chain().focus().unsetAllMarks().run()}
            className="rounded p-1.5 text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>

          <div className="mx-0.5 h-4 w-px bg-[var(--border)]" />

          {/* Link popover */}
          <div className="relative">
            <button
              type="button"
              aria-label="Add or edit link"
              title="Add or edit link"
              onClick={() => {
                setLinkDraft((editor.getAttributes('link').href as string) || '');
                setBubbleState((s) => ({
                  ...s,
                  subMenu: s.subMenu === 'link' ? 'none' : 'link',
                }));
              }}
              className={`rounded p-1.5 hover:bg-[var(--surface-hover)] ${
                editor.isActive('link') ? 'text-[var(--accent)] bg-[var(--surface-hover)]' : 'text-[var(--foreground)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
            </button>
            {bubbleState.subMenu === 'link' && (
              <div className="absolute right-0 top-8 z-40 flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 notion-popover">
                <input
                  type="url"
                  autoFocus
                  value={linkDraft}
                  onChange={(e) => setLinkDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                      editor.commands.focus();
                      return;
                    }
                    if (e.key === 'Enter') {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      e.preventDefault();
                      if (!linkDraft.trim()) {
                        editor.chain().focus().unsetLink().run();
                      } else {
                        const safe = normalizeSafeLinkHref(linkDraft);
                        if (safe) {
                          editor.chain().focus().setLink({ href: safe }).run();
                        } else {
                          showToast('Unsupported link URL scheme');
                        }
                      }
                      setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                    }
                  }}
                  placeholder="https://..."
                  className="w-44 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!linkDraft.trim()) {
                      editor.chain().focus().unsetLink().run();
                    } else {
                      const safe = normalizeSafeLinkHref(linkDraft);
                      if (safe) {
                        editor.chain().focus().setLink({ href: safe }).run();
                      } else {
                        showToast('Unsupported link URL scheme');
                      }
                    }
                    setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                  }}
                  className="rounded bg-[var(--accent)] px-2 py-1 text-xs font-medium text-white"
                >
                  Apply
                </button>
              </div>
            )}
          </div>

          {/* Text & Highlight Color Palette (Theme-Adaptive CSS Variables) */}
          <div className="relative">
            <button
              type="button"
              aria-label="Text and highlight color"
              onClick={() =>
                setBubbleState((s) => ({
                  ...s,
                  subMenu: s.subMenu === 'color' ? 'none' : 'color',
                }))
              }
              className="flex items-center gap-0.5 rounded px-1.5 py-1 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <span>A</span>
              <ChevronDown className="h-3 w-3 text-[var(--muted-foreground)]" />
            </button>
            {bubbleState.subMenu === 'color' && (
              <div className="absolute right-0 top-8 z-40 w-52 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 notion-popover text-xs">
                <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                  Text color
                </div>
                <div className="mb-2.5 grid grid-cols-5 gap-1">
                  {NOTION_COLOR_ORDER.map((c: NotionColor) => {
                    const colorVar = NOTION_COLORS[c].textCssVar;
                    const currentColor = editor.getAttributes('textStyle').color as string | undefined;
                    const isSelected = c === 'default' ? !currentColor : currentColor === colorVar;
                    return (
                      <button
                        key={`tx-${c}`}
                        type="button"
                        title={NOTION_COLORS[c].label}
                        onClick={() => {
                          if (c === 'default') {
                            editor.chain().focus().unsetColor().run();
                          } else {
                            editor.chain().focus().setColor(colorVar).run();
                          }
                          setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                        }}
                        className={`flex h-7 items-center justify-center rounded border font-semibold hover:bg-[var(--surface-hover)] ${
                          isSelected ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--border)]'
                        }`}
                        style={{ color: colorVar }}
                      >
                        A
                      </button>
                    );
                  })}
                </div>
                <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                  Highlight
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {NOTION_COLOR_ORDER.map((c: NotionColor) => {
                    const bgVar = NOTION_COLORS[c].bgCssVar;
                    const currentBg = editor.getAttributes('highlight').color as string | undefined;
                    const isSelected = c === 'default' ? !currentBg : currentBg === bgVar;
                    return (
                      <button
                        key={`bg-${c}`}
                        type="button"
                        title={`${NOTION_COLORS[c].label} background`}
                        onClick={() => {
                          if (c === 'default') {
                            editor.chain().focus().unsetHighlight().run();
                          } else {
                            editor.chain().focus().setHighlight({ color: bgVar }).run();
                          }
                          setBubbleState((s) => ({ ...s, subMenu: 'none' }));
                        }}
                        className={`flex h-7 items-center justify-center rounded border text-[var(--foreground)] hover:opacity-85 ${
                          isSelected ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--border)]'
                        }`}
                        style={{ backgroundColor: bgVar }}
                      >
                        A
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* `/` Slash Command Popover */}
      {slashState.open && !readOnly && (
        <div
          role="listbox"
          aria-label="Insert block"
          onMouseDown={(e) => e.preventDefault()}
          style={slashState.pos}
          className="absolute z-40 w-72 max-h-80 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 notion-popover"
        >
          {filteredSlashCommands.length === 0 ? (
            <div className="px-2.5 py-3 text-xs text-[var(--muted-foreground)]">
              No matching block types
            </div>
          ) : (
            filteredSlashCommands.map((cmd, idx) => {
              const showHeader =
                idx === 0 || filteredSlashCommands[idx - 1].category !== cmd.category;
              return (
                <React.Fragment key={cmd.id}>
                  {showHeader && (
                    <div
                      className={`px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)] ${
                        idx > 0 ? 'mt-1.5 border-t border-[var(--border)]/60 pt-1.5' : ''
                      }`}
                    >
                      {cmd.category}
                    </div>
                  )}
                  <button
                    ref={idx === slashState.activeIdx ? activeSlashOptionRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={idx === slashState.activeIdx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      executeSlashCommand(cmd);
                    }}
                    onMouseEnter={() => setSlashState((s) => ({ ...s, activeIdx: idx }))}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
                      idx === slashState.activeIdx
                        ? 'bg-[var(--surface-hover)]'
                        : 'hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)]">
                      {cmd.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-[var(--foreground)] leading-tight">
                          {cmd.label}
                        </span>
                        {cmd.shortcut && (
                          <kbd className="shrink-0 rounded border border-[var(--border)] bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[10px] leading-none text-[var(--muted-foreground)]">
                            {cmd.shortcut}
                          </kbd>
                        )}
                      </div>
                      <div className="truncate text-[11.5px] text-[var(--muted-foreground)]">
                        {cmd.description}
                      </div>
                    </div>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>
      )}

      {/* `[[` Wikilink Page Mention Popover */}
      {wikiState.open && !readOnly && (
        <div
          role="listbox"
          aria-label="Link to page"
          onMouseDown={(e) => e.preventDefault()}
          style={wikiState.pos}
          className="absolute z-40 w-72 max-h-72 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 notion-popover"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
            Link to page
          </div>
          {filteredWikiPages.map((p, idx) => (
            <button
              ref={idx === wikiState.activeIdx ? activeWikiOptionRef : undefined}
              key={p.id}
              type="button"
              role="option"
              aria-selected={idx === wikiState.activeIdx}
              onMouseDown={(e) => {
                e.preventDefault();
                insertWikilink(p.id, p.title || 'Untitled', p.icon || '📄');
              }}
              onMouseEnter={() => setWikiState((s) => ({ ...s, activeIdx: idx }))}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] ${
                idx === wikiState.activeIdx ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span className="shrink-0">
                <PageIcon
                  icon={p.icon}
                  kind={p.kind}
                  className="h-4 w-4 text-sm"
                  fallbackIcon={<FileText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />}
                />
              </span>
              <span className="truncate text-[var(--foreground)]">{p.title || 'Untitled'}</span>
            </button>
          ))}
          {wikiState.query.trim() && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                const title = wikiState.query.trim();
                const newId = createPage({ title, icon: '📄', selectAfter: false });
                insertWikilink(newId, title, '📄');
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-md border-t border-[var(--border)] px-2 py-1.5 text-left text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--surface-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="truncate">Create "{wikiState.query.trim()}"</span>
            </button>
          )}
        </div>
      )}

      {/* Tiptap ProseMirror Surface */}
      <EditorContent editor={editor} />
    </div>
  );
};
