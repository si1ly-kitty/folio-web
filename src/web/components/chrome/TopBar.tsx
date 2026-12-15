import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Lock,
  Maximize2,
  Menu,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Star,
  Timer,
  X,
  Zap,
} from 'lucide-react';
import { getBreadcrumbChain } from '../../core/workspaceGraph';
import { useWorkspace } from '../../store/WorkspaceContext';
import { PageIcon } from '../common/EmojiPicker';
import { PageOptionsPopover } from './PageOptionsPopover';

interface TopBarProps {
  sidebarOpen: boolean;
  scrolled?: boolean;
  openTabIds?: string[];
  activeTabId?: string;
  onSelectTab?: (id: string) => void;
  onCloseTab?: (id: string) => void;
  onNewTab?: () => void;
  splitOpen?: boolean;
  onToggleSplitPane?: () => void;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  onOpenHistory?: () => void;
  onToggleSidebar: () => void;
  onPeekSidebar?: () => void;
  onPeekSidebarLeave?: () => void;
  onOpenFind?: () => void;
  onOpenQuickCapture?: () => void;
}

function playPomodoroChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.0001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.1, now + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.48);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // ignore Web Audio autoplay/platform restrictions
  }
}

function formatEditedShort(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  if (sameDay) {
    return `Edited ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  }
  return `Edited ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

export const TopBar: React.FC<TopBarProps> = memo(({
  sidebarOpen,
  scrolled = false,
  openTabIds = [],
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  splitOpen = false,
  onToggleSplitPane,
  zenMode = false,
  onToggleZenMode,
  onOpenHistory,
  onToggleSidebar,
  onPeekSidebar,
  onPeekSidebarLeave,
  onOpenFind,
  onOpenQuickCapture,
}) => {
  const {
    workspace,
    activePage,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    selectPage,
    updatePage,
    showToast,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [pomoOpen, setPomoOpen] = useState(false);
  const [pomoMode, setPomoMode] = useState<'focus' | 'break'>('focus');
  const [pomoSeconds, setPomoSeconds] = useState(25 * 60);
  const [pomoRunning, setPomoRunning] = useState(false);
  const pomoDoneRef = useRef(false);

  useEffect(() => {
    if (!pomoRunning) return;
    pomoDoneRef.current = false;
    const id = window.setInterval(() => {
      setPomoSeconds((prev) => {
        if (prev <= 1) {
          setPomoRunning(false);
          if (!pomoDoneRef.current) {
            pomoDoneRef.current = true;
            playPomodoroChime();
            showToast(pomoMode === 'focus' ? 'Focus session complete — take a 5 min break!' : 'Break finished — ready to focus!');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [pomoRunning, pomoMode, showToast]);

  const formatPomo = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  useEffect(() => {
    if (!menuOpen && !pomoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
        setPomoOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menuOpen, pomoOpen]);

  const breadcrumbs = useMemo(
    () => (activePage ? getBreadcrumbChain(workspace.pages, activePage.id) : []),
    [workspace.pages, activePage]
  );

  const visibleTabs = useMemo(
    () =>
      openTabIds
        .map((id) => workspace.pages[id])
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.trashedAt === null)),
    [openTabIds, workspace.pages]
  );

  return (
    <header className="relative z-30 flex shrink-0 flex-col bg-[var(--background)]/92 backdrop-blur-sm select-none">
      {/* Browser-Style Multi-Tab Bar */}
      {visibleTabs.length > 0 && (
        <div
          data-print-hide
          role="tablist"
          aria-label="Open workspace tabs"
          className="flex h-[32px] items-end gap-0.5 overflow-x-auto border-b border-[var(--border)]/75 bg-[var(--sidebar-bg)]/85 px-2 pt-1 no-scrollbar"
        >
          {visibleTabs.map((tab) => {
            const isActive = tab.id === (activeTabId ?? activePage?.id);
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => (onSelectTab ? onSelectTab(tab.id) : selectPage(tab.id))}
                className={`group flex h-[27px] max-w-[180px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-md px-2.5 text-[12px] transition-colors ${
                  isActive
                    ? '-mb-[1px] border-x border-t border-[var(--border)]/80 bg-[var(--background)] font-medium text-[var(--foreground)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]/70 hover:text-[var(--foreground)]'
                }`}
              >
                {tab.icon && (
                  <PageIcon icon={tab.icon} className="h-3.5 w-3.5 shrink-0 text-[12px] leading-none" />
                )}
                <span className="truncate">{tab.title || 'Untitled'}</span>
                {visibleTabs.length > 1 && onCloseTab && (
                  <button
                    type="button"
                    aria-label={`Close tab ${tab.title || 'Untitled'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className={`ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded transition-opacity hover:bg-[var(--surface-hover)] ${
                      isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-80'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {onNewTab && (
            <button
              type="button"
              aria-label="New page tab"
              title="Open new page tab"
              onClick={onNewTab}
              className="mb-1 ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main 45px Breadcrumb & Actions Strip */}
      <div
        className={`flex h-[45px] items-center justify-between gap-4 border-b px-3 transition-colors ${
          scrolled ? 'border-[var(--border)]/80' : 'border-transparent'
        }`}
      >
        {/* Left Zone: Sidebar toggle + History + Breadcrumbs */}
        <div className="flex min-w-0 items-center gap-1">
          {!sidebarOpen && (
            <button
              type="button"
              aria-label="Open sidebar"
              onMouseEnter={() => onPeekSidebar?.()}
              onMouseLeave={() => onPeekSidebarLeave?.()}
              onClick={onToggleSidebar}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Menu className="h-4 w-4" />
            </button>
          )}

          <div className="mr-1 hidden items-center gap-0.5 sm:flex">
            <button
              type="button"
              disabled={!canGoBack}
              aria-label="Navigate back"
              onClick={goBack}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              aria-label="Navigate forward"
              onClick={goForward}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Clickable Breadcrumb Trail */}
          <nav aria-label="Page breadcrumb" className="flex min-w-0 items-center gap-1 text-[13px]">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && (
                    <span aria-hidden="true" className="text-[var(--muted-foreground)]/50">
                      /
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => selectPage(crumb.id)}
                    className={`inline-flex max-w-[180px] items-center gap-1 truncate whitespace-nowrap rounded px-1.5 py-0.5 transition-colors ${
                      isLast
                        ? 'font-medium text-[var(--foreground)]'
                        : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                    }`}
                  >
                    {crumb.icon && (
                      <PageIcon icon={crumb.icon} className="h-3.5 w-3.5 text-xs leading-none" />
                    )}
                    <span className="truncate">{crumb.title || 'Untitled'}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Right Zone: Locked indicator, Edited timestamp, Split-Pane, Find, Favorite star, ••• menu */}
        {activePage && (
          <div className="flex shrink-0 items-center gap-1">
            {activePage.locked && (
              <button
                type="button"
                onClick={() => {
                  updatePage(activePage.id, { locked: false });
                  showToast('Page unlocked');
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2 py-0.5 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <Lock className="h-3 w-3" />
                <span>Locked</span>
              </button>
            )}

            <span className="hidden shrink-0 whitespace-nowrap px-1.5 text-[12px] tabular-nums text-[var(--muted-foreground)] md:inline">
              {formatEditedShort(activePage.updatedAt)}
            </span>

            {onOpenQuickCapture && (
              <button
                type="button"
                aria-label="Quick Capture (Alt+N)"
                title="Quick Capture & Scratchpad (Alt+N)"
                onClick={onOpenQuickCapture}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
              >
                <Zap className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Minimal Local Pomodoro Timer */}
            <div className="relative">
              <button
                type="button"
                aria-label="Pomodoro focus timer"
                aria-expanded={pomoOpen}
                title="Pomodoro focus timer"
                onClick={() => {
                  setMenuOpen(false);
                  setPomoOpen((v) => !v);
                }}
                className={`flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium tabular-nums transition-colors ${
                  pomoRunning
                    ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Timer className="h-3.5 w-3.5" />
                {(pomoRunning || pomoSeconds !== (pomoMode === 'focus' ? 25 * 60 : 5 * 60)) && (
                  <span>{formatPomo(pomoSeconds)}</span>
                )}
              </button>

              {pomoOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setPomoOpen(false)} />
                  <div
                    role="dialog"
                    aria-label="Pomodoro timer controls"
                    className="absolute right-0 top-9 z-50 w-56 rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-3 notion-popover"
                  >
                    <div className="mb-2 flex gap-1 rounded-lg bg-[var(--sidebar-bg)] p-0.5 text-[11px] font-medium">
                      <button
                        type="button"
                        onClick={() => {
                          setPomoRunning(false);
                          setPomoMode('focus');
                          setPomoSeconds(25 * 60);
                        }}
                        className={`flex-1 rounded-md py-1 transition-colors ${
                          pomoMode === 'focus'
                            ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                            : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                        }`}
                      >
                        Focus 25m
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPomoRunning(false);
                          setPomoMode('break');
                          setPomoSeconds(5 * 60);
                        }}
                        className={`flex-1 rounded-md py-1 transition-colors ${
                          pomoMode === 'break'
                            ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                            : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                        }`}
                      >
                        Break 5m
                      </button>
                    </div>
                    <div className="my-2 text-center font-mono text-2xl font-semibold tabular-nums text-[var(--foreground)]">
                      {formatPomo(pomoSeconds)}
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (pomoSeconds === 0) {
                            setPomoSeconds(pomoMode === 'focus' ? 25 * 60 : 5 * 60);
                          }
                          setPomoRunning((r) => !r);
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                      >
                        {pomoRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{pomoRunning ? 'Pause' : 'Start'}</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Reset timer"
                        onClick={() => {
                          setPomoRunning(false);
                          setPomoSeconds(pomoMode === 'focus' ? 25 * 60 : 5 * 60);
                        }}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {onToggleZenMode && activePage.kind === 'page' && (
              <button
                type="button"
                aria-label="Toggle Focus Zen Mode"
                aria-pressed={zenMode}
                title="Focus / Zen Mode (Ctrl+Shift+Z)"
                onClick={onToggleZenMode}
                className={`hidden h-7 w-7 items-center justify-center rounded-md sm:flex transition-colors ${
                  zenMode
                    ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}

            {onToggleSplitPane && (
              <button
                type="button"
                aria-label="Toggle split pane"
                aria-pressed={splitOpen}
                title={splitOpen ? 'Close side-by-side split pane' : 'Open side-by-side split pane'}
                onClick={onToggleSplitPane}
                className={`hidden h-7 w-7 items-center justify-center rounded-md sm:flex transition-colors ${
                  splitOpen
                    ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
              </button>
            )}

            {activePage.kind === 'page' && onOpenFind && (
              <button
                type="button"
                aria-label="Find in page"
                title="Find in page (Ctrl+F)"
                onClick={onOpenFind}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              aria-label={activePage.favorite ? 'Remove from favorites' : 'Add to favorites'}
              onClick={() => updatePage(activePage.id, { favorite: !activePage.favorite })}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Star
                className={`h-4 w-4 ${
                  activePage.favorite ? 'fill-[#EAB308] text-[#EAB308]' : ''
                }`}
              />
            </button>

            <button
              type="button"
              aria-label="Page options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Click-outside backdrop + Page Options Popover */}
      {menuOpen && activePage && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
          <PageOptionsPopover
            page={activePage}
            onClose={() => setMenuOpen(false)}
            onOpenHistory={onOpenHistory}
          />
        </>
      )}
    </header>
  );
});

TopBar.displayName = 'TopBar';
