import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Database, FilePlus2, X } from 'lucide-react';
import type { RichDocNode } from '../../types';
import { extractPlainTextFromDoc } from '../../core/markdownCodec';
import { computeBacklinks } from '../../core/workspaceGraph';
import { EditorBridgeProvider } from '../../editor/EditorBridgeContext';
import { useWorkspace } from '../../store/WorkspaceContext';
import { PageHeader } from './PageHeader';

const NotionEditor = lazy(() =>
  import('../../editor/NotionEditor').then((m) => ({ default: m.NotionEditor }))
);
const DatabaseSurface = lazy(() =>
  import('../database/DatabaseSurface').then((m) => ({ default: m.DatabaseSurface }))
);
const CanvasSurface = lazy(() =>
  import('../canvas/CanvasSurface').then((m) => ({ default: m.CanvasSurface }))
);

interface HeadingOutlineItem {
  level: number;
  text: string;
  index: number;
}

function extractHeadingOutline(doc: RichDocNode | undefined): HeadingOutlineItem[] {
  if (!doc) return [];
  const items: HeadingOutlineItem[] = [];
  const walk = (node: RichDocNode): void => {
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level ?? 1);
      const text = extractPlainTextFromDoc(node).trim() || 'Untitled heading';
      items.push({ level, text, index: items.length });
    }
    if (node.content) {
      for (const child of node.content) walk(child);
    }
  };
  walk(doc);
  return items;
}

const PageBodyFallback: React.FC = () => (
  <div className="space-y-3 py-2" aria-hidden="true">
    <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-hover)]/70" />
    <div className="h-4 w-4/5 animate-pulse rounded bg-[var(--surface-hover)]/70" />
    <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-hover)]/70" />
  </div>
);

interface PageViewProps {
  pageId?: string;
  isSecondaryPane?: boolean;
  onClosePane?: () => void;
  onChangePanePage?: (nextId: string) => void;
  onPromotePane?: () => void;
  findTrigger?: number;
  findReplaceTrigger?: number;
  dbSearchTrigger?: number;
  zenSpotlight?: boolean;
  onScrollChange?: (scrolled: boolean) => void;
}

export const PageView: React.FC<PageViewProps> = ({
  pageId,
  isSecondaryPane = false,
  onClosePane,
  onChangePanePage,
  onPromotePane,
  findTrigger = 0,
  findReplaceTrigger = 0,
  dbSearchTrigger = 0,
  zenSpotlight = false,
  onScrollChange,
}) => {
  const { workspace, workspaceResetEpoch, isHydrating, activePage, updatePage, createPage } =
    useWorkspace();
  const mainRef = useRef<HTMLElement | null>(null);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [activeHeadingIdx, setActiveHeadingIdx] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ nonce: number; pos: 'start' | 'end' }>({
    nonce: 0,
    pos: 'end',
  });

  const targetPage = pageId ? (workspace.pages[pageId] ?? null) : activePage;

  const availablePanePages = useMemo(() => {
    if (!isSecondaryPane) return [];
    return Object.values(workspace.pages)
      .filter((p) => p.trashedAt === null)
      .sort((a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled'));
  }, [isSecondaryPane, workspace.pages]);

  const backlinks = useMemo(
    () => (targetPage ? computeBacklinks(workspace.pages, targetPage.id) : []),
    [workspace.pages, targetPage]
  );

  const headings = useMemo(
    () => (targetPage?.kind === 'page' ? extractHeadingOutline(targetPage.content) : []),
    [targetPage?.kind, targetPage?.content]
  );

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let rafId: number | null = null;
    let lastScrolled = main.scrollTop > 4;
    onScrollChange?.(lastScrolled);
    const updateOnScroll = () => {
      rafId = null;
      const nextScrolled = main.scrollTop > 4;
      if (nextScrolled !== lastScrolled) {
        lastScrolled = nextScrolled;
        onScrollChange?.(nextScrolled);
      }
      if (isSecondaryPane || headings.length < 2) return;
      const pm = editorContainerRef.current?.querySelector('.ProseMirror');
      if (!pm) return;
      const headingEls = pm.querySelectorAll('h1, h2, h3');
      const threshold = main.getBoundingClientRect().top + 96;
      let currentIdx = 0;
      headingEls.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= threshold) {
          currentIdx = i;
        }
      });
      setActiveHeadingIdx(currentIdx);
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateOnScroll);
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      main.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [isHydrating, isSecondaryPane, headings.length, targetPage?.id, onScrollChange]);

  const triggerFocusEditor = useCallback(
    (pos: 'start' | 'end') => {
      if (targetPage?.locked) return;
      setFocusRequest((prev) => ({ nonce: prev.nonce + 1, pos }));
    },
    [targetPage?.locked]
  );

  const scrollToHeading = useCallback((headingIdx: number) => {
    const pm = editorContainerRef.current?.querySelector('.ProseMirror');
    if (!pm) return;
    const headingEls = pm.querySelectorAll('h1, h2, h3');
    const target = headingEls[headingIdx];
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeadingIdx(headingIdx);
    }
  }, []);

  const renderInlineDatabase = useCallback(
    (databaseId: string) => (
      <Suspense fallback={<PageBodyFallback />}>
        <DatabaseSurface
          databaseId={databaseId}
          inline
          readOnly={targetPage?.locked ?? false}
        />
      </Suspense>
    ),
    [targetPage?.locked]
  );

  if (isHydrating) {
    return (
      <main className="flex-1 overflow-y-auto bg-[var(--background)]">
        <div className="mx-auto max-w-[788px] px-6 pt-20 sm:px-10">
          <div className="h-9 w-64 animate-pulse rounded-md bg-[var(--surface-hover)]" />
          <div className="mt-6 space-y-3">
            <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-hover)]/70" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-hover)]/70" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-hover)]/70" />
          </div>
        </div>
      </main>
    );
  }

  if (!targetPage || targetPage.trashedAt !== null) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-[var(--background)] px-6 text-center">
        <div className="max-w-sm space-y-3">
          <h1 className="text-xl font-semibold text-[var(--foreground)]">No page selected</h1>
          <p className="text-sm text-[var(--muted-foreground)]">
            Create a fresh page or multi-view database to start organizing locally.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => createPage({ kind: 'page', title: '' })}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>New page</span>
            </button>
            <button
              type="button"
              onClick={() => createPage({ kind: 'database', title: 'Untitled Database' })}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Database className="h-3.5 w-3.5" />
              <span>New database</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const linkedDbId =
    targetPage.kind === 'database' && typeof targetPage.dbValues._linkedDatabaseId === 'string'
      ? targetPage.dbValues._linkedDatabaseId
      : null;

  const isWide = targetPage.fullWidth || targetPage.kind === 'database';
  const columnWidthClass = isSecondaryPane
    ? isWide
      ? 'max-w-none px-5 sm:px-7'
      : 'max-w-[740px] mx-auto px-5 sm:px-7'
    : isWide
      ? 'max-w-none px-6 sm:px-[96px]'
      : 'max-w-[788px] mx-auto px-6 sm:px-10';

  const ContainerTag = isSecondaryPane ? 'section' : 'main';

  return (
    <EditorBridgeProvider renderInlineDatabase={renderInlineDatabase}>
      <ContainerTag
        ref={mainRef as React.RefObject<HTMLElement>}
        aria-label={isSecondaryPane ? 'Secondary split pane' : undefined}
        className="relative flex-1 min-w-0 overflow-y-auto bg-[var(--background)]"
      >
        {isSecondaryPane && (
          <div
            data-print-hide
            className="sticky top-0 z-20 flex h-9 items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/95 px-3 backdrop-blur-sm"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Split
              </span>
              <select
                aria-label="Secondary pane page"
                value={targetPage.id}
                onChange={(e) => onChangePanePage?.(e.target.value)}
                className="min-w-0 max-w-[260px] flex-1 truncate rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[12px] font-medium text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
              >
                {availablePanePages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title || 'Untitled'}
                    {p.kind === 'database' ? ' (DB)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {onPromotePane && (
                <button
                  type="button"
                  onClick={onPromotePane}
                  title="Open in main pane"
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <ArrowUpRight className="h-3 w-3" />
                  <span>Open in main</span>
                </button>
              )}
              {onClosePane && (
                <button
                  type="button"
                  aria-label="Close split pane"
                  onClick={onClosePane}
                  className="flex h-6 w-6 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {targetPage.kind === 'canvas' ? (
          <div className="h-full min-h-0 flex-1">
            <Suspense fallback={<PageBodyFallback />}>
              <CanvasSurface page={targetPage} />
            </Suspense>
          </div>
        ) : (
        <>
        {/* Single-sheet unified Notion scroll: Cover -> Icon -> Title -> Properties -> Backlinks -> Body */}
        <PageHeader
          page={targetPage}
          backlinks={backlinks}
          onTitleEnter={() => triggerFocusEditor('start')}
        />

        {/* Notion Signature Right-Margin Heading Tick Outline */}
        {!isSecondaryPane && headings.length >= 2 && (
          <div
            data-print-hide
            onMouseEnter={() => setOutlineOpen(true)}
            onMouseLeave={() => setOutlineOpen(false)}
            className="fixed right-4 top-28 z-20 hidden xl:block"
          >
            <div className="flex flex-col items-end gap-2 py-2 pl-4 pr-1">
              {headings.slice(0, 14).map((h) => {
                const isActive = h.index === activeHeadingIdx;
                return (
                  <button
                    key={h.index}
                    type="button"
                    aria-label={`Jump to ${h.text}`}
                    onFocus={() => setOutlineOpen(true)}
                    onClick={() => scrollToHeading(h.index)}
                    style={{ width: h.level === 1 ? 18 : h.level === 2 ? 13 : 9 }}
                    className={`h-[2px] rounded-full transition-colors ${
                      isActive
                        ? 'bg-[var(--foreground)]'
                        : 'bg-[var(--muted-foreground)]/35 hover:bg-[var(--foreground)]'
                    }`}
                  />
                );
              })}
            </div>

            {outlineOpen && (
              <div className="absolute right-0 top-0 w-56 max-h-[60vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-2 notion-popover">
                <div className="mb-1 px-2 text-[11px] font-semibold tracking-tight text-[var(--muted-foreground)]">
                  On this page
                </div>
                <div className="space-y-0.5">
                  {headings.map((h) => {
                    const isActive = h.index === activeHeadingIdx;
                    return (
                      <button
                        key={h.index}
                        type="button"
                        onClick={() => {
                          scrollToHeading(h.index);
                          setOutlineOpen(false);
                        }}
                        style={{ paddingLeft: `${8 + (h.level - 1) * 10}px` }}
                        className={`block w-full truncate rounded px-2 py-1 text-left text-[12px] transition-colors ${
                          isActive
                            ? 'bg-[var(--surface-hover)] font-medium text-[var(--foreground)]'
                            : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                        }`}
                      >
                        {h.text}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {linkedDbId ? (
          <div className={`${columnWidthClass} mt-5 pb-[30vh]`}>
            <Suspense fallback={<PageBodyFallback />}>
              <DatabaseSurface
                databaseId={linkedDbId}
                readOnly={targetPage.locked}
                searchTrigger={dbSearchTrigger}
              />
            </Suspense>
          </div>
        ) : (
          <div
            ref={editorContainerRef}
            className={`${columnWidthClass} mt-4${zenSpotlight ? ' zen-spotlight' : ''}`}
          >
            <Suspense fallback={<PageBodyFallback />}>
              <NotionEditor
                key={`${isSecondaryPane ? 'split' : 'main'}-${targetPage.id}-${workspaceResetEpoch}`}
                pageId={targetPage.id}
                content={targetPage.content}
                readOnly={targetPage.locked}
                fontStyle={targetPage.fontStyle}
                smallText={targetPage.smallText}
                focusTrigger={focusRequest.nonce}
                focusPosition={focusRequest.pos}
                findTrigger={findTrigger}
                findReplaceTrigger={findReplaceTrigger}
                onChange={(nextDoc) => updatePage(targetPage.id, { content: nextDoc })}
              />
            </Suspense>
            {/* Signature Notion 30vh clickable bottom breathing space */}
            <div
              role="presentation"
              onClick={() => triggerFocusEditor('end')}
              className={`h-[30vh] w-full ${targetPage.locked ? 'cursor-default' : 'cursor-text'}`}
            />
          </div>
        )}
        </>
        )}
      </ContainerTag>
    </EditorBridgeProvider>
  );
};
