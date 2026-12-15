import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brain,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  ChevronsLeft,
  Code2,
  Copy,
  CornerLeftUp,
  Database,
  FilePlus2,
  FileText,
  Flame,
  FolderSync,
  GitFork,
  Keyboard,
  LayoutTemplate,
  ListFilter,
  Lock,
  MoreHorizontal,
  Network,
  Palette,
  PenTool,
  Pencil,
  Plus,
  Search,
  Star,
  Table2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { buildSidebarTree, getBreadcrumbChain, type SidebarTreeNode } from '../../core/workspaceGraph';
import { useWorkspace } from '../../store/WorkspaceContext';
import { PageIcon } from '../common/EmojiPicker';
import { PWAInstallButton } from './PWAInstallButton';

const EXPANDED_LS_KEY = 'folio_sidebar_expanded_v1';
const WIDTH_LS_KEY = 'folio_sidebar_width_v1';
const SECTIONS_LS_KEY = 'folio_sidebar_sections_v1';

interface SidebarProps {
  open: boolean;
  peekOpen?: boolean;
  onPeekEnter?: () => void;
  onPeekLeave?: () => void;
  onClose: () => void;
  onOpenSearch: () => void;
  onOpenGraph: () => void;
  onOpenTasks?: () => void;
  onOpenFlashcards?: () => void;
  onOpenActivity?: () => void;
  onOpenThemes?: () => void;
  onOpenTemplates: () => void;
  onOpenTrash: () => void;
  onOpenLocalSync: () => void;
  onOpenShortcuts?: () => void;
  onOpenQuickCapture?: () => void;
  onOpenEcosystemStudio?: () => void;
  onOpenSchemaVisualizer?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = memo(({
  open,
  peekOpen = false,
  onPeekEnter,
  onPeekLeave,
  onClose,
  onOpenSearch,
  onOpenGraph,
  onOpenTasks,
  onOpenFlashcards,
  onOpenActivity,
  onOpenThemes,
  onOpenTemplates,
  onOpenTrash,
  onOpenLocalSync,
  onOpenShortcuts,
  onOpenQuickCapture,
  onOpenEcosystemStudio,
  onOpenSchemaVisualizer,
}) => {
  const {
    workspace,
    vaultEncrypted,
    selectPage,
    createPage,
    openOrCreateDailyNote,
    lockVault,
    duplicatePage,
    trashPage,
    updatePage,
    movePage,
    movePageStep,
    renameWorkspace,
  } = useWorkspace();

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, boolean>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return { 'page-engineering': true };
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(WIDTH_LS_KEY);
      const n = raw ? Number(raw) : NaN;
      if (!Number.isNaN(n) && n >= 220 && n <= 420) return n;
    } catch {
      // ignore
    }
    return 256;
  });
  const [sectionOpen, setSectionOpen] = useState<{ favorites: boolean; private: boolean }>(() => {
    try {
      const raw = localStorage.getItem(SECTIONS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{ favorites: boolean; private: boolean }>;
        return {
          favorites: parsed.favorites !== false,
          private: parsed.private !== false,
        };
      }
    } catch {
      // ignore
    }
    return { favorites: true, private: true };
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const [treeFilter, setTreeFilter] = useState('');
  const [editingWsName, setEditingWsName] = useState(false);
  const [wsNameDraft, setWsNameDraft] = useState(workspace.workspaceName);
  const [menuState, setMenuState] = useState<{
    pageId: string;
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    pageId: string;
    position: 'before' | 'inside' | 'after';
  } | null>(null);
  const resizingRef = useRef(false);
  const menuPageId = menuState?.pageId ?? null;

  useEffect(() => {
    try {
      localStorage.setItem(SECTIONS_LS_KEY, JSON.stringify(sectionOpen));
    } catch {
      // ignore
    }
  }, [sectionOpen]);

  const openItemMenu = (pageId: string, anchor: HTMLElement) => {
    if (menuState?.pageId === pageId) {
      setMenuState(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 176;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 250 && rect.top > 250;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    setMenuState({
      pageId,
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left,
      openUp,
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_LS_KEY, JSON.stringify(expandedIds));
    } catch {
      // ignore
    }
  }, [expandedIds]);

  useEffect(() => {
    if (!workspace.activePageId) return;
    const chain = getBreadcrumbChain(workspace.pages, workspace.activePageId);
    if (chain.length <= 1) return;
    const ancestorIds = chain.slice(0, -1).map((p) => p.id);
    setExpandedIds((prev) => {
      if (ancestorIds.every((id) => prev[id])) return prev;
      const next = { ...prev };
      for (const id of ancestorIds) next[id] = true;
      return next;
    });
  }, [workspace.activePageId, workspace.pages]);

  useEffect(() => {
    if (!menuState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuState(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menuState]);

  useEffect(() => {
    if (!open || typeof window === 'undefined' || window.innerWidth >= 768) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizingRef.current = true;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = 'col-resize';
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latestW = startW;

    const onMove = (ev: PointerEvent) => {
      if (!resizingRef.current) return;
      latestW = Math.max(220, Math.min(420, startW + (ev.clientX - startX)));
      setSidebarWidth(latestW);
    };
    const cleanup = () => {
      if (!resizingRef.current) return;
      resizingRef.current = false;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      try {
        localStorage.setItem(WIDTH_LS_KEY, String(latestW));
      } catch {
        // ignore
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const tree = useMemo(() => buildSidebarTree(workspace.pages), [workspace.pages]);

  const filteredTree = useMemo(() => {
    const q = treeFilter.trim().toLowerCase();
    if (!q) return tree;
    const filterNodes = (nodes: SidebarTreeNode[]): SidebarTreeNode[] => {
      const out: SidebarTreeNode[] = [];
      for (const n of nodes) {
        const filteredChildren = filterNodes(n.children);
        const matches = (n.page.title || 'Untitled').toLowerCase().includes(q);
        if (matches || filteredChildren.length > 0) {
          out.push({ page: n.page, children: filteredChildren });
        }
      }
      return out;
    };
    return filterNodes(tree);
  }, [tree, treeFilter]);

  const favoritePages = useMemo(
    () =>
      Object.values(workspace.pages)
        .filter((p) => p.trashedAt === null && p.favorite)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [workspace.pages]
  );

  const trashedCount = useMemo(
    () => Object.values(workspace.pages).filter((p) => p.trashedAt !== null).length,
    [workspace.pages]
  );

  const toggleExpand = (pageId: string) => {
    setExpandedIds((prev) => ({ ...prev, [pageId]: !prev[pageId] }));
  };

  const handleSelectAndMaybeClose = (pageId: string) => {
    selectPage(pageId);
    setMenuState(null);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      onClose();
    }
  };

  const handleCreateChild = (parentId: string) => {
    setExpandedIds((prev) => ({ ...prev, [parentId]: true }));
    createPage({ parentId, kind: 'page', title: '' });
    setMenuState(null);
  };

  const renderTreeNodes = (nodes: SidebarTreeNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      const { page, children } = node;
      const isActive = workspace.activePageId === page.id;
      const isExpanded = Boolean(treeFilter.trim()) || Boolean(expandedIds[page.id]);
      const hasChildren = children.length > 0;
      const isMenuOpen = menuPageId === page.id;
      const isDraggingSelf = draggedPageId === page.id;
      const isDropBefore = dropTarget?.pageId === page.id && dropTarget.position === 'before';
      const isDropInside = dropTarget?.pageId === page.id && dropTarget.position === 'inside';
      const isDropAfter = dropTarget?.pageId === page.id && dropTarget.position === 'after';

      return (
        <div key={page.id} className="relative">
          {isDropBefore && (
            <div className="pointer-events-none absolute left-2 right-2 top-0 z-20 h-[2px] rounded-full bg-[#2383E2]" />
          )}
          <div
            draggable
            onDragStart={(e) => {
              setDraggedPageId(page.id);
              setMenuState(null);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-folio-page-id', page.id);
              e.dataTransfer.setData('text/plain', page.id);
            }}
            onDragEnd={() => {
              setDraggedPageId(null);
              setDropTarget(null);
            }}
            onDragOver={(e) => {
              if (!draggedPageId || draggedPageId === page.id) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
              const position: 'before' | 'inside' | 'after' =
                ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
              if (
                !dropTarget ||
                dropTarget.pageId !== page.id ||
                dropTarget.position !== position
              ) {
                setDropTarget({ pageId: page.id, position });
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node)) return;
              if (dropTarget?.pageId === page.id) {
                setDropTarget(null);
              }
            }}
            onDrop={(e) => {
              if (!draggedPageId || draggedPageId === page.id) return;
              e.preventDefault();
              e.stopPropagation();
              const pos = dropTarget?.pageId === page.id ? dropTarget.position : 'inside';
              movePage(draggedPageId, page.id, pos);
              if (pos === 'inside') {
                setExpandedIds((prev) => ({ ...prev, [page.id]: true }));
              }
              setDraggedPageId(null);
              setDropTarget(null);
            }}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group/row flex h-[30px] items-center gap-1 rounded-md pr-1.5 text-[13.5px] transition-colors ${
              isDraggingSelf ? 'opacity-45' : ''
            } ${
              isDropInside
                ? 'bg-[#2383E2]/12 ring-1 ring-[#2383E2] text-[var(--foreground)]'
                : isActive
                ? 'bg-[var(--surface-hover)] font-medium text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]/75 hover:text-[var(--foreground)]'
            }`}
          >
            {/* Expand/Collapse chevron */}
            <button
              type="button"
              aria-label={isExpanded ? `Collapse ${page.title || 'Untitled'}` : `Expand ${page.title || 'Untitled'}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(page.id);
              }}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted-foreground)]/70 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-150 ${
                  isExpanded ? 'rotate-90' : ''
                } ${hasChildren ? 'opacity-100' : 'opacity-35 group-hover/row:opacity-80'}`}
              />
            </button>

            {/* Page select button */}
            <button
              type="button"
              onClick={() => handleSelectAndMaybeClose(page.id)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[13.5px] leading-none">
                <PageIcon
                  icon={page.icon}
                  className="text-[13.5px] leading-none"
                  fallbackIcon={
                    page.kind === 'database' ? (
                      <Table2 className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    ) : page.kind === 'canvas' ? (
                      <PenTool className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    )
                  }
                />
              </span>
              <span className="truncate">{page.title || 'Untitled'}</span>
            </button>

            {/* Hover quick actions: ••• and + subpage */}
            <div
              className={`notion-hover-reveal flex shrink-0 items-center gap-0.5 transition-opacity ${
                isMenuOpen
                  ? 'opacity-100'
                  : 'opacity-0 group-hover/row:opacity-100 focus-within:opacity-100'
              }`}
            >
              <button
                type="button"
                aria-label={`More actions for ${page.title || 'Untitled'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openItemMenu(page.id, e.currentTarget);
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-black/10 hover:text-[var(--foreground)] dark:hover:bg-white/10"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Add sub-page inside ${page.title || 'Untitled'}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCreateChild(page.id);
                }}
                className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-black/10 hover:text-[var(--foreground)] dark:hover:bg-white/10"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {isDropAfter && (
            <div className="pointer-events-none absolute bottom-0 left-2 right-2 z-20 h-[2px] rounded-full bg-[#2383E2]" />
          )}

          {/* Nested Children */}
          {isExpanded && (
            <div>
              {hasChildren ? (
                renderTreeNodes(children, depth + 1)
              ) : (
                <div
                  style={{ paddingLeft: `${28 + depth * 14}px` }}
                  className="py-1 text-[12px] text-[var(--muted-foreground)]/60"
                >
                  No pages inside
                </div>
              )}
            </div>
          )}
        </div>
      );
    });
  };

  const isFloatingPeek = !open && peekOpen;

  if (!open && !peekOpen) {
    return (
      <div
        aria-hidden="true"
        onMouseEnter={() => onPeekEnter?.()}
        className="fixed bottom-0 left-0 top-[45px] z-20 hidden w-3 md:block"
      />
    );
  }

  const menuTargetPage = menuState ? workspace.pages[menuState.pageId] : null;

  const sidebarContent = (
    <aside
      aria-label="Workspace navigation"
      style={{ width: `min(${sidebarWidth}px, 85vw)` }}
      className="relative flex h-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar-bg)] select-none"
    >
      {/* Workspace Brand Row */}
      <div className="group/brand flex h-[45px] shrink-0 items-center justify-between px-3">
        {editingWsName ? (
          <input
            type="text"
            autoFocus
            aria-label="Workspace name"
            value={wsNameDraft}
            onChange={(e) => setWsNameDraft(e.target.value)}
            onBlur={() => {
              renameWorkspace(wsNameDraft);
              setEditingWsName(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                renameWorkspace(wsNameDraft);
                setEditingWsName(false);
              } else if (e.key === 'Escape') {
                setWsNameDraft(workspace.workspaceName);
                setEditingWsName(false);
              }
            }}
            className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--background)] px-1.5 py-0.5 text-[13.5px] font-semibold text-[var(--foreground)] focus:outline-none"
          />
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              onClick={() => handleSelectAndMaybeClose(tree[0]?.page.id ?? workspace.activePageId)}
              onDoubleClick={() => {
                setWsNameDraft(workspace.workspaceName);
                setEditingWsName(true);
              }}
              className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-[var(--surface-hover)] transition-colors"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-[#37352F] text-[11px] font-bold text-white dark:bg-[#EBEBEB] dark:text-[#191919]">
                {(workspace.workspaceName.trim()[0] || 'F').toUpperCase()}
              </span>
              <span className="truncate text-[13.5px] font-semibold tracking-tight text-[var(--foreground)]">
                {workspace.workspaceName}
              </span>
            </button>
            <button
              type="button"
              aria-label="Rename workspace"
              onClick={() => {
                setWsNameDraft(workspace.workspaceName);
                setEditingWsName(true);
              }}
              className="notion-hover-reveal flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted-foreground)] opacity-0 group-hover/brand:opacity-100 focus-visible:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Pencil className="h-3 w-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          aria-label="Collapse sidebar"
          onClick={onClose}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Quick Triggers */}
      <div className="space-y-0.5 px-2 pb-2">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5" />
            <span>Search</span>
          </span>
          <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
            {typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
              ? '⌘K'
              : 'Ctrl+K'}
          </kbd>
        </button>

        {onOpenQuickCapture && (
          <button
            type="button"
            onClick={() => {
              onOpenQuickCapture();
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Zap className="h-3.5 w-3.5" />
              <span>Quick Capture</span>
            </span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
              Alt+N
            </kbd>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            openOrCreateDailyNote();
            if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
          }}
          className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <span className="flex items-center gap-2">
            <CalendarDays className="h-3.5 w-3.5" />
            <span>Daily Note</span>
          </span>
          <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
            ⇧D
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenGraph();
            if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
          }}
          className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Network className="h-3.5 w-3.5" />
            <span>Graph View</span>
          </span>
          <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
            ⇧G
          </kbd>
        </button>

        {onOpenTasks && (
          <button
            type="button"
            onClick={() => {
              onOpenTasks();
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <span className="flex items-center gap-2">
              <CheckSquare className="h-3.5 w-3.5" />
              <span>Task Hub</span>
            </span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
              ⇧T
            </kbd>
          </button>
        )}

        {onOpenFlashcards && (
          <button
            type="button"
            onClick={() => {
              onOpenFlashcards();
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Brain className="h-3.5 w-3.5" />
              <span>Flashcards</span>
            </span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
              ⇧F
            </kbd>
          </button>
        )}

        <div className="grid grid-cols-3 gap-1 pt-1">
          <button
            type="button"
            title="New page"
            onClick={() => {
              createPage({ kind: 'page', title: '' });
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[28px] items-center justify-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-1.5 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <FilePlus2 className="h-3 w-3 shrink-0" />
            <span className="truncate">Page</span>
          </button>
          <button
            type="button"
            title="New database"
            onClick={() => {
              createPage({ kind: 'database', title: 'Untitled Database' });
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[28px] items-center justify-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-1.5 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <Database className="h-3 w-3 shrink-0" />
            <span className="truncate">DB</span>
          </button>
          <button
            type="button"
            title="New spatial whiteboard canvas"
            onClick={() => {
              createPage({ kind: 'canvas', title: 'Untitled Canvas' });
              if (typeof window !== 'undefined' && window.innerWidth < 768) onClose();
            }}
            className="flex h-[28px] items-center justify-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-1.5 text-[11.5px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <PenTool className="h-3 w-3 shrink-0" />
            <span className="truncate">Canvas</span>
          </button>
        </div>
      </div>

      {/* Scrollable Page Tree */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-4">
        {/* Favorites Section */}
        {favoritePages.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setSectionOpen((s) => ({ ...s, favorites: !s.favorites }))}
              className="mb-1 flex w-full items-center gap-1 rounded px-2 py-0.5 text-left text-[11px] font-semibold tracking-wide text-[var(--muted-foreground)]/80 hover:bg-[var(--surface-hover)]/70 hover:text-[var(--foreground)]"
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-150 ${
                  sectionOpen.favorites ? 'rotate-90' : ''
                }`}
              />
              <span>Favorites</span>
            </button>
            {sectionOpen.favorites && (
              <div className="space-y-0.5">
              {favoritePages.map((page) => {
                const isActive = workspace.activePageId === page.id;
                const isMenuOpen = menuPageId === page.id;
                return (
                  <div
                    key={page.id}
                    className={`group/fav flex h-[30px] items-center justify-between gap-1 rounded-md px-2 text-[13.5px] transition-colors ${
                      isActive
                        ? 'bg-[var(--surface-hover)] font-medium text-[var(--foreground)]'
                        : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]/75 hover:text-[var(--foreground)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectAndMaybeClose(page.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[13.5px] leading-none">
                        <PageIcon
                          icon={page.icon}
                          className="text-[13.5px] leading-none"
                          fallbackIcon={
                            page.kind === 'database' ? (
                              <Table2 className="h-3.5 w-3.5" />
                            ) : page.kind === 'canvas' ? (
                              <PenTool className="h-3.5 w-3.5" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" />
                            )
                          }
                        />
                      </span>
                      <span className="truncate">{page.title || 'Untitled'}</span>
                    </button>
                    <div
                      className={`notion-hover-reveal flex shrink-0 items-center gap-0.5 transition-opacity ${
                        isMenuOpen
                          ? 'opacity-100'
                          : 'opacity-0 group-hover/fav:opacity-100 focus-within:opacity-100'
                      }`}
                    >
                      <button
                        type="button"
                        aria-label={`More actions for ${page.title || 'Untitled'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openItemMenu(page.id, e.currentTarget);
                        }}
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-black/10 hover:text-[var(--foreground)] dark:hover:bg-white/10"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Add sub-page inside ${page.title || 'Untitled'}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCreateChild(page.id);
                        }}
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-black/10 hover:text-[var(--foreground)] dark:hover:bg-white/10"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        )}

        {/* Private Hierarchical Page Tree */}
        <div>
          <div className="group/sec mb-1 flex items-center justify-between px-2">
            <button
              type="button"
              onClick={() => setSectionOpen((s) => ({ ...s, private: !s.private }))}
              className="flex items-center gap-1 rounded py-0.5 text-[11px] font-semibold tracking-wide text-[var(--muted-foreground)]/80 hover:text-[var(--foreground)]"
            >
              <ChevronRight
                className={`h-3 w-3 transition-transform duration-150 ${
                  sectionOpen.private ? 'rotate-90' : ''
                }`}
              />
              <span>Private</span>
            </button>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="Filter pages in sidebar"
                title="Filter pages"
                onClick={() => {
                  setFilterOpen((v) => {
                    if (v) setTreeFilter('');
                    return !v;
                  });
                  setSectionOpen((s) => ({ ...s, private: true }));
                }}
                className={`flex h-5 w-5 items-center justify-center rounded transition-opacity ${
                  filterOpen || treeFilter
                    ? 'bg-[var(--surface-hover)] text-[var(--foreground)] opacity-100'
                    : 'notion-hover-reveal text-[var(--muted-foreground)] opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <ListFilter className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Add root page"
                onClick={() => createPage({ kind: 'page', title: '' })}
                className="notion-hover-reveal flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] opacity-0 group-hover/sec:opacity-100 focus-visible:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {filterOpen && sectionOpen.private && (
            <div className="mb-1.5 flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1">
              <Search className="h-3 w-3 shrink-0 text-[var(--muted-foreground)]" />
              <input
                type="text"
                autoFocus
                value={treeFilter}
                onChange={(e) => setTreeFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setTreeFilter('');
                    setFilterOpen(false);
                  }
                }}
                placeholder="Filter pages..."
                className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:outline-none"
              />
              {treeFilter && (
                <button
                  type="button"
                  aria-label="Clear sidebar filter"
                  onClick={() => setTreeFilter('')}
                  className="rounded p-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {sectionOpen.private && (
            <div className="space-y-0.5">
              {filteredTree.length > 0 ? (
                renderTreeNodes(filteredTree, 0)
              ) : (
                <div className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                  {treeFilter.trim()
                    ? `No pages match "${treeFilter.trim()}".`
                    : 'No pages yet. Click New page above.'}
                </div>
              )}
            </div>
          )}
          {draggedPageId && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggedPageId) movePageStep(draggedPageId, 'root');
                setDraggedPageId(null);
                setDropTarget(null);
              }}
              className="mt-2 rounded border border-dashed border-[var(--border-strong)] px-2 py-1.5 text-center text-[11px] text-[var(--muted-foreground)]"
            >
              Drop here to move to root
            </div>
          )}
        </div>
      </div>

      {/* Resizable Right Handle (Desktop) */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuemin={220}
        aria-valuemax={420}
        aria-valuenow={sidebarWidth}
        onPointerDown={startResize}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setSidebarWidth((w) => Math.max(220, w - 16));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setSidebarWidth((w) => Math.min(420, w + 16));
          }
        }}
        className="group/resizer absolute inset-y-0 right-0 hidden w-2 translate-x-1/2 cursor-col-resize select-none md:block"
      >
        <div className="mx-auto h-full w-[2px] bg-transparent transition-colors group-hover/resizer:bg-[#2383E2]/70" />
      </div>

      {/* Bottom Utility Rows */}
      <div className="shrink-0 space-y-0.5 border-t border-[var(--border)] px-2 py-2">
        <PWAInstallButton />

        {(onOpenActivity || onOpenThemes) && (
          <div className="grid grid-cols-2 gap-1 pb-0.5">
            {onOpenActivity && (
              <button
                type="button"
                onClick={onOpenActivity}
                className="flex h-[28px] items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
              >
                <Flame className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Activity</span>
              </button>
            )}
            {onOpenThemes && (
              <button
                type="button"
                onClick={onOpenThemes}
                className="flex h-[28px] items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
              >
                <Palette className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Themes</span>
              </button>
            )}
          </div>
        )}

        {(onOpenEcosystemStudio || onOpenSchemaVisualizer) && (
          <div className="grid grid-cols-2 gap-1 pb-0.5">
            {onOpenEcosystemStudio && (
              <button
                type="button"
                onClick={onOpenEcosystemStudio}
                className="flex h-[28px] items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
              >
                <Code2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Snippets</span>
              </button>
            )}
            {onOpenSchemaVisualizer && (
              <button
                type="button"
                onClick={onOpenSchemaVisualizer}
                className="flex h-[28px] items-center gap-1.5 rounded-md px-2 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
              >
                <GitFork className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Schema</span>
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenTemplates}
          className="flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <LayoutTemplate className="h-3.5 w-3.5" />
          <span>Templates</span>
        </button>

        <button
          type="button"
          onClick={onOpenLocalSync}
          className="flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <FolderSync className="h-3.5 w-3.5" />
          <span>Sync, Import &amp; Crypto</span>
        </button>

        {vaultEncrypted && (
          <button
            type="button"
            onClick={() => void lockVault()}
            className="flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-[13px] text-[#448361] hover:bg-[var(--surface-hover)] dark:text-[#6BB58B]"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Lock Vault</span>
          </button>
        )}

        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Keyboard className="h-3.5 w-3.5" />
              <span>Shortcuts</span>
            </span>
            <kbd className="rounded border border-[var(--border)] bg-[var(--background)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted-foreground)]">
              Ctrl+/
            </kbd>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenTrash}
          className="flex h-[30px] w-full items-center justify-between rounded-md px-2 text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Trash</span>
          </span>
          {trashedCount > 0 && (
            <span className="rounded bg-[var(--surface-hover)] px-1.5 py-[1px] text-[11px] font-medium tabular-nums text-[var(--muted-foreground)]">
              {trashedCount}
            </span>
          )}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {isFloatingPeek ? (
        <div
          onMouseEnter={onPeekEnter}
          onMouseLeave={() => {
            if (!menuState && !editingWsName) onPeekLeave?.();
          }}
          className="fixed bottom-3 left-0 top-[48px] z-30 hidden overflow-hidden rounded-r-xl border border-[var(--border)] notion-popover md:flex"
        >
          {sidebarContent}
        </div>
      ) : (
        <>
          {/* Desktop docked rail */}
          <div className="hidden md:flex h-full shrink-0">{sidebarContent}</div>

          {/* Mobile slide-over drawer */}
          <div
            className="fixed inset-0 z-40 flex md:hidden bg-black/30 dark:bg-black/55"
            onClick={onClose}
          >
            <div className="h-full max-w-[85vw]" onClick={(e) => e.stopPropagation()}>
              {sidebarContent}
            </div>
          </div>
        </>
      )}

      {/* Viewport-anchored unclipped item context popover */}
      {menuState && menuTargetPage && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuState(null)} />
          <div
            style={{
              position: 'fixed',
              left: menuState.left,
              ...(menuState.openUp
                ? { bottom: window.innerHeight - menuState.top }
                : { top: menuState.top }),
            }}
            className="z-50 w-44 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1 text-xs notion-popover"
          >
            <button
              type="button"
              onClick={() => {
                updatePage(menuTargetPage.id, { favorite: !menuTargetPage.favorite });
                setMenuState(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Star className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>{menuTargetPage.favorite ? 'Remove favorite' : 'Add to Favorites'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                duplicatePage(menuTargetPage.id);
                setMenuState(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Copy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              onClick={() => handleCreateChild(menuTargetPage.id)}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <FilePlus2 className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Add sub-page</span>
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            <button
              type="button"
              onClick={() => {
                movePageStep(menuTargetPage.id, 'up');
                setMenuState(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <ArrowUp className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Move up</span>
            </button>
            <button
              type="button"
              onClick={() => {
                movePageStep(menuTargetPage.id, 'down');
                setMenuState(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <ArrowDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Move down</span>
            </button>
            {menuTargetPage.parentId && (
              <button
                type="button"
                onClick={() => {
                  movePageStep(menuTargetPage.id, 'root');
                  setMenuState(null);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <CornerLeftUp className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Move to root</span>
              </button>
            )}
            <div className="my-1 border-t border-[var(--border)]" />
            <button
              type="button"
              onClick={() => {
                trashPage(menuTargetPage.id);
                setMenuState(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Move to Trash</span>
            </button>
          </div>
        </>
      )}
    </>
  );
});

Sidebar.displayName = 'Sidebar';
