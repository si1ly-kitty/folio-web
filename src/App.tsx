import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar } from './web/components/chrome/Sidebar';
import { TopBar } from './web/components/chrome/TopBar';
import { PageView } from './web/components/page/PageView';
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
    activePage,
    sidePeekPageId,
    setSidePeekPageId,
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
  const [pageScrolled, setPageScrolled] = useState(false);
  const [findTrigger, setFindTrigger] = useState(0);
  const [findReplaceTrigger, setFindReplaceTrigger] = useState(0);
  const [peekFindTrigger, setPeekFindTrigger] = useState(0);
  const [peekReplaceTrigger, setPeekReplaceTrigger] = useState(0);
  const [dbSearchTrigger, setDbSearchTrigger] = useState(0);
  const peekCloseTimerRef = useRef<number | null>(null);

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

  // Global Notion & Linux/KDE desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && !e.shiftKey && !e.altKey && (key === 'k' || key === 'p')) {
        e.preventDefault();
        setSearchOpen((v) => !v);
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
        sidePeekPageId
      ) {
        setSidePeekPageId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePage?.kind,
    sidePeekPageId,
    searchOpen,
    templatesOpen,
    trashOpen,
    localSyncOpen,
    shortcutsOpen,
    setSidePeekPageId,
    goBack,
    goForward,
    toggleThemeQuick,
    flushPersistenceNow,
    undoWorkspace,
    redoWorkspace,
  ]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[var(--background)] text-[var(--foreground)] antialiased">
      {/* Left Collapsible Sidebar (with Hover-Peek when collapsed) */}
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
        onOpenTemplates={() => setTemplatesOpen(true)}
        onOpenTrash={() => setTrashOpen(true)}
        onOpenLocalSync={() => setLocalSyncOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Right Workspace Column: Minimal Top Bar + Unified Single-Sheet Scroll Canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          sidebarOpen={sidebarOpen}
          scrolled={pageScrolled}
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
        />
        <PageView
          findTrigger={findTrigger}
          findReplaceTrigger={findReplaceTrigger}
          dbSearchTrigger={dbSearchTrigger}
          onScrollChange={setPageScrolled}
        />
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
            onOpenTemplates={() => setTemplatesOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onOpenLocalSync={() => setLocalSyncOpen(true)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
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
