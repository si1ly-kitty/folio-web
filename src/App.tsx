import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Minimize2 } from 'lucide-react';
import { Sidebar } from './web/components/chrome/Sidebar';
import { TopBar } from './web/components/chrome/TopBar';
import { VaultLockScreen } from './web/components/modals/VaultLockScreen';
import { PageView } from './web/components/page/PageView';
import { countWordsInDoc } from './web/core/markdownCodec';
import { createSeedWorkspace } from './web/core/seedWorkspace';
import { isQtDesktopEnvironment, qtSaveWorkspaceJson } from './web/core/nativeBridge';
import {
  useWorkspace,
  useWorkspaceToast,
  WorkspaceProvider,
} from './web/store/WorkspaceContext';

const SidePeekDrawer = lazy(() =>
  import('./web/components/database/SidePeekDrawer').then((m) => ({ default: m.SidePeekDrawer }))
);
const QuickSwitcherModal = lazy(() =>
  import('./web/components/modals/QuickSwitcherModal').then((m) => ({
    default: m.QuickSwitcherModal,
  }))
);
const TemplatesModal = lazy(() =>
  import('./web/components/modals/TemplatesModal').then((m) => ({ default: m.TemplatesModal }))
);
const TrashModal = lazy(() =>
  import('./web/components/modals/TrashModal').then((m) => ({ default: m.TrashModal }))
);
const LocalSyncModal = lazy(() =>
  import('./web/components/modals/LocalSyncModal').then((m) => ({ default: m.LocalSyncModal }))
);
const KeyboardShortcutsModal = lazy(() =>
  import('./web/components/modals/KeyboardShortcutsModal').then((m) => ({
    default: m.KeyboardShortcutsModal,
  }))
);
const GraphViewModal = lazy(() =>
  import('./web/components/modals/GraphViewModal').then((m) => ({ default: m.GraphViewModal }))
);
const VersionHistoryModal = lazy(() =>
  import('./web/components/modals/VersionHistoryModal').then((m) => ({
    default: m.VersionHistoryModal,
  }))
);
const TaskHubModal = lazy(() =>
  import('./web/components/modals/TaskHubModal').then((m) => ({ default: m.TaskHubModal }))
);
const FlashcardsModal = lazy(() =>
  import('./web/components/modals/FlashcardsModal').then((m) => ({ default: m.FlashcardsModal }))
);
const ActivityHeatmapModal = lazy(() =>
  import('./web/components/modals/ActivityHeatmapModal').then((m) => ({
    default: m.ActivityHeatmapModal,
  }))
);
const ThemeStudioModal = lazy(() =>
  import('./web/components/modals/ThemeStudioModal').then((m) => ({ default: m.ThemeStudioModal }))
);
const QuickCaptureModal = lazy(() =>
  import('./web/components/modals/QuickCaptureModal').then((m) => ({
    default: m.QuickCaptureModal,
  }))
);
const EcosystemStudioModal = lazy(() =>
  import('./web/components/modals/EcosystemStudioModal').then((m) => ({
    default: m.EcosystemStudioModal,
  }))
);
const SchemaVisualizerModal = lazy(() =>
  import('./web/components/modals/SchemaVisualizerModal').then((m) => ({
    default: m.SchemaVisualizerModal,
  }))
);

const ToastBanner: React.FC = () => {
  const toast = useWorkspaceToast();
  if (!toast) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-lg border border-black/10 bg-[#2F2E2B] px-3.5 py-2 text-xs font-medium text-white shadow-lg dark:border-white/10 dark:bg-[#EBEBEB] dark:text-[#191919]"
    >
      <span>{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={toast.onAction}
          className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold hover:bg-white/25 dark:bg-black/10 dark:hover:bg-black/20"
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
};

const FolioWorkspaceShell: React.FC = () => {
  const {
    workspace,
    activePage,
    vaultLocked,
    sidePeekPageId,
    setSidePeekPageId,
    selectPage,
    createPage,
    openOrCreateDailyNote,
    goBack,
    goForward,
    toggleThemeQuick,
    flushPersistenceNow,
    undoWorkspace,
    redoWorkspace,
  } = useWorkspace();

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [sidebarPeek, setSidebarPeek] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [localSyncOpen, setLocalSyncOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [taskHubOpen, setTaskHubOpen] = useState(false);
  const [flashcardsOpen, setFlashcardsOpen] = useState(false);
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [ecosystemStudioOpen, setEcosystemStudioOpen] = useState(false);
  const [schemaVisualizerOpen, setSchemaVisualizerOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [zenSpotlight, setZenSpotlight] = useState(true);
  const [pageScrolled, setPageScrolled] = useState(false);
  const [openTabIds, setOpenTabIds] = useState<string[]>(() =>
    activePage?.id ? [activePage.id] : []
  );
  const [splitPageId, setSplitPageId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(50);
  const [findTrigger, setFindTrigger] = useState(0);
  const [findReplaceTrigger, setFindReplaceTrigger] = useState(0);
  const [peekFindTrigger, setPeekFindTrigger] = useState(0);
  const [peekReplaceTrigger, setPeekReplaceTrigger] = useState(0);
  const [dbSearchTrigger, setDbSearchTrigger] = useState(0);
  const peekCloseTimerRef = useRef<number | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const openPeek = useCallback(() => {
    if (peekCloseTimerRef.current !== null) {
      window.clearTimeout(peekCloseTimerRef.current);
      peekCloseTimerRef.current = null;
    }
    setSidebarPeek(true);
  }, []);

  const scheduleClosePeek = useCallback((delayMs = 180) => {
    if (peekCloseTimerRef.current !== null) {
      window.clearTimeout(peekCloseTimerRef.current);
    }
    peekCloseTimerRef.current = window.setTimeout(() => {
      peekCloseTimerRef.current = null;
      setSidebarPeek(false);
    }, delayMs);
  }, []);

  useEffect(() => {
    setPageScrolled(false);
  }, [activePage?.id]);

  // Keep multi-tab list synchronized with active page & non-trashed pages
  useEffect(() => {
    setOpenTabIds((prev) => {
      const valid = prev.filter((id) => {
        const p = workspace.pages[id];
        return Boolean(p && p.trashedAt === null);
      });
      if (activePage && activePage.trashedAt === null && !valid.includes(activePage.id)) {
        return [...valid, activePage.id];
      }
      if (valid.length === prev.length && valid.every((id, i) => id === prev[i])) {
        return prev;
      }
      return valid;
    });
  }, [activePage, workspace.pages]);

  // Close split pane if its page was trashed or removed
  useEffect(() => {
    if (!splitPageId) return;
    const p = workspace.pages[splitPageId];
    if (!p || p.trashedAt !== null) {
      setSplitPageId(null);
    }
  }, [splitPageId, workspace.pages]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setOpenTabIds((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.indexOf(tabId);
        const next = prev.filter((id) => id !== tabId);
        if (tabId === activePage?.id && next.length > 0) {
          const fallbackIdx = Math.max(0, idx - 1);
          selectPage(next[fallbackIdx]);
        }
        return next;
      });
    },
    [activePage?.id, selectPage]
  );

  const handleToggleSplitPane = useCallback(() => {
    setSplitPageId((prev) => {
      if (prev) return null;
      const otherTab = openTabIds.find(
        (id) => id !== activePage?.id && workspace.pages[id] && workspace.pages[id].trashedAt === null
      );
      if (otherTab) return otherTab;
      const otherPage = Object.values(workspace.pages).find(
        (p) => p.trashedAt === null && p.id !== activePage?.id
      );
      return otherPage?.id ?? activePage?.id ?? null;
    });
  }, [activePage?.id, openTabIds, workspace.pages]);

  const startSplitResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const onMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitRatio(Math.max(28, Math.min(72, Math.round(pct * 10) / 10)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  // Global Notion & Linux/KDE desktop keyboard shortcuts
  useEffect(() => {
    if (vaultLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && !e.shiftKey && !e.altKey && (key === 'k' || key === 'p')) {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      if ((e.altKey && !mod && !e.shiftKey && key === 'n') || (mod && e.shiftKey && !e.altKey && e.code === 'Space')) {
        e.preventDefault();
        setQuickCaptureOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 'e') {
        e.preventDefault();
        setEcosystemStudioOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 'd') {
        e.preventDefault();
        openOrCreateDailyNote();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 'g') {
        e.preventDefault();
        setGraphOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        setTaskHubOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        setFlashcardsOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && key === 'z') {
        e.preventDefault();
        setZenMode((v) => !v);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && key === 's') {
        e.preventDefault();
        void flushPersistenceNow(true);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        if (sidePeekPageId) {
          setPeekFindTrigger((n) => n + 1);
        } else if (activePage?.kind === 'database') {
          setDbSearchTrigger((n) => n + 1);
        } else {
          setFindTrigger((n) => n + 1);
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        if (sidePeekPageId) {
          setPeekReplaceTrigger((n) => n + 1);
        } else if (activePage?.kind === 'page') {
          setFindReplaceTrigger((n) => n + 1);
        }
        return;
      }
      if (mod && !e.altKey && key === 'z') {
        const target = e.target as HTMLElement | null;
        const isEditableTarget = Boolean(
          target &&
            (target.tagName === 'INPUT' ||
              target.tagName === 'TEXTAREA' ||
              target.isContentEditable)
        );
        if (!isEditableTarget) {
          e.preventDefault();
          if (e.shiftKey) redoWorkspace();
          else undoWorkspace();
          return;
        }
      }
      if (mod && !e.shiftKey && !e.altKey && key === 'y') {
        const target = e.target as HTMLElement | null;
        const isEditableTarget = Boolean(
          target &&
            (target.tagName === 'INPUT' ||
              target.tagName === 'TEXTAREA' ||
              target.isContentEditable)
        );
        if (!isEditableTarget) {
          e.preventDefault();
          redoWorkspace();
          return;
        }
      }
      if (mod && e.key === '\\') {
        e.preventDefault();
        setSidebarPeek(false);
        setSidebarOpen((v) => !v);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && key === 'l') {
        e.preventDefault();
        toggleThemeQuick();
        return;
      }
      if ((mod && !e.shiftKey && !e.altKey && e.key === '[') || (e.altKey && e.key === 'ArrowLeft')) {
        e.preventDefault();
        goBack();
        return;
      }
      if ((mod && !e.shiftKey && !e.altKey && e.key === ']') || (e.altKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        goForward();
        return;
      }
      if (
        e.key === 'Escape' &&
        !searchOpen &&
        !templatesOpen &&
        !trashOpen &&
        !localSyncOpen &&
        !shortcutsOpen &&
        !graphOpen &&
        !historyOpen &&
        !taskHubOpen &&
        !flashcardsOpen &&
        !heatmapOpen &&
        !themeStudioOpen &&
        !quickCaptureOpen &&
        !ecosystemStudioOpen &&
        !schemaVisualizerOpen
      ) {
        if (sidePeekPageId) {
          setSidePeekPageId(null);
        } else if (zenMode) {
          setZenMode(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    vaultLocked,
    activePage?.kind,
    sidePeekPageId,
    searchOpen,
    templatesOpen,
    trashOpen,
    localSyncOpen,
    shortcutsOpen,
    graphOpen,
    historyOpen,
    taskHubOpen,
    flashcardsOpen,
    heatmapOpen,
    themeStudioOpen,
    quickCaptureOpen,
    ecosystemStudioOpen,
    schemaVisualizerOpen,
    zenMode,
    setSidePeekPageId,
    openOrCreateDailyNote,
    goBack,
    goForward,
    toggleThemeQuick,
    flushPersistenceNow,
    undoWorkspace,
    redoWorkspace,
  ]);

  // Listen for Schema Visualizer launch requests from Database toolbars
  useEffect(() => {
    const onOpenSchema = () => setSchemaVisualizerOpen(true);
    window.addEventListener('folio:open-schema-visualizer', onOpenSchema);
    return () => window.removeEventListener('folio:open-schema-visualizer', onOpenSchema);
  }, []);

  const zenWordCount = useMemo(
    () => (zenMode && activePage?.kind === 'page' ? countWordsInDoc(activePage.content) : 0),
    [zenMode, activePage]
  );
  const zenGoal = workspace.writingGoalWords || 500;
  const zenPct = Math.min(100, Math.round((zenWordCount / Math.max(1, zenGoal)) * 100));

  if (vaultLocked) {
    return (
      <>
        <VaultLockScreen />
        <ToastBanner />
      </>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--background)] text-[var(--foreground)] antialiased">
      {/* Left Collapsible Sidebar (hidden in Focus / Zen Mode) */}
      {!zenMode && (
        <Sidebar
          open={sidebarOpen}
          peekOpen={sidebarPeek}
          onPeekEnter={openPeek}
          onPeekLeave={() => scheduleClosePeek(150)}
          onClose={() => {
            setSidebarOpen(false);
            setSidebarPeek(false);
          }}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenGraph={() => setGraphOpen(true)}
          onOpenTasks={() => setTaskHubOpen(true)}
          onOpenFlashcards={() => setFlashcardsOpen(true)}
          onOpenActivity={() => setHeatmapOpen(true)}
          onOpenThemes={() => setThemeStudioOpen(true)}
          onOpenTemplates={() => setTemplatesOpen(true)}
          onOpenTrash={() => setTrashOpen(true)}
          onOpenLocalSync={() => setLocalSyncOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onOpenQuickCapture={() => setQuickCaptureOpen(true)}
          onOpenEcosystemStudio={() => setEcosystemStudioOpen(true)}
          onOpenSchemaVisualizer={() => setSchemaVisualizerOpen(true)}
        />
      )}

      {/* Right Workspace Column: Multi-Tab Bar + Minimal Top Bar + Single or Split-Pane Canvas */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {!zenMode && (
          <TopBar
            sidebarOpen={sidebarOpen}
            scrolled={pageScrolled}
            openTabIds={openTabIds}
            activeTabId={activePage?.id}
            onSelectTab={selectPage}
            onCloseTab={handleCloseTab}
            onNewTab={() => createPage({ kind: 'page', title: '' })}
            splitOpen={Boolean(splitPageId)}
            onToggleSplitPane={handleToggleSplitPane}
            zenMode={zenMode}
            onToggleZenMode={() => setZenMode((v) => !v)}
            onOpenHistory={() => setHistoryOpen(true)}
            onToggleSidebar={() => {
              setSidebarPeek(false);
              setSidebarOpen((v) => !v);
            }}
            onPeekSidebar={openPeek}
            onPeekSidebarLeave={() => scheduleClosePeek(220)}
            onOpenFind={() => {
              if (activePage?.kind === 'database') {
                setDbSearchTrigger((n) => n + 1);
              } else {
                setFindTrigger((n) => n + 1);
              }
            }}
            onOpenQuickCapture={() => setQuickCaptureOpen(true)}
          />
        )}

        {/* Quiet Floating Zen Focus HUD */}
        {zenMode && (
          <div
            data-print-hide
            className="fixed right-4 top-3 z-40 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--popover-bg)]/90 px-3 py-1.5 text-[11.5px] shadow-md backdrop-blur-md"
          >
            <div className="flex items-center gap-2">
              <span className="font-medium tabular-nums text-[var(--foreground)]">
                {zenWordCount.toLocaleString()} / {zenGoal.toLocaleString()} words
              </span>
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--surface-hover)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all"
                  style={{ width: `${zenPct}%` }}
                />
              </div>
            </div>
            <div className="h-3.5 w-px bg-[var(--border)]" />
            <button
              type="button"
              onClick={() => setZenSpotlight((v) => !v)}
              title="Dim non-active paragraphs"
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                zenSpotlight
                  ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              <Eye className="h-3 w-3" />
              <span>Spotlight</span>
            </button>
            <button
              type="button"
              onClick={() => setZenMode(false)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-hover)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--border)]"
            >
              <Minimize2 className="h-3 w-3" />
              <span>Exit Zen</span>
            </button>
          </div>
        )}

        <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
          <div
            style={!zenMode && splitPageId ? { width: `${splitRatio}%` } : undefined}
            className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
          >
            <PageView
              findTrigger={findTrigger}
              findReplaceTrigger={findReplaceTrigger}
              dbSearchTrigger={dbSearchTrigger}
              zenSpotlight={zenMode && zenSpotlight}
              onScrollChange={setPageScrolled}
            />
          </div>
          {!zenMode && splitPageId && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize split pane"
                onPointerDown={startSplitResize}
                className="hidden w-[5px] shrink-0 cursor-col-resize border-x border-[var(--border)] bg-[var(--sidebar-bg)]/80 transition-colors hover:bg-[var(--accent)]/35 sm:block"
              />
              <div
                style={{ width: `${100 - splitRatio}%` }}
                className="hidden min-h-0 min-w-0 overflow-hidden sm:flex"
              >
                <PageView
                  pageId={splitPageId}
                  isSecondaryPane
                  onClosePane={() => setSplitPageId(null)}
                  onChangePanePage={(nextId) => setSplitPageId(nextId)}
                  onPromotePane={() => {
                    selectPage(splitPageId);
                    setSplitPageId(null);
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Truly Lazy-Mounted Side-Peek & Modals */}
      <Suspense fallback={null}>
        {Boolean(sidePeekPageId) && (
          <SidePeekDrawer
            findTrigger={peekFindTrigger}
            findReplaceTrigger={peekReplaceTrigger}
          />
        )}
        {searchOpen && (
          <QuickSwitcherModal
            open
            onClose={() => setSearchOpen(false)}
            onToggleSidebar={() => {
              setSidebarPeek(false);
              setSidebarOpen((v) => !v);
            }}
            onToggleSplitPane={handleToggleSplitPane}
            onToggleZenMode={() => setZenMode((v) => !v)}
            onOpenTasks={() => setTaskHubOpen(true)}
            onOpenFlashcards={() => setFlashcardsOpen(true)}
            onOpenActivity={() => setHeatmapOpen(true)}
            onOpenThemes={() => setThemeStudioOpen(true)}
            onOpenGraph={() => setGraphOpen(true)}
            onOpenHistory={() => setHistoryOpen(true)}
            onOpenTemplates={() => setTemplatesOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenLocalSync={() => setLocalSyncOpen(true)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenQuickCapture={() => setQuickCaptureOpen(true)}
            onOpenEcosystemStudio={() => setEcosystemStudioOpen(true)}
            onOpenSchemaVisualizer={() => setSchemaVisualizerOpen(true)}
          />
        )}
        {taskHubOpen && <TaskHubModal open onClose={() => setTaskHubOpen(false)} />}
        {flashcardsOpen && <FlashcardsModal open onClose={() => setFlashcardsOpen(false)} />}
        {heatmapOpen && <ActivityHeatmapModal open onClose={() => setHeatmapOpen(false)} />}
        {themeStudioOpen && <ThemeStudioModal open onClose={() => setThemeStudioOpen(false)} />}
        {quickCaptureOpen && <QuickCaptureModal open onClose={() => setQuickCaptureOpen(false)} />}
        {ecosystemStudioOpen && (
          <EcosystemStudioModal open onClose={() => setEcosystemStudioOpen(false)} />
        )}
        {schemaVisualizerOpen && (
          <SchemaVisualizerModal open onClose={() => setSchemaVisualizerOpen(false)} />
        )}
        {graphOpen && <GraphViewModal open onClose={() => setGraphOpen(false)} />}
        {historyOpen && (
          <VersionHistoryModal
            open
            page={activePage}
            onClose={() => setHistoryOpen(false)}
          />
        )}
        {templatesOpen && <TemplatesModal open onClose={() => setTemplatesOpen(false)} />}
        {trashOpen && <TrashModal open onClose={() => setTrashOpen(false)} />}
        {localSyncOpen && <LocalSyncModal open onClose={() => setLocalSyncOpen(false)} />}
        {shortcutsOpen && (
          <KeyboardShortcutsModal open onClose={() => setShortcutsOpen(false)} />
        )}
      </Suspense>

      <ToastBanner />
    </div>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error' };
  }

  handleResetWorkspace = async () => {
    try {
      indexedDB.deleteDatabase('folio_offline_notion_db');
      localStorage.removeItem('folio_offline_workspace_v1');
      if (isQtDesktopEnvironment()) {
        await qtSaveWorkspaceJson(JSON.stringify(createSeedWorkspace()));
      }
    } catch {
      // ignore storage cleanup errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-dvh w-full items-center justify-center bg-[var(--background)] px-6 text-[var(--foreground)]">
          <div className="max-w-md rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-6 shadow-xl">
            <h1 className="text-lg font-semibold">Workspace recovery</h1>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Folio ran into an unexpected display issue: {this.state.message}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
              >
                Reload page
              </button>
              <button
                type="button"
                onClick={this.handleResetWorkspace}
                className="rounded-md border border-[var(--border)] px-3.5 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                Reset starter workspace
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <WorkspaceErrorBoundary>
      <WorkspaceProvider>
        <FolioWorkspaceShell />
      </WorkspaceProvider>
    </WorkspaceErrorBoundary>
  );
}

export default App;
