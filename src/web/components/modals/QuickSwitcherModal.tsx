import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  CalendarDays,
  CheckSquare,
  Code2,
  Columns2,
  Copy,
  CornerDownLeft,
  Database,
  Download,
  FileCode2,
  FilePlus2,
  Flame,
  FolderSync,
  GitFork,
  Hash,
  History,
  Keyboard,
  LayoutTemplate,
  Lock,
  Maximize2,
  Moon,
  Network,
  Palette,
  PanelLeft,
  PenTool,
  Search,
  Star,
  StickyNote,
  Sun,
  Table2,
  Trash2,
  Type,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { exportPageToStandaloneHtml } from '../../core/htmlExporter';
import { exportPageToMarkdown } from '../../core/markdownCodec';
import { sharedWorkspaceSearchIndex } from '../../core/searchIndex';
import { triggerFileDownload } from '../../core/storage';
import { extractPageTags } from '../../core/workspaceGraph';
import { useWorkspace } from '../../store/WorkspaceContext';
import { PageIcon } from '../common/EmojiPicker';
import { ModalDialog } from '../common/ModalDialog';

interface QuickSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  onToggleSidebar?: () => void;
  onToggleSplitPane?: () => void;
  onToggleZenMode?: () => void;
  onOpenQuickCapture?: (tab?: 'capture' | 'scratchpad') => void;
  onOpenEcosystemStudio?: (tab?: 'css' | 'commands') => void;
  onOpenSchemaVisualizer?: () => void;
  onOpenTasks?: () => void;
  onOpenFlashcards?: () => void;
  onOpenActivity?: () => void;
  onOpenThemes?: () => void;
  onOpenGraph?: () => void;
  onOpenHistory?: () => void;
  onOpenTemplates?: () => void;
  onOpenTrash?: () => void;
  onOpenLocalSync?: () => void;
  onOpenShortcuts?: () => void;
}

interface QuickCommand {
  id: string;
  label: string;
  keywords: string[];
  shortcut?: string;
  icon: React.ReactNode;
  run: () => void;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (tokens.length === 0) return <>{text}</>;
  const re = new RegExp(`(${tokens.join('|')})`, 'gi');
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="rounded bg-[#FDECC8] px-0.5 text-inherit dark:bg-[#564328]"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export const QuickSwitcherModal: React.FC<QuickSwitcherModalProps> = ({
  open,
  onClose,
  onToggleSidebar,
  onToggleSplitPane,
  onToggleZenMode,
  onOpenQuickCapture,
  onOpenEcosystemStudio,
  onOpenSchemaVisualizer,
  onOpenTasks,
  onOpenFlashcards,
  onOpenActivity,
  onOpenThemes,
  onOpenGraph,
  onOpenHistory,
  onOpenTemplates,
  onOpenTrash,
  onOpenLocalSync,
  onOpenShortcuts,
}) => {
  const {
    workspace,
    activePage,
    selectPage,
    createPage,
    updatePage,
    duplicatePage,
    openOrCreateDailyNote,
    toggleThemeQuick,
    showToast,
  } = useWorkspace();
  const isDarkMode =
    workspace.themeMode === 'dark' ||
    (workspace.themeMode === 'auto' &&
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'));
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [kindFilter, setKindFilter] = useState<'all' | 'page' | 'database'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [updatedWithin, setUpdatedWithin] = useState<'all' | 'today' | 'week'>('all');
  const [tagFilter, setTagFilter] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  const trimmed = query.trim();
  const commandMode = trimmed.startsWith('>');
  const effectiveQuery = commandMode ? trimmed.slice(1).trim() : trimmed;

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of Object.values(workspace.pages)) {
      if (p.trashedAt !== null) continue;
      for (const tag of extractPageTags(p)) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([t]) => t);
  }, [workspace.pages]);

  const updatedAfterMs = useMemo(() => {
    const now = Date.now();
    return updatedWithin === 'today'
      ? now - 24 * 60 * 60 * 1000
      : updatedWithin === 'week'
      ? now - 7 * 24 * 60 * 60 * 1000
      : undefined;
  }, [updatedWithin]);

  const hits = useMemo(
    () =>
      commandMode
        ? []
        : sharedWorkspaceSearchIndex.search(workspace, trimmed, {
            kindFilter,
            favoritesOnly,
            updatedAfter: updatedAfterMs,
            tagFilter: tagFilter || undefined,
          }),
    [workspace, trimmed, commandMode, kindFilter, favoritesOnly, updatedAfterMs, tagFilter]
  );

  const allCommands = useMemo<QuickCommand[]>(() => {
    const list: QuickCommand[] = [
      {
        id: 'cmd-daily-note',
        label: "Open today's daily note",
        keywords: ['daily', 'journal', 'today', 'capture', 'log'],
        shortcut: 'Ctrl+Shift+D',
        icon: <CalendarDays className="h-4 w-4 text-[var(--accent)]" />,
        run: () => openOrCreateDailyNote(),
      },
      {
        id: 'cmd-new-page',
        label: 'New page',
        keywords: ['create', 'add', 'document', 'note'],
        icon: <FilePlus2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: () => createPage({ kind: 'page', title: '' }),
      },
      {
        id: 'cmd-new-db',
        label: 'New database',
        keywords: ['create', 'table', 'board', 'kanban', 'gallery', 'calendar', 'timeline', 'chart', 'form'],
        icon: <Database className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: () => createPage({ kind: 'database', title: 'Untitled Database' }),
      },
      {
        id: 'cmd-new-canvas',
        label: 'New spatial whiteboard canvas',
        keywords: ['create', 'canvas', 'whiteboard', 'board', 'sticky', 'draw', 'diagram'],
        icon: <PenTool className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: () => createPage({ kind: 'canvas', title: 'Untitled Canvas' }),
      },
      {
        id: 'cmd-toggle-theme',
        label: isDarkMode ? 'Switch to light mode' : 'Switch to dark mode',
        keywords: ['theme', 'dark', 'light', 'appearance', 'color'],
        shortcut: 'Ctrl+Shift+L',
        icon: isDarkMode ? (
          <Sun className="h-4 w-4 text-[var(--muted-foreground)]" />
        ) : (
          <Moon className="h-4 w-4 text-[var(--muted-foreground)]" />
        ),
        run: () => toggleThemeQuick(),
      },
    ];

    if (onOpenQuickCapture) {
      list.push(
        {
          id: 'cmd-quick-capture',
          label: 'Quick Capture (Note or Task)',
          keywords: ['capture', 'inbox', 'quick', 'tray', 'task', 'daily'],
          shortcut: 'Alt+N',
          icon: <Zap className="h-4 w-4 text-[var(--accent)]" />,
          run: () => onOpenQuickCapture('capture'),
        },
        {
          id: 'cmd-scratchpad',
          label: 'Open Persistent Scratchpad',
          keywords: ['scratchpad', 'draft', 'sticky', 'jot', 'notes'],
          icon: <StickyNote className="h-4 w-4 text-amber-500" />,
          run: () => onOpenQuickCapture('scratchpad'),
        }
      );
    }
    if (onOpenEcosystemStudio) {
      list.push({
        id: 'cmd-ecosystem-studio',
        label: 'Open CSS Snippets & Custom Slash Commands',
        keywords: ['css', 'snippets', 'custom', 'slash', 'commands', 'plugins', 'extensions'],
        shortcut: 'Ctrl+Shift+E',
        icon: <Code2 className="h-4 w-4 text-[var(--accent)]" />,
        run: () => onOpenEcosystemStudio('css'),
      });
    }
    if (onOpenSchemaVisualizer) {
      list.push({
        id: 'cmd-schema-visualizer',
        label: 'Open Database Schema ER Visualizer',
        keywords: ['schema', 'er', 'diagram', 'relations', 'rollups', 'databases', 'graph'],
        icon: <GitFork className="h-4 w-4 text-emerald-500" />,
        run: onOpenSchemaVisualizer,
      });
    }
    if (onOpenTasks) {
      list.push({
        id: 'cmd-tasks',
        label: 'Open Global Task Hub',
        keywords: ['tasks', 'todo', 'checklist', 'recurring', 'due', 'daily', 'weekly'],
        shortcut: 'Ctrl+Shift+T',
        icon: <CheckSquare className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenTasks,
      });
    }
    if (onOpenFlashcards) {
      list.push({
        id: 'cmd-flashcards',
        label: 'Study Spaced Repetition Flashcards (SM-2)',
        keywords: ['flashcards', 'study', 'anki', 'sm2', 'review', 'memory', 'quiz'],
        shortcut: 'Ctrl+Shift+F',
        icon: <Brain className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenFlashcards,
      });
    }
    if (onToggleZenMode) {
      list.push({
        id: 'cmd-zen-mode',
        label: 'Toggle Focus / Zen Writing Mode',
        keywords: ['zen', 'focus', 'distraction', 'writing', 'spotlight'],
        shortcut: 'Ctrl+Shift+Z',
        icon: <Maximize2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onToggleZenMode,
      });
    }
    if (onOpenActivity) {
      list.push({
        id: 'cmd-activity',
        label: 'Open Activity Heatmap & Streaks',
        keywords: ['activity', 'heatmap', 'streaks', 'stats', 'words', 'calendar'],
        icon: <Flame className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenActivity,
      });
    }
    if (onOpenThemes) {
      list.push({
        id: 'cmd-themes',
        label: 'Open Theme Studio',
        keywords: ['theme', 'studio', 'sepia', 'oled', 'nord', 'tokyo', 'accent', 'color'],
        icon: <Palette className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenThemes,
      });
    }
    if (onOpenGraph) {
      list.push({
        id: 'cmd-graph',
        label: 'Open local knowledge graph',
        keywords: ['graph', 'network', 'links', 'wikilinks', 'orphans', 'map'],
        shortcut: 'Ctrl+Shift+G',
        icon: <Network className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenGraph,
      });
    }
    if (onToggleSplitPane) {
      list.push({
        id: 'cmd-split-pane',
        label: 'Toggle split-pane view',
        keywords: ['split', 'side by side', 'columns', 'dual', 'pane'],
        icon: <Columns2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onToggleSplitPane,
      });
    }
    if (onOpenHistory && activePage) {
      list.push({
        id: 'cmd-history',
        label: 'Open page version history',
        keywords: ['history', 'snapshot', 'diff', 'restore', 'backup', 'version'],
        icon: <History className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenHistory,
      });
    }

    if (onToggleSidebar) {
      list.push({
        id: 'cmd-toggle-sidebar',
        label: 'Toggle sidebar',
        keywords: ['navigation', 'collapse', 'hide', 'show', 'panel'],
        shortcut: 'Ctrl+\\',
        icon: <PanelLeft className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onToggleSidebar,
      });
    }

    if (activePage && activePage.kind === 'page') {
      list.push(
        {
          id: 'cmd-full-width',
          label: activePage.fullWidth ? 'Use standard page width' : 'Toggle full width page',
          keywords: ['wide', 'layout', 'width', 'expand'],
          icon: <Maximize2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
          run: () => updatePage(activePage.id, { fullWidth: !activePage.fullWidth }),
        },
        {
          id: 'cmd-small-text',
          label: activePage.smallText ? 'Use standard text size' : 'Toggle small text',
          keywords: ['font', 'size', 'compact', 'typography'],
          icon: <Type className="h-4 w-4 text-[var(--muted-foreground)]" />,
          run: () => updatePage(activePage.id, { smallText: !activePage.smallText }),
        }
      );
    }

    if (activePage) {
      list.push(
        {
          id: 'cmd-lock-page',
          label: activePage.locked ? 'Unlock current page' : 'Lock current page',
          keywords: ['readonly', 'protect', 'freeze', 'edit'],
          icon: activePage.locked ? (
            <Unlock className="h-4 w-4 text-[var(--muted-foreground)]" />
          ) : (
            <Lock className="h-4 w-4 text-[var(--muted-foreground)]" />
          ),
          run: () => updatePage(activePage.id, { locked: !activePage.locked }),
        },
        {
          id: 'cmd-duplicate-page',
          label: 'Duplicate current page',
          keywords: ['clone', 'copy'],
          icon: <Copy className="h-4 w-4 text-[var(--muted-foreground)]" />,
          run: () => duplicatePage(activePage.id),
        },
        {
          id: 'cmd-export-md',
          label: 'Export current page to Markdown',
          keywords: ['download', 'save', 'md', 'backup'],
          icon: <Download className="h-4 w-4 text-[var(--muted-foreground)]" />,
          run: () => {
            const md = exportPageToMarkdown(activePage);
            const safeName =
              (activePage.title || 'Untitled').replace(/[<>:"/\\|?*]/g, '').trim() || 'Untitled';
            void triggerFileDownload(`${safeName}.md`, md, 'text/markdown;charset=utf-8').then(
              (ok) => {
                if (ok) showToast(`Exported "${safeName}.md"`);
              }
            );
          },
        },
        {
          id: 'cmd-export-html',
          label: 'Publish current page as self-contained HTML',
          keywords: ['publish', 'html', 'static', 'website', 'export', 'share'],
          icon: <FileCode2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
          run: () => {
            const html = exportPageToStandaloneHtml(activePage, {
              syncedBlocks: workspace.syncedBlocks,
              workspaceName: workspace.workspaceName,
            });
            const safeName =
              (activePage.title || 'Untitled').replace(/[<>:"/\\|?*]/g, '').trim() || 'Untitled';
            void triggerFileDownload(`${safeName}.html`, html, 'text/html;charset=utf-8').then(
              (ok) => {
                if (ok) showToast(`Published "${safeName}.html"`);
              }
            );
          },
        }
      );
    }

    if (onOpenTemplates) {
      list.push({
        id: 'cmd-templates',
        label: 'Open templates gallery',
        keywords: ['starter', 'presets', 'meeting', 'wiki'],
        icon: <LayoutTemplate className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenTemplates,
      });
    }
    if (onOpenLocalSync) {
      list.push({
        id: 'cmd-local-sync',
        label: 'Open local sync & backup',
        keywords: ['folder', 'json', 'markdown', 'export', 'import', 'offline'],
        icon: <FolderSync className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenLocalSync,
      });
    }
    if (onOpenShortcuts) {
      list.push({
        id: 'cmd-shortcuts',
        label: 'View keyboard shortcuts',
        keywords: ['keys', 'hotkeys', 'help'],
        shortcut: 'Ctrl+/',
        icon: <Keyboard className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenShortcuts,
      });
    }
    if (onOpenTrash) {
      list.push({
        id: 'cmd-trash',
        label: 'Open trash',
        keywords: ['deleted', 'restore', 'bin'],
        icon: <Trash2 className="h-4 w-4 text-[var(--muted-foreground)]" />,
        run: onOpenTrash,
      });
    }

    return list;
  }, [
    activePage,
    isDarkMode,
    createPage,
    updatePage,
    duplicatePage,
    openOrCreateDailyNote,
    toggleThemeQuick,
    showToast,
    onToggleSidebar,
    onToggleSplitPane,
    onToggleZenMode,
    onOpenQuickCapture,
    onOpenEcosystemStudio,
    onOpenSchemaVisualizer,
    onOpenTasks,
    onOpenFlashcards,
    onOpenActivity,
    onOpenThemes,
    onOpenGraph,
    onOpenHistory,
    onOpenTemplates,
    onOpenTrash,
    onOpenLocalSync,
    onOpenShortcuts,
    workspace.syncedBlocks,
    workspace.workspaceName,
  ]);

  const matchedCommands = useMemo(() => {
    const q = effectiveQuery.toLowerCase();
    if (!q) {
      return commandMode ? allCommands : allCommands.slice(0, 5);
    }
    return allCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.keywords.some((kw) => kw.includes(q))
    );
  }, [allCommands, effectiveQuery, commandMode]);

  const showCreateRow =
    !commandMode &&
    trimmed.length > 0 &&
    !hits.some((h) => h.title.toLowerCase() === trimmed.toLowerCase());

  const totalCount = hits.length + matchedCommands.length + (showCreateRow ? 1 : 0);

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setKindFilter('all');
      setFavoritesOnly(false);
      setUpdatedWithin('all');
      setTagFilter('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, kindFilter, favoritesOnly, updatedWithin, tagFilter]);

  if (!open) return null;

  const activateIndex = (idx: number) => {
    if (idx < hits.length) {
      selectPage(hits[idx].pageId);
      onClose();
      return;
    }
    const cmdIdx = idx - hits.length;
    if (cmdIdx >= 0 && cmdIdx < matchedCommands.length) {
      const cmd = matchedCommands[cmdIdx];
      onClose();
      cmd.run();
      return;
    }
    if (showCreateRow) {
      createPage({ kind: 'page', title: trimmed });
      onClose();
    }
  };

  const createRowIdx = hits.length + matchedCommands.length;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Quick switcher and command palette"
      alignTop
      className="w-full max-w-[600px] overflow-hidden rounded-xl bg-[var(--popover-bg)] notion-popover"
    >
      <div>
        {/* Search Header */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => (totalCount > 0 ? (i + 1) % totalCount : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => (totalCount > 0 ? (i - 1 + totalCount) % totalCount : 0));
              } else if (e.key === 'Enter') {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                if (totalCount > 0) activateIndex(selectedIdx);
              }
            }}
            placeholder="Search pages, databases, or type > for commands..."
            className="w-full bg-transparent text-[14.5px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/65 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Fuzzy Filter Bar */}
        {!commandMode && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/60 px-3.5 py-1.5 text-[11px]">
            {(
              [
                ['all', 'All'],
                ['page', 'Pages'],
                ['database', 'Databases'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`rounded px-2 py-0.5 transition-colors ${
                  kindFilter === k
                    ? 'bg-[var(--foreground)] font-medium text-[var(--background)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setFavoritesOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
                favoritesOnly
                  ? 'bg-[#FBF3DB] font-medium text-[#CB912F] dark:bg-[#4A3E24] dark:text-[#E5B85C]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              <Star className="h-2.5 w-2.5" />
              <span>Favorites</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setUpdatedWithin((cur) => (cur === 'all' ? 'today' : cur === 'today' ? 'week' : 'all'))
              }
              className={`rounded px-2 py-0.5 transition-colors ${
                updatedWithin !== 'all'
                  ? 'bg-[var(--accent)]/15 font-medium text-[var(--accent)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              {updatedWithin === 'today' ? 'Edited today' : updatedWithin === 'week' ? 'Past 7 days' : 'Any date'}
            </button>
            {availableTags.length > 0 && (
              <select
                aria-label="Filter by tag"
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="ml-auto rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)] focus:outline-none"
              >
                <option value="">Any tag</option>
                {availableTags.map((tag) => (
                  <option key={tag} value={tag}>
                    #{tag}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Results */}
        <div className="max-h-[56vh] overflow-y-auto p-1.5">
          {!commandMode && hits.length > 0 && (
            <>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                {trimmed ? `Pages (${hits.length})` : 'Recent Pages'}
              </div>

              {hits.map((hit, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={hit.pageId}
                    ref={active ? activeOptionRef : undefined}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => activateIndex(idx)}
                    className={`flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active ? 'bg-[var(--surface-hover)]' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-base leading-none">
                        <PageIcon icon={hit.icon} kind={hit.kind} className="h-4 w-4 text-base" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-medium text-[var(--foreground)]">
                            <HighlightMatch text={hit.title} query={trimmed} />
                          </span>
                          {hit.kind === 'database' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)] border border-[var(--border)]">
                              <Table2 className="h-2.5 w-2.5" />
                              Database
                            </span>
                          )}
                          {hit.kind === 'canvas' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] text-[var(--muted-foreground)] border border-[var(--border)]">
                              <PenTool className="h-2.5 w-2.5" />
                              Canvas
                            </span>
                          )}
                        </div>
                        {hit.breadcrumb && (
                          <div className="truncate text-[11.5px] text-[var(--muted-foreground)]">
                            {hit.breadcrumb}
                          </div>
                        )}
                        {hit.matchedHeading && (
                          <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                            <Hash className="h-2.5 w-2.5" />
                            <span className="truncate max-w-[340px]">{hit.matchedHeading}</span>
                          </div>
                        )}
                        {trimmed && hit.snippet && (
                          <div className="mt-0.5 truncate text-[12px] text-[var(--muted-foreground)]/85">
                            <HighlightMatch text={hit.snippet} query={trimmed} />
                          </div>
                        )}
                      </div>
                    </div>

                    {active && (
                      <CornerDownLeft className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                    )}
                  </button>
                );
              })}
            </>
          )}

          {matchedCommands.length > 0 && (
            <div className={hits.length > 0 ? 'mt-2 border-t border-[var(--border)]/60 pt-1.5' : ''}>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                {commandMode ? `Commands (${matchedCommands.length})` : 'Quick Actions'}
              </div>
              {matchedCommands.map((cmd, idx) => {
                const flatIdx = hits.length + idx;
                const active = flatIdx === selectedIdx;
                return (
                  <button
                    key={cmd.id}
                    ref={active ? activeOptionRef : undefined}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(flatIdx)}
                    onClick={() => activateIndex(flatIdx)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active ? 'bg-[var(--surface-hover)]' : ''
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                        {cmd.icon}
                      </span>
                      <span className="truncate text-[13.5px] text-[var(--foreground)]">
                        <HighlightMatch text={cmd.label} query={effectiveQuery} />
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {cmd.shortcut && (
                        <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                          {cmd.shortcut}
                        </kbd>
                      )}
                      {active && (
                        <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {showCreateRow && (
            <button
              ref={selectedIdx === createRowIdx ? activeOptionRef : undefined}
              type="button"
              onMouseEnter={() => setSelectedIdx(createRowIdx)}
              onClick={() => activateIndex(createRowIdx)}
              className={`mt-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] transition-colors ${
                selectedIdx === createRowIdx ? 'bg-[var(--surface-hover)]' : ''
              }`}
            >
              <FilePlus2 className="h-4 w-4 text-[var(--accent)]" />
              <span className="text-[var(--foreground)]">
                Create page <strong className="font-semibold">“{trimmed}”</strong>
              </span>
            </button>
          )}

          {totalCount === 0 && (
            <div className="py-10 text-center text-xs text-[var(--muted-foreground)]">
              {commandMode ? 'No matching commands found.' : 'No matching pages found.'}
            </div>
          )}
        </div>

        {/* Footer keyboard hints */}
        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--sidebar-bg)] px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
          <div className="flex items-center gap-3">
            <span>↑↓ Select</span>
            <span>↵ Run</span>
            <span>&gt; Commands</span>
            <span>Esc Close</span>
          </div>
          <span>Offline Local Index</span>
        </div>
      </div>
    </ModalDialog>
  );
};
