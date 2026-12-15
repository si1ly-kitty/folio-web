import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Clock,
  Copy,
  Download,
  FileUp,
  FolderOpen,
  HardDrive,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { WorkspaceBackupEntry } from '../../types';
import {
  buildBulkImportFromEntries,
  extractFilesFromZipBytes,
  type BulkImportResult,
  type ImportedFileEntry,
} from '../../core/bulkImporter';
import {
  deleteRotatedBackupSnapshot,
  exportWorkspaceWithAssetsAsJsonFile,
  listRotatedBackupSnapshots,
  parseWorkspaceBackupImport,
  triggerFileDownload,
} from '../../core/storage';
import {
  decryptVaultPayload,
  encryptVaultPayload,
  isEncryptedVaultEnvelope,
} from '../../core/vaultCrypto';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface LocalSyncModalProps {
  open: boolean;
  onClose: () => void;
}

export const LocalSyncModal: React.FC<LocalSyncModalProps> = ({ open, onClose }) => {
  const {
    workspace,
    vaultEncrypted,
    importWorkspaceData,
    importMarkdownText,
    importBulkResult,
    enableVaultEncryption,
    disableVaultEncryption,
    lockVault,
    resetDemoWorkspace,
    localSyncSupported,
    localSyncFolderName,
    lastSyncedAt,
    nativePlatformInfo,
    connectLocalFolder,
    syncLocalFolderNow,
    setAutoBackupEnabled,
    takeManualBackupSnapshot,
    restoreBackupSnapshot,
    showToast,
  } = useWorkspace();

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const mdInputRef = useRef<HTMLInputElement | null>(null);
  const bulkInputRef = useRef<HTMLInputElement | null>(null);
  const encInputRef = useRef<HTMLInputElement | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showKdeDesktop, setShowKdeDesktop] = useState(false);
  const [copiedDesktop, setCopiedDesktop] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<BulkImportResult | null>(null);
  const [bulkDragging, setBulkDragging] = useState(false);
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [pendingEncryptedText, setPendingEncryptedText] = useState<string | null>(null);
  const [decryptPassphrase, setDecryptPassphrase] = useState('');
  const [backupEntries, setBackupEntries] = useState<WorkspaceBackupEntry[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void listRotatedBackupSnapshots().then((list) => {
      if (active) setBackupEntries(list);
    });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const appOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'http://localhost:3000';

  const kdeDesktopSnippet = `[Desktop Entry]
Name=Folio
Comment=Offline Notion-style Workspace
Exec=chromium --app=${appOrigin} --class=FolioWorkspace --ozone-platform-hint=auto
Terminal=false
Type=Application
Categories=Office;Utility;
StartupWMClass=FolioWorkspace`;

  const activePageCount = Object.values(workspace.pages).filter((p) => p.trashedAt === null).length;
  const dbCount = Object.keys(workspace.databases).length;

  const handleConnectFolder = async () => {
    setErrorMsg(null);
    setSyncBusy(true);
    try {
      await connectLocalFolder();
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setErrorMsg(err.message);
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setErrorMsg(null);
    setSyncBusy(true);
    try {
      await syncLocalFolderNow();
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setErrorMsg(err.message);
      }
    } finally {
      setSyncBusy(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const { workspace: validated, assets } = parseWorkspaceBackupImport(text);
      await importWorkspaceData(validated, assets);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import JSON backup.');
    }
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setErrorMsg(null);
    try {
      for (const file of files) {
        const text = await file.text();
        importMarkdownText(file.name, text);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import Markdown file.');
    }
  };

  const processBulkFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    try {
      const entries: ImportedFileEntry[] = [];
      let zipSkipped = 0;
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.zip')) {
          const buf = new Uint8Array(await file.arrayBuffer());
          const extracted = extractFilesFromZipBytes(buf);
          entries.push(...extracted.entries);
          zipSkipped += extracted.skippedCount;
        } else if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.csv') || lower.endsWith('.txt')) {
          const text = await file.text();
          entries.push({ path: file.webkitRelativePath || file.name, text });
        }
      }
      if (entries.length === 0) {
        setErrorMsg('Drop a Notion .zip export or Obsidian .md / .csv files.');
        return;
      }
      const sourceLabel = files.length === 1 ? files[0].name : `${files.length} files`;
      const result = buildBulkImportFromEntries(entries, sourceLabel);
      setBulkPreview({ ...result, skippedCount: result.skippedCount + zipSkipped });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read archive.');
    }
  };

  const handleEncryptedBackupExport = async () => {
    setErrorMsg(null);
    if (vaultPassphrase.length < 6) {
      setErrorMsg('Enter a passphrase of at least 6 characters to encrypt the export.');
      return;
    }
    setVaultBusy(true);
    try {
      const envelope = await encryptVaultPayload(JSON.stringify(workspace), vaultPassphrase);
      const ok = await triggerFileDownload(
        'folio-backup.folio-encrypted.json',
        JSON.stringify(envelope, null, 2),
        'application/json;charset=utf-8'
      );
      if (ok) showToast('Exported AES-256-GCM encrypted backup');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Encryption failed.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleEncryptedFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    const text = await file.text();
    try {
      const parsed = JSON.parse(text);
      if (!isEncryptedVaultEnvelope(parsed)) {
        setErrorMsg('Selected file is not an encrypted Folio vault archive.');
        return;
      }
      setPendingEncryptedText(text);
      setDecryptPassphrase('');
    } catch {
      setErrorMsg('Invalid JSON in encrypted vault file.');
    }
  };

  const handleDecryptAndImport = async () => {
    if (!pendingEncryptedText) return;
    setErrorMsg(null);
    setVaultBusy(true);
    try {
      const envelope = JSON.parse(pendingEncryptedText);
      const plainJson = await decryptVaultPayload(envelope, decryptPassphrase);
      const { workspace: validated, assets } = parseWorkspaceBackupImport(plainJson);
      await importWorkspaceData(validated, assets);
      setPendingEncryptedText(null);
      setDecryptPassphrase('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to decrypt vault.');
    } finally {
      setVaultBusy(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Local sync and backup"
      className="w-full max-w-[580px]"
    >
      <div className="w-full max-h-[90vh] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] notion-popover">
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportJson}
          className="hidden"
        />
        <input
          ref={mdInputRef}
          type="file"
          accept=".md,.markdown,.txt"
          multiple
          onChange={handleImportMarkdown}
          className="hidden"
        />
        <input
          ref={bulkInputRef}
          type="file"
          accept=".zip,.md,.markdown,.csv"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            void processBulkFiles(files);
          }}
          className="hidden"
        />
        <input
          ref={encInputRef}
          type="file"
          accept=".json,.folio-encrypted.json,application/json"
          onChange={handleEncryptedFilePick}
          className="hidden"
        />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--foreground)]">
              Local Storage &amp; Sync
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              100% offline. All data lives privately on your device — no accounts or servers.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close local storage modal"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {errorMsg && (
            <div className="rounded-lg border border-[#D44C47]/40 bg-[#FDEBEC] px-3 py-2 text-xs text-[#D44C47] dark:bg-[#3A2222] dark:text-[#FF7369]">
              {errorMsg}
            </div>
          )}

          {/* Primary Local Storage Summary */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--foreground)]">
                <HardDrive className="h-4 w-4 text-[var(--muted-foreground)]" />
                <span>
                  {nativePlatformInfo
                    ? 'Native C++20 / Qt 6 Disk Storage'
                    : 'Browser IndexedDB Auto-Save'}
                </span>
              </div>
              <span className="text-[11.5px] tabular-nums text-[var(--muted-foreground)]">
                {activePageCount} pages · {dbCount} databases
              </span>
            </div>
            {nativePlatformInfo ? (
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Atomically saved directly to disk via Qt{' '}
                <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">
                  QSaveFile
                </code>{' '}
                at{' '}
                <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px] break-all">
                  {nativePlatformInfo.workspaceDir}
                </code>
                .
              </p>
            ) : (
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Decoupled multi-store IndexedDB (
                <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">pages</code>,{' '}
                <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">databases</code>,{' '}
                <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">assets</code>
                ) persists only edited records on a 300ms debounce, storing images as binary Blobs offline.
              </p>
            )}
          </div>

          {/* Local Folder Sync (File System Access API) */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--foreground)]">
                <FolderOpen className="h-4 w-4 text-[var(--muted-foreground)]" />
                <span>Local Folder Mirror</span>
              </div>
              {localSyncFolderName && (
                <span className="rounded bg-[var(--surface-hover)] px-2 py-0.5 font-mono text-[11px] text-[var(--foreground)]">
                  {localSyncFolderName}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Mirror your workspace directly to a folder on disk as clean Markdown (
              <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">.md</code>
              ) files plus a lossless{' '}
              <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">
                .folio-workspace.json
              </code>{' '}
              snapshot.
            </p>

            {localSyncSupported ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={handleConnectFolder}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{localSyncFolderName ? 'Change folder' : 'Choose local folder'}</span>
                </button>
                {localSyncFolderName && (
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={handleSyncNow}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                    <span>Sync now</span>
                  </button>
                )}
                {lastSyncedAt && (
                  <span className="text-[11px] tabular-nums text-[var(--muted-foreground)]">
                    Last synced{' '}
                    {new Date(lastSyncedAt).toLocaleTimeString(undefined, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>
            ) : (
              <p className="mt-2 rounded bg-[var(--sidebar-bg)] px-2.5 py-1.5 text-[11.5px] text-[var(--muted-foreground)]">
                Direct folder picker requires a Chromium-based browser in a top-level window. Use
                universal JSON &amp; Markdown export/import below in any browser.
              </p>
            )}
          </div>

          {/* Portable JSON & Markdown Backup/Import */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={async () => {
                const ok = await exportWorkspaceWithAssetsAsJsonFile(workspace);
                if (ok) showToast('Exported workspace JSON backup');
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import JSON</span>
            </button>

            <button
              type="button"
              onClick={() => mdInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Import .md</span>
            </button>
          </div>

          {/* Automatic Local Backup Rotation Ring */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--foreground)]">
                <Clock className="h-4 w-4 text-[var(--accent)]" />
                <span>Automatic Backup Rotation</span>
                <span className="rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 text-[10.5px] tabular-nums text-[var(--muted-foreground)]">
                  {backupEntries.length}/8 snapshots
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--muted-foreground)]">
                  <input
                    type="checkbox"
                    aria-label="Enable automatic backup rotation"
                    checked={workspace.autoBackupEnabled !== false}
                    onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span>Auto</span>
                </label>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={async () => {
                    setBackupBusy(true);
                    try {
                      await takeManualBackupSnapshot();
                      const refreshed = await listRotatedBackupSnapshots();
                      setBackupEntries(refreshed);
                    } finally {
                      setBackupBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3 w-3 ${backupBusy ? 'animate-spin' : ''}`} />
                  <span>Take Snapshot Now</span>
                </button>
              </div>
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">
              Automatically rotates up to 8 local IndexedDB recovery points every 5 minutes of editing.
            </p>
            {backupEntries.length > 0 ? (
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                {backupEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--foreground)]">
                        <span>
                          {new Date(entry.createdAt).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span className="rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-[var(--muted-foreground)]">
                          {entry.reason}
                        </span>
                      </div>
                      <div className="text-[11px] tabular-nums text-[var(--muted-foreground)]">
                        {entry.pageCount} pages · {entry.databaseCount} DBs ·{' '}
                        {Math.max(1, Math.round(entry.sizeBytes / 1024))} KB
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={backupBusy}
                        onClick={async () => {
                          setBackupBusy(true);
                          try {
                            await restoreBackupSnapshot(entry);
                            onClose();
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error ? err.message : 'Failed to restore backup.'
                            );
                          } finally {
                            setBackupBusy(false);
                          }
                        }}
                        className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        aria-label={`Download backup from ${new Date(entry.createdAt).toLocaleTimeString()}`}
                        onClick={() => {
                          const stamp = new Date(entry.createdAt)
                            .toISOString()
                            .slice(0, 16)
                            .replace(/[:T]/g, '-');
                          void triggerFileDownload(
                            `folio-snapshot-${stamp}.json`,
                            entry.payloadJson,
                            'application/json;charset=utf-8'
                          );
                        }}
                        className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete backup ${entry.id}`}
                        onClick={async () => {
                          const next = await deleteRotatedBackupSnapshot(entry.id);
                          setBackupEntries(next);
                        }}
                        className="rounded p-1 text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
                No local rotation snapshots recorded yet. Click &ldquo;Take Snapshot Now&rdquo; to save your first recovery point.
              </div>
            )}
          </div>

          {/* Notion ZIP & Obsidian Bulk Importer */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setBulkDragging(true);
            }}
            onDragLeave={() => setBulkDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setBulkDragging(false);
              void processBulkFiles(Array.from(e.dataTransfer.files));
            }}
            className={`rounded-lg border p-3.5 transition-colors ${
              bulkDragging
                ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                : 'border-[var(--border)] bg-[var(--background)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--foreground)]">
                <Archive className="h-4 w-4 text-[var(--accent)]" />
                <span>Notion ZIP &amp; Obsidian Bulk Importer</span>
              </div>
              <button
                type="button"
                onClick={() => bulkInputRef.current?.click()}
                className="rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                Choose .zip / .md / .csv
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Drag &amp; drop a Notion Export ZIP or Obsidian vault files. Automatically strips Notion
              UUID suffixes, builds nested folder trees, converts CSVs to multi-view databases, and
              rewires <code className="rounded bg-[var(--sidebar-bg)] px-1 font-mono text-[11px]">[[wikilinks]]</code>.
            </p>
            {bulkPreview && (
              <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[var(--foreground)]">
                    Ready to import: {bulkPreview.pages.length} page{bulkPreview.pages.length === 1 ? '' : 's'} ·{' '}
                    {bulkPreview.databases.length} database{bulkPreview.databases.length === 1 ? '' : 's'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBulkPreview(null)}
                      className="rounded px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        importBulkResult(bulkPreview);
                        setBulkPreview(null);
                        onClose();
                      }}
                      className="rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent-hover)]"
                    >
                      Import now
                    </button>
                  </div>
                </div>
                {bulkPreview.skippedCount > 0 && (
                  <p className="mt-1 text-[11px] text-[#CB912F]">
                    Skipped {bulkPreview.skippedCount} unsupported or unsafe path entr{bulkPreview.skippedCount === 1 ? 'y' : 'ies'}.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Zero-Knowledge Local Vault Encryption (AES-256-GCM) */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--foreground)]">
                {vaultEncrypted ? (
                  <ShieldCheck className="h-4 w-4 text-[#448361]" />
                ) : (
                  <Shield className="h-4 w-4 text-[var(--muted-foreground)]" />
                )}
                <span>Zero-Knowledge Vault Encryption</span>
              </div>
              <span
                className={`rounded px-2 py-0.5 text-[10.5px] font-medium ${
                  vaultEncrypted
                    ? 'bg-[#EDF3EC] text-[#448361] dark:bg-[#24372B] dark:text-[#6BB58B]'
                    : 'bg-[var(--sidebar-bg)] text-[var(--muted-foreground)]'
                }`}
              >
                {vaultEncrypted ? 'AES-256-GCM Active' : 'Unencrypted local'}
              </span>
            </div>
            <p className="text-xs text-[var(--muted-foreground)]">
              Uses Web Crypto <code className="rounded bg-[var(--sidebar-bg)] px-1 font-mono text-[11px]">PBKDF2-SHA256</code> (250k
              iterations) + <code className="rounded bg-[var(--sidebar-bg)] px-1 font-mono text-[11px]">AES-256-GCM</code>. Your
              passphrase stays strictly in memory.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-[180px] flex-1 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1.5">
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]" />
                <input
                  type="password"
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  placeholder="Passphrase (min 6 chars)..."
                  aria-label="Vault encryption passphrase"
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--foreground)] focus:outline-none"
                />
              </div>
              {!vaultEncrypted ? (
                <button
                  type="button"
                  disabled={vaultBusy || vaultPassphrase.length < 6}
                  onClick={async () => {
                    setErrorMsg(null);
                    setVaultBusy(true);
                    try {
                      await enableVaultEncryption(vaultPassphrase);
                      setVaultPassphrase('');
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to enable encryption.');
                    } finally {
                      setVaultBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--foreground)] px-2.5 py-1.5 text-xs font-medium text-[var(--background)] hover:opacity-90 disabled:opacity-45"
                >
                  <Lock className="h-3 w-3" />
                  <span>Enable Vault Lock</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={async () => {
                      await lockVault();
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                  >
                    <Lock className="h-3 w-3" />
                    <span>Lock Now</span>
                  </button>
                  <button
                    type="button"
                    disabled={vaultBusy || vaultPassphrase.length < 6}
                    onClick={async () => {
                      setErrorMsg(null);
                      setVaultBusy(true);
                      try {
                        await disableVaultEncryption(vaultPassphrase);
                        setVaultPassphrase('');
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Incorrect passphrase.');
                      } finally {
                        setVaultBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-45"
                  >
                    <Unlock className="h-3 w-3" />
                    <span>Disable Lock</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={vaultBusy}
                onClick={() => void handleEncryptedBackupExport()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <Download className="h-3 w-3" />
                <span>Export Encrypted Backup</span>
              </button>
              <button
                type="button"
                disabled={vaultBusy}
                onClick={() => encInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <Upload className="h-3 w-3" />
                <span>Import Encrypted Backup</span>
              </button>
            </div>

            {pendingEncryptedText && (
              <div className="flex items-center gap-2 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/8 p-2">
                <input
                  type="password"
                  autoFocus
                  value={decryptPassphrase}
                  onChange={(e) => setDecryptPassphrase(e.target.value)}
                  placeholder="Enter archive passphrase..."
                  className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={vaultBusy || !decryptPassphrase}
                  onClick={() => void handleDecryptAndImport()}
                  className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  Decrypt &amp; Import
                </button>
              </div>
            )}
          </div>

          {/* Fedora KDE Plasma 6 / Wayland Standalone Launcher (.desktop) — browser mode only */}
          {!nativePlatformInfo && (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
            <button
              type="button"
              onClick={() => setShowKdeDesktop((v) => !v)}
              className="flex w-full items-center justify-between text-left text-[12.5px] font-medium text-[var(--foreground)]"
            >
              <span className="inline-flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                <span>Fedora KDE / Wayland Standalone Launcher (.desktop)</span>
              </span>
              <span className="text-[11px] text-[var(--muted-foreground)]">
                {showKdeDesktop ? 'Hide' : 'Show'}
              </span>
            </button>
            {showKdeDesktop && (
              <div className="mt-2.5 space-y-2">
                <p className="text-[11.5px] text-[var(--muted-foreground)]">
                  Save to{' '}
                  <code className="rounded bg-[var(--sidebar-bg)] px-1 py-0.5 font-mono text-[11px]">
                    ~/.local/share/applications/folio.desktop
                  </code>{' '}
                  to pin Folio to your Plasma 6 Task Manager as a chromeless app window.
                </p>
                <div className="relative rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] p-2.5">
                  <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[var(--foreground)]">
                    {kdeDesktopSnippet}
                  </pre>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard) {
                        void navigator.clipboard.writeText(kdeDesktopSnippet);
                      }
                      setCopiedDesktop(true);
                      showToast('Copied .desktop launcher snippet');
                      window.setTimeout(() => setCopiedDesktop(false), 1800);
                    }}
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11px] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    {copiedDesktop ? (
                      <Check className="h-3 w-3 text-[#448361]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedDesktop ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Reset Demo Workspace */}
          <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
            <span className="text-xs text-[var(--muted-foreground)]">
              Restore starter pages &amp; roadmap database
            </span>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset workspace</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    resetDemoWorkspace();
                    setConfirmReset(false);
                    onClose();
                  }}
                  className="rounded bg-[#D44C47] px-2.5 py-1 text-xs font-medium text-white hover:opacity-90"
                >
                  Confirm reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
};
