import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Extension,
  mergeAttributes,
  Node,
  textblockTypeInputRule,
  wrappingInputRule,
} from '@tiptap/core';
import { Image } from '@tiptap/extension-image';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import katex from 'katex';
import {
  ArrowUpRight,
  BarChart3,
  Bookmark,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  GitBranch,
  Link2,
  ListTree,
  Mic,
  Pencil,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Settings2,
  Sigma,
  Square,
  Table,
  Trash2,
  Ungroup,
  Upload,
  Zap,
} from 'lucide-react';
import type { NotionColor, RichDocNode } from '../types';
import { getRowCellValue } from '../core/databaseEngine';
import { parseMermaidDiagram } from '../core/diagramEngine';
import { NOTION_COLOR_ORDER, NOTION_COLORS } from '../core/palette';
import { extractPageSections, resolveSectionEmbed } from '../core/sectionTransclusion';
import { resolveAssetUrl, saveAssetBlob } from '../core/storage';
import { useWorkspace } from '../store/WorkspaceContext';
import { AssetImage } from '../components/common/AssetImage';
import { EmojiPicker, PageIcon } from '../components/common/EmojiPicker';
import { useEditorBridge } from './EditorBridgeContext';

// ---------------------------------------------------------------------------
// 1. Notion Callout Block
// ---------------------------------------------------------------------------
const CalloutNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor }) => {
  const icon = (node.attrs.icon as string) || '💡';
  const color = ((node.attrs.color as NotionColor) || 'gray') as NotionColor;
  const [showPicker, setShowPicker] = useState(false);
  const style = NOTION_COLORS[color] ?? NOTION_COLORS.gray;
  const isEditable = editor.isEditable;

  useEffect(() => {
    if (!showPicker) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShowPicker(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [showPicker]);

  return (
    <NodeViewWrapper className="my-2">
      <div
        className={`relative flex items-start gap-3 rounded-md border px-3.5 py-3 transition-colors ${style.calloutClass}`}
      >
        <div className="relative shrink-0" contentEditable={false}>
          <button
            type="button"
            disabled={!isEditable}
            onClick={() => setShowPicker((v) => !v)}
            aria-label="Change callout icon or tint"
            className="flex h-7 w-7 items-center justify-center rounded text-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:cursor-default"
          >
            <PageIcon icon={icon} className="h-5 w-5 text-base" />
          </button>

          {showPicker && isEditable && (
            <>
              <div
                className="fixed inset-0 z-20"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowPicker(false);
                }}
              />
              <div className="absolute left-0 top-8 z-30 flex flex-col gap-1.5">
                <div className="w-[272px] rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] px-2.5 py-2 notion-popover">
                  <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                    Background
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NOTION_COLOR_ORDER.map((c) => (
                      <button
                        key={c}
                        type="button"
                        title={NOTION_COLORS[c].label}
                        aria-label={`Set callout color ${NOTION_COLORS[c].label}`}
                        onClick={() => {
                          updateAttributes({ color: c });
                          setShowPicker(false);
                        }}
                        className={`h-5 w-5 rounded-full border border-black/15 dark:border-white/20 ${NOTION_COLORS[c].dotClass} ${
                          c === color
                            ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--popover-bg)]'
                            : ''
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <EmojiPicker
                  allowCustomUpload
                  title="Callout icon"
                  onSelect={(em) => {
                    updateAttributes({ icon: em });
                    setShowPicker(false);
                  }}
                  onClose={() => setShowPicker(false)}
                />
              </div>
            </>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <NodeViewContent className="notion-callout-content" />
        </div>
      </div>
    </NodeViewWrapper>
  );
};

export const CalloutExtension = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      icon: { default: '💡' },
      color: { default: 'gray' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

// ---------------------------------------------------------------------------
// 2. Notion Collapsible Toggle Block
// ---------------------------------------------------------------------------
const ToggleNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor, getPos }) => {
  const open = Boolean(node.attrs.open);
  const summary = (node.attrs.summary as string) ?? '';
  const isEditable = editor.isEditable;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const sync = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [summary]);

  return (
    <NodeViewWrapper className="my-1.5">
      <div className="flex items-start gap-1">
        <button
          type="button"
          contentEditable={false}
          aria-expanded={open}
          aria-label={open ? 'Collapse toggle' : 'Expand toggle'}
          onClick={() => updateAttributes({ open: !open })}
          className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-transform"
        >
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
          />
        </button>

        <div className="min-w-0 flex-1">
          <textarea
            ref={textareaRef}
            rows={1}
            aria-label="Toggle heading"
            value={summary}
            disabled={!isEditable}
            placeholder="Toggle heading..."
            onChange={(e) => updateAttributes({ summary: e.target.value.replace(/\r?\n/g, ' ') })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'ArrowDown') {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) return;
                e.preventDefault();
                updateAttributes({ open: true });
                const pos = typeof getPos === 'function' ? getPos() : undefined;
                if (typeof pos === 'number') {
                  window.requestAnimationFrame(() => {
                    const target = Math.min(pos + 2, editor.state.doc.content.size);
                    editor.chain().focus().setTextSelection(target).run();
                  });
                }
              }
            }}
            className="w-full resize-none overflow-hidden bg-transparent py-0.5 font-medium leading-snug text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:outline-none"
          />
          <div
            aria-hidden={!open}
            className={`mt-1 pl-2 border-l border-[var(--border)] ${
              open ? 'block' : 'hidden'
            }`}
          >
            <NodeViewContent className="notion-toggle-body" />
          </div>
        </div>
      </div>
    </NodeViewWrapper>
  );
};

export const ToggleExtension = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      summary: { default: 'Toggle list' },
      open: { default: true },
    };
  },

  parseHTML() {
    return [{ tag: 'details[data-type="toggle"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['details', mergeAttributes(HTMLAttributes, { 'data-type': 'toggle' }), 0];
  },

  addInputRules() {
    return [
      wrappingInputRule({
        find: /^>>\s$/,
        type: this.type,
        getAttributes: () => ({ summary: '', open: true }),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ToggleNodeView);
  },
});

// ---------------------------------------------------------------------------
// 3. Notion Code Block (language switcher + copy button)
// ---------------------------------------------------------------------------
const CODE_LANGUAGES = [
  { value: '', label: 'Plain text' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'cpp', label: 'C++' },
  { value: 'python', label: 'Python' },
  { value: 'bash', label: 'Bash' },
  { value: 'sql', label: 'SQL' },
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'yaml', label: 'YAML' },
];

const LANG_ALIASES: Record<string, string> = {
  text: '',
  plaintext: '',
  txt: '',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  'c++': 'cpp',
  c: 'cpp',
  yml: 'yaml',
};

function normalizeCodeLanguage(raw: unknown): string {
  const lower = String(raw ?? '').trim().toLowerCase();
  if (lower in LANG_ALIASES) return LANG_ALIASES[lower];
  return CODE_LANGUAGES.some((l) => l.value === lower) ? lower : '';
}

const CodeBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor }) => {
  const language = normalizeCodeLanguage(node.attrs.language);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const text = node.textContent;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <NodeViewWrapper className="my-2.5">
      <div className="group/code relative rounded-md border border-[var(--border)] bg-[#F7F6F3] dark:bg-[#222222] overflow-hidden">
        <div
          contentEditable={false}
          className="flex items-center justify-between border-b border-[var(--border)]/70 px-3 py-1.5 text-xs text-[var(--muted-foreground)]"
        >
          <select
            aria-label="Code language"
            value={language}
            disabled={!editor.isEditable}
            onChange={(e) => updateAttributes({ language: e.target.value })}
            className="bg-transparent text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus:outline-none cursor-pointer"
          >
            {CODE_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value} className="bg-[var(--popover-bg)] text-[var(--foreground)]">
                {l.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            {copied ? <Check className="h-3 w-3 text-[#448361]" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        <pre className="overflow-x-auto px-4 py-3 font-mono text-[13px] leading-relaxed text-[var(--foreground)]">
          <NodeViewContent className="block whitespace-pre" />
        </pre>
      </div>
    </NodeViewWrapper>
  );
};

const CODE_KW_GENERAL = new Set([
  'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'debugger', 'default', 'def', 'delete', 'do', 'elif', 'else', 'enum', 'export', 'extends',
  'false', 'finally', 'for', 'from', 'fn', 'func', 'function', 'if', 'implements', 'import',
  'in', 'interface', 'is', 'lambda', 'let', 'match', 'new', 'None', 'null', 'or', 'pass',
  'private', 'protected', 'public', 'raise', 'readonly', 'return', 'self', 'static', 'struct',
  'super', 'switch', 'this', 'throw', 'true', 'True', 'False', 'try', 'type', 'typeof',
  'undefined', 'using', 'var', 'void', 'while', 'with', 'yield', 'auto', 'namespace', 'template',
  'typename', 'virtual', 'override', 'final', 'constexpr', 'include', 'define', 'local', 'fi', 'then', 'done',
]);

const CODE_KW_SQL = new Set([
  'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete', 'create',
  'table', 'index', 'alter', 'drop', 'join', 'inner', 'left', 'right', 'on', 'group', 'by',
  'order', 'asc', 'desc', 'limit', 'offset', 'as', 'and', 'or', 'not', 'null', 'distinct',
  'having', 'union', 'all', 'primary', 'key', 'references', 'begin', 'commit',
]);

const CODE_TOKEN_REGEX_SQL =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

const CODE_TOKEN_REGEX_DEFAULT =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

function buildCodeHighlightDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return true;
    const text = node.textContent;
    if (!text) return false;
    const lang = normalizeCodeLanguage(node.attrs.language);
    const basePos = pos + 1;
    const isSql = lang === 'sql';
    const isHashComment = lang === 'python' || lang === 'bash' || lang === '' || lang === 'yaml';
    const regex = isSql ? CODE_TOKEN_REGEX_SQL : CODE_TOKEN_REGEX_DEFAULT;

    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const token = match[0];
      const start = basePos + match.index;
      const end = start + token.length;
      let cls = '';

      if (token.startsWith('//') || token.startsWith('/*') || token.startsWith('<!--')) {
        cls = 'notion-tok-comment';
      } else if (token.startsWith('#') && isHashComment) {
        cls = 'notion-tok-comment';
      } else if (token.startsWith('--') && isSql) {
        cls = 'notion-tok-comment';
      } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
        cls = 'notion-tok-string';
      } else if (/^\d/.test(token)) {
        cls = 'notion-tok-number';
      } else {
        const isKeyword = isSql ? CODE_KW_SQL.has(token.toLowerCase()) : CODE_KW_GENERAL.has(token);
        if (isKeyword) {
          cls = 'notion-tok-keyword';
        } else if (/^[A-Z][A-Za-z0-9_]+$/.test(token) && token.length > 1) {
          cls = 'notion-tok-type';
        }
      }

      if (cls) {
        decorations.push(Decoration.inline(start, end, { class: cls }));
      }
    }
    return false;
  });

  return DecorationSet.create(doc, decorations);
}

const codeHighlightKey = new PluginKey<DecorationSet>('folioCodeHighlight');

export const NotionCodeBlockExtension = Node.create({
  name: 'codeBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  addAttributes() {
    return {
      language: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'pre', preserveWhitespace: 'full' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['pre', mergeAttributes(HTMLAttributes), ['code', 0]];
  },

  addInputRules() {
    return [
      textblockTypeInputRule({
        find: /^```([a-zA-Z0-9+-]*)\s$/,
        type: this.type,
        getAttributes: (match) => ({ language: match[1] || '' }),
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: codeHighlightKey,
        state: {
          init: (_cfg, state) => buildCodeHighlightDecorations(state.doc),
          apply: (tr, oldSet, _oldState, newState) => {
            if (tr.docChanged) return buildCodeHighlightDecorations(newState.doc);
            return oldSet;
          },
        },
        props: {
          decorations: (state) => codeHighlightKey.getState(state),
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-c': () => this.editor.commands.toggleNode(this.name, 'paragraph'),
      Tab: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!this.editor.isActive(this.name)) return false;
        if (selection.empty) {
          return this.editor.commands.insertContent('  ');
        }
        const selected = state.doc.textBetween(selection.from, selection.to, '\n');
        const indented = selected
          .split('\n')
          .map((line) => `  ${line}`)
          .join('\n');
        view.dispatch(state.tr.insertText(indented, selection.from, selection.to));
        return true;
      },
      'Mod-a': () => {
        const { state } = this.editor;
        const { $from } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const start = $from.start();
        const end = $from.end();
        const tr = state.tr.setSelection(TextSelection.create(state.doc, start, end));
        this.editor.view.dispatch(tr);
        return true;
      },
      'Shift-Enter': () => {
        const { state } = this.editor;
        const { $from } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const afterPos = $from.after();
        return this.editor
          .chain()
          .insertContentAt(afterPos, { type: 'paragraph' })
          .setTextSelection(afterPos + 1)
          .run();
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});

// ---------------------------------------------------------------------------
// 4. Notion Wikilink / Page Mention Inline Node
// ---------------------------------------------------------------------------
const WikilinkNodeView: React.FC<NodeViewProps> = ({ node }) => {
  const { workspace, selectPage } = useWorkspace();
  const pageId = (node.attrs.pageId as string) || '';
  const fallbackTitle = (node.attrs.title as string) || 'Untitled';
  const fallbackIcon = (node.attrs.icon as string) || '';

  const linked = useMemo(() => {
    const byId = pageId ? workspace.pages[pageId] : undefined;
    if (byId && byId.trashedAt === null) return byId;
    const needle = fallbackTitle.toLowerCase();
    for (const p of Object.values(workspace.pages)) {
      if (p.trashedAt === null && p.title.toLowerCase() === needle) return p;
    }
    return undefined;
  }, [workspace.pages, pageId, fallbackTitle]);

  const label = linked?.title || fallbackTitle;
  const icon = linked?.icon || fallbackIcon;

  return (
    <NodeViewWrapper as="span" className="inline">
      <button
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (linked) selectPage(linked.id);
        }}
        className="inline-flex items-center gap-1 rounded px-1 py-0.5 align-baseline text-[var(--foreground)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
      >
        <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[0.92em] leading-none">
          <PageIcon
            icon={icon}
            className="h-3.5 w-3.5 text-[0.92em] leading-none"
            fallbackIcon={<FileText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />}
          />
        </span>
        <span className="font-medium underline decoration-[var(--border-strong)] underline-offset-2">
          {label}
        </span>
      </button>
    </NodeViewWrapper>
  );
};

export const WikilinkExtension = Node.create({
  name: 'wikilink',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      pageId: { default: '' },
      title: { default: 'Untitled' },
      icon: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="wikilink"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'wikilink' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(WikilinkNodeView);
  },
});

// ---------------------------------------------------------------------------
// 5. Inline Embedded Database Block
// ---------------------------------------------------------------------------
const InlineDatabaseNodeView: React.FC<NodeViewProps> = ({ node }) => {
  const { renderInlineDatabase } = useEditorBridge();
  const databaseId = (node.attrs.databaseId as string) || '';

  return (
    <NodeViewWrapper className="my-5" contentEditable={false}>
      {renderInlineDatabase(databaseId)}
    </NodeViewWrapper>
  );
};

export const InlineDatabaseExtension = Node.create({
  name: 'inlineDatabase',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      databaseId: { default: '' },
      title: { default: 'Inline Database' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="inline-database"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'inline-database' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineDatabaseNodeView);
  },
});

// ---------------------------------------------------------------------------
// 6. Multi-Column Layout Blocks (2- and 3-column Notion rows)
// ---------------------------------------------------------------------------
export const ColumnExtension = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-type="column"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'column' }), 0];
  },
});

function normalizeColumnWidths(count: number, raw: unknown): number[] {
  if (count <= 0) return [];
  if (Array.isArray(raw) && raw.length === count && raw.every((n) => typeof n === 'number' && n > 0)) {
    const total = raw.reduce((sum, n) => sum + n, 0);
    return raw.map((n) => (n / total) * 100);
  }
  const equal = 100 / count;
  return Array.from({ length: count }, () => equal);
}

const ColumnListNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor, getPos }) => {
  const colCount = node.childCount;
  const editable = editor.isEditable;
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [dragWidths, setDragWidths] = useState<number[] | null>(null);

  const normalized = useMemo(
    () => normalizeColumnWidths(colCount, node.attrs.widths),
    [colCount, node.attrs.widths]
  );
  const activeWidths = dragWidths ?? normalized;
  const colTemplate = activeWidths.map((w) => `${w.toFixed(2)}fr`).join(' ');
  const hasCustomWidths = Array.isArray(node.attrs.widths) && node.attrs.widths.length === colCount;

  const handleAddColumn = () => {
    if (!editable || colCount >= 4) return;
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos !== 'number') return;

    editor
      .chain()
      .focus()
      .command(({ state, tr }) => {
        const current = tr.doc.nodeAt(pos);
        if (!current || current.type.name !== 'columnList') return false;
        const colType = state.schema.nodes.column;
        const pType = state.schema.nodes.paragraph;
        if (!colType || !pType) return false;
        const insertPos = pos + current.nodeSize - 1;
        tr.insert(insertPos, colType.create(null, pType.create()));
        const nextCount = current.childCount + 1;
        const eq = Array.from({ length: nextCount }, () => Number((100 / nextCount).toFixed(2)));
        tr.setNodeMarkup(pos, undefined, { ...current.attrs, widths: eq });
        tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos + 2)));
        return true;
      })
      .run();
  };

  const handleUngroup = () => {
    if (!editable) return;
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos !== 'number') return;

    editor
      .chain()
      .focus()
      .command(({ state, tr }) => {
        const current = tr.doc.nodeAt(pos);
        if (!current || current.type.name !== 'columnList') return false;
        const blocks: ProseMirrorNode[] = [];
        current.forEach((col) => {
          col.forEach((child) => blocks.push(child));
        });
        if (blocks.length === 0) {
          blocks.push(state.schema.nodes.paragraph.create());
        }
        tr.replaceWith(pos, pos + current.nodeSize, Fragment.fromArray(blocks));
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size))));
        return true;
      })
      .run();
  };

  const startResize = (dividerIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    const container = wrapperRef.current;
    if (!container) return;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = 'col-resize';
    const rect = container.getBoundingClientRect();
    const availableWidth = Math.max(rect.width - (colCount - 1) * 24, 120);
    const startX = e.clientX;
    const startWidths = [...normalized];
    let latestWidths = [...startWidths];
    const minPct = 18;

    const onMove = (ev: PointerEvent) => {
      const deltaPct = ((ev.clientX - startX) / availableWidth) * 100;
      const combined = startWidths[dividerIdx] + startWidths[dividerIdx + 1];
      const nextLeft = Math.max(minPct, Math.min(combined - minPct, startWidths[dividerIdx] + deltaPct));
      const nextRight = combined - nextLeft;
      latestWidths = startWidths.map((w, idx) => {
        if (idx === dividerIdx) return Number(nextLeft.toFixed(2));
        if (idx === dividerIdx + 1) return Number(nextRight.toFixed(2));
        return w;
      });
      setDragWidths(latestWidths);
    };

    const cleanup = () => {
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      setDragWidths(null);
      updateAttributes({ widths: latestWidths });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const boundaries: number[] = [];
  let running = 0;
  for (let i = 0; i < activeWidths.length - 1; i += 1) {
    running += activeWidths[i];
    boundaries.push(running);
  }

  return (
    <NodeViewWrapper
      className="group/cols relative my-2"
      style={{ '--notion-col-template': colTemplate } as React.CSSProperties}
    >
      {editable && (
        <div
          contentEditable={false}
          className="notion-hover-reveal absolute -top-3 right-1 z-10 flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--popover-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] opacity-0 shadow-sm transition-opacity group-hover/cols:opacity-100 focus-within:opacity-100"
        >
          <Columns2 className="h-3 w-3 opacity-70" />
          {colCount < 4 && (
            <button
              type="button"
              onClick={handleAddColumn}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3 w-3" />
              <span>Column</span>
            </button>
          )}
          {hasCustomWidths && (
            <button
              type="button"
              onClick={() => updateAttributes({ widths: null })}
              className="rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              Equalize
            </button>
          )}
          <button
            type="button"
            onClick={handleUngroup}
            title="Ungroup columns back into vertical blocks"
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[#D44C47]"
          >
            <Ungroup className="h-3 w-3" />
            <span>Ungroup</span>
          </button>
        </div>
      )}

      <div ref={wrapperRef} className="relative">
        <NodeViewContent />

        {editable &&
          boundaries.map((cumPct, idx) => (
            <div
              key={idx}
              role="separator"
              aria-orientation="vertical"
              aria-label={`Resize column ${idx + 1} and ${idx + 2}`}
              contentEditable={false}
              onPointerDown={(e) => startResize(idx, e)}
              style={{
                left: `calc((100% - ${(colCount - 1) * 24}px) * ${(cumPct / 100).toFixed(4)} + ${idx * 24 + 12}px)`,
              }}
              className="group/divider absolute inset-y-1 z-10 w-3 -translate-x-1/2 cursor-col-resize select-none"
            >
              <div className="mx-auto h-full w-[2px] rounded-full bg-transparent transition-colors group-hover/cols:bg-[var(--border)] group-hover/divider:bg-[#2383E2]" />
            </div>
          ))}
      </div>
    </NodeViewWrapper>
  );
};

export const ColumnListExtension = Node.create({
  name: 'columnList',
  group: 'block',
  content: 'column+',
  defining: true,

  addAttributes() {
    return {
      widths: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-widths');
          if (!raw) return null;
          try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : null;
          } catch {
            return null;
          }
        },
        renderHTML: (attrs) => (Array.isArray(attrs.widths) ? { 'data-widths': JSON.stringify(attrs.widths) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="columnList"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'columnList' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnListNodeView);
  },
});

// ---------------------------------------------------------------------------
// 7. Offline Binary Asset Image Extension (supports folio-asset:// Blobs + sizing + captions)
// ---------------------------------------------------------------------------
const NotionImageNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes, deleteNode, editor }) => {
  const src = (node.attrs.src as string) || '';
  const alt = (node.attrs.alt as string) || 'Image';
  const width = (node.attrs.width as string) || '100%';
  const caption = (node.attrs.caption as string) || '';
  const editable = editor.isEditable;

  return (
    <NodeViewWrapper className="my-2">
      <figure
        contentEditable={false}
        style={{ width }}
        className={`group/img relative inline-block max-w-full rounded-[4px] ${
          selected ? 'ring-2 ring-[#2383E2] ring-offset-1 ring-offset-[var(--background)]' : ''
        }`}
      >
        <div className="relative overflow-hidden rounded-[4px]">
          <AssetImage
            src={src}
            alt={alt}
            className="block max-h-[540px] w-full rounded-[4px] border border-[var(--border)] object-contain"
          />
          {editable && (
            <div
              className={`notion-hover-reveal absolute right-2 top-2 flex items-center gap-1 rounded-md border border-black/15 bg-white/90 px-1.5 py-0.5 text-[11px] font-medium text-[#37352F] shadow-sm transition-opacity dark:border-white/15 dark:bg-[#202020]/90 dark:text-[#EBEBEB] ${
                selected ? 'opacity-100' : 'opacity-0 group-hover/img:opacity-100 focus-within:opacity-100'
              }`}
            >
              {(['50%', '75%', '100%'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => updateAttributes({ width: w })}
                  className={`rounded px-1 py-0.5 ${
                    width === w ? 'bg-[var(--accent)] text-white' : 'hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {w === '100%' ? 'Full' : w}
                </button>
              ))}
              <button
                type="button"
                aria-label="Remove image"
                onClick={deleteNode}
                className="rounded p-0.5 text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {editable ? (
          <figcaption
            className={`transition-all ${
              caption
                ? 'mt-1.5 h-auto opacity-100'
                : selected
                ? 'mt-1.5 h-auto opacity-100'
                : 'h-0 overflow-hidden opacity-0 group-hover/img:mt-1.5 group-hover/img:h-auto group-hover/img:opacity-100 focus-within:mt-1.5 focus-within:h-auto focus-within:opacity-100'
            }`}
          >
            <input
              type="text"
              value={caption}
              placeholder="Write a caption..."
              aria-label="Image caption"
              onMouseDown={(e) => e.stopPropagation()}
              onChange={(e) => updateAttributes({ caption: e.target.value })}
              className="w-full bg-transparent text-xs text-[var(--muted-foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
            />
          </figcaption>
        ) : caption ? (
          <figcaption className="mt-1.5 text-xs text-[var(--muted-foreground)]">{caption}</figcaption>
        ) : null}
      </figure>
    </NodeViewWrapper>
  );
};

export const NotionImageExtension = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: '100%',
        parseHTML: (el) => el.getAttribute('data-width') || '100%',
        renderHTML: (attrs) => (attrs.width ? { 'data-width': attrs.width } : {}),
      },
      caption: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-caption') || el.querySelector('figcaption')?.textContent || '',
        renderHTML: (attrs) => (attrs.caption ? { 'data-caption': attrs.caption } : {}),
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(NotionImageNodeView);
  },
});

// ---------------------------------------------------------------------------
// 7b. Block-Level Notion Background Color Attribute
// ---------------------------------------------------------------------------
export const BlockColorExtension = Extension.create({
  name: 'blockColor',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'taskList'],
        attributes: {
          blockColor: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-block-color') || null,
            renderHTML: (attributes) => {
              if (!attributes.blockColor || attributes.blockColor === 'default') {
                return {};
              }
              return { 'data-block-color': String(attributes.blockColor) };
            },
          },
        },
      },
    ];
  },
});

// ---------------------------------------------------------------------------
// 8. Notion Keyboard Block Ergonomics (Backspace unwrap, Double-Enter exit,
//    and Ctrl+Alt+1/2/3 Linux/KDE heading shortcuts)
// ---------------------------------------------------------------------------
export const KeyboardErgonomicsExtension = Extension.create({
  name: 'keyboardErgonomics',

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-1': () => this.editor.chain().focus().toggleHeading({ level: 1 }).run(),
      'Mod-Alt-2': () => this.editor.chain().focus().toggleHeading({ level: 2 }).run(),
      'Mod-Alt-3': () => this.editor.chain().focus().toggleHeading({ level: 3 }).run(),

      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset !== 0) return false;

        // 1. Empty Heading -> Paragraph
        if ($from.parent.type.name === 'heading' && $from.parent.textContent.length === 0) {
          return this.editor.commands.setParagraph();
        }

        // 1b. Empty Code Block -> Paragraph on Backspace
        if ($from.parent.type.name === 'codeBlock' && $from.parent.textContent.length === 0) {
          return this.editor.commands.setParagraph();
        }

        // 2. Empty Paragraph inside Blockquote / Callout / Toggle / Column -> unwrap
        if ($from.parent.type.name === 'paragraph' && $from.depth >= 2) {
          const parentNode = $from.node(-1);
          const parentName = parentNode.type.name;

          if ($from.parent.textContent.length === 0 && parentName === 'blockquote') {
            return this.editor.commands.lift('blockquote');
          }

          if (parentName === 'callout' && parentNode.childCount === 1 && $from.index(-1) === 0) {
            const containerPos = $from.before(-1);
            const firstChild = parentNode.firstChild;
            const replacement =
              firstChild && firstChild.content.size > 0
                ? state.schema.nodes.paragraph.create(null, firstChild.content)
                : state.schema.nodes.paragraph.create();
            const tr = state.tr.replaceWith(containerPos, containerPos + parentNode.nodeSize, replacement);
            view.dispatch(tr);
            return this.editor.commands.setTextSelection(containerPos + 1);
          }

          if (
            $from.parent.textContent.length === 0 &&
            parentName === 'toggle' &&
            parentNode.childCount === 1 &&
            !String(parentNode.attrs.summary ?? '').trim()
          ) {
            const containerPos = $from.before(-1);
            const tr = state.tr.replaceWith(
              containerPos,
              containerPos + parentNode.nodeSize,
              state.schema.nodes.paragraph.create()
            );
            view.dispatch(tr);
            return this.editor.commands.setTextSelection(containerPos + 1);
          }

          if (
            $from.parent.textContent.length === 0 &&
            parentName === 'column' &&
            parentNode.childCount === 1 &&
            $from.depth >= 3 &&
            $from.node(-2).type.name === 'columnList'
          ) {
            const colList = $from.node(-2);
            const colListPos = $from.before(-2);
            if (colList.childCount <= 2) {
              const blocks: ProseMirrorNode[] = [];
              colList.forEach((col, _off, idx) => {
                if (idx !== $from.index(-2)) {
                  col.forEach((b) => blocks.push(b));
                }
              });
              if (blocks.length === 0) blocks.push(state.schema.nodes.paragraph.create());
              const tr = state.tr.replaceWith(
                colListPos,
                colListPos + colList.nodeSize,
                Fragment.fromArray(blocks)
              );
              tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(colListPos + 1, tr.doc.content.size))));
              view.dispatch(tr);
              return true;
            }
            const colStart = $from.before(-1);
            const colEnd = $from.after(-1);
            const tr = state.tr.delete(colStart, colEnd);
            const nextCount = colList.childCount - 1;
            const eq = Array.from({ length: nextCount }, () => Number((100 / nextCount).toFixed(2)));
            tr.setNodeMarkup(colListPos, undefined, { ...colList.attrs, widths: eq });
            tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(1, colStart - 1))));
            view.dispatch(tr);
            return true;
          }
        }

        return false;
      },

      Enter: () => {
        const { state } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const { $from } = selection;

        // 1. Double Enter at end of Code Block exits into a new paragraph below
        if (
          $from.parent.type.name === 'codeBlock' &&
          $from.parentOffset === $from.parent.content.size &&
          $from.parent.textContent.endsWith('\n')
        ) {
          const afterPos = $from.after();
          const deleteFrom = $from.pos - 1;
          const deleteTo = $from.pos;
          return this.editor
            .chain()
            .command(({ tr }) => {
              tr.delete(deleteFrom, deleteTo);
              const mappedAfter = tr.mapping.map(afterPos);
              tr.insert(mappedAfter, state.schema.nodes.paragraph.create());
              tr.setSelection(TextSelection.create(tr.doc, mappedAfter + 1));
              return true;
            })
            .run();
        }

        // 2. Double Enter on trailing empty paragraph inside Callout or Blockquote exits cleanly
        if (
          $from.parent.type.name === 'paragraph' &&
          $from.parent.textContent.length === 0 &&
          $from.depth >= 2 &&
          ($from.node(-1).type.name === 'callout' || $from.node(-1).type.name === 'blockquote')
        ) {
          const containerNode = $from.node(-1);
          const idxInContainer = $from.index(-1);
          if (containerNode.childCount >= 2 && idxInContainer === containerNode.childCount - 1) {
            const emptyParaStart = $from.before();
            const emptyParaEnd = $from.after();
            const afterContainer = $from.after(-1);
            return this.editor
              .chain()
              .command(({ tr }) => {
                tr.delete(emptyParaStart, emptyParaEnd);
                const mappedAfter = tr.mapping.map(afterContainer);
                tr.insert(mappedAfter, state.schema.nodes.paragraph.create());
                tr.setSelection(TextSelection.create(tr.doc, mappedAfter + 1));
                return true;
              })
              .run();
          }
        }

        return false;
      },
    };
  },
});

// ---------------------------------------------------------------------------
// 9. Simple Notion Table Block (native inline grid without extra npm packages)
// ---------------------------------------------------------------------------
const SimpleTableNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const hasHeader = Boolean(node.attrs.hasHeader);
  const rawRows = Array.isArray(node.attrs.rows) ? (node.attrs.rows as string[][]) : [['Header 1', 'Header 2'], ['', '']];
  const rows: string[][] = rawRows.length > 0 ? rawRows : [['', '']];
  const colCount = Math.max(1, ...rows.map((r) => r.length));
  const normalizedRows = rows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''));
  const editable = editor.isEditable;
  const cellRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    Object.values(cellRefs.current).forEach((el) => {
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
  }, [normalizedRows]);

  const commitRows = (nextRows: string[][]) => {
    updateAttributes({ rows: nextRows });
  };

  const updateCell = (r: number, c: number, value: string) => {
    const next = normalizedRows.map((row, rIdx) =>
      rIdx === r ? row.map((cell, cIdx) => (cIdx === c ? value : cell)) : row
    );
    commitRows(next);
  };

  const addRow = () => {
    commitRows([...normalizedRows, Array.from({ length: colCount }, () => '')]);
  };

  const addColumn = () => {
    commitRows(normalizedRows.map((row, idx) => [...row, idx === 0 && hasHeader ? `Column ${colCount + 1}` : '']));
  };

  const deleteRow = (r: number) => {
    if (normalizedRows.length <= 1) return;
    commitRows(normalizedRows.filter((_, idx) => idx !== r));
  };

  const deleteCol = (c: number) => {
    if (colCount <= 1) return;
    commitRows(normalizedRows.map((row) => row.filter((_, idx) => idx !== c)));
  };

  const focusCell = (r: number, c: number) => {
    window.requestAnimationFrame(() => {
      cellRefs.current[`${r}:${c}`]?.focus();
    });
  };

  return (
    <NodeViewWrapper className="group/table relative my-3" contentEditable={false}>
      {editable && (
        <div className="notion-hover-reveal mb-1 flex items-center justify-between text-[11px] text-[var(--muted-foreground)] opacity-0 transition-opacity group-hover/table:opacity-100 focus-within:opacity-100">
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1 px-1 text-[var(--muted-foreground)]">
              <Table className="h-3 w-3" />
              Table
            </span>
            <button
              type="button"
              onClick={() => updateAttributes({ hasHeader: !hasHeader })}
              className={`rounded px-1.5 py-0.5 transition-colors ${
                hasHeader
                  ? 'bg-[var(--surface-hover)] font-medium text-[var(--foreground)]'
                  : 'hover:bg-[var(--surface-hover)]'
              }`}
            >
              Header row
            </button>
            <button
              type="button"
              onClick={addRow}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3 w-3" />
              Row
            </button>
            <button
              type="button"
              onClick={addColumn}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3 w-3" />
              Col
            </button>
          </div>
          <button
            type="button"
            onClick={deleteNode}
            aria-label="Delete table"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-[4px] border border-[var(--border)] bg-[var(--background)]">
        <table className="w-full border-collapse text-left text-[13.5px]">
          <tbody>
            {normalizedRows.map((row, rIdx) => {
              const isHeaderRow = hasHeader && rIdx === 0;
              return (
                <tr
                  key={rIdx}
                  className={`group/row border-b border-[var(--border)] last:border-b-0 ${
                    isHeaderRow ? 'bg-[var(--surface-hover)]/75 font-medium' : ''
                  }`}
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="group/cell relative min-w-[110px] border-r border-[var(--border)] p-0 align-top last:border-r-0"
                    >
                      <textarea
                        ref={(el) => {
                          cellRefs.current[`${rIdx}:${cIdx}`] = el;
                        }}
                        rows={1}
                        value={cell}
                        readOnly={!editable}
                        aria-label={`Row ${rIdx + 1} Column ${cIdx + 1}`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          updateCell(rIdx, cIdx, e.target.value.replace(/\r?\n/g, ' '));
                          e.currentTarget.style.height = 'auto';
                          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            e.preventDefault();
                            if (rIdx + 1 < normalizedRows.length) {
                              focusCell(rIdx + 1, cIdx);
                            } else if (editable) {
                              addRow();
                              focusCell(rIdx + 1, cIdx);
                            }
                          } else if (e.key === 'ArrowDown' && rIdx + 1 < normalizedRows.length) {
                            e.preventDefault();
                            focusCell(rIdx + 1, cIdx);
                          } else if (e.key === 'ArrowUp' && rIdx > 0) {
                            e.preventDefault();
                            focusCell(rIdx - 1, cIdx);
                          } else if (e.key === 'Tab' && !e.shiftKey && rIdx === normalizedRows.length - 1 && cIdx === colCount - 1 && editable) {
                            e.preventDefault();
                            addRow();
                            focusCell(rIdx + 1, 0);
                          }
                        }}
                        className="block w-full resize-none overflow-hidden bg-transparent px-2.5 py-1.5 text-[13.5px] leading-snug text-[var(--foreground)] focus:bg-[var(--accent)]/5 focus:outline-none"
                      />
                      {editable && rIdx === 0 && colCount > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteCol(cIdx)}
                          aria-label={`Remove column ${cIdx + 1}`}
                          className="notion-hover-reveal absolute right-1 top-1 rounded p-0.5 text-[10px] text-[var(--muted-foreground)] opacity-0 hover:bg-[var(--background)] hover:text-[#D44C47] group-hover/cell:opacity-100 focus-visible:opacity-100"
                        >
                          ×
                        </button>
                      )}
                      {editable && cIdx === colCount - 1 && normalizedRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteRow(rIdx)}
                          aria-label={`Remove row ${rIdx + 1}`}
                          className="notion-hover-reveal absolute right-1 bottom-0.5 rounded px-1 text-[11px] text-[var(--muted-foreground)] opacity-0 hover:bg-[var(--background)] hover:text-[#D44C47] group-hover/row:opacity-100 focus-visible:opacity-100"
                        >
                          ×
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </NodeViewWrapper>
  );
};

export const SimpleTableExtension = Node.create({
  name: 'simpleTable',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      hasHeader: { default: true },
      rows: {
        default: [
          ['Column 1', 'Column 2', 'Column 3'],
          ['', '', ''],
        ],
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="simpleTable"]',
        getAttrs: (el) => {
          const dom = el as HTMLElement;
          let rows: string[][] = [['Column 1', 'Column 2'], ['', '']];
          try {
            const parsed = JSON.parse(dom.getAttribute('data-rows') || '[]');
            if (Array.isArray(parsed) && parsed.length > 0) rows = parsed;
          } catch {
            // fallback
          }
          return {
            hasHeader: dom.getAttribute('data-has-header') !== 'false',
            rows,
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'simpleTable',
        'data-has-header': String(Boolean(HTMLAttributes.hasHeader)),
        'data-rows': JSON.stringify(HTMLAttributes.rows ?? []),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SimpleTableNodeView);
  },
});

// ---------------------------------------------------------------------------
// 10. Notion Web Bookmark Card
// ---------------------------------------------------------------------------
function normalizeSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

const BookmarkNodeView: React.FC<NodeViewProps> = ({ node, selected, updateAttributes, deleteNode, editor }) => {
  const url = (node.attrs.url as string) || '';
  const title = (node.attrs.title as string) || '';
  const description = (node.attrs.description as string) || '';
  const editable = editor.isEditable;
  const [editing, setEditing] = useState(!url);
  const [draftUrl, setDraftUrl] = useState(url);
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftDesc, setDraftDesc] = useState(description);

  const safeHref = normalizeSafeHttpUrl(url);
  let domainLabel = url;
  if (safeHref) {
    try {
      domainLabel = new URL(safeHref).hostname.replace(/^www\./, '');
    } catch {
      domainLabel = url;
    }
  }

  const saveBookmark = () => {
    const valid = normalizeSafeHttpUrl(draftUrl);
    if (!valid) return;
    let derivedTitle = draftTitle.trim();
    if (!derivedTitle) {
      try {
        derivedTitle = new URL(valid).hostname.replace(/^www\./, '');
      } catch {
        derivedTitle = valid;
      }
    }
    updateAttributes({
      url: valid,
      title: derivedTitle,
      description: draftDesc.trim(),
    });
    setEditing(false);
  };

  if (editing && editable) {
    return (
      <NodeViewWrapper className="my-2.5" contentEditable={false}>
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="rounded-md border border-[var(--border)] bg-[var(--surface-hover)]/50 p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5" />
              Embed web bookmark
            </span>
            {url && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-xs hover:text-[var(--foreground)]"
              >
                Cancel
              </button>
            )}
          </div>
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                saveBookmark();
              }
            }}
            placeholder="https://notion.so/..."
            autoFocus
            className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="Title (optional)"
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
            <input
              type="text"
              value={draftDesc}
              onChange={(e) => setDraftDesc(e.target.value)}
              placeholder="Description (optional)"
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={deleteNode}
              className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:text-[#D44C47]"
            >
              Remove
            </button>
            <button
              type="button"
              onClick={saveBookmark}
              disabled={!normalizeSafeHttpUrl(draftUrl)}
              className="rounded bg-[#2383E2] px-3 py-1 text-xs font-medium text-white hover:bg-[#1b6ec2] disabled:opacity-40"
            >
              Create bookmark
            </button>
          </div>
        </div>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper className="my-2.5" contentEditable={false}>
      <div
        className={`group/bm relative flex items-stretch justify-between gap-3 rounded-[4px] border bg-[var(--background)] px-3.5 py-2.5 transition-colors hover:bg-[var(--surface-hover)]/60 ${
          selected
            ? 'border-[#2383E2] ring-2 ring-[#2383E2]/40'
            : 'border-[var(--border)]'
        }`}
      >
        <a
          href={safeHref ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (!safeHref) e.preventDefault();
          }}
          className="min-w-0 flex-1 space-y-1 text-left focus:outline-none"
        >
          <div className="truncate text-[14px] font-medium text-[var(--foreground)]">
            {title || domainLabel || 'Web bookmark'}
          </div>
          {description && (
            <div className="line-clamp-2 text-[12px] leading-snug text-[var(--muted-foreground)]">
              {description}
            </div>
          )}
          <div className="flex items-center gap-1.5 pt-0.5 text-[11.5px] text-[var(--muted-foreground)]">
            <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
            <span className="truncate">{safeHref || url}</span>
          </div>
        </a>

        {editable && (
          <div className="notion-hover-reveal flex shrink-0 items-start gap-1 opacity-0 transition-opacity group-hover/bm:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              aria-label="Edit bookmark"
              onClick={() => {
                setDraftUrl(url);
                setDraftTitle(title);
                setDraftDesc(description);
                setEditing(true);
              }}
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Remove bookmark"
              onClick={deleteNode}
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const BookmarkExtension = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      url: { default: '' },
      title: { default: '' },
      description: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="bookmark"]',
        getAttrs: (el) => {
          const dom = el as HTMLElement;
          return {
            url: dom.getAttribute('data-url') || '',
            title: dom.getAttribute('data-title') || '',
            description: dom.getAttribute('data-description') || '',
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'bookmark',
        'data-url': HTMLAttributes.url || '',
        'data-title': HTMLAttributes.title || '',
        'data-description': HTMLAttributes.description || '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BookmarkNodeView);
  },
});

// ---------------------------------------------------------------------------
// 11. Live Table of Contents Block
// ---------------------------------------------------------------------------
interface TocHeading {
  id: string;
  level: number;
  text: string;
  pos: number;
}

const TableOfContentsNodeView: React.FC<NodeViewProps> = ({ editor, deleteNode }) => {
  const [headings, setHeadings] = useState<TocHeading[]>([]);
  const signatureRef = useRef('');

  useEffect(() => {
    const collect = () => {
      const next: TocHeading[] = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const text = node.textContent.trim();
          if (text) {
            next.push({
              id: `${pos}-${text}`,
              level: Number(node.attrs.level) || 1,
              text,
              pos,
            });
          }
        }
        return true;
      });
      const sig = next.map((h) => `${h.level}:${h.pos}:${h.text}`).join('|');
      if (sig !== signatureRef.current) {
        signatureRef.current = sig;
        setHeadings(next);
      }
    };

    collect();
    const onTx = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) collect();
    };
    editor.on('transaction', onTx);
    return () => {
      editor.off('transaction', onTx);
    };
  }, [editor]);

  const jumpToHeading = (pos: number) => {
    // Expand any collapsed ancestor toggle blocks before scrolling
    const resolved = editor.state.doc.resolve(Math.min(pos + 1, editor.state.doc.content.size));
    for (let d = resolved.depth; d >= 1; d -= 1) {
      const ancestor = resolved.node(d);
      if (ancestor.type.name === 'toggle' && !ancestor.attrs.open) {
        const ancestorPos = resolved.before(d);
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(ancestorPos, undefined, { ...ancestor.attrs, open: true })
        );
      }
    }
    window.requestAnimationFrame(() => {
      const dom = editor.view.nodeDOM(pos);
      if (dom instanceof HTMLElement) {
        dom.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (editor.isEditable) {
        editor.chain().focus().setTextSelection(Math.min(pos + 1, editor.state.doc.content.size)).run();
      }
    });
  };

  return (
    <NodeViewWrapper className="group/toc relative my-2.5" contentEditable={false}>
      <div className="rounded-md px-2 py-1.5 text-[13.5px] transition-colors hover:bg-[var(--surface-hover)]/40">
        {editor.isEditable && (
          <button
            type="button"
            onClick={deleteNode}
            aria-label="Remove table of contents"
            className="notion-hover-reveal float-right rounded p-1 text-[var(--muted-foreground)] opacity-0 transition-opacity hover:bg-[var(--surface-hover)] hover:text-[#D44C47] group-hover/toc:opacity-100 focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        {headings.length === 0 ? (
          <div className="flex items-center gap-2 py-1 text-xs text-[var(--muted-foreground)]">
            <ListTree className="h-3.5 w-3.5 opacity-70" />
            <span>Add headings (H1–H3) to build a Table of Contents.</span>
          </div>
        ) : (
          <nav aria-label="Document table of contents" className="space-y-0.5">
            {headings.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => jumpToHeading(h.pos)}
                style={{ paddingLeft: `${Math.max(0, h.level - 1) * 16}px` }}
                className="block w-full text-left py-0.5 text-[var(--muted-foreground)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--foreground)] transition-colors truncate"
              >
                {h.text}
              </button>
            ))}
          </nav>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const TableOfContentsExtension = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,

  parseHTML() {
    return [{ tag: 'div[data-type="tableOfContents"]' }];
  },

  renderHTML() {
    return ['div', { 'data-type': 'tableOfContents' }];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TableOfContentsNodeView);
  },
});

// ---------------------------------------------------------------------------
// 12. In-Page Find & Replace Match Highlighter
// ---------------------------------------------------------------------------
export interface FindMatchRange {
  from: number;
  to: number;
}

export interface FindHighlightState {
  query: string;
  activeIndex: number;
  matches: FindMatchRange[];
}

export const findHighlightPluginKey = new PluginKey<FindHighlightState>('folioFindHighlight');

export function collectFindMatches(doc: ProseMirrorNode, rawQuery: string): FindMatchRange[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const matches: FindMatchRange[] = [];

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let blockText = '';
    const charPositions: number[] = [];
    let cursor = pos + 1;
    node.forEach((child) => {
      if (child.isText && child.text) {
        for (let i = 0; i < child.text.length; i += 1) {
          blockText += child.text[i];
          charPositions.push(cursor + i);
        }
      } else if (child.isInline) {
        const fallback = ' ';
        blockText += fallback;
        charPositions.push(cursor);
      }
      cursor += child.nodeSize;
    });

    const lower = blockText.toLowerCase();
    let idx = lower.indexOf(query);
    while (idx !== -1) {
      const from = charPositions[idx];
      const lastCharIdx = idx + query.length - 1;
      const to = (charPositions[lastCharIdx] ?? from) + 1;
      if (typeof from === 'number' && to > from) {
        matches.push({ from, to });
      }
      idx = lower.indexOf(query, idx + query.length);
    }
    return false;
  });

  return matches;
}

export const FindHighlightExtension = Extension.create({
  name: 'findHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<FindHighlightState>({
        key: findHighlightPluginKey,
        state: {
          init: () => ({ query: '', activeIndex: 0, matches: [] }),
          apply: (tr, prev, _oldState, newState) => {
            const meta = tr.getMeta(findHighlightPluginKey) as
              | { query?: string; activeIndex?: number }
              | undefined;
            if (!meta && !tr.docChanged) return prev;
            const query = meta?.query !== undefined ? meta.query : prev.query;
            const matches =
              meta?.query !== undefined || tr.docChanged
                ? collectFindMatches(newState.doc, query)
                : prev.matches;
            const rawIdx = meta?.activeIndex !== undefined ? meta.activeIndex : prev.activeIndex;
            const activeIndex = matches.length > 0 ? ((rawIdx % matches.length) + matches.length) % matches.length : 0;
            return { query, activeIndex, matches };
          },
        },
        props: {
          decorations: (state) => {
            const pluginState = findHighlightPluginKey.getState(state);
            if (!pluginState || pluginState.matches.length === 0) return DecorationSet.empty;
            const decos = pluginState.matches.map((m, idx) =>
              Decoration.inline(m.from, m.to, {
                class: idx === pluginState.activeIndex ? 'notion-find-match-active' : 'notion-find-match',
              })
            );
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

// ---------------------------------------------------------------------------
// 13. Offline LaTeX / KaTeX Math Equation Block (trust: false, DOM render)
// ---------------------------------------------------------------------------
const MATH_SNIPPETS = [
  { label: 'a/b', latex: '\\frac{a}{b}' },
  { label: '∑', latex: '\\sum_{i=1}^{n} x_i' },
  { label: '∫', latex: '\\int_{a}^{b} f(x)\\,dx' },
  { label: '√x', latex: '\\sqrt{x}' },
  { label: 'α', latex: '\\alpha' },
  { label: '⇒', latex: '\\implies' },
];

const MathBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const latex = (node.attrs.latex as string) ?? '';
  const [editing, setEditing] = useState(!latex.trim());
  const [draft, setDraft] = useState(latex);
  const renderHostRef = useRef<HTMLDivElement | null>(null);
  const editable = editor.isEditable;

  useEffect(() => {
    setDraft(latex);
  }, [latex]);

  useEffect(() => {
    const host = renderHostRef.current;
    if (!host) return;
    const expr = (editing ? draft : latex).trim();
    if (!expr) {
      host.textContent = '';
      return;
    }
    try {
      katex.render(expr, host, {
        displayMode: true,
        throwOnError: false,
        strict: false,
        trust: false,
        maxSize: 500,
        maxExpand: 100,
      });
    } catch {
      host.textContent = expr;
    }
  }, [draft, latex, editing]);

  const commit = () => {
    updateAttributes({ latex: draft });
    if (draft.trim()) setEditing(false);
  };

  return (
    <NodeViewWrapper className="group/math relative my-2.5" contentEditable={false}>
      <div className="rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)]/55 px-4 py-3 transition-colors hover:border-[var(--border-strong)]">
        {editable && (
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1 font-medium">
              <Sigma className="h-3 w-3" />
              <span>KaTeX Equation</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (editing) commit();
                  else setEditing(true);
                }}
                className="rounded px-1.5 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                {editing ? 'Done' : 'Edit'}
              </button>
              <button
                type="button"
                aria-label="Delete equation"
                onClick={deleteNode}
                className="rounded p-0.5 hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <div
          role={editable ? 'button' : undefined}
          tabIndex={editable ? 0 : undefined}
          onClick={() => {
            if (editable && !editing) setEditing(true);
          }}
          onKeyDown={(e) => {
            if (editable && !editing && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setEditing(true);
            }
          }}
          className={`min-h-[38px] overflow-x-auto py-1 text-center text-[var(--foreground)] ${
            editable && !editing ? 'cursor-pointer' : ''
          }`}
        >
          <div ref={renderHostRef} />
          {!(editing ? draft : latex).trim() && (
            <span className="text-xs italic text-[var(--muted-foreground)]">
              Add a LaTeX equation...
            </span>
          )}
        </div>

        {editing && editable && (
          <div className="mt-2.5 space-y-2 border-t border-[var(--border)] pt-2.5">
            <div className="flex flex-wrap gap-1">
              {MATH_SNIPPETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setDraft((prev) => `${prev}${prev ? ' ' : ''}${s.latex}`)}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  {s.label}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              autoFocus
              aria-label="LaTeX expression"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                updateAttributes({ latex: e.target.value });
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  commit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  commit();
                }
              }}
              placeholder="E = mc^2"
              className="w-full resize-y rounded border border-[var(--border-strong)] bg-[var(--background)] px-2.5 py-1.5 font-mono text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const MathBlockExtension = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      latex: { default: 'E = mc^2' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="math-block"]',
        getAttrs: (el) => ({ latex: (el as HTMLElement).getAttribute('data-latex') || '' }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'math-block', 'data-latex': HTMLAttributes.latex || '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
});

// ---------------------------------------------------------------------------
// 14. Offline Zero-XSS Mermaid Diagram Block (Pure React SVG)
// ---------------------------------------------------------------------------
const MERMAID_STARTERS: Record<'flowchart' | 'sequence' | 'mindmap', string> = {
  flowchart: `flowchart LR
  A[Local Edit] --> B{IndexedDB}
  B --> C[Instant Sync]
  B --> D[Markdown Export]`,
  sequence: `sequenceDiagram
  User->>Folio: Press Ctrl+K
  Folio->>Index: Fuzzy Search
  Index-->>User: Ranked Hits`,
  mindmap: `mindmap
  Folio Workspace
    Editor
      KaTeX Math
      Mermaid SVG
    Databases
      Timeline
      Charts`,
};

const MermaidBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const code = (node.attrs.code as string) || MERMAID_STARTERS.flowchart;
  const [editing, setEditing] = useState(false);
  const editable = editor.isEditable;
  const parsed = useMemo(() => parseMermaidDiagram(code), [code]);

  return (
    <NodeViewWrapper className="group/mermaid relative my-3" contentEditable={false}>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/70 px-3 py-1.5 text-[11px] text-[var(--muted-foreground)]">
          <div className="flex items-center gap-1.5 font-medium text-[var(--foreground)]">
            <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Mermaid Diagram</span>
            <span className="rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] capitalize text-[var(--muted-foreground)] border border-[var(--border)]">
              {parsed.kind}
            </span>
          </div>
          {editable && (
            <div className="flex items-center gap-1">
              {editing && (
                <>
                  {(['flowchart', 'sequence', 'mindmap'] as const).map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => updateAttributes({ code: MERMAID_STARTERS[tpl] })}
                      className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[10.5px] capitalize text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    >
                      {tpl}
                    </button>
                  ))}
                </>
              )}
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="rounded px-2 py-0.5 font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                {editing ? 'Preview' : 'Edit code'}
              </button>
              <button
                type="button"
                aria-label="Delete diagram"
                onClick={deleteNode}
                className="rounded p-0.5 hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* Pure React SVG Diagram Renderer */}
        <div className="overflow-x-auto p-4">
          {parsed.kind === 'error' ? (
            <div className="rounded bg-[#FDEBEC] px-3 py-2 text-xs text-[#D44C47] dark:bg-[#3A2222] dark:text-[#FF7369]">
              {parsed.message}
            </div>
          ) : parsed.kind === 'flowchart' ? (
            <svg
              viewBox={`0 0 ${parsed.width} ${parsed.height}`}
              style={{ width: Math.min(parsed.width, 740), height: 'auto' }}
              className="mx-auto block max-w-full"
              role="img"
              aria-label="Flowchart diagram"
            >
              <defs>
                <marker
                  id="folio-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--muted-foreground)" />
                </marker>
              </defs>
              {parsed.edges.map((edge, idx) => {
                const fromNode = parsed.nodes.find((n) => n.id === edge.from);
                const toNode = parsed.nodes.find((n) => n.id === edge.to);
                if (!fromNode || !toNode) return null;
                const x1 =
                  parsed.direction === 'LR'
                    ? fromNode.x + fromNode.w
                    : fromNode.x + fromNode.w / 2;
                const y1 =
                  parsed.direction === 'LR'
                    ? fromNode.y + fromNode.h / 2
                    : fromNode.y + fromNode.h;
                const x2 = parsed.direction === 'LR' ? toNode.x : toNode.x + toNode.w / 2;
                const y2 = parsed.direction === 'LR' ? toNode.y + toNode.h / 2 : toNode.y;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2;
                return (
                  <g key={`${edge.from}-${edge.to}-${idx}`}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="var(--muted-foreground)"
                      strokeWidth={1.5}
                      strokeDasharray={edge.dashed ? '4 3' : undefined}
                      markerEnd="url(#folio-arrow)"
                    />
                    {edge.label && (
                      <text
                        x={mx}
                        y={my - 5}
                        textAnchor="middle"
                        className="fill-[var(--muted-foreground)] text-[10.5px]"
                      >
                        {edge.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {parsed.nodes.map((n) => {
                const cx = n.x + n.w / 2;
                const cy = n.y + n.h / 2;
                return (
                  <g key={n.id}>
                    {n.shape === 'diamond' ? (
                      <polygon
                        points={`${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}`}
                        fill="var(--sidebar-bg)"
                        stroke="#2383E2"
                        strokeWidth={1.5}
                      />
                    ) : (
                      <rect
                        x={n.x}
                        y={n.y}
                        width={n.w}
                        height={n.h}
                        rx={n.shape === 'stadium' ? n.h / 2 : n.shape === 'round' ? 10 : 5}
                        fill="var(--sidebar-bg)"
                        stroke="var(--border-strong)"
                        strokeWidth={1.5}
                      />
                    )}
                    <text
                      x={cx}
                      y={cy + 4}
                      textAnchor="middle"
                      className="fill-[var(--foreground)] text-[12px] font-medium"
                    >
                      {n.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : parsed.kind === 'sequence' ? (
            <svg
              viewBox={`0 0 ${parsed.width} ${parsed.height}`}
              style={{ width: Math.min(parsed.width, 740), height: 'auto' }}
              className="mx-auto block max-w-full"
              role="img"
              aria-label="Sequence diagram"
            >
              <defs>
                <marker
                  id="folio-seq-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#2383E2" />
                </marker>
              </defs>
              {parsed.participants.map((p) => (
                <g key={p.id}>
                  <line
                    x1={p.x}
                    y1={48}
                    x2={p.x}
                    y2={parsed.height - 20}
                    stroke="var(--border-strong)"
                    strokeDasharray="4 4"
                    strokeWidth={1.2}
                  />
                  <rect
                    x={p.x - 54}
                    y={14}
                    width={108}
                    height={32}
                    rx={6}
                    fill="var(--sidebar-bg)"
                    stroke="var(--border-strong)"
                    strokeWidth={1.3}
                  />
                  <text
                    x={p.x}
                    y={34}
                    textAnchor="middle"
                    className="fill-[var(--foreground)] text-[12px] font-medium"
                  >
                    {p.label}
                  </text>
                </g>
              ))}
              {parsed.messages.map((m, idx) => {
                const fromP = parsed.participants.find((p) => p.id === m.from);
                const toP = parsed.participants.find((p) => p.id === m.to);
                if (!fromP || !toP) return null;
                return (
                  <g key={idx}>
                    <line
                      x1={fromP.x}
                      y1={m.y}
                      x2={toP.x}
                      y2={m.y}
                      stroke="#2383E2"
                      strokeWidth={1.5}
                      strokeDasharray={m.dashed ? '5 3' : undefined}
                      markerEnd="url(#folio-seq-arrow)"
                    />
                    <text
                      x={(fromP.x + toP.x) / 2}
                      y={m.y - 6}
                      textAnchor="middle"
                      className="fill-[var(--foreground)] text-[11px]"
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <svg
              viewBox={`0 0 ${parsed.width} ${parsed.height}`}
              style={{ width: Math.min(parsed.width, 740), height: 'auto' }}
              className="mx-auto block max-w-full"
              role="img"
              aria-label="Mindmap diagram"
            >
              {parsed.nodes.map((n) => {
                if (!n.parentId) return null;
                const parent = parsed.nodes.find((p) => p.id === n.parentId);
                if (!parent) return null;
                return (
                  <line
                    key={`e-${n.id}`}
                    x1={parent.x + parent.w}
                    y1={parent.y + parent.h / 2}
                    x2={n.x}
                    y2={n.y + n.h / 2}
                    stroke="var(--border-strong)"
                    strokeWidth={1.4}
                  />
                );
              })}
              {parsed.nodes.map((n) => (
                <g key={n.id}>
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx={n.depth === 0 ? 16 : 6}
                    fill={n.depth === 0 ? '#2383E2' : 'var(--sidebar-bg)'}
                    stroke={n.depth === 0 ? '#2383E2' : 'var(--border-strong)'}
                    strokeWidth={1.3}
                  />
                  <text
                    x={n.x + n.w / 2}
                    y={n.y + n.h / 2 + 4}
                    textAnchor="middle"
                    className={`text-[11.5px] font-medium ${
                      n.depth === 0 ? 'fill-white' : 'fill-[var(--foreground)]'
                    }`}
                  >
                    {n.label}
                  </text>
                </g>
              ))}
            </svg>
          )}
        </div>

        {editing && editable && (
          <div className="border-t border-[var(--border)] bg-[var(--sidebar-bg)]/40 p-3">
            <textarea
              rows={5}
              aria-label="Mermaid diagram code"
              value={code}
              onChange={(e) => updateAttributes({ code: e.target.value })}
              className="w-full resize-y rounded border border-[var(--border-strong)] bg-[var(--background)] px-2.5 py-2 font-mono text-xs leading-relaxed text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const MermaidBlockExtension = Node.create({
  name: 'mermaidBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      code: { default: MERMAID_STARTERS.flowchart },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="mermaid-block"]',
        getAttrs: (el) => ({ code: (el as HTMLElement).getAttribute('data-code') || '' }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-type': 'mermaid-block', 'data-code': HTMLAttributes.code || '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidBlockNodeView);
  },
});

// ---------------------------------------------------------------------------
// 15. Synced Block (Live Multi-Page Reusable Red-Bordered Block)
// ---------------------------------------------------------------------------
function docContainsSyncId(doc: RichDocNode | undefined, syncId: string): boolean {
  if (!doc) return false;
  if (doc.type === 'syncedBlock' && doc.attrs?.syncId === syncId) return true;
  if (doc.content) {
    for (const child of doc.content) {
      if (docContainsSyncId(child, syncId)) return true;
    }
  }
  return false;
}

const SyncedBlockNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const { workspace, updateSyncedBlock } = useWorkspace();
  const syncId = (node.attrs.syncId as string) || '';
  const record = syncId ? workspace.syncedBlocks?.[syncId] : undefined;
  const allSynced = useMemo(
    () => Object.values(workspace.syncedBlocks ?? {}),
    [workspace.syncedBlocks]
  );
  const editable = editor.isEditable;

  const syncedPageCount = useMemo(() => {
    if (!syncId) return 0;
    let count = 0;
    for (const p of Object.values(workspace.pages)) {
      if (p.trashedAt !== null) continue;
      if (docContainsSyncId(p.content, syncId)) count += 1;
    }
    return count;
  }, [workspace.pages, syncId]);

  const title = record?.title || (node.attrs.title as string) || 'Synced Block';
  const markdown = record?.markdown ?? '';

  return (
    <NodeViewWrapper className="my-2.5" contentEditable={false}>
      <div className="rounded-lg border border-[#E03E3E]/45 bg-[#FDEBEC]/20 p-3 dark:bg-[#482828]/20">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 font-medium text-[#D44C47] dark:text-[#FF7369]">
            <RefreshCw className="h-3 w-3" />
            <input
              type="text"
              aria-label="Synced block title"
              disabled={!editable || !record}
              value={title}
              onChange={(e) => {
                if (syncId) updateSyncedBlock(syncId, { title: e.target.value });
                updateAttributes({ title: e.target.value });
              }}
              className="w-40 bg-transparent font-semibold text-[#D44C47] focus:outline-none dark:text-[#FF7369]"
            />
            <span className="rounded bg-[#E03E3E]/12 px-1.5 py-0.5 text-[10px] tabular-nums">
              Synced across {Math.max(1, syncedPageCount)} {syncedPageCount === 1 ? 'page' : 'pages'}
            </span>
          </div>

          {editable && (
            <div className="flex items-center gap-1.5">
              {allSynced.length > 1 && (
                <select
                  aria-label="Link another synced block"
                  value={syncId}
                  onChange={(e) => {
                    const next = workspace.syncedBlocks?.[e.target.value];
                    if (next) {
                      updateAttributes({ syncId: next.id, title: next.title });
                    }
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)] focus:outline-none"
                >
                  {allSynced.map((sb) => (
                    <option key={sb.id} value={sb.id}>
                      {sb.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                aria-label="Remove synced block reference"
                onClick={deleteNode}
                className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        <textarea
          rows={Math.max(2, markdown.split('\n').length)}
          disabled={!editable || !syncId}
          aria-label="Synced block content"
          value={markdown}
          onChange={(e) => {
            if (syncId) updateSyncedBlock(syncId, { markdown: e.target.value });
          }}
          placeholder="Edits here update instantaneously across every page linking this synced block..."
          className="w-full resize-y rounded border border-transparent bg-transparent text-[13.5px] leading-relaxed text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:border-[#E03E3E]/40 focus:bg-[var(--background)]/70 focus:px-2 focus:py-1 focus:outline-none"
        />
      </div>
    </NodeViewWrapper>
  );
};

export const SyncedBlockExtension = Node.create({
  name: 'syncedBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      syncId: { default: '' },
      title: { default: 'Synced Block' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="synced-block"]',
        getAttrs: (el) => ({
          syncId: (el as HTMLElement).getAttribute('data-sync-id') || '',
          title: (el as HTMLElement).getAttribute('data-title') || 'Synced Block',
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'synced-block',
        'data-sync-id': HTMLAttributes.syncId || '',
        'data-title': HTMLAttributes.title || 'Synced Block',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SyncedBlockNodeView);
  },
});

// ---------------------------------------------------------------------------
// 16. Live Section Transclusion ([[Page#Heading]] Live Embedded Section)
// ---------------------------------------------------------------------------
const SectionEmbedNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const { workspace, selectPage } = useWorkspace();
  const pageId = (node.attrs.pageId as string) || '';
  const heading = (node.attrs.heading as string) || '';
  const editable = editor.isEditable;

  const activePages = useMemo(
    () =>
      Object.values(workspace.pages)
        .filter((p) => p.trashedAt === null && p.kind === 'page')
        .sort((a, b) => a.title.localeCompare(b.title)),
    [workspace.pages]
  );

  const selectedPage = pageId ? workspace.pages[pageId] : undefined;
  const availableSections = useMemo(
    () => (selectedPage ? extractPageSections(selectedPage) : []),
    [selectedPage]
  );

  const resolved = useMemo(
    () => (pageId ? resolveSectionEmbed(workspace.pages, pageId, heading) : null),
    [workspace.pages, pageId, heading]
  );
  const isResolvedValid = Boolean(resolved && !resolved.missingHeading);

  return (
    <NodeViewWrapper className="my-2.5" contentEditable={false}>
      <div className="rounded-lg border border-[var(--accent)]/35 bg-[var(--accent)]/[0.04] p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--accent)]">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span>Live Section Transclusion</span>
            {editable && (
              <>
                <select
                  aria-label="Source page for section embed"
                  value={pageId}
                  onChange={(e) => {
                    const nextPageId = e.target.value;
                    const nextPage = workspace.pages[nextPageId];
                    const secs = nextPage ? extractPageSections(nextPage) : [];
                    updateAttributes({
                      pageId: nextPageId,
                      heading: secs[0]?.headingText ?? '',
                    });
                  }}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)] focus:outline-none"
                >
                  <option value="">Choose page...</option>
                  {activePages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.icon ? `${p.icon} ` : ''}
                      {p.title || 'Untitled'}
                    </option>
                  ))}
                </select>
                {selectedPage && availableSections.length > 0 && (
                  <select
                    aria-label="Heading section to embed"
                    value={heading}
                    onChange={(e) => updateAttributes({ heading: e.target.value })}
                    className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)] focus:outline-none"
                  >
                    {availableSections.map((sec) => (
                      <option key={sec.headingText} value={sec.headingText}>
                        # {sec.headingText}
                      </option>
                    ))}
                  </select>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-1">
            {isResolvedValid && resolved && (
              <button
                type="button"
                onClick={() => selectPage(resolved.page.id)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--accent)] hover:bg-[var(--accent)]/12"
              >
                <ExternalLink className="h-3 w-3" />
                Open source
              </button>
            )}
            {editable && (
              <button
                type="button"
                aria-label="Delete section embed"
                onClick={deleteNode}
                className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {isResolvedValid && resolved ? (
          <div className="rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
              <span>{resolved.page.icon || '📄'}</span>
              <span>{resolved.page.title || 'Untitled'}</span>
              {resolved.headingText && (
                <>
                  <span className="text-[var(--muted-foreground)]">#</span>
                  <span>{resolved.headingText}</span>
                </>
              )}
            </div>
            <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--foreground)]/90">
              {resolved.plainText || 'Section currently has no body text.'}
            </p>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
            {pageId
              ? 'Selected section could not be found — choose another page or heading above.'
              : 'Pick any Folio page and heading above to transclude its live content here.'}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const SectionEmbedExtension = Node.create({
  name: 'sectionEmbed',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      pageId: { default: '' },
      heading: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="section-embed"]',
        getAttrs: (el) => ({
          pageId: (el as HTMLElement).getAttribute('data-page-id') || '',
          heading: (el as HTMLElement).getAttribute('data-heading') || '',
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'section-embed',
        'data-page-id': HTMLAttributes.pageId || '',
        'data-heading': HTMLAttributes.heading || '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SectionEmbedNodeView);
  },
});

// ---------------------------------------------------------------------------
// 17. Local Offline Audio Voice Note Block (MediaRecorder + File Upload)
// ---------------------------------------------------------------------------
const AudioNoteNodeView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor }) => {
  const { showToast } = useWorkspace();
  const src = (node.attrs.src as string) || '';
  const title = (node.attrs.title as string) || 'Voice Note';
  const durationSec = typeof node.attrs.durationSec === 'number' ? node.attrs.durationSec : 0;
  const editable = editor.isEditable;

  const [audioUrl, setAudioUrl] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (!src) {
      setAudioUrl('');
      return;
    }
    void resolveAssetUrl(src).then((resolvedUrl) => {
      if (active) setAudioUrl(resolvedUrl);
    });
    return () => {
      active = false;
    };
  }, [src]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const startRecording = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Microphone recording unavailable here — upload a local audio file instead');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      recorderRef.current = mr;
      const startedAt = Date.now();
      setElapsedSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.round((Date.now() - startedAt) / 1000));
      }, 500);

      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 0) {
          const uri = await saveAssetBlob(blob);
          const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          updateAttributes({ src: uri, durationSec: secs });
          showToast('Voice note saved offline');
        }
      };
      mr.start();
    } catch {
      showToast('Microphone permission denied — you can upload an audio file instead');
      setRecording(false);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|webm|m4a)$/i.test(file.name)) {
      showToast('Please select a valid audio file');
      return;
    }
    const uri = await saveAssetBlob(file);
    updateAttributes({ src: uri, title: file.name.replace(/\.[^.]+$/, '') || 'Voice Note' });
    showToast('Audio saved offline');
  };

  const fmtTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <NodeViewWrapper className="my-2.5" contentEditable={false}>
      <div className="rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)]/60 p-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          onChange={handleAudioUpload}
          className="hidden"
        />
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <Mic className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              disabled={!editable}
              aria-label="Voice note title"
              value={title}
              onChange={(e) => updateAttributes({ title: e.target.value })}
              className="min-w-[120px] bg-transparent text-xs font-semibold text-[var(--foreground)] focus:outline-none"
            />
            {durationSec > 0 && !recording && (
              <span className="font-mono text-[10.5px] text-[var(--muted-foreground)]">
                {fmtTime(durationSec)}
              </span>
            )}
          </div>
          {editable && (
            <div className="flex items-center gap-1.5">
              {recording ? (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop ({fmtTime(elapsedSec)})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  <Mic className="h-3 w-3 text-rose-500" />
                  {src ? 'Re-record' : 'Record'}
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <Upload className="h-3 w-3" />
                Upload
              </button>
              <button
                type="button"
                aria-label="Delete voice note"
                onClick={deleteNode}
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {audioUrl ? (
          <audio controls src={audioUrl} className="h-9 w-full" />
        ) : (
          <div className="rounded border border-dashed border-[var(--border)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
            {recording
              ? 'Recording local voice note into IndexedDB...'
              : 'Click Record to capture a microphone memo offline, or Upload a local audio file.'}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const AudioNoteExtension = Node.create({
  name: 'audioNote',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: { default: '' },
      title: { default: 'Voice Note' },
      durationSec: { default: 0 },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="audio-note"]',
        getAttrs: (el) => ({
          src: (el as HTMLElement).getAttribute('data-src') || '',
          title: (el as HTMLElement).getAttribute('data-title') || 'Voice Note',
          durationSec: Number((el as HTMLElement).getAttribute('data-duration') || '0') || 0,
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'audio-note',
        'data-src': HTMLAttributes.src || '',
        'data-title': HTMLAttributes.title || 'Voice Note',
        'data-duration': String(HTMLAttributes.durationSec || 0),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(AudioNoteNodeView);
  },
});

// ---------------------------------------------------------------------------
// 18. Local PDF Viewer & Highlight Quote Capture Block
// ---------------------------------------------------------------------------
const PdfEmbedNodeView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const { showToast } = useWorkspace();
  const src = (node.attrs.src as string) || '';
  const title = (node.attrs.title as string) || 'Local PDF Document';
  const editable = editor.isEditable;

  const [pdfUrl, setPdfUrl] = useState<string>('');
  const [expanded, setExpanded] = useState(true);
  const [quoteText, setQuoteText] = useState('');
  const [pageNum, setPageNum] = useState('1');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    if (!src) {
      setPdfUrl('');
      return;
    }
    void resolveAssetUrl(src).then((resolved) => {
      if (active) setPdfUrl(resolved);
    });
    return () => {
      active = false;
    };
  }, [src]);

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      showToast('Please select a PDF file');
      return;
    }
    const uri = await saveAssetBlob(file);
    updateAttributes({ src: uri, title: file.name });
    showToast(`PDF "${file.name}" saved offline`);
  };

  const handleInsertHighlightQuote = () => {
    const cleaned = quoteText.trim();
    if (!cleaned) return;
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    const insertAt = pos + node.nodeSize;
    const citation = `— ${title}${pageNum.trim() ? `, p. ${pageNum.trim()}` : ''}`;
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, {
        type: 'blockquote',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: `"${cleaned}" ` },
              { type: 'text', text: citation, marks: [{ type: 'italic' }] },
            ],
          },
        ],
      })
      .run();
    setQuoteText('');
    showToast('Highlight quote inserted below PDF');
  };

  const safePdfBlobUrl = pdfUrl.startsWith('blob:') ? pdfUrl : '';

  return (
    <NodeViewWrapper className="my-3" contentEditable={false}>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)]">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          onChange={handlePdfUpload}
          className="hidden"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/60 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 shrink-0 text-red-500" />
            <span className="truncate font-semibold text-[var(--foreground)]">{title}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {safePdfBlobUrl && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="rounded px-2 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                {expanded ? 'Collapse' : 'Expand'}
              </button>
            )}
            {editable && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  <Upload className="h-3 w-3" />
                  {src ? 'Replace PDF' : 'Upload PDF'}
                </button>
                <button
                  type="button"
                  aria-label="Delete PDF block"
                  onClick={deleteNode}
                  className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {safePdfBlobUrl && expanded ? (
          <iframe
            src={safePdfBlobUrl}
            title={title}
            className="h-[380px] w-full border-0 bg-[var(--sidebar-bg)]"
          />
        ) : !safePdfBlobUrl ? (
          <div className="px-4 py-6 text-center text-xs text-[var(--muted-foreground)]">
            <p>Upload any local PDF to read it offline and capture cited highlight quotes into your notes.</p>
            {editable && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Upload className="h-3.5 w-3.5" />
                Choose Local PDF
              </button>
            )}
          </div>
        ) : null}

        {editable && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-3 py-2">
            <Quote className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
            <input
              type="text"
              value={quoteText}
              onChange={(e) => setQuoteText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleInsertHighlightQuote();
                }
              }}
              placeholder="Paste or type a PDF highlight quote to save as cited block..."
              className="min-w-[180px] flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
            <input
              type="text"
              value={pageNum}
              onChange={(e) => setPageNum(e.target.value)}
              aria-label="PDF page number"
              placeholder="p."
              className="w-12 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-center text-xs text-[var(--foreground)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleInsertHighlightQuote}
              disabled={!quoteText.trim()}
              className="rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              Cite Quote
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const PdfEmbedExtension = Node.create({
  name: 'pdfEmbed',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      src: { default: '' },
      title: { default: 'Local PDF Document' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="pdf-embed"]',
        getAttrs: (el) => ({
          src: (el as HTMLElement).getAttribute('data-src') || '',
          title: (el as HTMLElement).getAttribute('data-title') || 'Local PDF Document',
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'pdf-embed',
        'data-src': HTMLAttributes.src || '',
        'data-title': HTMLAttributes.title || 'Local PDF Document',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(PdfEmbedNodeView);
  },
});

// ---------------------------------------------------------------------------
// 19. Live Cross-Database Rollup Dashboard Block (/dashboard)
// ---------------------------------------------------------------------------
const DashboardBlockNodeView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
}) => {
  const { workspace, selectPage } = useWorkspace();
  const editable = editor.isEditable;
  const title = (node.attrs.title as string) || 'Live Database Dashboard';
  const databaseId = (node.attrs.databaseId as string) || '';
  const metricColumnId = (node.attrs.metricColumnId as string) || '';
  const groupByColumnId = (node.attrs.groupByColumnId as string) || '';
  const [configuring, setConfiguring] = useState(false);

  const databases = useMemo(() => Object.values(workspace.databases), [workspace.databases]);
  const targetDb = useMemo(
    () => (databaseId ? workspace.databases[databaseId] : undefined) ?? databases[0] ?? null,
    [databaseId, workspace.databases, databases]
  );

  const numericCols = useMemo(
    () =>
      targetDb
        ? targetDb.columns.filter(
            (c) => c.type === 'number' || c.type === 'formula' || c.type === 'rollup'
          )
        : [],
    [targetDb]
  );
  const groupCols = useMemo(
    () =>
      targetDb
        ? targetDb.columns.filter(
            (c) => c.type === 'status' || c.type === 'select' || c.type === 'checkbox'
          )
        : [],
    [targetDb]
  );

  const effectiveMetricCol =
    numericCols.find((c) => c.id === metricColumnId) ?? numericCols[0] ?? null;
  const effectiveGroupCol =
    groupCols.find((c) => c.id === groupByColumnId) ?? groupCols[0] ?? null;

  const hostPageId = useMemo(() => {
    if (!targetDb) return null;
    const host = Object.values(workspace.pages).find(
      (p) =>
        p.trashedAt === null &&
        p.kind === 'database' &&
        p.dbValues._linkedDatabaseId === targetDb.id
    );
    return host?.id ?? null;
  }, [targetDb, workspace.pages]);

  const stats = useMemo(() => {
    if (!targetDb) {
      return {
        totalRows: 0,
        completionPct: 0,
        metricSum: 0,
        bars: [] as Array<{ label: string; count: number; color: NotionColor }>,
      };
    }
    const rows = Object.values(workspace.pages).filter(
      (p) => p.trashedAt === null && p.databaseId === targetDb.id
    );
    const totalRows = rows.length;

    // Completion percentage: check status column for done/shipped/complete or checkbox column
    const statusCol = targetDb.columns.find((c) => c.type === 'status');
    const checkCol = targetDb.columns.find((c) => c.type === 'checkbox');
    let completed = 0;
    if (statusCol) {
      const doneKeys = new Set<string>();
      for (const o of statusCol.options ?? []) {
        if (/done|complete|shipped|closed|finished/i.test(o.name)) {
          doneKeys.add(o.id);
          doneKeys.add(o.name);
        }
      }
      for (const r of rows) {
        const val = r.dbValues[statusCol.id];
        if (typeof val === 'string' && doneKeys.has(val)) completed += 1;
      }
    } else if (checkCol) {
      for (const r of rows) {
        if (r.dbValues[checkCol.id] === true) completed += 1;
      }
    }
    const completionPct = totalRows > 0 ? Math.round((completed / totalRows) * 100) : 0;

    // Numeric metric sum
    let metricSum = 0;
    if (effectiveMetricCol) {
      for (const r of rows) {
        const val = getRowCellValue(
          r,
          effectiveMetricCol,
          targetDb.columns,
          workspace.pages,
          workspace.databases
        );
        if (typeof val === 'number' && Number.isFinite(val)) {
          metricSum += val;
        }
      }
    }

    // Group breakdown bars
    const counts = new Map<string, { label: string; count: number; color: NotionColor }>();
    if (effectiveGroupCol) {
      if (effectiveGroupCol.type === 'checkbox') {
        counts.set('true', { label: 'Checked', count: 0, color: 'green' });
        counts.set('false', { label: 'Unchecked', count: 0, color: 'gray' });
        for (const r of rows) {
          const key = r.dbValues[effectiveGroupCol.id] === true ? 'true' : 'false';
          const bucket = counts.get(key)!;
          bucket.count += 1;
        }
      } else {
        const optColorByKey = new Map<string, { label: string; color: NotionColor }>();
        for (const opt of effectiveGroupCol.options ?? []) {
          counts.set(opt.name, { label: opt.name, count: 0, color: opt.color });
          optColorByKey.set(opt.id, { label: opt.name, color: opt.color });
          optColorByKey.set(opt.name, { label: opt.name, color: opt.color });
        }
        for (const r of rows) {
          const raw = r.dbValues[effectiveGroupCol.id];
          const rawStr = typeof raw === 'string' && raw.trim() ? raw.trim() : '__empty__';
          const resolved = optColorByKey.get(rawStr);
          const bucketKey = resolved ? resolved.label : rawStr;
          const existing = counts.get(bucketKey);
          if (existing) {
            existing.count += 1;
          } else {
            counts.set(bucketKey, {
              label: bucketKey === '__empty__' ? 'Unassigned' : bucketKey,
              count: 1,
              color: resolved?.color ?? 'gray',
            });
          }
        }
      }
    }

    const bars = Array.from(counts.values()).filter((b) => b.count > 0);
    return { totalRows, completionPct, metricSum, bars };
  }, [targetDb, workspace.pages, workspace.databases, effectiveMetricCol, effectiveGroupCol]);

  const maxBarCount = Math.max(1, ...stats.bars.map((b) => b.count));

  return (
    <NodeViewWrapper className="my-3" contentEditable={false}>
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)] shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/60 px-3.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="truncate text-[13px] font-semibold text-[var(--foreground)]">
              {title}
            </span>
            {targetDb && (
              <span className="rounded bg-[var(--background)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--muted-foreground)] border border-[var(--border)]">
                {targetDb.title}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {hostPageId && (
              <button
                type="button"
                onClick={() => selectPage(hostPageId)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <span>Open DB</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
            {editable && (
              <>
                <button
                  type="button"
                  aria-label="Configure dashboard"
                  onClick={() => setConfiguring((v) => !v)}
                  className={`rounded p-1 transition-colors ${
                    configuring
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Delete dashboard block"
                  onClick={deleteNode}
                  className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {configuring && editable && (
          <div className="grid grid-cols-1 gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/35 px-3.5 py-2.5 text-xs sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                Dashboard title
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => updateAttributes({ title: e.target.value })}
                className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                Source database
              </span>
              <select
                value={targetDb?.id ?? ''}
                onChange={(e) =>
                  updateAttributes({
                    databaseId: e.target.value,
                    metricColumnId: '',
                    groupByColumnId: '',
                  })
                }
                className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
              >
                {databases.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
            {numericCols.length > 0 && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                  KPI Metric column
                </span>
                <select
                  value={effectiveMetricCol?.id ?? ''}
                  onChange={(e) => updateAttributes({ metricColumnId: e.target.value })}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                >
                  {numericCols.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {groupCols.length > 0 && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                  Breakdown group
                </span>
                <select
                  value={effectiveGroupCol?.id ?? ''}
                  onChange={(e) => updateAttributes({ groupByColumnId: e.target.value })}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                >
                  {groupCols.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        {!targetDb ? (
          <div className="px-4 py-6 text-center text-xs text-[var(--muted-foreground)]">
            Create a database to display live rollup metrics here.
          </div>
        ) : (
          <div className="p-3.5 space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-3 py-2">
                <div className="text-[11px] text-[var(--muted-foreground)]">Total items</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[var(--foreground)]">
                  {stats.totalRows}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-3 py-2">
                <div className="text-[11px] text-[var(--muted-foreground)]">Completion</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[var(--foreground)]">
                  {stats.completionPct}%
                </div>
              </div>
              <div className="rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-3 py-2">
                <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                  {effectiveMetricCol ? `Sum ${effectiveMetricCol.name}` : 'Metric'}
                </div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[var(--foreground)]">
                  {effectiveMetricCol
                    ? Math.round(stats.metricSum * 100) / 100
                    : '—'}
                </div>
              </div>
            </div>

            {stats.bars.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--muted-foreground)]">
                  Breakdown by {effectiveGroupCol?.name ?? 'Group'}
                </div>
                {stats.bars.map((bar) => {
                  const pct = Math.round((bar.count / maxBarCount) * 100);
                  const style = NOTION_COLORS[bar.color] ?? NOTION_COLORS.blue;
                  return (
                    <div key={bar.label} className="flex items-center gap-2 text-xs">
                      <span className="w-28 shrink-0 truncate text-[var(--foreground)]">
                        {bar.label}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-hover)]">
                        <div
                          className={`h-full rounded-full transition-all ${style.dotClass}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
                        {bar.count}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const DashboardBlockExtension = Node.create({
  name: 'dashboardBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      title: { default: 'Live Database Dashboard' },
      databaseId: { default: '' },
      metricColumnId: { default: '' },
      groupByColumnId: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="dashboard-block"]',
        getAttrs: (el) => {
          const dom = el as HTMLElement;
          return {
            title: dom.getAttribute('data-title') || 'Live Database Dashboard',
            databaseId: dom.getAttribute('data-database-id') || '',
            metricColumnId: dom.getAttribute('data-metric-col') || '',
            groupByColumnId: dom.getAttribute('data-group-col') || '',
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'dashboard-block',
        'data-title': HTMLAttributes.title || 'Live Database Dashboard',
        'data-database-id': HTMLAttributes.databaseId || '',
        'data-metric-col': HTMLAttributes.metricColumnId || '',
        'data-group-col': HTMLAttributes.groupByColumnId || '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DashboardBlockNodeView);
  },
});

// ---------------------------------------------------------------------------
// 20. Inline Action Macro Button Block (/button)
// ---------------------------------------------------------------------------
const ActionButtonNodeView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
}) => {
  const { workspace, runDatabaseMacro, quickCaptureToWorkspace, showToast } = useWorkspace();
  const editable = editor.isEditable;
  const label = (node.attrs.label as string) || 'Log Quick Update';
  const icon = (node.attrs.icon as string) || '⚡';
  const actionKind = ((node.attrs.actionKind as string) === 'runMacro' ? 'runMacro' : 'dailyLog') as
    | 'runMacro'
    | 'dailyLog';
  const databaseId = (node.attrs.databaseId as string) || '';
  const macroId = (node.attrs.macroId as string) || '';
  const logText = (node.attrs.logText as string) || '';

  const [configuring, setConfiguring] = useState(false);
  const [justRan, setJustRan] = useState(false);

  const databases = useMemo(() => Object.values(workspace.databases), [workspace.databases]);
  const selectedDb =
    (databaseId ? workspace.databases[databaseId] : undefined) ?? databases[0] ?? null;
  const dbMacros = selectedDb?.macros ?? [];
  const selectedMacro =
    dbMacros.find((m) => m.id === macroId) ?? dbMacros[0] ?? null;

  const handleRun = () => {
    if (actionKind === 'runMacro') {
      if (!selectedDb || !selectedMacro) {
        showToast('Configure a database macro first');
        if (editable) setConfiguring(true);
        return;
      }
      runDatabaseMacro(selectedDb.id, selectedMacro.id);
    } else {
      const note = logText.trim() || `${label} (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      quickCaptureToWorkspace({ mode: 'note', text: note });
    }
    setJustRan(true);
    window.setTimeout(() => setJustRan(false), 1400);
  };

  return (
    <NodeViewWrapper className="my-2.5" contentEditable={false}>
      <div className="inline-flex max-w-full flex-col gap-2">
        <div className="group/btn inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleRun}
            className="inline-flex items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--sidebar-bg)] px-3 py-1.5 text-[13px] font-medium text-[var(--foreground)] shadow-2xs transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-hover)] active:scale-[0.99]"
          >
            <span className="text-sm leading-none">{icon}</span>
            <span>{label}</span>
            {justRan ? (
              <Check className="h-3.5 w-3.5 text-[#448361]" />
            ) : (
              <Play className="h-3 w-3 text-[var(--accent)]" />
            )}
          </button>
          {editable && (
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/btn:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                aria-label="Configure action button"
                onClick={() => setConfiguring((v) => !v)}
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Delete action button"
                onClick={deleteNode}
                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {configuring && editable && (
          <div className="w-[340px] max-w-full space-y-2 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-3 text-xs shadow-sm">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--foreground)]">
                <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
                Action Button Settings
              </span>
              <button
                type="button"
                onClick={() => setConfiguring(false)}
                className="text-[11px] font-medium text-[var(--accent)] hover:underline"
              >
                Done
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={icon}
                onChange={(e) => updateAttributes({ icon: e.target.value.slice(0, 4) || '⚡' })}
                aria-label="Button icon"
                className="w-12 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-center text-xs"
              />
              <input
                type="text"
                value={label}
                onChange={(e) => updateAttributes({ label: e.target.value })}
                placeholder="Button label..."
                className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-1 rounded bg-[var(--sidebar-bg)] p-0.5">
              <button
                type="button"
                onClick={() => updateAttributes({ actionKind: 'dailyLog' })}
                className={`rounded py-1 text-[11px] font-medium ${
                  actionKind === 'dailyLog'
                    ? 'bg-[var(--background)] text-[var(--foreground)] shadow-2xs'
                    : 'text-[var(--muted-foreground)]'
                }`}
              >
                Log to Daily Note
              </button>
              <button
                type="button"
                onClick={() => updateAttributes({ actionKind: 'runMacro' })}
                className={`rounded py-1 text-[11px] font-medium ${
                  actionKind === 'runMacro'
                    ? 'bg-[var(--background)] text-[var(--foreground)] shadow-2xs'
                    : 'text-[var(--muted-foreground)]'
                }`}
              >
                Run DB Macro
              </button>
            </div>
            {actionKind === 'dailyLog' ? (
              <input
                type="text"
                value={logText}
                onChange={(e) => updateAttributes({ logText: e.target.value })}
                placeholder="Text to append to today's Daily Note..."
                className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
            ) : (
              <div className="space-y-1.5">
                <select
                  value={selectedDb?.id ?? ''}
                  onChange={(e) =>
                    updateAttributes({ databaseId: e.target.value, macroId: '' })
                  }
                  className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
                >
                  {databases.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
                <select
                  value={selectedMacro?.id ?? ''}
                  onChange={(e) => updateAttributes({ macroId: e.target.value })}
                  className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)]"
                >
                  {dbMacros.length === 0 ? (
                    <option value="">No macros on this database</option>
                  ) : (
                    dbMacros.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.icon} {m.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const ActionButtonExtension = Node.create({
  name: 'actionButton',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      label: { default: 'Log Quick Update' },
      icon: { default: '⚡' },
      actionKind: { default: 'dailyLog' },
      databaseId: { default: '' },
      macroId: { default: '' },
      logText: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="action-button"]',
        getAttrs: (el) => {
          const dom = el as HTMLElement;
          return {
            label: dom.getAttribute('data-label') || 'Log Quick Update',
            icon: dom.getAttribute('data-icon') || '⚡',
            actionKind: dom.getAttribute('data-action-kind') || 'dailyLog',
            databaseId: dom.getAttribute('data-database-id') || '',
            macroId: dom.getAttribute('data-macro-id') || '',
            logText: dom.getAttribute('data-log-text') || '',
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes({
        'data-type': 'action-button',
        'data-label': HTMLAttributes.label || 'Log Quick Update',
        'data-icon': HTMLAttributes.icon || '⚡',
        'data-action-kind': HTMLAttributes.actionKind || 'dailyLog',
        'data-database-id': HTMLAttributes.databaseId || '',
        'data-macro-id': HTMLAttributes.macroId || '',
        'data-log-text': HTMLAttributes.logText || '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ActionButtonNodeView);
  },
});




