import React, { useEffect, useMemo, useState } from 'react';
import { Camera, Clock, History, RotateCcw, Trash2, X } from 'lucide-react';
import type { PageRecord, PageSnapshot } from '../../types';
import {
  computeLineDiff,
  deletePageSnapshot,
  listPageSnapshots,
} from '../../core/historyEngine';
import { exportPageToMarkdown } from '../../core/markdownCodec';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface VersionHistoryModalProps {
  open: boolean;
  page: PageRecord | null;
  onClose: () => void;
}

export const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({
  open,
  page,
  onClose,
}) => {
  const { savePageSnapshotNow, restorePageSnapshot, showToast } = useWorkspace();
  const [snapshots, setSnapshots] = useState<PageSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSnapshots = async (pageId: string) => {
    setLoading(true);
    try {
      const list = await listPageSnapshots(pageId);
      setSnapshots(list);
      setSelectedId((prev) =>
        prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? null)
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !page) return;
    void loadSnapshots(page.id);
  }, [open, page?.id]);

  const selectedSnapshot = useMemo(
    () => snapshots.find((s) => s.id === selectedId) ?? null,
    [snapshots, selectedId]
  );

  const currentMarkdown = useMemo(
    () => (page ? exportPageToMarkdown(page) : ''),
    [page]
  );

  const diffLines = useMemo(() => {
    if (!selectedSnapshot || !page) return [];
    const snapshotMarkdown = exportPageToMarkdown({
      ...page,
      title: selectedSnapshot.title,
      icon: selectedSnapshot.icon,
      content: selectedSnapshot.content,
      pageProperties: selectedSnapshot.pageProperties,
    });
    return computeLineDiff(snapshotMarkdown, currentMarkdown);
  }, [selectedSnapshot, page, currentMarkdown]);

  if (!open || !page) return null;

  const addedCount = diffLines.filter((l) => l.kind === 'added').length;
  const removedCount = diffLines.filter((l) => l.kind === 'removed').length;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Local version history"
      className="w-full max-w-[820px] overflow-hidden rounded-xl bg-[var(--popover-bg)] notion-popover"
    >
      <div className="flex max-h-[86vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
                Version History — {page.title || 'Untitled'}
              </h2>
              <p className="text-[11.5px] text-[var(--muted-foreground)]">
                Automatic local snapshots stored privately in IndexedDB.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await savePageSnapshotNow(page.id, 'Manual checkpoint');
                await loadSnapshots(page.id);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Save snapshot</span>
            </button>
            <button
              type="button"
              aria-label="Close version history"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body: Left Snapshot List + Right Diff Preview */}
        <div className="grid min-h-[380px] flex-1 grid-cols-1 overflow-hidden sm:grid-cols-[240px_1fr]">
          {/* Snapshot List */}
          <div className="overflow-y-auto border-b border-[var(--border)] bg-[var(--sidebar-bg)]/50 p-2 sm:border-b-0 sm:border-r">
            {loading ? (
              <div className="p-4 text-xs text-[var(--muted-foreground)]">Loading snapshots...</div>
            ) : snapshots.length === 0 ? (
              <div className="p-4 text-center text-xs text-[var(--muted-foreground)]">
                No snapshots yet for this page. Click <strong>Save snapshot</strong> above or keep
                editing to capture automatic checkpoints.
              </div>
            ) : (
              <div className="space-y-1">
                {snapshots.map((snap) => {
                  const active = snap.id === selectedId;
                  return (
                    <div
                      key={snap.id}
                      className={`group/snap flex items-start justify-between gap-1 rounded-md px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-[var(--accent)]/12 text-[var(--foreground)]'
                          : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(snap.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--foreground)]">
                          <Clock className="h-3 w-3 shrink-0 text-[var(--muted-foreground)]" />
                          <span className="truncate">
                            {new Date(snap.createdAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                          <span>{snap.label || 'Auto-save'}</span>
                          <span>·</span>
                          <span className="tabular-nums">{snap.wordCount} words</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label="Delete snapshot"
                        onClick={async () => {
                          await deletePageSnapshot(snap.id, page.id);
                          await loadSnapshots(page.id);
                          showToast('Snapshot deleted');
                        }}
                        className="rounded p-1 text-[var(--muted-foreground)] opacity-0 group-hover/snap:opacity-100 hover:text-[#D44C47]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Line-by-Line Diff Preview */}
          <div className="flex flex-col overflow-hidden bg-[var(--background)]">
            {selectedSnapshot ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2 text-xs">
                  <div className="flex items-center gap-2 text-[var(--muted-foreground)]">
                    <span>Comparing snapshot vs. current</span>
                    <span className="rounded bg-[#EDF3EC] px-1.5 py-0.5 font-mono text-[11px] text-[#448361] dark:bg-[#24372B] dark:text-[#6BB58B]">
                      +{addedCount}
                    </span>
                    <span className="rounded bg-[#FDEBEC] px-1.5 py-0.5 font-mono text-[11px] text-[#D44C47] dark:bg-[#482828] dark:text-[#FF7369]">
                      -{removedCount}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      restorePageSnapshot(page.id, selectedSnapshot);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--background)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restore this version</span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3 font-mono text-[11.5px] leading-relaxed">
                  {diffLines.map((line, idx) => (
                    <div
                      key={idx}
                      className={`whitespace-pre-wrap break-words rounded px-2 py-0.5 ${
                        line.kind === 'added'
                          ? 'bg-[#EDF3EC] text-[#2F6A49] dark:bg-[#24372B]/80 dark:text-[#86CFA4]'
                          : line.kind === 'removed'
                          ? 'bg-[#FDEBEC] text-[#B83B36] line-through opacity-85 dark:bg-[#482828]/80 dark:text-[#FF8D85]'
                          : 'text-[var(--muted-foreground)]'
                      }`}
                    >
                      <span className="mr-2 inline-block w-3 select-none opacity-60">
                        {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                      </span>
                      {line.text || ' '}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--muted-foreground)]">
                Select a snapshot on the left to inspect its diff or restore it.
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
};
