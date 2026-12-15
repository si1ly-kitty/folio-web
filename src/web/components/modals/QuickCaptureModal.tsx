import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  FilePlus2,
  NotebookPen,
  Send,
  StickyNote,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { useWorkspace } from '../../store/WorkspaceContext';

interface QuickCaptureModalProps {
  open: boolean;
  initialTab?: 'capture' | 'scratchpad';
  onClose: () => void;
}

export const QuickCaptureModal: React.FC<QuickCaptureModalProps> = ({
  open,
  initialTab = 'capture',
  onClose,
}) => {
  const {
    workspace,
    quickCaptureToWorkspace,
    setScratchpadText,
    convertScratchpadToPage,
  } = useWorkspace();

  const [tab, setTab] = useState<'capture' | 'scratchpad'>(initialTab);
  const [mode, setMode] = useState<'note' | 'task'>('task');
  const [captureText, setCaptureText] = useState('');
  const [targetPageId, setTargetPageId] = useState<string>('__daily__');
  const [dueDate, setDueDate] = useState('');
  const [recurrence, setRecurrence] = useState<'' | 'daily' | 'weekly' | 'monthly'>('');
  const [scratchTitle, setScratchTitle] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, initialTab]);

  const targetPages = useMemo(
    () =>
      Object.values(workspace.pages)
        .filter((p) => p.trashedAt === null && p.kind === 'page' && p.databaseId === null)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [workspace.pages]
  );

  const scratchpadText = workspace.scratchpadText ?? '';

  const handleCaptureSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!captureText.trim()) return;
    quickCaptureToWorkspace({
      text: captureText,
      mode,
      targetPageId: targetPageId === '__daily__' ? null : targetPageId,
      dueDate: mode === 'task' ? dueDate : '',
      recurrence: mode === 'task' ? recurrence : '',
    });
    setCaptureText('');
    setDueDate('');
    setRecurrence('');
    onClose();
  };

  const handleSendScratchpadToDaily = () => {
    if (!scratchpadText.trim()) return;
    quickCaptureToWorkspace({
      text: scratchpadText.trim(),
      mode: 'note',
      targetPageId: null,
    });
    setScratchpadText('');
    onClose();
  };

  const handlePromoteScratchpad = () => {
    if (!scratchpadText.trim()) return;
    const created = convertScratchpadToPage(scratchTitle.trim() || undefined);
    if (created) {
      setScratchTitle('');
      setScratchpadText('');
      onClose();
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Quick Capture and Scratchpad"
      className="w-full max-w-[580px]"
    >
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] notion-popover">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
              Quick Capture &amp; Scratchpad
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Quick Capture"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Capture mode"
          className="flex items-center gap-1 border-b border-[var(--border)] px-5 py-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'capture'}
            onClick={() => setTab('capture')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'capture'
                ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
            Quick Capture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'scratchpad'}
            onClick={() => setTab('scratchpad')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'scratchpad'
                ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5 text-amber-500" />
            Scratchpad
            {scratchpadText.trim().length > 0 && (
              <span className="rounded bg-[var(--accent)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                {scratchpadText.trim().split(/\s+/).length}w
              </span>
            )}
          </button>
          <span className="ml-auto text-[11px] text-[var(--muted-foreground)]">
            Alt+N · 100% Offline
          </span>
        </div>

        {tab === 'capture' ? (
          <form onSubmit={handleCaptureSubmit} className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border border-[var(--border)] p-0.5">
                <button
                  type="button"
                  onClick={() => setMode('task')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                    mode === 'task'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  Task
                </button>
                <button
                  type="button"
                  onClick={() => setMode('note')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium ${
                    mode === 'note'
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                  }`}
                >
                  <NotebookPen className="h-3.5 w-3.5" />
                  Note
                </button>
              </div>

              <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                <span>Destination</span>
                <select
                  aria-label="Capture destination"
                  value={targetPageId}
                  onChange={(e) => setTargetPageId(e.target.value)}
                  className="max-w-[200px] rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="__daily__">📅 Today&apos;s Daily Note</option>
                  {targetPages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.icon || '📄'} {p.title || 'Untitled'}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div>
              <label htmlFor="folio-quick-capture-input" className="sr-only">
                Quick capture content
              </label>
              <textarea
                id="folio-quick-capture-input"
                ref={inputRef}
                rows={4}
                value={captureText}
                onChange={(e) => setCaptureText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleCaptureSubmit(e);
                  }
                }}
                placeholder={
                  mode === 'task'
                    ? 'Capture an actionable task… (Ctrl+Enter to save)'
                    : 'Jot a quick thought, snippet, or meeting note… (Ctrl+Enter to save)'
                }
                className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-sm text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            {mode === 'task' && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
                  <span>Due date</span>
                  <input
                    type="date"
                    aria-label="Task due date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[var(--muted-foreground)]">
                  <span>Repeat</span>
                  <select
                    aria-label="Task recurrence"
                    value={recurrence}
                    onChange={(e) =>
                      setRecurrence(e.target.value as '' | 'daily' | 'weekly' | 'monthly')
                    }
                    className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  >
                    <option value="">One-time</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </label>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
              <span className="text-[11px] text-[var(--muted-foreground)]">
                Tip: press <kbd className="rounded border border-[var(--border)] px-1 py-0.5 font-mono text-[10px]">Ctrl+Enter</kbd> to capture immediately
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!captureText.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  <Send className="h-3.5 w-3.5" />
                  Capture {mode === 'task' ? 'Task' : 'Note'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[var(--muted-foreground)]">
                Persistent offline scratchpad — auto-saved to IndexedDB across sessions.
              </p>
              {scratchpadText.trim() && (
                <button
                  type="button"
                  onClick={() => setScratchpadText('')}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-red-500 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>

            <label htmlFor="folio-scratchpad-textarea" className="sr-only">
              Persistent offline scratchpad
            </label>
            <textarea
              id="folio-scratchpad-textarea"
              rows={8}
              value={scratchpadText}
              onChange={(e) => setScratchpadText(e.target.value)}
              placeholder="Draft Markdown notes, paste links, or collect fleeting thoughts…"
              className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
            />

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
              <input
                type="text"
                aria-label="New page title from scratchpad"
                value={scratchTitle}
                onChange={(e) => setScratchTitle(e.target.value)}
                placeholder="Optional page title…"
                className="min-w-[160px] flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                disabled={!scratchpadText.trim()}
                onClick={handleSendScratchpadToDaily}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" />
                Append to Daily Note
              </button>
              <button
                type="button"
                disabled={!scratchpadText.trim()}
                onClick={handlePromoteScratchpad}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Create Page
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
