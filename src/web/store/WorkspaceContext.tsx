import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CustomCssSnippet,
  CustomSlashCommand,
  DatabaseAutomationRule,
  DatabaseButtonMacro,
  DatabaseColumn,
  DatabaseRowTemplate,
  DatabaseSchema,
  DatabaseView,
  DatabaseViewType,
  PageRecord,
  PageSnapshot,
  PropertyType,
  PropertyValue,
  RichDocNode,
  SyncedBlockRecord,
  ThemeMode,
  ThemePreset,
  WorkspaceBackupEntry,
  WorkspaceData,
} from '../types';
import { applyDatabaseAutomations } from '../core/automationEngine';
import type { BulkImportResult } from '../core/bulkImporter';
import { reviewFlashcardSM2, type SM2Quality } from '../core/flashcardEngine';
import { createSnapshotFromPage, savePageSnapshot } from '../core/historyEngine';
import { executeDatabaseMacro } from '../core/macroEngine';
import { extractWikilinkTargets, importMarkdownToPageDraft } from '../core/markdownCodec';
import { createSeedWorkspace } from '../core/seedWorkspace';
import {
  compileEnabledCssSnippets,
  normalizeCustomSlashCommand,
  STARTER_CSS_SNIPPETS,
} from '../core/snippetSandbox';
import { formatLocalIsoDate, toggleTaskInDoc } from '../core/taskHubEngine';
import {
  isQtDesktopEnvironment,
  qtChooseSyncFolder,
  qtGetPlatformInfo,
  qtMirrorMarkdownFiles,
  qtNotifyThemeChanged,
  qtSubscribeSystemTheme,
  type QtNativePlatformInfo,
} from '../core/nativeBridge';
import {
  buildMarkdownMirrorMap,
  clearEncryptedVaultEnvelope,
  clearPlaintextWorkspaceStorage,
  collectReferencedAssetBackups,
  type DirectoryHandleLike,
  isLocalFolderSyncSupported,
  loadEncryptedVaultEnvelope,
  loadPersistedSyncDirHandle,
  loadWorkspaceFromIndexedDb,
  parseWorkspaceBackupImport,
  pickLocalSyncDirectory,
  pruneUnusedAssets,
  restoreAssetsFromBackup,
  saveEncryptedVaultEnvelope,
  savePersistedSyncDirHandle,
  saveRotatedBackupSnapshot,
  saveWorkspaceDeltaToIndexedDb,
  saveWorkspaceToIndexedDb,
  syncWorkspaceToDirectory,
  type WorkspaceAssetBackupEntry,
} from '../core/storage';
import { decryptVaultPayload, encryptVaultPayload } from '../core/vaultCrypto';
import type { WorkspaceTemplate } from '../core/templates';
import { collectDescendantIds, reparentOrReorderPage, type TreeDropPosition } from '../core/workspaceGraph';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function updateWikilinkTitlesInDoc(
  doc: RichDocNode,
  targetPageId: string,
  nextTitle: string
): RichDocNode {
  let changed = false;
  const walk = (node: RichDocNode): RichDocNode => {
    let nextAttrs = node.attrs;
    if (
      node.type === 'wikilink' &&
      node.attrs?.pageId === targetPageId &&
      node.attrs.title !== nextTitle
    ) {
      changed = true;
      nextAttrs = { ...node.attrs, title: nextTitle };
    }
    let nextContent = node.content;
    if (node.content) {
      let childChanged = false;
      const mapped = node.content.map((child) => {
        const res = walk(child);
        if (res !== child) childChanged = true;
        return res;
      });
      if (childChanged) {
        changed = true;
        nextContent = mapped;
      }
    }
    if (nextAttrs === node.attrs && nextContent === node.content) return node;
    return { ...node, attrs: nextAttrs, content: nextContent };
  };
  const updated = walk(doc);
  return changed ? updated : doc;
}

const DISCRETE_PAGE_UNDO_KEYS: Array<keyof PageRecord> = [
  'icon',
  'cover',
  'favorite',
  'locked',
  'fontStyle',
  'smallText',
  'fullWidth',
  'pageProperties',
];

function collectInlineDbIdsFromDoc(doc: RichDocNode | undefined, out = new Set<string>()): Set<string> {
  if (!doc) return out;
  if (doc.type === 'inlineDatabase' && typeof doc.attrs?.databaseId === 'string' && doc.attrs.databaseId) {
    out.add(doc.attrs.databaseId);
  }
  if (doc.content) {
    for (const child of doc.content) {
      collectInlineDbIdsFromDoc(child, out);
    }
  }
  return out;
}

function remapInlineDbIdsInDoc(doc: RichDocNode, idMap: Map<string, string>): RichDocNode {
  const cloned = structuredClone(doc);
  const walk = (node: RichDocNode): void => {
    if (node.type === 'inlineDatabase' && typeof node.attrs?.databaseId === 'string') {
      const mapped = idMap.get(node.attrs.databaseId);
      if (mapped) {
        node.attrs = { ...node.attrs, databaseId: mapped };
      }
    }
    if (node.content) {
      for (const child of node.content) walk(child);
    }
  };
  walk(cloned);
  return cloned;
}

export interface CreatePageOptions {
  parentId?: string | null;
  kind?: 'page' | 'database' | 'canvas';
  title?: string;
  icon?: string;
  templateId?: string;
  template?: WorkspaceTemplate;
  selectAfter?: boolean;
}

export interface ToastNotification {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface WorkspaceActionsValue {
  setSidePeekPageId: (pageId: string | null) => void;
  goBack: () => void;
  goForward: () => void;
  selectPage: (pageId: string) => void;
  movePage: (draggedId: string, targetId: string, position: TreeDropPosition) => void;
  movePageStep: (pageId: string, direction: 'up' | 'down' | 'root') => void;
  renameWorkspace: (name: string) => void;
  createPage: (opts?: CreatePageOptions) => string;
  createInlineDatabase: (hostPageId: string, title?: string) => string;
  updatePage: (pageId: string, patch: Partial<PageRecord>) => void;
  duplicatePage: (pageId: string, opts?: { selectAfter?: boolean }) => string | null;
  trashPage: (pageId: string) => void;
  trashPages: (pageIds: string[]) => void;
  restorePage: (pageId: string) => void;
  deletePagePermanently: (pageId: string) => void;
  emptyTrash: () => void;
  undoWorkspace: () => void;
  redoWorkspace: () => void;
  updateDatabaseSchema: (databaseId: string, patch: Partial<DatabaseSchema>) => void;
  addDatabaseRow: (databaseId: string, initialValues?: Record<string, PropertyValue>, title?: string) => string;
  reorderDatabaseRow: (
    databaseId: string,
    draggedRowId: string,
    targetRowId: string,
    position: 'before' | 'after'
  ) => void;
  updateDatabaseRowValue: (rowId: string, columnId: string, value: PropertyValue) => void;
  updateDatabaseRowValues: (
    updates: Array<{ rowId: string; columnId: string; value: PropertyValue }>,
    recordUndo?: boolean
  ) => void;
  addDatabaseColumn: (databaseId: string, name: string, type: PropertyType) => string;
  updateDatabaseColumn: (databaseId: string, columnId: string, patch: Partial<DatabaseColumn>) => void;
  deleteDatabaseColumn: (databaseId: string, columnId: string) => void;
  addDatabaseView: (databaseId: string, type: DatabaseViewType, name?: string) => string;
  updateDatabaseView: (databaseId: string, viewId: string, patch: Partial<DatabaseView>) => void;
  deleteDatabaseView: (databaseId: string, viewId: string) => void;
  setActiveDatabaseView: (databaseId: string, viewId: string) => void;
  addDatabaseTemplate: (databaseId: string, template: Omit<DatabaseRowTemplate, 'id'>) => string;
  deleteDatabaseTemplate: (databaseId: string, templateId: string) => void;
  addDatabaseRowFromTemplate: (databaseId: string, templateId: string) => string | null;
  addDatabaseAutomation: (databaseId: string, rule: Omit<DatabaseAutomationRule, 'id'>) => string;
  toggleDatabaseAutomation: (databaseId: string, ruleId: string) => void;
  deleteDatabaseAutomation: (databaseId: string, ruleId: string) => void;
  runDatabaseMacro: (databaseId: string, macroId: string) => void;
  addDatabaseMacro: (databaseId: string, macro: Omit<DatabaseButtonMacro, 'id'>) => string;
  deleteDatabaseMacro: (databaseId: string, macroId: string) => void;
  addDatabaseSubItem: (databaseId: string, parentRowId: string, title?: string) => string;
  updateRowDependencies: (rowId: string, blockedByRowIds: string[]) => void;
  toggleWorkspaceTask: (
    pageId: string,
    taskIndex: number,
    nextChecked: boolean,
    rescheduleRecurring?: boolean
  ) => void;
  quickCaptureToWorkspace: (opts: {
    text: string;
    mode: 'note' | 'task';
    targetPageId?: string | null;
    dueDate?: string;
    recurrence?: '' | 'daily' | 'weekly' | 'monthly';
  }) => string;
  setScratchpadText: (text: string) => void;
  convertScratchpadToPage: (title?: string) => string | null;
  addCssSnippet: (snippet: Omit<CustomCssSnippet, 'id' | 'updatedAt'>) => string;
  updateCssSnippet: (snippetId: string, patch: Partial<CustomCssSnippet>) => void;
  deleteCssSnippet: (snippetId: string) => void;
  resetStarterCssSnippets: () => void;
  addCustomCommand: (cmd: Omit<CustomSlashCommand, 'id' | 'updatedAt'>) => string;
  deleteCustomCommand: (commandId: string) => void;
  setAutoBackupEnabled: (enabled: boolean) => void;
  takeManualBackupSnapshot: () => Promise<WorkspaceBackupEntry>;
  restoreBackupSnapshot: (entry: WorkspaceBackupEntry) => Promise<void>;
  reviewFlashcard: (cardId: string, quality: SM2Quality) => void;
  resetFlashcardProgress: () => void;
  createSyncedBlock: (title?: string, initialMarkdown?: string) => string;
  updateSyncedBlock: (syncId: string, patch: Partial<Pick<SyncedBlockRecord, 'title' | 'markdown'>>) => void;
  openOrCreateDailyNote: (dateIso?: string, opts?: { navigate?: boolean }) => string;
  savePageSnapshotNow: (pageId: string, label?: string) => Promise<PageSnapshot | null>;
  restorePageSnapshot: (pageId: string, snapshot: PageSnapshot) => void;
  importBulkResult: (result: BulkImportResult) => void;
  enableVaultEncryption: (passphrase: string) => Promise<void>;
  lockVault: () => Promise<void>;
  unlockVault: (passphrase: string) => Promise<void>;
  disableVaultEncryption: (passphrase: string) => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  setThemePreset: (preset: ThemePreset) => void;
  setAccentColor: (hex: string) => void;
  setWritingGoalWords: (words: number) => void;
  toggleThemeQuick: () => void;
  importWorkspaceData: (
    data: WorkspaceData,
    assets?: Record<string, WorkspaceAssetBackupEntry>
  ) => Promise<void>;
  importMarkdownText: (filename: string, rawText: string) => string;
  resetDemoWorkspace: () => void;
  connectLocalFolder: () => Promise<void>;
  syncLocalFolderNow: () => Promise<void>;
  flushPersistenceNow: (notify?: boolean) => Promise<void>;
  registerFlushHook: (fn: () => void) => () => void;
  getAllActivePages: () => PageRecord[];
  getCustomCommands: () => CustomSlashCommand[];
  showToast: (message: string, action?: { label: string; onClick: () => void }) => void;
}

export interface WorkspaceContextValue extends WorkspaceActionsValue {
  workspace: WorkspaceData;
  workspaceResetEpoch: number;
  isHydrating: boolean;
  vaultEncrypted: boolean;
  vaultLocked: boolean;
  activePage: PageRecord | null;
  sidePeekPageId: string | null;
  canGoBack: boolean;
  canGoForward: boolean;
  canUndoWorkspace: boolean;
  canRedoWorkspace: boolean;
  resolvedDark: boolean;
  localSyncSupported: boolean;
  localSyncFolderName: string | null;
  lastSyncedAt: number | null;
  nativePlatformInfo: QtNativePlatformInfo | null;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const WorkspaceActionsContext = createContext<WorkspaceActionsValue | null>(null);
const WorkspaceToastContext = createContext<ToastNotification | null>(null);

declare global {
  interface Window {
    __folioFlushPersistence?: () => Promise<void>;
  }
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [workspace, setWorkspace] = useState<WorkspaceData>(() => createSeedWorkspace());
  const [workspaceResetEpoch, setWorkspaceResetEpoch] = useState(0);
  const [isHydrating, setIsHydrating] = useState(true);
  const [sidePeekPageId, setSidePeekPageId] = useState<string | null>(null);
  const [nav, setNav] = useState<{ history: string[]; index: number }>({
    history: ['page-welcome'],
    index: 0,
  });
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );
  const [toastNotification, setToastNotification] = useState<ToastNotification | null>(null);
  const [historyFlags, setHistoryFlags] = useState<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const [localSyncFolderName, setLocalSyncFolderName] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [nativePlatformInfo, setNativePlatformInfo] = useState<QtNativePlatformInfo | null>(null);
  const [vaultEncrypted, setVaultEncrypted] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(false);

  const dirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const nativeSyncPathRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestWorkspaceRef = useRef<WorkspaceData>(workspace);
  const latestNavRef = useRef(nav);
  const sidePeekRef = useRef(sidePeekPageId);
  const systemDarkRef = useRef(systemDark);
  const persistedSnapshotRef = useRef<WorkspaceData | null>(null);
  const needsFullReplaceRef = useRef(false);
  const hydratedRef = useRef(false);
  const flushHooksRef = useRef<Set<() => void>>(new Set());
  const undoStackRef = useRef<WorkspaceData[]>([]);
  const redoStackRef = useRef<WorkspaceData[]>([]);
  const vaultPassphraseRef = useRef<string | null>(null);
  const vaultLockedRef = useRef(false);
  const lastAutoSnapshotRef = useRef<Record<string, number>>({});

  latestWorkspaceRef.current = workspace;
  latestNavRef.current = nav;
  sidePeekRef.current = sidePeekPageId;
  systemDarkRef.current = systemDark;
  vaultLockedRef.current = vaultLocked;

  const commitWorkspace = useCallback(
    (updater: (prev: WorkspaceData) => WorkspaceData, recordUndo = false): WorkspaceData => {
      const prev = latestWorkspaceRef.current;
      const next = updater(prev);
      if (next === prev) return prev;
      if (recordUndo) {
        undoStackRef.current.push(prev);
        if (undoStackRef.current.length > 25) undoStackRef.current.shift();
        redoStackRef.current = [];
        setHistoryFlags({ canUndo: undoStackRef.current.length > 0, canRedo: false });
      }
      latestWorkspaceRef.current = next;
      setWorkspace(next);
      return next;
    },
    []
  );

  const pushNavHistory = useCallback((pageId: string) => {
    if (!pageId) return;
    setNav((prev) => {
      if (prev.history[prev.index] === pageId) return prev;
      const truncated = prev.history.slice(0, prev.index + 1);
      const nextHistory = [...truncated, pageId].slice(-60);
      return { history: nextHistory, index: nextHistory.length - 1 };
    });
  }, []);

  const showToast = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setToastNotification({
        message,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToastNotification(null);
      }, action ? 4500 : 2600);
    },
    []
  );

  const registerFlushHook = useCallback((fn: () => void) => {
    flushHooksRef.current.add(fn);
    return () => {
      flushHooksRef.current.delete(fn);
    };
  }, []);

  const flushIncrementalPersistence = useCallback(async (): Promise<void> => {
    if (!hydratedRef.current || vaultLockedRef.current) return;
    // Flush child editors synchronously before reading workspace snapshot
    for (const hook of flushHooksRef.current) {
      try {
        hook();
      } catch {
        // ignore child flush errors
      }
    }

    const current = latestWorkspaceRef.current;
    const prev = persistedSnapshotRef.current;

    // When zero-knowledge vault encryption is active, persist encrypted envelope ONLY (no plaintext)
    if (vaultPassphraseRef.current) {
      if (prev === current && !needsFullReplaceRef.current) return;
      needsFullReplaceRef.current = false;
      const envelope = await encryptVaultPayload(JSON.stringify(current), vaultPassphraseRef.current);
      await saveEncryptedVaultEnvelope(envelope);
      persistedSnapshotRef.current = current;
      return;
    }

    if (!prev || needsFullReplaceRef.current) {
      needsFullReplaceRef.current = false;
      persistedSnapshotRef.current = current;
      await saveWorkspaceToIndexedDb(current);
      return;
    }

    const dirtyPages: PageRecord[] = [];
    const deletedPageIds: string[] = [];
    for (const [id, page] of Object.entries(current.pages)) {
      if (prev.pages[id] !== page) dirtyPages.push(page);
    }
    for (const id of Object.keys(prev.pages)) {
      if (!(id in current.pages)) deletedPageIds.push(id);
    }

    const dirtyDatabases: DatabaseSchema[] = [];
    const deletedDatabaseIds: string[] = [];
    for (const [id, db] of Object.entries(current.databases)) {
      if (prev.databases[id] !== db) dirtyDatabases.push(db);
    }
    for (const id of Object.keys(prev.databases)) {
      if (!(id in current.databases)) deletedDatabaseIds.push(id);
    }

    const syncedChanged = prev.syncedBlocks !== current.syncedBlocks;
    const metaChanged =
      prev.activePageId !== current.activePageId ||
      prev.themeMode !== current.themeMode ||
      prev.themePreset !== current.themePreset ||
      prev.accentColor !== current.accentColor ||
      prev.writingGoalWords !== current.writingGoalWords ||
      prev.flashcardProgress !== current.flashcardProgress ||
      prev.dailyActivity !== current.dailyActivity ||
      prev.cssSnippets !== current.cssSnippets ||
      prev.customCommands !== current.customCommands ||
      prev.scratchpadText !== current.scratchpadText ||
      prev.autoBackupEnabled !== current.autoBackupEnabled ||
      prev.workspaceName !== current.workspaceName ||
      prev.version !== current.version;

    if (
      dirtyPages.length === 0 &&
      deletedPageIds.length === 0 &&
      dirtyDatabases.length === 0 &&
      deletedDatabaseIds.length === 0 &&
      !syncedChanged &&
      !metaChanged
    ) {
      return;
    }

    const committed = await saveWorkspaceDeltaToIndexedDb(
      {
        dirtyPages,
        deletedPageIds,
        dirtyDatabases,
        deletedDatabaseIds,
        syncedBlocks: syncedChanged ? current.syncedBlocks : undefined,
        meta: {
          version: current.version,
          workspaceName: current.workspaceName,
          activePageId: current.activePageId,
          themeMode: current.themeMode,
          themePreset: current.themePreset ?? 'default',
          accentColor: current.accentColor ?? '',
          writingGoalWords: current.writingGoalWords ?? 500,
          flashcardProgress: current.flashcardProgress ?? {},
          dailyActivity: current.dailyActivity ?? {},
          cssSnippets: current.cssSnippets ?? [],
          customCommands: current.customCommands ?? [],
          scratchpadText: current.scratchpadText ?? '',
          autoBackupEnabled: current.autoBackupEnabled !== false,
        },
      },
      current
    );
    if (committed) {
      persistedSnapshotRef.current = current;
    }
  }, []);

  const flushPersistenceNow = useCallback(
    async (notify = false): Promise<void> => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      await flushIncrementalPersistence();
      if (notify) showToast('Saved offline');
    },
    [flushIncrementalPersistence, showToast]
  );

  // Hydrate from IndexedDB on startup + check encrypted vault lock + restore folder handle
  useEffect(() => {
    let active = true;
    (async () => {
      const encryptedEnvelope = await loadEncryptedVaultEnvelope();
      if (!active) return;
      if (encryptedEnvelope) {
        setVaultEncrypted(true);
        setVaultLocked(true);
        vaultLockedRef.current = true;
        hydratedRef.current = true;
        setIsHydrating(false);
        return;
      }
      const loaded = await loadWorkspaceFromIndexedDb();
      if (!active) return;
      if (loaded) {
        persistedSnapshotRef.current = loaded;
        latestWorkspaceRef.current = loaded;
        setWorkspace(loaded);
        setWorkspaceResetEpoch((e) => e + 1);
        setNav({ history: loaded.activePageId ? [loaded.activePageId] : [], index: 0 });
      } else {
        const initial = latestWorkspaceRef.current;
        persistedSnapshotRef.current = initial;
        void saveWorkspaceToIndexedDb(initial);
      }
      hydratedRef.current = true;
      setIsHydrating(false);
    })().catch(() => {
      if (active) {
        hydratedRef.current = true;
        setIsHydrating(false);
      }
    });

    if (!isQtDesktopEnvironment()) {
      void loadPersistedSyncDirHandle().then((handle) => {
        if (active && handle) {
          dirHandleRef.current = handle;
          setLocalSyncFolderName(handle.name);
        }
      });
    }

    return () => {
      active = false;
    };
  }, []);

  // Incremental per-page debounced IndexedDB persistence (300ms)
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void flushIncrementalPersistence();
    }, 300);

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [workspace, flushIncrementalPersistence]);

  useEffect(() => {
    const flushNow = () => {
      void flushIncrementalPersistence();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.__folioFlushPersistence = () => flushIncrementalPersistence();
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      delete window.__folioFlushPersistence;
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushIncrementalPersistence]);

  // Query Qt 6 C++ native platform info & subscribe to KDE Breeze system theme changes
  useEffect(() => {
    if (!isQtDesktopEnvironment()) return;
    let active = true;
    let unsub: (() => void) | null = null;

    void qtGetPlatformInfo().then((info) => {
      if (!active || !info) return;
      setNativePlatformInfo(info);
      if (info.syncFolder) {
        nativeSyncPathRef.current = info.syncFolder;
        const parts = info.syncFolder.split('/').filter(Boolean);
        setLocalSyncFolderName(parts[parts.length - 1] || info.syncFolder);
      }
    });

    void qtSubscribeSystemTheme((isDark) => {
      if (active) setSystemDark(isDark);
    }).then((fn) => {
      if (!active) {
        fn();
      } else {
        unsub = fn;
      }
    });

    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  // Sync system dark-mode media query (Breeze Light/Dark on KDE Plasma)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const themePreset: ThemePreset = workspace.themePreset ?? 'default';
  const resolvedDark =
    themePreset === 'oled' || themePreset === 'nord' || themePreset === 'tokyo'
      ? true
      : themePreset === 'sepia'
      ? false
      : workspace.themeMode === 'dark' || (workspace.themeMode === 'auto' && systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (themePreset !== 'default') {
      root.dataset.themePreset = themePreset;
    } else {
      delete root.dataset.themePreset;
    }
    const accent = workspace.accentColor ?? '';
    if (/^#[0-9a-fA-F]{6}$/.test(accent)) {
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--accent-hover', accent);
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-hover');
    }
    try {
      localStorage.setItem('folio_theme_dark_cache', resolvedDark ? '1' : '0');
      localStorage.setItem('folio_theme_mode_cache', workspace.themeMode);
      localStorage.setItem('folio_theme_preset_cache', themePreset);
    } catch {
      // ignore storage errors
    }
    const schemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (schemeMeta) {
      schemeMeta.content =
        workspace.themeMode === 'auto' && themePreset === 'default'
          ? 'light dark'
          : resolvedDark
          ? 'dark'
          : 'light';
    }
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.content =
        themePreset === 'oled'
          ? '#000000'
          : themePreset === 'sepia'
          ? '#FBF7F0'
          : themePreset === 'nord'
          ? '#2E3440'
          : themePreset === 'tokyo'
          ? '#1A1B26'
          : resolvedDark
          ? '#191919'
          : '#FFFFFF';
    }
    void qtNotifyThemeChanged(resolvedDark);
  }, [resolvedDark, workspace.themeMode, themePreset, workspace.accentColor]);

  // Sync sanitized offline Custom CSS snippets safely via textContent (never innerHTML)
  useEffect(() => {
    const compiled = compileEnabledCssSnippets(workspace.cssSnippets);
    const styleId = 'folio-custom-css';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!compiled) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = compiled;
  }, [workspace.cssSnippets]);

  // Automatic local backup rotation (throttled to at most once every 5 minutes on edits)
  const lastAutoBackupAtRef = useRef<number>(0);
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (vaultLockedRef.current || vaultPassphraseRef.current) return;
    if (workspace.autoBackupEnabled === false) return;
    const now = Date.now();
    if (now - lastAutoBackupAtRef.current < 5 * 60 * 1000) return;
    lastAutoBackupAtRef.current = now;
    void saveRotatedBackupSnapshot(workspace, 'auto');
  }, [workspace]);

  // Update browser tab title dynamically
  const activePage = workspace.pages[workspace.activePageId] ?? null;
  useEffect(() => {
    if (activePage) {
      document.title = `${activePage.title || 'Untitled'} — Folio`;
    } else {
      document.title = 'Folio — Offline Notion Workspace';
    }
  }, [activePage?.title]);

  const selectPage = useCallback(
    (pageId: string) => {
      const target = latestWorkspaceRef.current.pages[pageId];
      if (!target || target.trashedAt !== null) return;
      commitWorkspace((prev) => {
        const currentTarget = prev.pages[pageId];
        if (!currentTarget || currentTarget.trashedAt !== null) return prev;
        if (prev.activePageId === pageId) return prev;
        return { ...prev, activePageId: pageId };
      });
      setSidePeekPageId(null);
      pushNavHistory(pageId);
    },
    [commitWorkspace, pushNavHistory]
  );

  const goBack = useCallback(() => {
    const pages = latestWorkspaceRef.current.pages;
    const currentNav = latestNavRef.current;
    let nextIdx = currentNav.index - 1;
    while (nextIdx >= 0) {
      const candidate = currentNav.history[nextIdx];
      const page = candidate ? pages[candidate] : undefined;
      if (page && page.trashedAt === null) {
        setNav((prev) => ({ ...prev, index: nextIdx }));
        commitWorkspace((prev) => ({ ...prev, activePageId: page.id }));
        setSidePeekPageId(null);
        return;
      }
      nextIdx--;
    }
  }, [commitWorkspace]);

  const goForward = useCallback(() => {
    const pages = latestWorkspaceRef.current.pages;
    const currentNav = latestNavRef.current;
    let nextIdx = currentNav.index + 1;
    while (nextIdx < currentNav.history.length) {
      const candidate = currentNav.history[nextIdx];
      const page = candidate ? pages[candidate] : undefined;
      if (page && page.trashedAt === null) {
        setNav((prev) => ({ ...prev, index: nextIdx }));
        commitWorkspace((prev) => ({ ...prev, activePageId: page.id }));
        setSidePeekPageId(null);
        return;
      }
      nextIdx++;
    }
  }, [commitWorkspace]);

  const movePage = useCallback(
    (draggedId: string, targetId: string, position: TreeDropPosition) => {
      commitWorkspace((prev) => {
        const nextPages = reparentOrReorderPage(prev.pages, draggedId, targetId, position);
        if (nextPages === prev.pages) return prev;
        return { ...prev, pages: nextPages };
      }, true);
    },
    [commitWorkspace]
  );

  const movePageStep = useCallback(
    (pageId: string, direction: 'up' | 'down' | 'root') => {
      commitWorkspace((prev) => {
        const target = prev.pages[pageId];
        if (!target || target.databaseId !== null || target.trashedAt !== null) return prev;

        if (direction === 'root') {
          const rootSiblings = Object.values(prev.pages)
            .filter(
              (p) => p.trashedAt === null && p.databaseId === null && p.parentId === null && p.id !== pageId
            )
            .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
          const lastRoot = rootSiblings[rootSiblings.length - 1];
          if (!lastRoot) {
            return {
              ...prev,
              pages: {
                ...prev.pages,
                [pageId]: { ...target, parentId: null, order: 0, updatedAt: Date.now() },
              },
            };
          }
          const nextPages = reparentOrReorderPage(prev.pages, pageId, lastRoot.id, 'after');
          return nextPages === prev.pages ? prev : { ...prev, pages: nextPages };
        }

        const siblings = Object.values(prev.pages)
          .filter((p) => p.trashedAt === null && p.databaseId === null && p.parentId === target.parentId)
          .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        const idx = siblings.findIndex((p) => p.id === pageId);
        if (idx === -1) return prev;
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= siblings.length) return prev;
        const anchor = siblings[swapIdx];
        const nextPages = reparentOrReorderPage(
          prev.pages,
          pageId,
          anchor.id,
          direction === 'up' ? 'before' : 'after'
        );
        return nextPages === prev.pages ? prev : { ...prev, pages: nextPages };
      }, true);
    },
    [commitWorkspace]
  );

  const renameWorkspace = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      commitWorkspace((prev) => ({ ...prev, workspaceName: trimmed }), true);
    },
    [commitWorkspace]
  );

  const createPage = useCallback(
    (opts: CreatePageOptions = {}): string => {
      const now = Date.now();
      const tpl = opts.template;
      const kind = opts.kind ?? tpl?.kind ?? 'page';
      const pageId = makeId('page');

      commitWorkspace((prev) => {
        const nextPages = { ...prev.pages };
        const nextDatabases = { ...prev.databases };
        const siblingCount = Object.values(prev.pages).filter(
          (p) =>
            p.parentId === (opts.parentId ?? null) && p.databaseId === null && p.trashedAt === null
        ).length;

        let linkedDbId: string | undefined;

        if (kind === 'database') {
          const dbId = makeId('db');
          linkedDbId = dbId;
          const columns: DatabaseColumn[] = tpl?.databaseColumns
            ? structuredClone(tpl.databaseColumns)
            : [
                { id: 'title', name: 'Name', type: 'title', width: 240 },
                {
                  id: 'status',
                  name: 'Status',
                  type: 'status',
                  width: 140,
                  options: [
                    { id: makeId('opt'), name: 'Not Started', color: 'gray' },
                    { id: makeId('opt'), name: 'In Progress', color: 'blue' },
                    { id: makeId('opt'), name: 'Done', color: 'green' },
                  ],
                },
                {
                  id: 'tags',
                  name: 'Tags',
                  type: 'multiSelect',
                  width: 160,
                  options: [
                    { id: makeId('opt'), name: 'General', color: 'purple' },
                    { id: makeId('opt'), name: 'Priority', color: 'orange' },
                  ],
                },
                { id: 'due', name: 'Date', type: 'date', width: 130 },
                { id: 'done', name: 'Done', type: 'checkbox', width: 85 },
              ];

          const statusCol = columns.find((c) => c.type === 'status' || c.type === 'select');
          const rowIds: string[] = [];
          const samples = tpl?.sampleRows ?? [
            { title: 'First Item', icon: '📄', dbValues: { status: 'Not Started', done: false } },
            { title: 'Second Item', icon: '📄', dbValues: { status: 'In Progress', done: false } },
          ];

          samples.forEach((sample, idx) => {
            const rowId = makeId('row');
            rowIds.push(rowId);
            nextPages[rowId] = {
              id: rowId,
              parentId: pageId,
              databaseId: dbId,
              kind: 'page',
              title: sample.title,
              icon: sample.icon,
              cover: null,
              favorite: false,
              locked: false,
              fontStyle: 'default',
              smallText: false,
              fullWidth: false,
              pageProperties: [],
              dbValues: structuredClone(sample.dbValues),
              content: { type: 'doc', content: [{ type: 'paragraph' }] },
              trashedAt: null,
              createdAt: now + idx,
              updatedAt: now + idx,
              order: idx,
            };
          });

          const tableViewId = makeId('view');
          const boardViewId = makeId('view');
          const galleryViewId = makeId('view');

          nextDatabases[dbId] = {
            id: dbId,
            title: opts.title ?? tpl?.name ?? 'Untitled Database',
            columns,
            views: [
              {
                id: tableViewId,
                name: 'Table',
                type: 'table',
                filters: [],
                sorts: [],
                visiblePropertyIds: columns.map((c) => c.id),
                aggregations: { title: 'count' },
              },
              {
                id: boardViewId,
                name: 'Board',
                type: 'board',
                filters: [],
                sorts: [],
                groupByColumnId: statusCol?.id,
                visiblePropertyIds: columns
                  .filter((c) => c.id !== 'title' && c.id !== statusCol?.id)
                  .slice(0, 3)
                  .map((c) => c.id),
              },
              {
                id: galleryViewId,
                name: 'Gallery',
                type: 'gallery',
                filters: [],
                sorts: [],
                visiblePropertyIds: columns
                  .filter((c) => c.id !== 'title')
                  .slice(0, 3)
                  .map((c) => c.id),
                cardCover: 'cover',
              },
            ],
            activeViewId: tableViewId,
            rowIds,
          };
        }

        nextPages[pageId] = {
          id: pageId,
          parentId: opts.parentId ?? null,
          databaseId: null,
          kind,
          title:
            opts.title ??
            tpl?.name ??
            (kind === 'database'
              ? 'Untitled Database'
              : kind === 'canvas'
              ? 'Untitled Canvas'
              : 'Untitled'),
          icon:
            opts.icon ??
            tpl?.icon ??
            (kind === 'database' ? '🗂️' : kind === 'canvas' ? '🎨' : ''),
          cover: tpl?.cover ? structuredClone(tpl.cover) : null,
          favorite: false,
          locked: false,
          fontStyle: tpl?.fontStyle ?? 'default',
          smallText: false,
          fullWidth: kind === 'database' || kind === 'canvas',
          pageProperties: tpl?.pageProperties ? structuredClone(tpl.pageProperties) : [],
          dbValues: linkedDbId ? { _linkedDatabaseId: linkedDbId } : {},
          content: tpl?.content
            ? structuredClone(tpl.content)
            : { type: 'doc', content: [{ type: 'paragraph' }] },
          canvas:
            kind === 'canvas'
              ? {
                  nodes: [
                    {
                      id: makeId('cn'),
                      type: 'sticky',
                      x: 120,
                      y: 100,
                      width: 240,
                      height: 150,
                      text: 'Double-click to edit note, or use the toolbar to embed Folio pages and draw arrows.',
                      color: 'yellow',
                    },
                  ],
                  edges: [],
                  strokes: [],
                }
              : undefined,
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: siblingCount,
        };

        return {
          ...prev,
          pages: nextPages,
          databases: nextDatabases,
          activePageId: opts.selectAfter === false ? prev.activePageId : pageId,
        };
      });

      if (opts.selectAfter !== false) {
        setSidePeekPageId(null);
        pushNavHistory(pageId);
      }

      return pageId;
    },
    [commitWorkspace, pushNavHistory]
  );

  const createInlineDatabase = useCallback((hostPageId: string, title = 'Inline Database'): string => {
    const now = Date.now();
    const dbId = makeId('db');
    const row1Id = makeId('row');
    const row2Id = makeId('row');
    const tableViewId = makeId('view');
    const boardViewId = makeId('view');

    const schema: DatabaseSchema = {
      id: dbId,
      title,
      columns: [
        { id: 'title', name: 'Name', type: 'title', width: 220 },
        {
          id: 'status',
          name: 'Status',
          type: 'status',
          width: 135,
          options: [
            { id: makeId('opt'), name: 'To Do', color: 'gray' },
            { id: makeId('opt'), name: 'In Progress', color: 'blue' },
            { id: makeId('opt'), name: 'Done', color: 'green' },
          ],
        },
        { id: 'done', name: 'Done', type: 'checkbox', width: 85 },
      ],
      views: [
        {
          id: tableViewId,
          name: 'Table',
          type: 'table',
          filters: [],
          sorts: [],
          visiblePropertyIds: ['title', 'status', 'done'],
          aggregations: { title: 'count', done: 'percentChecked' },
        },
        {
          id: boardViewId,
          name: 'Board',
          type: 'board',
          filters: [],
          sorts: [],
          groupByColumnId: 'status',
          visiblePropertyIds: ['done'],
        },
      ],
      activeViewId: tableViewId,
      rowIds: [row1Id, row2Id],
    };

    commitWorkspace((prev) => ({
      ...prev,
      databases: { ...prev.databases, [dbId]: schema },
      pages: {
        ...prev.pages,
        [row1Id]: {
          id: row1Id,
          parentId: hostPageId,
          databaseId: dbId,
          kind: 'page',
          title: 'First entry',
          icon: '📄',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: { status: 'To Do', done: false },
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: 0,
        },
        [row2Id]: {
          id: row2Id,
          parentId: hostPageId,
          databaseId: dbId,
          kind: 'page',
          title: 'Second entry',
          icon: '📄',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: { status: 'In Progress', done: false },
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          trashedAt: null,
          createdAt: now + 1,
          updatedAt: now + 1,
          order: 1,
        },
      },
    }));

    return dbId;
  }, [commitWorkspace]);

  const undoWorkspace = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const prevState = stack.pop()!;
    redoStackRef.current.push(latestWorkspaceRef.current);
    latestWorkspaceRef.current = prevState;
    setWorkspace(prevState);
    setWorkspaceResetEpoch((e) => e + 1);
    setHistoryFlags({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    showToast('Undid last action');
  }, [showToast]);

  const redoWorkspace = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const nextState = stack.pop()!;
    undoStackRef.current.push(latestWorkspaceRef.current);
    latestWorkspaceRef.current = nextState;
    setWorkspace(nextState);
    setWorkspaceResetEpoch((e) => e + 1);
    setHistoryFlags({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    showToast('Redid action');
  }, [showToast]);

  const updatePage = useCallback(
    (pageId: string, patch: Partial<PageRecord>) => {
      const recordUndo = DISCRETE_PAGE_UNDO_KEYS.some((k) => k in patch);
      commitWorkspace((prev) => {
        const existing = prev.pages[pageId];
        if (!existing) return prev;
        const updated: PageRecord = {
          ...existing,
          ...patch,
          updatedAt: Date.now(),
        };
        let nextPages: Record<string, PageRecord> = { ...prev.pages, [pageId]: updated };
        let nextDatabases = prev.databases;

        const linkedDbId = existing.dbValues._linkedDatabaseId;
        if (typeof linkedDbId === 'string' && patch.title !== undefined && nextDatabases[linkedDbId]) {
          nextDatabases = {
            ...nextDatabases,
            [linkedDbId]: {
              ...nextDatabases[linkedDbId],
              title: patch.title || 'Untitled Database',
            },
          };
        }

        // Keep [[wikilink]] titles synchronized when a page is renamed (WeakMap-cached pre-check)
        if (patch.title !== undefined && patch.title !== existing.title) {
          const nextTitle = patch.title || 'Untitled';
          for (const [id, candidate] of Object.entries(nextPages)) {
            if (id === pageId) continue;
            const links = extractWikilinkTargets(candidate.content);
            if (!links.some((l) => l.pageId === pageId)) continue;
            const updatedDoc = updateWikilinkTitlesInDoc(candidate.content, pageId, nextTitle);
            if (updatedDoc !== candidate.content) {
              nextPages[id] = { ...candidate, content: updatedDoc };
            }
          }
        }

        // Auto-save local version history snapshot at most once every 3 minutes per page
        if (patch.content !== undefined && !vaultLockedRef.current) {
          const nowTs = Date.now();
          const lastSnap = lastAutoSnapshotRef.current[pageId] ?? 0;
          if (nowTs - lastSnap >= 180_000) {
            lastAutoSnapshotRef.current[pageId] = nowTs;
            void savePageSnapshot(createSnapshotFromPage(existing, 'Auto snapshot'));
          }
        }

        const todayKey = formatLocalIsoDate(new Date());
        const shouldBumpActivity =
          patch.content !== undefined || patch.title !== undefined || patch.canvas !== undefined;
        const nextDailyActivity = shouldBumpActivity
          ? {
              ...(prev.dailyActivity ?? {}),
              [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
            }
          : prev.dailyActivity;

        return {
          ...prev,
          pages: nextPages,
          databases: nextDatabases,
          dailyActivity: nextDailyActivity,
        };
      }, recordUndo);
    },
    [commitWorkspace]
  );

  const duplicatePage = useCallback(
    (pageId: string, opts?: { selectAfter?: boolean }): string | null => {
      const src = latestWorkspaceRef.current.pages[pageId];
      if (!src) return null;
      const copyId = src.databaseId ? makeId('row') : makeId('page');
      const now = Date.now();
      commitWorkspace((prev) => {
        const original = prev.pages[pageId];
        if (!original) return prev;

        const nextPages = { ...prev.pages };
        const nextDatabases = { ...prev.databases };

        const cloneDatabaseSchemaAndRows = (
          sourceDbId: string,
          newParentId: string
        ): string | null => {
          const srcDb = prev.databases[sourceDbId];
          if (!srcDb) return null;
          const newDbId = makeId('db');
          const newRowIds: string[] = [];

          srcDb.rowIds.forEach((oldRowId, idx) => {
            const oldRow = prev.pages[oldRowId];
            if (!oldRow || oldRow.trashedAt !== null) return;
            const newRowId = makeId('row');
            newRowIds.push(newRowId);
            nextPages[newRowId] = {
              ...structuredClone(oldRow),
              id: newRowId,
              parentId: newParentId,
              databaseId: newDbId,
              createdAt: now + idx,
              updatedAt: now + idx,
            };
          });

          nextDatabases[newDbId] = {
            ...structuredClone(srcDb),
            id: newDbId,
            title:
              original.kind === 'database'
                ? `${original.title || 'Untitled Database'} (Copy)`
                : srcDb.title,
            rowIds: newRowIds,
          };
          return newDbId;
        };

        const copy: PageRecord = {
          ...structuredClone(original),
          id: copyId,
          title: `${original.title || 'Untitled'} (Copy)`,
          favorite: false,
          locked: false,
          createdAt: now,
          updatedAt: now,
          order: original.order + 1,
        };

        const linkedDbId = original.dbValues._linkedDatabaseId;
        if (typeof linkedDbId === 'string' && nextDatabases[linkedDbId]) {
          const clonedDbId = cloneDatabaseSchemaAndRows(linkedDbId, copyId);
          if (clonedDbId) {
            copy.dbValues = { ...copy.dbValues, _linkedDatabaseId: clonedDbId };
          }
        }

        const inlineDbIds = collectInlineDbIdsFromDoc(copy.content);
        if (inlineDbIds.size > 0) {
          const idMap = new Map<string, string>();
          for (const oldDbId of inlineDbIds) {
            const clonedDbId = cloneDatabaseSchemaAndRows(oldDbId, copyId);
            if (clonedDbId) idMap.set(oldDbId, clonedDbId);
          }
          if (idMap.size > 0) {
            copy.content = remapInlineDbIdsInDoc(copy.content, idMap);
          }
        }

        if (original.databaseId && nextDatabases[original.databaseId]) {
          const targetDb = nextDatabases[original.databaseId];
          const nextRowIds = [...targetDb.rowIds];
          const origRowIdx = nextRowIds.indexOf(pageId);
          nextRowIds.splice(origRowIdx === -1 ? nextRowIds.length : origRowIdx + 1, 0, copyId);
          nextDatabases[original.databaseId] = { ...targetDb, rowIds: nextRowIds };
          nextPages[copyId] = copy;
          nextRowIds.forEach((rid, idx) => {
            if (nextPages[rid]) nextPages[rid] = { ...nextPages[rid], order: idx };
          });
        } else {
          const siblings = Object.values(nextPages)
            .filter(
              (p) =>
                p.trashedAt === null &&
                p.databaseId === null &&
                p.parentId === original.parentId &&
                p.id !== pageId
            )
            .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
          const origIdx = siblings.findIndex((s) => s.order > original.order);
          const insertAt = origIdx === -1 ? siblings.length : origIdx;
          const ordered = [...siblings];
          ordered.splice(insertAt, 0, original, copy);
          ordered.forEach((p, idx) => {
            nextPages[p.id] = { ...(p.id === copyId ? copy : nextPages[p.id]), order: idx };
          });
        }

        const shouldSelect = opts?.selectAfter ?? !original.databaseId;
        return {
          ...prev,
          pages: nextPages,
          databases: nextDatabases,
          activePageId: shouldSelect ? copyId : prev.activePageId,
        };
      }, true);

      if (opts?.selectAfter ?? !src.databaseId) {
        setSidePeekPageId(null);
        pushNavHistory(copyId);
      } else if (src.databaseId && sidePeekRef.current === pageId) {
        setSidePeekPageId(copyId);
      }
      showToast(src.databaseId ? 'Row duplicated' : 'Page duplicated');
      return copyId;
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const trashPages = useCallback(
    (pageIds: string[]) => {
      if (pageIds.length === 0) return;
      const now = Date.now();
      const trashedSet = new Set<string>();
      let fallbackActive = '';
      let activeChanged = false;

      commitWorkspace((prev) => {
        const toTrash = new Set<string>();
        let ownerFallbackId = '';
        for (const pageId of pageIds) {
          const target = prev.pages[pageId];
          if (!target || target.trashedAt !== null) continue;
          toTrash.add(pageId);
          for (const d of collectDescendantIds(prev.pages, pageId)) {
            toTrash.add(d);
          }
          if (!ownerFallbackId && target.databaseId) {
            const owner = Object.values(prev.pages).find(
              (p) => p.dbValues._linkedDatabaseId === target.databaseId && p.trashedAt === null
            );
            if (owner) ownerFallbackId = owner.id;
          }
        }
        if (toTrash.size === 0) return prev;
        for (const id of toTrash) trashedSet.add(id);

        const nextPages = { ...prev.pages };
        for (const id of toTrash) {
          if (nextPages[id]) {
            nextPages[id] = { ...nextPages[id], trashedAt: now, favorite: false };
          }
        }

        let nextActive = prev.activePageId;
        if (toTrash.has(prev.activePageId)) {
          const ownerPage =
            ownerFallbackId && !toTrash.has(ownerFallbackId) ? nextPages[ownerFallbackId] : undefined;
          const remaining =
            ownerPage ??
            Object.values(nextPages).find((p) => p.trashedAt === null && p.databaseId === null);
          nextActive = remaining ? remaining.id : '';
          fallbackActive = nextActive;
          activeChanged = true;
        }

        return { ...prev, pages: nextPages, activePageId: nextActive };
      }, true);

      if (trashedSet.size === 0) return;
      if (sidePeekRef.current && trashedSet.has(sidePeekRef.current)) {
        setSidePeekPageId(null);
      }
      if (activeChanged && fallbackActive) {
        pushNavHistory(fallbackActive);
      }
      showToast(
        trashedSet.size > 1 ? `Moved ${trashedSet.size} items to Trash` : 'Moved to Trash',
        { label: 'Undo', onClick: undoWorkspace }
      );
    },
    [commitWorkspace, pushNavHistory, showToast, undoWorkspace]
  );

  const trashPage = useCallback(
    (pageId: string) => {
      trashPages([pageId]);
    },
    [trashPages]
  );

  const restorePage = useCallback(
    (pageId: string) => {
      let restoredTargetDbRow = false;
      commitWorkspace((prev) => {
        const target = prev.pages[pageId];
        if (!target) return prev;
        const targetTrashTime = target.trashedAt ?? 0;
        const descendants = collectDescendantIds(prev.pages, pageId);
        const nextPages = { ...prev.pages };
        for (const id of [pageId, ...descendants]) {
          const item = nextPages[id];
          if (!item) continue;
          // Restore target unconditionally, but skip descendants trashed in an earlier separate action
          if (id === pageId || (item.trashedAt !== null && item.trashedAt >= targetTrashTime - 1000)) {
            nextPages[id] = { ...item, trashedAt: null };
          }
        }

        // Detach cleanly to root if parent is trashed or deleted
        const parentDeletedOrTrashed =
          target.parentId !== null &&
          (!nextPages[target.parentId] || nextPages[target.parentId].trashedAt !== null);

        if (target.databaseId) {
          const ownerDb = prev.databases[target.databaseId];
          const dbHost = Object.values(nextPages).find(
            (p) => p.dbValues._linkedDatabaseId === target.databaseId
          );
          if (!ownerDb || (dbHost && dbHost.trashedAt !== null)) {
            nextPages[pageId] = {
              ...nextPages[pageId],
              parentId: null,
              databaseId: null,
            };
          } else {
            restoredTargetDbRow = true;
          }
        } else if (parentDeletedOrTrashed) {
          nextPages[pageId] = { ...nextPages[pageId], parentId: null };
        }

        return {
          ...prev,
          pages: nextPages,
          activePageId: restoredTargetDbRow ? prev.activePageId : pageId,
        };
      }, true);
      if (restoredTargetDbRow) {
        setSidePeekPageId(pageId);
      } else {
        pushNavHistory(pageId);
      }
      showToast('Page restored');
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const deletePagePermanently = useCallback(
    (pageId: string) => {
      const removedSet = new Set<string>();
      const nextSnapshot = commitWorkspace((prev) => {
        const descendants = collectDescendantIds(prev.pages, pageId);
        const toRemove = new Set([pageId, ...descendants]);
        const nextPages = { ...prev.pages };
        const nextDbs = { ...prev.databases };

        for (const id of toRemove) {
          const p = nextPages[id];
          if (!p) continue;
          removedSet.add(id);
          if (p.databaseId && nextDbs[p.databaseId]) {
            nextDbs[p.databaseId] = {
              ...nextDbs[p.databaseId],
              rowIds: nextDbs[p.databaseId].rowIds.filter((r) => r !== id),
            };
          }
          const linkedDbId = p.dbValues._linkedDatabaseId;
          if (typeof linkedDbId === 'string' && nextDbs[linkedDbId]) {
            delete nextDbs[linkedDbId];
          }
          for (const inlineDbId of collectInlineDbIdsFromDoc(p.content)) {
            delete nextDbs[inlineDbId];
          }
          delete nextPages[id];
        }
        return { ...prev, pages: nextPages, databases: nextDbs };
      });
      if (sidePeekRef.current && removedSet.has(sidePeekRef.current)) {
        setSidePeekPageId(null);
      }
      void pruneUnusedAssets(nextSnapshot);
      showToast('Deleted permanently');
    },
    [commitWorkspace, showToast]
  );

  const emptyTrash = useCallback(() => {
    const removedSet = new Set<string>();
    const nextSnapshot = commitWorkspace((prev) => {
      const nextPages = { ...prev.pages };
      const nextDbs = { ...prev.databases };
      for (const [id, page] of Object.entries(nextPages)) {
        if (page.trashedAt !== null) {
          removedSet.add(id);
          if (page.databaseId && nextDbs[page.databaseId]) {
            nextDbs[page.databaseId] = {
              ...nextDbs[page.databaseId],
              rowIds: nextDbs[page.databaseId].rowIds.filter((r) => r !== id),
            };
          }
          const linkedDbId = page.dbValues._linkedDatabaseId;
          if (typeof linkedDbId === 'string' && nextDbs[linkedDbId]) {
            delete nextDbs[linkedDbId];
          }
          for (const inlineDbId of collectInlineDbIdsFromDoc(page.content)) {
            delete nextDbs[inlineDbId];
          }
          delete nextPages[id];
        }
      }
      return { ...prev, pages: nextPages, databases: nextDbs };
    });
    if (sidePeekRef.current && removedSet.has(sidePeekRef.current)) {
      setSidePeekPageId(null);
    }
    void pruneUnusedAssets(nextSnapshot);
    showToast('Trash emptied');
  }, [commitWorkspace, showToast]);

  const updateDatabaseSchema = useCallback(
    (databaseId: string, patch: Partial<DatabaseSchema>) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, ...patch },
          },
        };
      });
    },
    [commitWorkspace]
  );

  const reorderDatabaseRow = useCallback(
    (
      databaseId: string,
      draggedRowId: string,
      targetRowId: string,
      position: 'before' | 'after'
    ) => {
      if (draggedRowId === targetRowId) return;
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        const filtered = db.rowIds.filter((id) => id !== draggedRowId);
        const targetIdx = filtered.indexOf(targetRowId);
        if (targetIdx === -1) return prev;
        const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
        filtered.splice(insertIdx, 0, draggedRowId);

        const nextPages = { ...prev.pages };
        filtered.forEach((id, idx) => {
          if (nextPages[id]) {
            nextPages[id] = { ...nextPages[id], order: idx };
          }
        });
        return {
          ...prev,
          pages: nextPages,
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, rowIds: filtered },
          },
        };
      }, true);
    },
    [commitWorkspace]
  );

  const addDatabaseRow = useCallback(
    (databaseId: string, initialValues: Record<string, PropertyValue> = {}, title = 'Untitled'): string => {
      const rowId = makeId('row');
      const now = Date.now();
      let firedNames: string[] = [];
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        const ownerPage = Object.values(prev.pages).find(
          (p) => p.dbValues._linkedDatabaseId === databaseId
        );
        const autoRes = applyDatabaseAutomations(db, initialValues, null, true);
        firedNames = autoRes.triggeredRules;
        const newRow: PageRecord = {
          id: rowId,
          parentId: ownerPage?.id ?? prev.activePageId ?? null,
          databaseId,
          kind: 'page',
          title,
          icon: '📄',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: { ...autoRes.nextValues },
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: db.rowIds.length,
        };
        const todayKey = formatLocalIsoDate(new Date());
        return {
          ...prev,
          pages: { ...prev.pages, [rowId]: newRow },
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, rowIds: [...db.rowIds, rowId] },
          },
          dailyActivity: {
            ...(prev.dailyActivity ?? {}),
            [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
          },
        };
      }, true);
      if (firedNames.length > 0) {
        showToast(`Automation ran: ${firedNames[0]}`);
      }
      return rowId;
    },
    [commitWorkspace, showToast]
  );

  const updateDatabaseRowValue = useCallback(
    (rowId: string, columnId: string, value: PropertyValue) => {
      const recordUndo = typeof value === 'boolean' || Array.isArray(value);
      let firedNames: string[] = [];
      commitWorkspace((prev) => {
        const row = prev.pages[rowId];
        if (!row) return prev;
        const todayKey = formatLocalIsoDate(new Date());
        const nextDailyActivity = {
          ...(prev.dailyActivity ?? {}),
          [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
        };
        if (columnId === 'title') {
          return {
            ...prev,
            pages: {
              ...prev.pages,
              [rowId]: { ...row, title: String(value ?? ''), updatedAt: Date.now() },
            },
            dailyActivity: nextDailyActivity,
          };
        }
        let nextValues: Record<string, PropertyValue> = { ...row.dbValues, [columnId]: value };
        const db = row.databaseId ? prev.databases[row.databaseId] : undefined;
        if (db && db.automations && db.automations.length > 0) {
          const autoRes = applyDatabaseAutomations(db, nextValues, columnId, false);
          nextValues = autoRes.nextValues;
          firedNames = autoRes.triggeredRules;
        }
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [rowId]: {
              ...row,
              dbValues: nextValues,
              updatedAt: Date.now(),
            },
          },
          dailyActivity: nextDailyActivity,
        };
      }, recordUndo);
      if (firedNames.length > 0) {
        showToast(`Automation ran: ${firedNames[0]}`);
      }
    },
    [commitWorkspace, showToast]
  );

  const updateDatabaseRowValues = useCallback(
    (
      updates: Array<{ rowId: string; columnId: string; value: PropertyValue }>,
      recordUndo = true
    ) => {
      if (updates.length === 0) return;
      const now = Date.now();
      commitWorkspace((prev) => {
        let changed = false;
        const nextPages = { ...prev.pages };
        for (const u of updates) {
          const row = nextPages[u.rowId];
          if (!row) continue;
          changed = true;
          if (u.columnId === 'title') {
            nextPages[u.rowId] = { ...row, title: String(u.value ?? ''), updatedAt: now };
          } else {
            nextPages[u.rowId] = {
              ...row,
              dbValues: { ...row.dbValues, [u.columnId]: u.value },
              updatedAt: now,
            };
          }
        }
        return changed ? { ...prev, pages: nextPages } : prev;
      }, recordUndo);
    },
    [commitWorkspace]
  );

  const addDatabaseColumn = useCallback(
    (databaseId: string, name: string, type: PropertyType): string => {
      const colId = makeId('col');

      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;

        const otherDb = Object.values(prev.databases).find((d) => d.id !== databaseId) ?? db;
        const firstRelationCol = db.columns.find((c) => c.type === 'relation');

        const newCol: DatabaseColumn = {
          id: colId,
          name: name.trim() || 'Property',
          type,
          width:
            type === 'checkbox'
              ? 90
              : type === 'number' || type === 'rollup'
                ? 110
                : type === 'relation'
                  ? 185
                  : type === 'formula'
                    ? 150
                    : type === 'createdTime' || type === 'lastEditedTime'
                      ? 160
                      : 145,
          formula: type === 'formula' ? '' : undefined,
          relationDatabaseId: type === 'relation' ? otherDb.id : undefined,
          rollupRelationColumnId: type === 'rollup' ? firstRelationCol?.id : undefined,
          rollupTargetColumnId: type === 'rollup' ? 'title' : undefined,
          rollupAggregation: type === 'rollup' ? 'count' : undefined,
          options:
            type === 'select' || type === 'multiSelect' || type === 'status'
              ? [
                  { id: makeId('opt'), name: 'Option 1', color: 'blue' },
                  { id: makeId('opt'), name: 'Option 2', color: 'green' },
                ]
              : undefined,
        };

        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              columns: [...db.columns, newCol],
              views: db.views.map((v) => ({
                ...v,
                visiblePropertyIds: [...v.visiblePropertyIds, colId],
              })),
            },
          },
        };
      }, true);
      return colId;
    },
    [commitWorkspace]
  );

  const updateDatabaseColumn = useCallback(
    (databaseId: string, columnId: string, patch: Partial<DatabaseColumn>) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              columns: db.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c)),
            },
          },
        };
      });
    },
    [commitWorkspace]
  );

  const deleteDatabaseColumn = useCallback(
    (databaseId: string, columnId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db || columnId === 'title') return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              columns: db.columns.filter((c) => c.id !== columnId),
              views: db.views.map((v) => ({
                ...v,
                visiblePropertyIds: v.visiblePropertyIds.filter((id) => id !== columnId),
                filters: v.filters.filter((f) => f.columnId !== columnId),
                sorts: v.sorts.filter((s) => s.columnId !== columnId),
              })),
            },
          },
        };
      }, true);
      showToast('Property removed', { label: 'Undo', onClick: undoWorkspace });
    },
    [commitWorkspace, showToast, undoWorkspace]
  );

  const addDatabaseView = useCallback(
    (databaseId: string, type: DatabaseViewType, name?: string): string => {
      const viewId = makeId('view');
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        const groupCol = db.columns.find((c) => c.type === 'status' || c.type === 'select');
        const dateCol = db.columns.find((c) => c.type === 'date');
        const numCol = db.columns.find((c) => c.type === 'number');
        const groupCols = db.columns.filter(
          (c) => c.type === 'status' || c.type === 'select' || c.type === 'multiSelect'
        );
        const defaultName =
          name ||
          (type === 'table'
            ? 'Table'
            : type === 'board'
            ? 'Board'
            : type === 'gallery'
            ? 'Gallery'
            : type === 'list'
            ? 'List'
            : type === 'timeline'
            ? 'Timeline'
            : type === 'chart'
            ? 'Chart'
            : type === 'pivot'
            ? 'Pivot'
            : type === 'form'
            ? 'Form'
            : 'Calendar');
        const newView: DatabaseView = {
          id: viewId,
          name: defaultName,
          type,
          filters: [],
          sorts: [],
          groupByColumnId: type === 'board' ? groupCol?.id : undefined,
          dateColumnId: type === 'calendar' || type === 'timeline' ? dateCol?.id : undefined,
          chartType: type === 'chart' ? 'bar' : undefined,
          chartGroupByColumnId: type === 'chart' ? groupCol?.id : undefined,
          chartMetricColumnId: type === 'chart' ? numCol?.id : undefined,
          chartMetricAggregation: type === 'chart' ? (numCol ? 'sum' : 'count') : undefined,
          pivotRowColumnId: type === 'pivot' ? groupCols[0]?.id ?? groupCol?.id : undefined,
          pivotColColumnId:
            type === 'pivot' ? groupCols[1]?.id ?? groupCols[0]?.id ?? groupCol?.id : undefined,
          pivotMetricColumnId: type === 'pivot' ? numCol?.id : undefined,
          pivotAggregation: type === 'pivot' ? (numCol ? 'sum' : 'count') : undefined,
          visiblePropertyIds:
            type === 'table' || type === 'form'
              ? db.columns.map((c) => c.id)
              : db.columns.filter((c) => c.id !== 'title').slice(0, 3).map((c) => c.id),
          aggregations: type === 'table' ? { title: 'count' } : undefined,
          cardCover: type === 'gallery' ? 'cover' : undefined,
        };
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              views: [...db.views, newView],
              activeViewId: viewId,
            },
          },
        };
      });
      return viewId;
    },
    [commitWorkspace]
  );

  const updateDatabaseView = useCallback(
    (databaseId: string, viewId: string, patch: Partial<DatabaseView>) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              views: db.views.map((v) => (v.id === viewId ? { ...v, ...patch } : v)),
            },
          },
        };
      });
    },
    [commitWorkspace]
  );

  const deleteDatabaseView = useCallback(
    (databaseId: string, viewId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db || db.views.length <= 1) return prev;
        const nextViews = db.views.filter((v) => v.id !== viewId);
        const nextActive = db.activeViewId === viewId ? nextViews[0].id : db.activeViewId;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, views: nextViews, activeViewId: nextActive },
          },
        };
      }, true);
      showToast('View removed', { label: 'Undo', onClick: undoWorkspace });
    },
    [commitWorkspace, showToast, undoWorkspace]
  );

  const setActiveDatabaseView = useCallback(
    (databaseId: string, viewId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, activeViewId: viewId },
          },
        };
      });
    },
    [commitWorkspace]
  );

  const addDatabaseTemplate = useCallback(
    (databaseId: string, template: Omit<DatabaseRowTemplate, 'id'>): string => {
      const tplId = makeId('tpl');
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        const nextTemplates = [...(db.templates ?? []), { ...template, id: tplId }];
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, templates: nextTemplates },
          },
        };
      }, true);
      showToast(`Template "${template.name}" saved`);
      return tplId;
    },
    [commitWorkspace, showToast]
  );

  const deleteDatabaseTemplate = useCallback(
    (databaseId: string, templateId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              templates: (db.templates ?? []).filter((t) => t.id !== templateId),
            },
          },
        };
      }, true);
    },
    [commitWorkspace]
  );

  const addDatabaseRowFromTemplate = useCallback(
    (databaseId: string, templateId: string): string | null => {
      const db = latestWorkspaceRef.current.databases[databaseId];
      const tpl = db?.templates?.find((t) => t.id === templateId);
      if (!db || !tpl) return null;
      const rowId = makeId('row');
      const now = Date.now();
      commitWorkspace((prev) => {
        const curDb = prev.databases[databaseId];
        if (!curDb) return prev;
        const ownerPage = Object.values(prev.pages).find(
          (p) => p.dbValues._linkedDatabaseId === databaseId
        );
        const newRow: PageRecord = {
          id: rowId,
          parentId: ownerPage?.id ?? prev.activePageId ?? null,
          databaseId,
          kind: 'page',
          title: `New ${tpl.name}`,
          icon: tpl.icon || '📄',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: structuredClone(tpl.values),
          content: structuredClone(tpl.content),
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: curDb.rowIds.length,
        };
        return {
          ...prev,
          pages: { ...prev.pages, [rowId]: newRow },
          databases: {
            ...prev.databases,
            [databaseId]: { ...curDb, rowIds: [...curDb.rowIds, rowId] },
          },
        };
      }, true);
      setSidePeekPageId(rowId);
      showToast(`Created from "${tpl.name}"`);
      return rowId;
    },
    [commitWorkspace, showToast]
  );

  const createSyncedBlock = useCallback(
    (title = 'Synced Block', initialMarkdown = 'Shared content synced across pages.'): string => {
      const syncId = makeId('sync');
      commitWorkspace((prev) => ({
        ...prev,
        syncedBlocks: {
          ...(prev.syncedBlocks ?? {}),
          [syncId]: {
            id: syncId,
            title,
            markdown: initialMarkdown,
            updatedAt: Date.now(),
          },
        },
      }));
      return syncId;
    },
    [commitWorkspace]
  );

  const updateSyncedBlock = useCallback(
    (syncId: string, patch: Partial<Pick<SyncedBlockRecord, 'title' | 'markdown'>>) => {
      commitWorkspace((prev) => {
        const existing = prev.syncedBlocks?.[syncId] ?? {
          id: syncId,
          title: 'Synced Block',
          markdown: '',
          updatedAt: Date.now(),
        };
        return {
          ...prev,
          syncedBlocks: {
            ...(prev.syncedBlocks ?? {}),
            [syncId]: {
              ...existing,
              ...patch,
              updatedAt: Date.now(),
            },
          },
        };
      });
    },
    [commitWorkspace]
  );

  const openOrCreateDailyNote = useCallback(
    (dateIso?: string, opts?: { navigate?: boolean }): string => {
      const shouldNavigate = opts?.navigate !== false;
      const targetIso =
        dateIso ??
        (() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
            d.getDate()
          ).padStart(2, '0')}`;
        })();

      let createdId = '';
      let existed = false;
      let carriedCount = 0;

      commitWorkspace((prev) => {
        const activePages = Object.values(prev.pages).filter(
          (p) => p.trashedAt === null && p.databaseId === null
        );
        const existingNote = activePages.find(
          (p) => p.title.trim() === targetIso
        );
        if (existingNote) {
          createdId = existingNote.id;
          existed = true;
          if (!shouldNavigate || prev.activePageId === existingNote.id) {
            return prev;
          }
          return { ...prev, activePageId: existingNote.id };
        }

        const nextPages = { ...prev.pages };
        const now = Date.now();

        // Find or create "Daily Notes" parent hub
        let hub = activePages.find(
          (p) => p.title.trim().toLowerCase() === 'daily notes' && p.parentId === null
        );
        if (!hub) {
          const hubId = makeId('page');
          hub = {
            id: hubId,
            parentId: null,
            databaseId: null,
            kind: 'page',
            title: 'Daily Notes',
            icon: '📅',
            cover: null,
            favorite: false,
            locked: false,
            fontStyle: 'default',
            smallText: false,
            fullWidth: false,
            pageProperties: [],
            dbValues: {},
            content: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'Your chronological offline daily journal. Press Ctrl+Shift+D anytime to jump straight to today.',
                    },
                  ],
                },
              ],
            },
            trashedAt: null,
            createdAt: now,
            updatedAt: now,
            order: activePages.filter((p) => p.parentId === null).length,
          };
          nextPages[hubId] = hub;
        }

        // Carry over unchecked tasks from the most recent prior daily note
        const priorNotes = Object.values(nextPages)
          .filter(
            (p) =>
              p.trashedAt === null &&
              p.parentId === hub!.id &&
              /^\d{4}-\d{2}-\d{2}$/.test(p.title.trim()) &&
              p.title.trim() < targetIso
          )
          .sort((a, b) => b.title.localeCompare(a.title));

        const carriedTaskItems: RichDocNode[] = [];
        const collectUnchecked = (node: RichDocNode | undefined): void => {
          if (!node) return;
          if (node.type === 'taskItem' && node.attrs?.checked !== true) {
            carriedTaskItems.push(structuredClone(node));
            return;
          }
          if (node.content) {
            for (const c of node.content) collectUnchecked(c);
          }
        };
        if (priorNotes[0]) {
          collectUnchecked(priorNotes[0].content);
        }
        carriedCount = carriedTaskItems.length;

        const noteId = makeId('page');
        createdId = noteId;
        const noteBlocks: RichDocNode[] = [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Top Priorities' }],
          },
          {
            type: 'taskList',
            content:
              carriedTaskItems.length > 0
                ? carriedTaskItems
                : [
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Capture key goals for today' }] }],
                    },
                  ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Scratchpad & Notes' }],
          },
          { type: 'paragraph', content: [] },
        ];

        nextPages[noteId] = {
          id: noteId,
          parentId: hub.id,
          databaseId: null,
          kind: 'page',
          title: targetIso,
          icon: '🗓️',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [
            { id: makeId('pp'), name: 'Date', type: 'date', value: targetIso },
            { id: makeId('pp'), name: 'Tags', type: 'multiSelect', value: ['Daily Note'], color: 'blue' },
          ],
          dbValues: {},
          content: { type: 'doc', content: noteBlocks },
          trashedAt: null,
          createdAt: now + 1,
          updatedAt: now + 1,
          order: priorNotes.length,
        };

        return {
          ...prev,
          pages: nextPages,
          activePageId: shouldNavigate ? noteId : prev.activePageId,
        };
      }, shouldNavigate);

      if (createdId && shouldNavigate) {
        setSidePeekPageId(null);
        pushNavHistory(createdId);
        if (!existed) {
          showToast(
            carriedCount > 0
              ? `Created ${targetIso} (carried over ${carriedCount} open task${carriedCount === 1 ? '' : 's'})`
              : `Created Daily Note ${targetIso}`
          );
        }
      }
      return createdId;
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const savePageSnapshotNow = useCallback(
    async (pageId: string, label?: string): Promise<PageSnapshot | null> => {
      const page = latestWorkspaceRef.current.pages[pageId];
      if (!page) return null;
      const snap = createSnapshotFromPage(page, label ?? 'Manual snapshot');
      await savePageSnapshot(snap);
      lastAutoSnapshotRef.current[pageId] = Date.now();
      showToast('Snapshot saved');
      return snap;
    },
    [showToast]
  );

  const restorePageSnapshot = useCallback(
    (pageId: string, snapshot: PageSnapshot) => {
      commitWorkspace((prev) => {
        const existing = prev.pages[pageId];
        if (!existing) return prev;
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...existing,
              title: snapshot.title,
              icon: snapshot.icon,
              content: structuredClone(snapshot.content),
              pageProperties: structuredClone(snapshot.pageProperties),
              updatedAt: Date.now(),
            },
          },
        };
      }, true);
      setWorkspaceResetEpoch((e) => e + 1);
      showToast('Restored page version');
    },
    [commitWorkspace, showToast]
  );

  const importBulkResult = useCallback(
    (result: BulkImportResult) => {
      const pageCount = result.pages.length;
      const databaseCount = result.databases.length;
      if (pageCount === 0 && databaseCount === 0) return;

      const addedPages: Record<string, PageRecord> = {};
      for (const p of result.pages) {
        addedPages[p.id] = p;
      }
      const addedDatabases: Record<string, DatabaseSchema> = {};
      for (const d of result.databases) {
        addedDatabases[d.id] = d;
      }
      const firstPageId =
        result.pages.find((p) => p.parentId === null)?.id ?? result.pages[0]?.id ?? null;

      commitWorkspace((prev) => ({
        ...prev,
        pages: { ...prev.pages, ...addedPages },
        databases: { ...prev.databases, ...addedDatabases },
        activePageId: firstPageId ?? prev.activePageId,
      }), true);
      if (firstPageId) {
        setSidePeekPageId(null);
        pushNavHistory(firstPageId);
      }
      showToast(
        `Imported ${pageCount} page${pageCount === 1 ? '' : 's'}${
          databaseCount > 0
            ? ` and ${databaseCount} database${databaseCount === 1 ? '' : 's'}`
            : ''
        }`
      );
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const enableVaultEncryption = useCallback(
    async (passphrase: string) => {
      const current = latestWorkspaceRef.current;
      const envelope = await encryptVaultPayload(JSON.stringify(current), passphrase);
      await saveEncryptedVaultEnvelope(envelope);
      await clearPlaintextWorkspaceStorage();
      vaultPassphraseRef.current = passphrase;
      persistedSnapshotRef.current = current;
      setVaultEncrypted(true);
      setVaultLocked(false);
      vaultLockedRef.current = false;
      showToast('Local AES-256-GCM Vault Lock enabled');
    },
    [showToast]
  );

  const lockVault = useCallback(async () => {
    if (!vaultEncrypted) return;
    if (vaultPassphraseRef.current) {
      const current = latestWorkspaceRef.current;
      const envelope = await encryptVaultPayload(JSON.stringify(current), vaultPassphraseRef.current);
      await saveEncryptedVaultEnvelope(envelope);
    }
    await clearPlaintextWorkspaceStorage();
    vaultPassphraseRef.current = null;
    vaultLockedRef.current = true;
    setVaultLocked(true);
    setSidePeekPageId(null);
  }, [vaultEncrypted]);

  const unlockVault = useCallback(
    async (passphrase: string) => {
      const envelope = await loadEncryptedVaultEnvelope();
      if (!envelope) {
        setVaultEncrypted(false);
        setVaultLocked(false);
        vaultLockedRef.current = false;
        return;
      }
      const plaintext = await decryptVaultPayload(envelope, passphrase);
      const { workspace: parsed, assets } = parseWorkspaceBackupImport(plaintext);
      await restoreAssetsFromBackup(assets);
      vaultPassphraseRef.current = passphrase;
      vaultLockedRef.current = false;
      persistedSnapshotRef.current = parsed;
      latestWorkspaceRef.current = parsed;
      setWorkspace(parsed);
      setWorkspaceResetEpoch((e) => e + 1);
      setNav({ history: parsed.activePageId ? [parsed.activePageId] : [], index: 0 });
      setVaultEncrypted(true);
      setVaultLocked(false);
      showToast('Vault unlocked');
    },
    [showToast]
  );

  const disableVaultEncryption = useCallback(
    async (passphrase: string) => {
      const envelope = await loadEncryptedVaultEnvelope();
      if (envelope) {
        // Verify passphrase before disabling encryption
        await decryptVaultPayload(envelope, passphrase);
      }
      vaultPassphraseRef.current = null;
      await clearEncryptedVaultEnvelope();
      await saveWorkspaceToIndexedDb(latestWorkspaceRef.current);
      persistedSnapshotRef.current = latestWorkspaceRef.current;
      setVaultEncrypted(false);
      setVaultLocked(false);
      vaultLockedRef.current = false;
      showToast('Vault Lock disabled');
    },
    [showToast]
  );

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      commitWorkspace((prev) => ({ ...prev, themeMode: mode }));
    },
    [commitWorkspace]
  );

  const toggleThemeQuick = useCallback(() => {
    commitWorkspace((prev) => {
      const currentlyDark =
        prev.themeMode === 'dark' || (prev.themeMode === 'auto' && systemDarkRef.current);
      return { ...prev, themeMode: currentlyDark ? 'light' : 'dark' };
    });
  }, [commitWorkspace]);

  const importWorkspaceData = useCallback(
    async (data: WorkspaceData, assets?: Record<string, WorkspaceAssetBackupEntry>) => {
      needsFullReplaceRef.current = true;
      await restoreAssetsFromBackup(assets);
      commitWorkspace(() => data);
      setWorkspaceResetEpoch((e) => e + 1);
      setSidePeekPageId(null);
      setNav({ history: data.activePageId ? [data.activePageId] : [], index: 0 });
      void pruneUnusedAssets(data);
      showToast('Workspace restored from backup');
    },
    [commitWorkspace, showToast]
  );

  const importMarkdownText = useCallback(
    (filename: string, rawText: string): string => {
      const fallbackTitle = filename.replace(/\.(md|markdown|txt)$/i, '') || 'Imported Page';
      const draft = importMarkdownToPageDraft(rawText, fallbackTitle);
      const pageId = makeId('page');
      const now = Date.now();
      commitWorkspace((prev) => {
        // Resolve [[Title]] wikilinks without pageId against active pages
        const titleLookup = new Map<string, PageRecord>();
        for (const p of Object.values(prev.pages)) {
          if (p.trashedAt === null && p.title) {
            titleLookup.set(p.title.trim().toLowerCase(), p);
          }
        }
        const resolveWikilinks = (node: RichDocNode): RichDocNode => {
          if (
            node.type === 'wikilink' &&
            !node.attrs?.pageId &&
            typeof node.attrs?.title === 'string'
          ) {
            const matched = titleLookup.get(node.attrs.title.trim().toLowerCase());
            if (matched) {
              return {
                ...node,
                attrs: {
                  ...node.attrs,
                  pageId: matched.id,
                  icon: matched.icon || node.attrs.icon || '📄',
                },
              };
            }
          }
          if (node.content) {
            return { ...node, content: node.content.map(resolveWikilinks) };
          }
          return node;
        };

        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              id: pageId,
              parentId: null,
              databaseId: null,
              kind: 'page',
              title: draft.title,
              icon: draft.icon,
              cover: draft.cover ?? null,
              favorite: draft.favorite,
              locked: draft.locked,
              fontStyle: draft.fontStyle ?? 'default',
              smallText: draft.smallText ?? false,
              fullWidth: draft.fullWidth ?? false,
              pageProperties: draft.pageProperties ?? [],
              dbValues: {},
              content: resolveWikilinks(draft.content),
              trashedAt: null,
              createdAt: now,
              updatedAt: now,
              order: Object.keys(prev.pages).length,
            },
          },
          activePageId: pageId,
        };
      }, true);
      pushNavHistory(pageId);
      showToast(`Imported "${draft.title}"`);
      return pageId;
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const resetDemoWorkspace = useCallback(() => {
    needsFullReplaceRef.current = true;
    const fresh = createSeedWorkspace();
    commitWorkspace(() => fresh);
    setWorkspaceResetEpoch((e) => e + 1);
    setSidePeekPageId(null);
    setNav({ history: [fresh.activePageId], index: 0 });
    void pruneUnusedAssets(fresh);
    showToast('Workspace reset to starter pages');
  }, [commitWorkspace, showToast]);

  const buildQtMirrorSnapshotJson = async (ws: WorkspaceData): Promise<string> => {
    const assets = await collectReferencedAssetBackups(ws);
    const payload = Object.keys(assets).length > 0 ? { ...ws, assets } : ws;
    return JSON.stringify(payload, null, 2);
  };

  const connectLocalFolder = useCallback(async () => {
    if (isQtDesktopEnvironment()) {
      const folderPath = await qtChooseSyncFolder();
      if (!folderPath) return;
      nativeSyncPathRef.current = folderPath;
      const folderLabel = folderPath.split('/').filter(Boolean).pop() || folderPath;
      setLocalSyncFolderName(folderLabel);
      const filesMap = buildMarkdownMirrorMap(latestWorkspaceRef.current);
      const snapshotJson = await buildQtMirrorSnapshotJson(latestWorkspaceRef.current);
      const ok = await qtMirrorMarkdownFiles(folderPath, filesMap, snapshotJson);
      if (!ok) {
        throw new Error('Failed to write Markdown files to the selected local folder.');
      }
      setLastSyncedAt(Date.now());
      showToast(`Mirrored ${Object.keys(filesMap).length} pages to "${folderLabel}"`);
      return;
    }

    const handle = await pickLocalSyncDirectory();
    dirHandleRef.current = handle;
    void savePersistedSyncDirHandle(handle);
    setLocalSyncFolderName(handle.name);
    const { pagesWritten } = await syncWorkspaceToDirectory(handle, latestWorkspaceRef.current);
    setLastSyncedAt(Date.now());
    showToast(`Synced ${pagesWritten} pages to "${handle.name}"`);
  }, [showToast]);

  const syncLocalFolderNow = useCallback(async () => {
    if (isQtDesktopEnvironment()) {
      if (!nativeSyncPathRef.current) {
        await connectLocalFolder();
        return;
      }
      const folderPath = nativeSyncPathRef.current;
      const folderLabel = folderPath.split('/').filter(Boolean).pop() || folderPath;
      const filesMap = buildMarkdownMirrorMap(latestWorkspaceRef.current);
      const snapshotJson = await buildQtMirrorSnapshotJson(latestWorkspaceRef.current);
      const ok = await qtMirrorMarkdownFiles(folderPath, filesMap, snapshotJson);
      if (!ok) {
        throw new Error('Failed to write Markdown files to the selected local folder.');
      }
      setLastSyncedAt(Date.now());
      showToast(`Mirrored ${Object.keys(filesMap).length} pages to "${folderLabel}"`);
      return;
    }

    if (!dirHandleRef.current) {
      await connectLocalFolder();
      return;
    }
    const { pagesWritten } = await syncWorkspaceToDirectory(
      dirHandleRef.current,
      latestWorkspaceRef.current
    );
    setLastSyncedAt(Date.now());
    showToast(`Synced ${pagesWritten} pages to "${dirHandleRef.current.name}"`);
  }, [connectLocalFolder, showToast]);

  const getAllActivePages = useCallback(() => {
    return Object.values(latestWorkspaceRef.current.pages).filter((p) => p.trashedAt === null);
  }, []);

  const canGoBack = useMemo(() => {
    for (let i = nav.index - 1; i >= 0; i--) {
      const id = nav.history[i];
      if (id && workspace.pages[id]?.trashedAt === null) return true;
    }
    return false;
  }, [nav, workspace.pages]);

  const canGoForward = useMemo(() => {
    for (let i = nav.index + 1; i < nav.history.length; i++) {
      const id = nav.history[i];
      if (id && workspace.pages[id]?.trashedAt === null) return true;
    }
    return false;
  }, [nav, workspace.pages]);

  const addDatabaseAutomation = useCallback(
    (databaseId: string, rule: Omit<DatabaseAutomationRule, 'id'>): string => {
      const ruleId = makeId('auto');
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        const nextRule: DatabaseAutomationRule = { ...rule, id: ruleId };
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              automations: [...(db.automations ?? []), nextRule],
            },
          },
        };
      }, true);
      showToast(`Automation "${rule.name}" added`);
      return ruleId;
    },
    [commitWorkspace, showToast]
  );

  const toggleDatabaseAutomation = useCallback(
    (databaseId: string, ruleId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db || !db.automations) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              automations: db.automations.map((r) =>
                r.id === ruleId ? { ...r, enabled: !r.enabled } : r
              ),
            },
          },
        };
      }, true);
    },
    [commitWorkspace]
  );

  const deleteDatabaseAutomation = useCallback(
    (databaseId: string, ruleId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db || !db.automations) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              automations: db.automations.filter((r) => r.id !== ruleId),
            },
          },
        };
      }, true);
      showToast('Automation deleted');
    },
    [commitWorkspace, showToast]
  );

  const addDatabaseSubItem = useCallback(
    (databaseId: string, parentRowId: string, title = 'New sub-item'): string => {
      const rowId = makeId('row');
      const now = Date.now();
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        const parentRow = prev.pages[parentRowId];
        if (!db || !parentRow) return prev;
        const ownerPage = Object.values(prev.pages).find(
          (p) => p.dbValues._linkedDatabaseId === databaseId
        );
        const newRow: PageRecord = {
          id: rowId,
          parentId: ownerPage?.id ?? prev.activePageId ?? null,
          databaseId,
          parentRowId,
          kind: 'page',
          title,
          icon: '↳',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: [],
          dbValues: {
            ...(parentRow.dbValues.status ? { status: parentRow.dbValues.status } : {}),
          },
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: db.rowIds.length,
        };
        return {
          ...prev,
          pages: { ...prev.pages, [rowId]: newRow },
          databases: {
            ...prev.databases,
            [databaseId]: { ...db, rowIds: [...db.rowIds, rowId] },
          },
        };
      }, true);
      return rowId;
    },
    [commitWorkspace]
  );

  const updateRowDependencies = useCallback(
    (rowId: string, blockedByRowIds: string[]) => {
      const deduped = Array.from(new Set(blockedByRowIds.filter((id) => id && id !== rowId)));
      commitWorkspace((prev) => {
        const row = prev.pages[rowId];
        if (!row) return prev;
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [rowId]: {
              ...row,
              blockedByRowIds: deduped,
              updatedAt: Date.now(),
            },
          },
        };
      }, true);
    },
    [commitWorkspace]
  );

  const toggleWorkspaceTask = useCallback(
    (pageId: string, taskIndex: number, nextChecked: boolean, rescheduleRecurring = false) => {
      commitWorkspace((prev) => {
        const page = prev.pages[pageId];
        if (!page) return prev;
        const nextDoc = toggleTaskInDoc(page.content, taskIndex, nextChecked, {
          rescheduleRecurring,
        });
        const todayKey = formatLocalIsoDate(new Date());
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [pageId]: {
              ...page,
              content: nextDoc,
              updatedAt: Date.now(),
            },
          },
          dailyActivity: {
            ...(prev.dailyActivity ?? {}),
            [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
          },
        };
      }, true);
      if (nextChecked && rescheduleRecurring) {
        showToast('Recurring task advanced to next cycle');
      }
    },
    [commitWorkspace, showToast]
  );

  const reviewFlashcard = useCallback(
    (cardId: string, quality: SM2Quality) => {
      commitWorkspace((prev) => {
        const currentProgress = prev.flashcardProgress ?? {};
        const nextState = reviewFlashcardSM2(currentProgress[cardId], quality);
        const todayKey = formatLocalIsoDate(new Date());
        return {
          ...prev,
          flashcardProgress: {
            ...currentProgress,
            [cardId]: nextState,
          },
          dailyActivity: {
            ...(prev.dailyActivity ?? {}),
            [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
          },
        };
      }, false);
    },
    [commitWorkspace]
  );

  const resetFlashcardProgress = useCallback(() => {
    commitWorkspace((prev) => ({
      ...prev,
      flashcardProgress: {},
    }), true);
    showToast('Flashcard schedule reset');
  }, [commitWorkspace, showToast]);

  const setThemePreset = useCallback(
    (preset: ThemePreset) => {
      commitWorkspace((prev) => ({
        ...prev,
        themePreset: preset,
      }), false);
    },
    [commitWorkspace]
  );

  const setAccentColor = useCallback(
    (hex: string) => {
      const cleaned = hex.trim();
      if (cleaned !== '' && !/^#[0-9a-fA-F]{6}$/.test(cleaned)) return;
      commitWorkspace((prev) => ({
        ...prev,
        accentColor: cleaned,
      }), false);
    },
    [commitWorkspace]
  );

  const setWritingGoalWords = useCallback(
    (words: number) => {
      const clamped = Math.max(50, Math.min(50000, Math.round(words || 500)));
      commitWorkspace((prev) => ({
        ...prev,
        writingGoalWords: clamped,
      }), false);
    },
    [commitWorkspace]
  );

  const quickCaptureToWorkspace = useCallback(
    (opts: {
      text: string;
      mode: 'note' | 'task';
      targetPageId?: string | null;
      dueDate?: string;
      recurrence?: '' | 'daily' | 'weekly' | 'monthly';
    }): string => {
      const raw = opts.text.trim();
      if (!raw) return latestWorkspaceRef.current.activePageId;

      const targetId =
        opts.targetPageId && latestWorkspaceRef.current.pages[opts.targetPageId]?.trashedAt === null
          ? opts.targetPageId
          : openOrCreateDailyNote(undefined, { navigate: false });

      const suffixParts: string[] = [];
      if (opts.mode === 'task' && opts.dueDate) suffixParts.push(`@${opts.dueDate}`);
      if (opts.mode === 'task' && opts.recurrence) suffixParts.push(`@${opts.recurrence}`);
      const fullText = suffixParts.length > 0 ? `${raw} ${suffixParts.join(' ')}` : raw;

      const appendedNode: RichDocNode =
        opts.mode === 'task'
          ? {
              type: 'taskList',
              content: [
                {
                  type: 'taskItem',
                  attrs: { checked: false },
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: fullText }] }],
                },
              ],
            }
          : {
              type: 'paragraph',
              content: [{ type: 'text', text: fullText }],
            };

      commitWorkspace((prev) => {
        const page = prev.pages[targetId];
        if (!page) return prev;
        const existingContent = Array.isArray(page.content?.content) ? page.content.content : [];
        const todayKey = formatLocalIsoDate(new Date());
        return {
          ...prev,
          pages: {
            ...prev.pages,
            [targetId]: {
              ...page,
              content: {
                type: 'doc',
                content: [...existingContent, appendedNode],
              },
              updatedAt: Date.now(),
            },
          },
          dailyActivity: {
            ...(prev.dailyActivity ?? {}),
            [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
          },
        };
      }, true);

      const targetTitle = latestWorkspaceRef.current.pages[targetId]?.title || 'Daily Note';
      showToast(
        opts.mode === 'task'
          ? `Task captured to "${targetTitle}"`
          : `Captured to "${targetTitle}"`,
        { label: 'Open', onClick: () => selectPage(targetId) }
      );
      return targetId;
    },
    [commitWorkspace, openOrCreateDailyNote, selectPage, showToast]
  );

  const setScratchpadText = useCallback(
    (text: string) => {
      commitWorkspace((prev) => ({
        ...prev,
        scratchpadText: text.slice(0, 50_000),
      }), false);
    },
    [commitWorkspace]
  );

  const convertScratchpadToPage = useCallback(
    (title?: string): string | null => {
      const text = (latestWorkspaceRef.current.scratchpadText ?? '').trim();
      if (!text) return null;
      const pageTitle = (title || `Scratchpad ${formatLocalIsoDate(new Date())}`).trim();
      const draft = importMarkdownToPageDraft(`${pageTitle}.md`, text);
      const newPageId = makeId('page');
      const now = Date.now();
      commitWorkspace((prev) => {
        const rootSiblings = Object.values(prev.pages).filter(
          (p) => p.trashedAt === null && p.databaseId === null && p.parentId === null
        );
        const page: PageRecord = {
          id: newPageId,
          parentId: null,
          databaseId: null,
          kind: 'page',
          title: pageTitle,
          icon: '📝',
          cover: null,
          favorite: false,
          locked: false,
          fontStyle: 'default',
          smallText: false,
          fullWidth: false,
          pageProperties: draft.pageProperties ?? [],
          dbValues: {},
          content: draft.content,
          trashedAt: null,
          createdAt: now,
          updatedAt: now,
          order: rootSiblings.length,
        };
        return {
          ...prev,
          pages: { ...prev.pages, [newPageId]: page },
          activePageId: newPageId,
        };
      }, true);
      setSidePeekPageId(null);
      pushNavHistory(newPageId);
      showToast(`Created "${pageTitle}" from Scratchpad`);
      return newPageId;
    },
    [commitWorkspace, pushNavHistory, showToast]
  );

  const addCssSnippet = useCallback(
    (snippet: Omit<CustomCssSnippet, 'id' | 'updatedAt'>): string => {
      const id = makeId('css');
      const now = Date.now();
      commitWorkspace((prev) => ({
        ...prev,
        cssSnippets: [
          ...(prev.cssSnippets ?? []),
          { ...snippet, id, updatedAt: now },
        ],
      }), true);
      showToast(`CSS snippet "${snippet.name}" added`);
      return id;
    },
    [commitWorkspace, showToast]
  );

  const updateCssSnippet = useCallback(
    (snippetId: string, patch: Partial<CustomCssSnippet>) => {
      commitWorkspace((prev) => ({
        ...prev,
        cssSnippets: (prev.cssSnippets ?? []).map((s) =>
          s.id === snippetId ? { ...s, ...patch, updatedAt: Date.now() } : s
        ),
      }), false);
    },
    [commitWorkspace]
  );

  const deleteCssSnippet = useCallback(
    (snippetId: string) => {
      commitWorkspace((prev) => ({
        ...prev,
        cssSnippets: (prev.cssSnippets ?? []).filter((s) => s.id !== snippetId),
      }), true);
      showToast('CSS snippet deleted');
    },
    [commitWorkspace, showToast]
  );

  const resetStarterCssSnippets = useCallback(() => {
    commitWorkspace((prev) => {
      const existingIds = new Set((prev.cssSnippets ?? []).map((s) => s.id));
      const missing = STARTER_CSS_SNIPPETS.filter((s) => !existingIds.has(s.id)).map((s) => ({
        ...s,
      }));
      return {
        ...prev,
        cssSnippets: [...(prev.cssSnippets ?? []), ...missing],
      };
    }, true);
    showToast('Starter CSS snippets restored');
  }, [commitWorkspace, showToast]);

  const addCustomCommand = useCallback(
    (cmd: Omit<CustomSlashCommand, 'id' | 'updatedAt'>): string => {
      const normalized = normalizeCustomSlashCommand(cmd);
      commitWorkspace((prev) => ({
        ...prev,
        customCommands: [...(prev.customCommands ?? []), normalized],
      }), true);
      showToast(`Slash command "/${normalized.command}" saved`);
      return normalized.id;
    },
    [commitWorkspace, showToast]
  );

  const deleteCustomCommand = useCallback(
    (commandId: string) => {
      commitWorkspace((prev) => ({
        ...prev,
        customCommands: (prev.customCommands ?? []).filter((c) => c.id !== commandId),
      }), true);
      showToast('Custom command removed');
    },
    [commitWorkspace, showToast]
  );

  const runDatabaseMacro = useCallback(
    (databaseId: string, macroId: string) => {
      const current = latestWorkspaceRef.current;
      const db = current.databases[databaseId];
      const macro = db?.macros?.find((m) => m.id === macroId);
      if (!db || !macro) return;

      const result = executeDatabaseMacro(macro, current, databaseId);
      commitWorkspace((prev) => {
        const res = executeDatabaseMacro(macro, prev, databaseId);
        const todayKey = formatLocalIsoDate(new Date());
        return {
          ...prev,
          pages: res.pages,
          databases: res.databases,
          dailyActivity: {
            ...(prev.dailyActivity ?? {}),
            [todayKey]: ((prev.dailyActivity ?? {})[todayKey] ?? 0) + 1,
          },
        };
      }, true);

      if (result.dailyLogLines.length > 0) {
        const dailyId = openOrCreateDailyNote(undefined, { navigate: false });
        const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        commitWorkspace((prev) => {
          const daily = prev.pages[dailyId];
          if (!daily) return prev;
          const existing = Array.isArray(daily.content?.content) ? daily.content.content : [];
          const logNodes: RichDocNode[] = result.dailyLogLines.map((line) => ({
            type: 'paragraph',
            content: [{ type: 'text', text: `[${stamp}] ${line}` }],
          }));
          return {
            ...prev,
            pages: {
              ...prev.pages,
              [dailyId]: {
                ...daily,
                content: { type: 'doc', content: [...existing, ...logNodes] },
                updatedAt: Date.now(),
              },
            },
          };
        }, false);
      }

      showToast(result.summary, { label: 'Undo', onClick: undoWorkspace });
    },
    [commitWorkspace, openOrCreateDailyNote, showToast, undoWorkspace]
  );

  const addDatabaseMacro = useCallback(
    (databaseId: string, macro: Omit<DatabaseButtonMacro, 'id'>): string => {
      const id = makeId('macro');
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              macros: [...(db.macros ?? []), { ...macro, id }],
            },
          },
        };
      }, true);
      showToast(`Macro button "${macro.name}" created`);
      return id;
    },
    [commitWorkspace, showToast]
  );

  const deleteDatabaseMacro = useCallback(
    (databaseId: string, macroId: string) => {
      commitWorkspace((prev) => {
        const db = prev.databases[databaseId];
        if (!db) return prev;
        return {
          ...prev,
          databases: {
            ...prev.databases,
            [databaseId]: {
              ...db,
              macros: (db.macros ?? []).filter((m) => m.id !== macroId),
            },
          },
        };
      }, true);
      showToast('Macro button removed');
    },
    [commitWorkspace, showToast]
  );

  const setAutoBackupEnabled = useCallback(
    (enabled: boolean) => {
      commitWorkspace((prev) => ({
        ...prev,
        autoBackupEnabled: enabled,
      }), false);
    },
    [commitWorkspace]
  );

  const takeManualBackupSnapshot = useCallback(async (): Promise<WorkspaceBackupEntry> => {
    const entry = await saveRotatedBackupSnapshot(latestWorkspaceRef.current, 'manual');
    showToast('Local backup snapshot saved');
    return entry;
  }, [showToast]);

  const restoreBackupSnapshot = useCallback(
    async (entry: WorkspaceBackupEntry): Promise<void> => {
      await saveRotatedBackupSnapshot(latestWorkspaceRef.current, 'pre-restore');
      const parsed = parseWorkspaceBackupImport(entry.payloadJson);
      await importWorkspaceData(parsed.workspace, parsed.assets);
      showToast('Restored workspace from local backup');
    },
    [importWorkspaceData, showToast]
  );

  const getCustomCommands = useCallback((): CustomSlashCommand[] => {
    return latestWorkspaceRef.current.customCommands ?? [];
  }, []);

  const actionsValue = useMemo<WorkspaceActionsValue>(
    () => ({
      setSidePeekPageId,
      goBack,
      goForward,
      selectPage,
      movePage,
      movePageStep,
      renameWorkspace,
      createPage,
      createInlineDatabase,
      updatePage,
      duplicatePage,
      trashPage,
      trashPages,
      restorePage,
      deletePagePermanently,
      emptyTrash,
      undoWorkspace,
      redoWorkspace,
      updateDatabaseSchema,
      addDatabaseRow,
      reorderDatabaseRow,
      updateDatabaseRowValue,
      updateDatabaseRowValues,
      addDatabaseColumn,
      updateDatabaseColumn,
      deleteDatabaseColumn,
      addDatabaseView,
      updateDatabaseView,
      deleteDatabaseView,
      setActiveDatabaseView,
      addDatabaseTemplate,
      deleteDatabaseTemplate,
      addDatabaseRowFromTemplate,
      addDatabaseAutomation,
      toggleDatabaseAutomation,
      deleteDatabaseAutomation,
      runDatabaseMacro,
      addDatabaseMacro,
      deleteDatabaseMacro,
      addDatabaseSubItem,
      updateRowDependencies,
      toggleWorkspaceTask,
      quickCaptureToWorkspace,
      setScratchpadText,
      convertScratchpadToPage,
      addCssSnippet,
      updateCssSnippet,
      deleteCssSnippet,
      resetStarterCssSnippets,
      addCustomCommand,
      deleteCustomCommand,
      setAutoBackupEnabled,
      takeManualBackupSnapshot,
      restoreBackupSnapshot,
      reviewFlashcard,
      resetFlashcardProgress,
      createSyncedBlock,
      updateSyncedBlock,
      openOrCreateDailyNote,
      savePageSnapshotNow,
      restorePageSnapshot,
      importBulkResult,
      enableVaultEncryption,
      lockVault,
      unlockVault,
      disableVaultEncryption,
      setThemeMode,
      setThemePreset,
      setAccentColor,
      setWritingGoalWords,
      toggleThemeQuick,
      importWorkspaceData,
      importMarkdownText,
      resetDemoWorkspace,
      connectLocalFolder,
      syncLocalFolderNow,
      flushPersistenceNow,
      registerFlushHook,
      getAllActivePages,
      getCustomCommands,
      showToast,
    }),
    [
      goBack,
      goForward,
      selectPage,
      movePage,
      movePageStep,
      renameWorkspace,
      createPage,
      createInlineDatabase,
      updatePage,
      duplicatePage,
      trashPage,
      trashPages,
      restorePage,
      deletePagePermanently,
      emptyTrash,
      undoWorkspace,
      redoWorkspace,
      updateDatabaseSchema,
      addDatabaseRow,
      reorderDatabaseRow,
      updateDatabaseRowValue,
      updateDatabaseRowValues,
      addDatabaseColumn,
      updateDatabaseColumn,
      deleteDatabaseColumn,
      addDatabaseView,
      updateDatabaseView,
      deleteDatabaseView,
      setActiveDatabaseView,
      addDatabaseTemplate,
      deleteDatabaseTemplate,
      addDatabaseRowFromTemplate,
      addDatabaseAutomation,
      toggleDatabaseAutomation,
      deleteDatabaseAutomation,
      runDatabaseMacro,
      addDatabaseMacro,
      deleteDatabaseMacro,
      addDatabaseSubItem,
      updateRowDependencies,
      toggleWorkspaceTask,
      quickCaptureToWorkspace,
      setScratchpadText,
      convertScratchpadToPage,
      addCssSnippet,
      updateCssSnippet,
      deleteCssSnippet,
      resetStarterCssSnippets,
      addCustomCommand,
      deleteCustomCommand,
      setAutoBackupEnabled,
      takeManualBackupSnapshot,
      restoreBackupSnapshot,
      reviewFlashcard,
      resetFlashcardProgress,
      createSyncedBlock,
      updateSyncedBlock,
      openOrCreateDailyNote,
      savePageSnapshotNow,
      restorePageSnapshot,
      importBulkResult,
      enableVaultEncryption,
      lockVault,
      unlockVault,
      disableVaultEncryption,
      setThemeMode,
      setThemePreset,
      setAccentColor,
      setWritingGoalWords,
      toggleThemeQuick,
      importWorkspaceData,
      importMarkdownText,
      resetDemoWorkspace,
      connectLocalFolder,
      syncLocalFolderNow,
      flushPersistenceNow,
      registerFlushHook,
      getAllActivePages,
      getCustomCommands,
      showToast,
    ]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      ...actionsValue,
      workspace,
      workspaceResetEpoch,
      isHydrating,
      vaultEncrypted,
      vaultLocked,
      activePage,
      sidePeekPageId,
      canGoBack,
      canGoForward,
      canUndoWorkspace: historyFlags.canUndo,
      canRedoWorkspace: historyFlags.canRedo,
      resolvedDark,
      localSyncSupported: isLocalFolderSyncSupported(),
      localSyncFolderName,
      lastSyncedAt,
      nativePlatformInfo,
    }),
    [
      actionsValue,
      workspace,
      workspaceResetEpoch,
      isHydrating,
      vaultEncrypted,
      vaultLocked,
      activePage,
      sidePeekPageId,
      canGoBack,
      canGoForward,
      historyFlags,
      resolvedDark,
      localSyncFolderName,
      lastSyncedAt,
      nativePlatformInfo,
    ]
  );

  return (
    <WorkspaceToastContext.Provider value={toastNotification}>
      <WorkspaceActionsContext.Provider value={actionsValue}>
        <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
      </WorkspaceActionsContext.Provider>
    </WorkspaceToastContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }
  return ctx;
}

export function useWorkspaceActions(): WorkspaceActionsValue {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) {
    throw new Error('useWorkspaceActions must be used within WorkspaceProvider');
  }
  return ctx;
}

export function useWorkspaceToast(): ToastNotification | null {
  return useContext(WorkspaceToastContext);
}
