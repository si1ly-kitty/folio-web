import type {
  CanvasState,
  CustomCssSnippet,
  CustomSlashCommand,
  DatabaseSchema,
  FlashcardReviewState,
  PageRecord,
  RichDocNode,
  SyncedBlockRecord,
  ThemeMode,
  ThemePreset,
  WorkspaceBackupEntry,
  WorkspaceData,
} from '../types';
import type { EncryptedVaultEnvelope } from './vaultCrypto';
import { exportPageToMarkdown } from './markdownCodec';
import {
  isQtDesktopEnvironment,
  qtDeleteAsset,
  qtExportTextFile,
  qtLoadAssetDataUrl,
  qtLoadWorkspaceJson,
  qtSaveAssetBlob,
  qtSaveWorkspaceJson,
  waitForQtNativeBridge,
} from './nativeBridge';

const DB_NAME = 'folio_offline_notion_db';
const DB_VERSION = 2;
const LEGACY_STORE = 'workspace_state';
const PAGES_STORE = 'pages';
const DATABASES_STORE = 'databases';
const ASSETS_STORE = 'assets';
const META_STORE = 'meta';
const LEGACY_RECORD_KEY = 'primary_workspace';
const LS_FALLBACK_KEY = 'folio_offline_workspace_v1';
const LS_ENCRYPTED_VAULT_KEY = 'folio_encrypted_vault_v1';
const ENCRYPTED_VAULT_META_KEY = 'encrypted_vault';
const SYNCED_BLOCKS_META_KEY = 'synced_blocks';
const BACKUP_RING_META_KEY = 'backup_ring_v1';
const LS_BACKUP_RING_KEY = 'folio_backup_ring_v1';
const MAX_ROTATED_BACKUPS = 8;
const SYNC_HANDLE_KEY = 'sync_dir_handle';
const SYNC_MANIFEST_FILE = '.folio-sync-manifest.json';

export const FOLIO_ASSET_PREFIX = 'folio-asset://';

export interface WorkspaceMetaRecord {
  version: number;
  workspaceName: string;
  activePageId: string;
  themeMode: ThemeMode;
  themePreset?: ThemePreset;
  accentColor?: string;
  writingGoalWords?: number;
  flashcardProgress?: Record<string, FlashcardReviewState>;
  dailyActivity?: Record<string, number>;
  cssSnippets?: CustomCssSnippet[];
  customCommands?: CustomSlashCommand[];
  scratchpadText?: string;
  autoBackupEnabled?: boolean;
}

export interface DirtyWorkspaceDelta {
  dirtyPages: PageRecord[];
  deletedPageIds: string[];
  dirtyDatabases: DatabaseSchema[];
  deletedDatabaseIds: string[];
  syncedBlocks?: Record<string, SyncedBlockRecord>;
  meta: WorkspaceMetaRecord;
}

export interface WorkspaceAssetBackupEntry {
  mimeType: string;
  dataUrl: string;
}

export interface ParsedWorkspaceBackup {
  workspace: WorkspaceData;
  assets?: Record<string, WorkspaceAssetBackupEntry>;
}

const objectUrlCache = new Map<string, string>();
const inFlightAssetPromises = new Map<string, Promise<string>>();
let dbPromise: Promise<IDBDatabase> | null = null;
let dirSyncQueue: Promise<unknown> = Promise.resolve();

export function getCachedAssetUrlSync(src: string): string {
  if (!src.startsWith(FOLIO_ASSET_PREFIX)) return src;
  return objectUrlCache.get(src.slice(FOLIO_ASSET_PREFIX.length)) ?? '';
}

function openIndexedDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PAGES_STORE)) {
        db.createObjectStore(PAGES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(DATABASES_STORE)) {
        db.createObjectStore(DATABASES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(ASSETS_STORE)) {
        db.createObjectStore(ASSETS_STORE);
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

export async function loadWorkspaceFromIndexedDb(): Promise<WorkspaceData | null> {
  // 0. Native C++20 / Qt 6 desktop disk storage (~/.local/share/FolioPKM/Folio/workspace/workspace.json)
  if (isQtDesktopEnvironment()) {
    try {
      const diskJson = await qtLoadWorkspaceJson();
      if (diskJson) {
        const parsed = JSON.parse(diskJson) as WorkspaceData;
        if (parsed && parsed.pages && parsed.databases) {
          return parsed;
        }
      }
    } catch {
      // Fall through to IndexedDB backup
    }
  }

  try {
    const db = await openIndexedDb();

    // 1. Read from v2 multi-store schema first
    const tx = db.transaction([PAGES_STORE, DATABASES_STORE, META_STORE], 'readonly');
    const [pagesArr, dbsArr, meta, syncedBlocks] = await Promise.all([
      idbReq<PageRecord[]>(tx.objectStore(PAGES_STORE).getAll()),
      idbReq<DatabaseSchema[]>(tx.objectStore(DATABASES_STORE).getAll()),
      idbReq<WorkspaceMetaRecord | undefined>(tx.objectStore(META_STORE).get('workspace')),
      idbReq<Record<string, SyncedBlockRecord> | undefined>(
        tx.objectStore(META_STORE).get(SYNCED_BLOCKS_META_KEY)
      ),
    ]);

    if (meta) {
      const pages: Record<string, PageRecord> = {};
      for (const p of pagesArr) pages[p.id] = p;
      const databases: Record<string, DatabaseSchema> = {};
      for (const d of dbsArr) databases[d.id] = d;
      return {
        version: meta.version ?? 1,
        workspaceName: meta.workspaceName ?? 'Folio Workspace',
        activePageId:
          meta.activePageId && pages[meta.activePageId]
            ? meta.activePageId
            : pagesArr[0]?.id ?? '',
        themeMode: meta.themeMode ?? 'auto',
        themePreset: meta.themePreset ?? 'default',
        accentColor: meta.accentColor ?? '',
        writingGoalWords: meta.writingGoalWords ?? 500,
        flashcardProgress: meta.flashcardProgress ?? {},
        dailyActivity: meta.dailyActivity ?? {},
        cssSnippets: Array.isArray(meta.cssSnippets) ? meta.cssSnippets : [],
        customCommands: Array.isArray(meta.customCommands) ? meta.customCommands : [],
        scratchpadText: typeof meta.scratchpadText === 'string' ? meta.scratchpadText : '',
        autoBackupEnabled: meta.autoBackupEnabled !== false,
        pages,
        databases,
        syncedBlocks: syncedBlocks ?? {},
      };
    }

    // 2. Seamless migration from legacy v1 single-blob store if present
    if (db.objectStoreNames.contains(LEGACY_STORE)) {
      const legacyTx = db.transaction(LEGACY_STORE, 'readonly');
      const legacyData = await idbReq<WorkspaceData | undefined>(
        legacyTx.objectStore(LEGACY_STORE).get(LEGACY_RECORD_KEY)
      );
      if (legacyData && legacyData.pages && legacyData.databases) {
        await saveWorkspaceToIndexedDb(legacyData);
        return legacyData;
      }
    }
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceData;
    if (parsed && parsed.pages && parsed.databases) {
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Full replace write (used on seed init, JSON backup import, or workspace reset).
 */
export async function saveWorkspaceToIndexedDb(workspace: WorkspaceData): Promise<void> {
  if (isQtDesktopEnvironment()) {
    void qtSaveWorkspaceJson(JSON.stringify(workspace));
  }
  try {
    const db = await openIndexedDb();
    const tx = db.transaction([PAGES_STORE, DATABASES_STORE, META_STORE], 'readwrite');
    const pageStore = tx.objectStore(PAGES_STORE);
    const dbStore = tx.objectStore(DATABASES_STORE);
    const metaStore = tx.objectStore(META_STORE);

    pageStore.clear();
    for (const page of Object.values(workspace.pages)) {
      pageStore.put(page);
    }

    dbStore.clear();
    for (const schema of Object.values(workspace.databases)) {
      dbStore.put(schema);
    }

    const meta: WorkspaceMetaRecord = {
      version: workspace.version,
      workspaceName: workspace.workspaceName,
      activePageId: workspace.activePageId,
      themeMode: workspace.themeMode,
      themePreset: workspace.themePreset ?? 'default',
      accentColor: workspace.accentColor ?? '',
      writingGoalWords: workspace.writingGoalWords ?? 500,
      flashcardProgress: workspace.flashcardProgress ?? {},
      dailyActivity: workspace.dailyActivity ?? {},
      cssSnippets: workspace.cssSnippets ?? [],
      customCommands: workspace.customCommands ?? [],
      scratchpadText: workspace.scratchpadText ?? '',
      autoBackupEnabled: workspace.autoBackupEnabled !== false,
    };
    metaStore.put(meta, 'workspace');
    if (workspace.syncedBlocks) {
      metaStore.put(workspace.syncedBlocks, SYNCED_BLOCKS_META_KEY);
    }

    await txComplete(tx);
  } catch {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(workspace));
    } catch {
      // Storage quota full; ignore silently
    }
  }
}

/**
 * Incremental dirty-only write: updates ONLY changed pages/databases + meta,
 * preventing micro-stutters on large workspaces (100+ pages).
 */
export async function saveWorkspaceDeltaToIndexedDb(
  delta: DirtyWorkspaceDelta,
  fullFallback?: WorkspaceData
): Promise<boolean> {
  if (isQtDesktopEnvironment() && fullFallback) {
    const ok = await qtSaveWorkspaceJson(JSON.stringify(fullFallback));
    if (ok) {
      // Keep local IndexedDB mirror updated as non-blocking secondary backup
      void openIndexedDb()
        .then((db) => {
          const tx = db.transaction([PAGES_STORE, DATABASES_STORE, META_STORE], 'readwrite');
          for (const page of delta.dirtyPages) tx.objectStore(PAGES_STORE).put(page);
          for (const delId of delta.deletedPageIds) tx.objectStore(PAGES_STORE).delete(delId);
          for (const schema of delta.dirtyDatabases) tx.objectStore(DATABASES_STORE).put(schema);
          for (const delDbId of delta.deletedDatabaseIds) tx.objectStore(DATABASES_STORE).delete(delDbId);
          tx.objectStore(META_STORE).put(delta.meta, 'workspace');
          if (delta.syncedBlocks) {
            tx.objectStore(META_STORE).put(delta.syncedBlocks, SYNCED_BLOCKS_META_KEY);
          }
          return txComplete(tx);
        })
        .catch(() => {});
      return true;
    }
  }
  try {
    const db = await openIndexedDb();
    const tx = db.transaction([PAGES_STORE, DATABASES_STORE, META_STORE], 'readwrite');
    const pageStore = tx.objectStore(PAGES_STORE);
    const dbStore = tx.objectStore(DATABASES_STORE);
    const metaStore = tx.objectStore(META_STORE);

    for (const page of delta.dirtyPages) {
      pageStore.put(page);
    }
    for (const delId of delta.deletedPageIds) {
      pageStore.delete(delId);
    }
    for (const schema of delta.dirtyDatabases) {
      dbStore.put(schema);
    }
    for (const delDbId of delta.deletedDatabaseIds) {
      dbStore.delete(delDbId);
    }
    metaStore.put(delta.meta, 'workspace');
    if (delta.syncedBlocks) {
      metaStore.put(delta.syncedBlocks, SYNCED_BLOCKS_META_KEY);
    }

    await txComplete(tx);
    return true;
  } catch {
    if (fullFallback) {
      try {
        localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(fullFallback));
        return true;
      } catch {
        // Ignore quota errors
      }
    }
    return false;
  }
}

export async function saveEncryptedVaultEnvelope(envelope: EncryptedVaultEnvelope): Promise<void> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put(envelope, ENCRYPTED_VAULT_META_KEY);
    await txComplete(tx);
  } catch {
    // Fall back to localStorage below
  }
  try {
    localStorage.setItem(LS_ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
  } catch {
    // Quota error ignored
  }
}

export async function loadEncryptedVaultEnvelope(): Promise<EncryptedVaultEnvelope | null> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readonly');
    const env = await idbReq<EncryptedVaultEnvelope | undefined>(
      tx.objectStore(META_STORE).get(ENCRYPTED_VAULT_META_KEY)
    );
    if (env && env.format === 'folio-encrypted-v1' && env.ciphertext) {
      return env;
    }
  } catch {
    // Fall back to localStorage
  }
  try {
    const raw = localStorage.getItem(LS_ENCRYPTED_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedVaultEnvelope;
    if (parsed && parsed.format === 'folio-encrypted-v1' && parsed.ciphertext) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export async function clearEncryptedVaultEnvelope(): Promise<void> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).delete(ENCRYPTED_VAULT_META_KEY);
    await txComplete(tx);
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem(LS_ENCRYPTED_VAULT_KEY);
  } catch {
    // Ignore
  }
}

export async function clearPlaintextWorkspaceStorage(): Promise<void> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction([PAGES_STORE, DATABASES_STORE, META_STORE], 'readwrite');
    tx.objectStore(PAGES_STORE).clear();
    tx.objectStore(DATABASES_STORE).clear();
    tx.objectStore(META_STORE).delete('workspace');
    tx.objectStore(META_STORE).delete(SYNCED_BLOCKS_META_KEY);
    await txComplete(tx);
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Binary Asset Store: saves pasted screenshots / uploaded images as Blobs in
 * IndexedDB `assets` store instead of bloating document JSON with huge base64 strings.
 */
export async function saveAssetBlob(blob: Blob): Promise<string> {
  const assetId = `asset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  if (isQtDesktopEnvironment()) {
    try {
      const nativeUri = await qtSaveAssetBlob(assetId, blob);
      if (nativeUri) {
        const objectUrl = URL.createObjectURL(blob);
        objectUrlCache.set(assetId, objectUrl);
        return nativeUri;
      }
    } catch {
      // Fall through to IndexedDB
    }
  }

  try {
    const db = await openIndexedDb();
    const tx = db.transaction(ASSETS_STORE, 'readwrite');
    tx.objectStore(ASSETS_STORE).put(blob, assetId);
    await txComplete(tx);
    const objectUrl = URL.createObjectURL(blob);
    objectUrlCache.set(assetId, objectUrl);
    return `${FOLIO_ASSET_PREFIX}${assetId}`;
  } catch {
    // Graceful fallback to Data URL if IndexedDB is unavailable
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read asset'));
      reader.readAsDataURL(blob);
    });
  }
}

export async function resolveAssetUrl(src: string): Promise<string> {
  if (!src.startsWith(FOLIO_ASSET_PREFIX)) return src;
  const assetId = src.slice(FOLIO_ASSET_PREFIX.length);
  const cached = objectUrlCache.get(assetId);
  if (cached) return cached;

  const existing = inFlightAssetPromises.get(assetId);
  if (existing) return existing;

  const promise = (async () => {
    if (isQtDesktopEnvironment()) {
      try {
        const dataUrl = await qtLoadAssetDataUrl(assetId);
        if (dataUrl) {
          objectUrlCache.set(assetId, dataUrl);
          return dataUrl;
        }
      } catch {
        // Fall through to IndexedDB
      }
    }

    try {
      const db = await openIndexedDb();
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const blob = await idbReq<Blob | undefined>(tx.objectStore(ASSETS_STORE).get(assetId));
      if (blob instanceof Blob) {
        const recheck = objectUrlCache.get(assetId);
        if (recheck) return recheck;
        const url = URL.createObjectURL(blob);
        objectUrlCache.set(assetId, url);
        return url;
      }
    } catch {
      // Fall through
    }
    return '';
  })().finally(() => {
    inFlightAssetPromises.delete(assetId);
  });

  inFlightAssetPromises.set(assetId, promise);
  return promise;
}

export function collectReferencedAssetIds(workspace: WorkspaceData): Set<string> {
  const ids = new Set<string>();
  const maybeAdd = (uri: unknown): void => {
    if (typeof uri === 'string' && uri.startsWith(FOLIO_ASSET_PREFIX)) {
      ids.add(uri.slice(FOLIO_ASSET_PREFIX.length));
    }
  };
  const walkNode = (node: RichDocNode | undefined): void => {
    if (!node) return;
    if (node.type === 'image' || node.type === 'audioNote' || node.type === 'pdfEmbed') {
      maybeAdd(node.attrs?.src);
    }
    if (node.content) {
      for (const child of node.content) {
        walkNode(child);
      }
    }
  };
  for (const page of Object.values(workspace.pages)) {
    maybeAdd(page.icon);
    if (page.cover?.type === 'image') {
      maybeAdd(page.cover.value);
    }
    walkNode(page.content);
  }
  return ids;
}

export async function pruneUnusedAssets(workspace: WorkspaceData): Promise<number> {
  const referenced = collectReferencedAssetIds(workspace);
  let removed = 0;

  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await openIndexedDb();
      const readTx = db.transaction(ASSETS_STORE, 'readonly');
      const keys = await idbReq<IDBValidKey[]>(readTx.objectStore(ASSETS_STORE).getAllKeys());
      const stale = keys.filter((k): k is string => typeof k === 'string' && !referenced.has(k));
      if (stale.length > 0) {
        const delTx = db.transaction(ASSETS_STORE, 'readwrite');
        const store = delTx.objectStore(ASSETS_STORE);
        for (const key of stale) {
          store.delete(key);
          const cached = objectUrlCache.get(key);
          if (cached && cached.startsWith('blob:')) {
            URL.revokeObjectURL(cached);
          }
          objectUrlCache.delete(key);
          if (isQtDesktopEnvironment()) {
            void qtDeleteAsset(key);
          }
          removed++;
        }
        await txComplete(delTx);
      }
    } catch {
      // ignore cleanup failures
    }
  }

  // Also evict stale entries from in-memory objectUrlCache even if IDB skipped
  for (const [key, cachedUrl] of objectUrlCache.entries()) {
    if (!referenced.has(key)) {
      if (cachedUrl.startsWith('blob:')) URL.revokeObjectURL(cachedUrl);
      objectUrlCache.delete(key);
      if (isQtDesktopEnvironment()) {
        void qtDeleteAsset(key);
      }
    }
  }

  return removed;
}

export interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  removeEntry?: (name: string) => Promise<void>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    getFile?: () => Promise<File>;
    createWritable(): Promise<{
      write(data: string | Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

export async function savePersistedSyncDirHandle(handle: DirectoryHandleLike): Promise<void> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put(handle, SYNC_HANDLE_KEY);
    await txComplete(tx);
  } catch {
    // Non-cloneable handle or IDB unavailable; ignore gracefully
  }
}

export async function loadPersistedSyncDirHandle(): Promise<DirectoryHandleLike | null> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readonly');
    const handle = await idbReq<DirectoryHandleLike | undefined>(
      tx.objectStore(META_STORE).get(SYNC_HANDLE_KEY)
    );
    return handle && typeof handle.getFileHandle === 'function' ? handle : null;
  } catch {
    return null;
  }
}

export async function clearPersistedSyncDirHandle(): Promise<void> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).delete(SYNC_HANDLE_KEY);
    await txComplete(tx);
  } catch {
    // ignore
  }
}

export function isLocalFolderSyncSupported(): boolean {
  if (isQtDesktopEnvironment()) {
    return true;
  }
  if (typeof window === 'undefined' || !('showDirectoryPicker' in window)) {
    return false;
  }
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80) || 'Untitled';
}

export async function pickLocalSyncDirectory(): Promise<DirectoryHandleLike> {
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: string }) => Promise<DirectoryHandleLike>;
  };
  if (!win.showDirectoryPicker) {
    throw new Error('Your browser does not support the File System Access API. Use Export JSON/Markdown instead.');
  }
  try {
    return await win.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'Direct folder picking is blocked inside embedded frames. Open Folio in a standalone tab, or use Export/Import JSON & Markdown below.'
      );
    }
    throw err;
  }
}

export function buildMarkdownMirrorMap(workspace: WorkspaceData): Record<string, string> {
  const usedNames = new Set<string>();
  const filesMap: Record<string, string> = {};

  for (const page of Object.values(workspace.pages)) {
    if (page.trashedAt !== null) continue;
    const base = sanitizeFileName(page.title || 'Untitled');
    let fileName = `${base}.md`;
    let suffix = 2;
    while (usedNames.has(fileName.toLowerCase())) {
      fileName = `${base} (${suffix}).md`;
      suffix++;
    }
    usedNames.add(fileName.toLowerCase());
    filesMap[fileName] = exportPageToMarkdown(page);
  }

  return filesMap;
}

export function syncWorkspaceToDirectory(
  dirHandle: DirectoryHandleLike,
  workspace: WorkspaceData
): Promise<{ pagesWritten: number }> {
  const run = async (): Promise<{ pagesWritten: number }> => {
    if (dirHandle.queryPermission && dirHandle.requestPermission) {
      const state = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        const granted = await dirHandle.requestPermission({ mode: 'readwrite' });
        if (granted !== 'granted') {
          throw new Error('Folder write permission was not granted.');
        }
      }
    }

    let previousFiles: string[] = [];
    try {
      const prevFh = await dirHandle.getFileHandle(SYNC_MANIFEST_FILE, { create: false });
      if (prevFh.getFile) {
        const file = await prevFh.getFile();
        const parsed = JSON.parse(await file.text()) as { files?: string[] };
        if (Array.isArray(parsed.files)) {
          previousFiles = parsed.files;
        }
      }
    } catch {
      // No previous manifest yet
    }

    const filesMap = buildMarkdownMirrorMap(workspace);
    const nextNames = new Set(Object.keys(filesMap));

    const assets = await collectReferencedAssetBackups(workspace);
    const snapshotPayload =
      Object.keys(assets).length > 0 ? { ...workspace, assets } : workspace;

    const manifestHandle = await dirHandle.getFileHandle('.folio-workspace.json', { create: true });
    const manifestWritable = await manifestHandle.createWritable();
    await manifestWritable.write(JSON.stringify(snapshotPayload, null, 2));
    await manifestWritable.close();

    let pagesWritten = 0;
    for (const [fileName, markdown] of Object.entries(filesMap)) {
      const fh = await dirHandle.getFileHandle(fileName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(markdown);
      await writable.close();
      pagesWritten++;
    }

    const syncListHandle = await dirHandle.getFileHandle(SYNC_MANIFEST_FILE, { create: true });
    const syncListWritable = await syncListHandle.createWritable();
    await syncListWritable.write(JSON.stringify({ files: Object.keys(filesMap) }, null, 2));
    await syncListWritable.close();

    // Only delete removed .md files after new snapshot & files succeeded
    if (dirHandle.removeEntry) {
      for (const oldName of previousFiles) {
        if (
          !nextNames.has(oldName) &&
          oldName !== '.folio-workspace.json' &&
          oldName !== SYNC_MANIFEST_FILE &&
          oldName.toLowerCase().endsWith('.md')
        ) {
          try {
            await dirHandle.removeEntry(oldName);
          } catch {
            // Ignore missing files
          }
        }
      }
    }

    return { pagesWritten };
  };

  const nextTask = dirSyncQueue.then(run, run);
  dirSyncQueue = nextTask.catch(() => undefined);
  return nextTask;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export async function collectReferencedAssetBackups(
  workspace: WorkspaceData
): Promise<Record<string, WorkspaceAssetBackupEntry>> {
  const referenced = collectReferencedAssetIds(workspace);
  const assets: Record<string, WorkspaceAssetBackupEntry> = {};
  if (referenced.size === 0) return assets;

  if (isQtDesktopEnvironment()) {
    for (const assetId of referenced) {
      const dataUrl = await qtLoadAssetDataUrl(assetId);
      if (dataUrl) {
        const mimeMatch = /^data:([^;]+);base64,/.exec(dataUrl);
        assets[assetId] = { mimeType: mimeMatch?.[1] || 'image/png', dataUrl };
      }
    }
    return assets;
  }

  try {
    const db = await openIndexedDb();
    const tx = db.transaction(ASSETS_STORE, 'readonly');
    const store = tx.objectStore(ASSETS_STORE);
    const idList = Array.from(referenced);
    // Read all Blobs inside the IDB transaction before async FileReader yields
    const blobs = await Promise.all(
      idList.map((assetId) => idbReq<Blob | undefined>(store.get(assetId)))
    );
    for (let i = 0; i < idList.length; i++) {
      const blob = blobs[i];
      if (blob instanceof Blob) {
        const dataUrl = await blobToDataUrl(blob);
        assets[idList[i]] = { mimeType: blob.type || 'image/png', dataUrl };
      }
    }
  } catch {
    // Ignore asset export errors
  }

  return assets;
}

export async function restoreAssetsFromBackup(
  assets?: Record<string, WorkspaceAssetBackupEntry>
): Promise<void> {
  if (!assets) return;
  const entries = Object.entries(assets);
  if (entries.length === 0) return;

  for (const [assetId, entry] of entries) {
    if (
      !entry ||
      typeof entry.dataUrl !== 'string' ||
      !/^data:(image\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+|application\/pdf);base64,/i.test(
        entry.dataUrl
      )
    ) {
      continue;
    }
    try {
      const resp = await fetch(entry.dataUrl);
      const blob = await resp.blob();
      if (isQtDesktopEnvironment()) {
        const commaIdx = entry.dataUrl.indexOf(',');
        const b64 = commaIdx >= 0 ? entry.dataUrl.slice(commaIdx + 1) : '';
        if (b64) {
          const bridge = await waitForQtNativeBridge();
          if (bridge) {
            await new Promise<void>((resolve) => {
              bridge.saveAssetBase64(assetId, entry.mimeType || blob.type || 'image/png', b64, () =>
                resolve()
              );
            });
          }
        }
      } else {
        const db = await openIndexedDb();
        const tx = db.transaction(ASSETS_STORE, 'readwrite');
        tx.objectStore(ASSETS_STORE).put(blob, assetId);
        await txComplete(tx);
      }
      const prevUrl = objectUrlCache.get(assetId);
      if (prevUrl && prevUrl.startsWith('blob:')) {
        URL.revokeObjectURL(prevUrl);
      }
      const objectUrl = URL.createObjectURL(blob);
      objectUrlCache.set(assetId, objectUrl);
    } catch {
      // Skip malformed asset entry
    }
  }
}

export async function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string
): Promise<boolean> {
  if (isQtDesktopEnvironment()) {
    const bridge = await waitForQtNativeBridge();
    if (bridge) {
      const filter = filename.endsWith('.json')
        ? 'JSON Files (*.json);;All Files (*)'
        : filename.endsWith('.csv')
        ? 'CSV Files (*.csv);;All Files (*)'
        : filename.endsWith('.md')
        ? 'Markdown Files (*.md);;All Files (*)'
        : 'All Files (*)';
      return qtExportTextFile(filename, content, filter);
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function exportWorkspaceWithAssetsAsJsonFile(
  workspace: WorkspaceData
): Promise<boolean> {
  const stamp = new Date().toISOString().slice(0, 10);
  const assets = await collectReferencedAssetBackups(workspace);
  const payload = Object.keys(assets).length > 0 ? { ...workspace, assets } : workspace;
  return triggerFileDownload(
    `folio-workspace-${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function isAllowedImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || /^(javascript|vbscript|data:(?!image\/))/i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith(FOLIO_ASSET_PREFIX) ||
    /^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed) ||
    /^https?:\/\//i.test(trimmed) ||
    (trimmed.startsWith('/') && !trimmed.includes('..'))
  );
}

function sanitizeCover(rawCover: unknown): PageRecord['cover'] {
  if (!isPlainRecord(rawCover) || typeof rawCover.value !== 'string') return null;
  const type = rawCover.type === 'gradient' ? 'gradient' : 'image';
  const trimmed = rawCover.value.trim();
  if (!trimmed) return null;
  const positionY =
    typeof rawCover.positionY === 'number' && Number.isFinite(rawCover.positionY)
      ? Math.max(0, Math.min(100, rawCover.positionY))
      : 50;

  if (type === 'gradient') {
    if (
      /[;{}<>]|url\s*\(|expression\s*\(/i.test(trimmed) ||
      !/^(linear-gradient|radial-gradient|conic-gradient|#[0-9a-f]{3,8}|rgb\(|rgba\()/i.test(trimmed)
    ) {
      return null;
    }
    return { type: 'gradient', value: trimmed, positionY };
  }

  if (!isAllowedImageUrl(trimmed)) {
    return null;
  }
  return { type: 'image', value: trimmed, positionY };
}

function sanitizePageIcon(rawIcon: unknown): string {
  if (typeof rawIcon !== 'string') return '';
  const trimmed = rawIcon.trim();
  if (/^(javascript|vbscript|data:(?!image\/))/i.test(trimmed) || trimmed.startsWith('//')) {
    return '';
  }
  return trimmed;
}

function sanitizeRichDocNode(node: unknown): RichDocNode {
  if (!isPlainRecord(node) || typeof node.type !== 'string') {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }
  const clean: RichDocNode = { type: node.type };
  if (typeof node.text === 'string') clean.text = node.text;
  if (isPlainRecord(node.attrs)) {
    const attrs = { ...node.attrs };
    if (typeof attrs.src === 'string' && !isAllowedImageUrl(attrs.src)) {
      attrs.src = '';
    }
    if (
      typeof attrs.url === 'string' &&
      (/^(javascript|vbscript|data:)/i.test(attrs.url.trim()) || attrs.url.trim().startsWith('//'))
    ) {
      attrs.url = '';
    }
    clean.attrs = attrs;
  }
  if (Array.isArray(node.marks)) {
    clean.marks = node.marks
      .filter((m): m is { type: string; attrs?: Record<string, unknown> } => isPlainRecord(m) && typeof m.type === 'string')
      .filter((m) => {
        if (m.type === 'link' && isPlainRecord(m.attrs) && typeof m.attrs.href === 'string') {
          const href = m.attrs.href.trim();
          if (/^(javascript|vbscript|data:)/i.test(href) || href.startsWith('//')) {
            return false;
          }
        }
        return true;
      });
  }
  if (Array.isArray(node.content)) {
    clean.content = node.content.map(sanitizeRichDocNode);
  }
  return clean;
}

export function parseWorkspaceBackupImport(rawText: string): ParsedWorkspaceBackup {
  const parsed = JSON.parse(rawText) as Partial<WorkspaceData> & {
    assets?: Record<string, WorkspaceAssetBackupEntry>;
  };
  if (
    !isPlainRecord(parsed) ||
    !isPlainRecord(parsed.pages) ||
    !isPlainRecord(parsed.databases)
  ) {
    throw new Error('Invalid Folio backup JSON: missing pages or databases.');
  }

  const normalizedPages: Record<string, PageRecord> = {};
  for (const [id, rawPage] of Object.entries(parsed.pages)) {
    if (!isPlainRecord(rawPage) || typeof rawPage.id !== 'string') continue;
    normalizedPages[id] = {
      id: rawPage.id,
      parentId: typeof rawPage.parentId === 'string' ? rawPage.parentId : null,
      databaseId: typeof rawPage.databaseId === 'string' ? rawPage.databaseId : null,
      parentRowId: typeof rawPage.parentRowId === 'string' ? rawPage.parentRowId : null,
      blockedByRowIds: Array.isArray(rawPage.blockedByRowIds)
        ? rawPage.blockedByRowIds.filter((x): x is string => typeof x === 'string')
        : undefined,
      kind:
        rawPage.kind === 'database'
          ? 'database'
          : rawPage.kind === 'canvas'
          ? 'canvas'
          : 'page',
      title: typeof rawPage.title === 'string' ? rawPage.title : 'Untitled',
      icon: sanitizePageIcon(rawPage.icon),
      cover: sanitizeCover(rawPage.cover),
      favorite: Boolean(rawPage.favorite),
      locked: Boolean(rawPage.locked),
      fontStyle:
        rawPage.fontStyle === 'serif' || rawPage.fontStyle === 'mono'
          ? rawPage.fontStyle
          : 'default',
      smallText: Boolean(rawPage.smallText),
      fullWidth: Boolean(rawPage.fullWidth),
      pageProperties: Array.isArray(rawPage.pageProperties) ? rawPage.pageProperties : [],
      dbValues: isPlainRecord(rawPage.dbValues)
        ? (rawPage.dbValues as PageRecord['dbValues'])
        : {},
      content: isPlainRecord(rawPage.content)
        ? sanitizeRichDocNode(rawPage.content)
        : { type: 'doc', content: [{ type: 'paragraph' }] },
      canvas: isPlainRecord(rawPage.canvas)
        ? (rawPage.canvas as unknown as CanvasState)
        : undefined,
      trashedAt: typeof rawPage.trashedAt === 'number' ? rawPage.trashedAt : null,
      createdAt: typeof rawPage.createdAt === 'number' ? rawPage.createdAt : Date.now(),
      updatedAt: typeof rawPage.updatedAt === 'number' ? rawPage.updatedAt : Date.now(),
      order: typeof rawPage.order === 'number' ? rawPage.order : 0,
    };
  }

  const pageIds = Object.keys(normalizedPages);
  if (pageIds.length === 0) {
    throw new Error('Backup contains no valid pages.');
  }

  const normalizedDatabases: Record<string, DatabaseSchema> = {};
  for (const [id, rawDb] of Object.entries(parsed.databases)) {
    if (!isPlainRecord(rawDb) || typeof rawDb.id !== 'string' || !Array.isArray(rawDb.columns)) {
      continue;
    }
    normalizedDatabases[id] = {
      id: rawDb.id,
      title: typeof rawDb.title === 'string' ? rawDb.title : 'Untitled Database',
      columns: rawDb.columns,
      views: Array.isArray(rawDb.views) ? rawDb.views : [],
      activeViewId: typeof rawDb.activeViewId === 'string' ? rawDb.activeViewId : '',
      rowIds: Array.isArray(rawDb.rowIds) ? rawDb.rowIds : [],
      templates: Array.isArray(rawDb.templates) ? rawDb.templates : undefined,
      automations: Array.isArray(rawDb.automations) ? rawDb.automations : undefined,
      macros: Array.isArray(rawDb.macros) ? rawDb.macros : undefined,
    };
  }

  const normalizedSyncedBlocks: Record<string, SyncedBlockRecord> = {};
  if (isPlainRecord(parsed.syncedBlocks)) {
    for (const [id, rawSync] of Object.entries(parsed.syncedBlocks)) {
      if (!isPlainRecord(rawSync) || typeof rawSync.markdown !== 'string') continue;
      normalizedSyncedBlocks[id] = {
        id: typeof rawSync.id === 'string' ? rawSync.id : id,
        title: typeof rawSync.title === 'string' ? rawSync.title : 'Synced Block',
        markdown: rawSync.markdown,
        updatedAt: typeof rawSync.updatedAt === 'number' ? rawSync.updatedAt : Date.now(),
      };
    }
  }

  const validPresets: ThemePreset[] = ['default', 'sepia', 'oled', 'nord', 'tokyo'];
  const parsedPreset =
    typeof parsed.themePreset === 'string' && validPresets.includes(parsed.themePreset as ThemePreset)
      ? (parsed.themePreset as ThemePreset)
      : 'default';
  const parsedAccent =
    typeof parsed.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accentColor)
      ? parsed.accentColor
      : '';

  const workspace: WorkspaceData = {
    version: typeof parsed.version === 'number' ? parsed.version : 1,
    workspaceName:
      typeof parsed.workspaceName === 'string' && parsed.workspaceName.trim()
        ? parsed.workspaceName
        : 'Folio Workspace',
    pages: normalizedPages,
    databases: normalizedDatabases,
    syncedBlocks: normalizedSyncedBlocks,
    flashcardProgress: isPlainRecord(parsed.flashcardProgress)
      ? (parsed.flashcardProgress as Record<string, FlashcardReviewState>)
      : {},
    dailyActivity: isPlainRecord(parsed.dailyActivity)
      ? (parsed.dailyActivity as Record<string, number>)
      : {},
    activePageId:
      typeof parsed.activePageId === 'string' && normalizedPages[parsed.activePageId]
        ? parsed.activePageId
        : pageIds[0],
    themeMode:
      parsed.themeMode === 'light' || parsed.themeMode === 'dark' || parsed.themeMode === 'auto'
        ? parsed.themeMode
        : 'auto',
    themePreset: parsedPreset,
    accentColor: parsedAccent,
    writingGoalWords:
      typeof parsed.writingGoalWords === 'number' && parsed.writingGoalWords >= 50
        ? Math.min(50000, Math.round(parsed.writingGoalWords))
        : 500,
    cssSnippets: Array.isArray(parsed.cssSnippets) ? parsed.cssSnippets : [],
    customCommands: Array.isArray(parsed.customCommands) ? parsed.customCommands : [],
    scratchpadText: typeof parsed.scratchpadText === 'string' ? parsed.scratchpadText : '',
    autoBackupEnabled: parsed.autoBackupEnabled !== false,
  };

  const assets = isPlainRecord(parsed.assets)
    ? (parsed.assets as Record<string, WorkspaceAssetBackupEntry>)
    : undefined;

  return { workspace, assets };
}

export function validateWorkspaceJsonImport(rawText: string): WorkspaceData {
  return parseWorkspaceBackupImport(rawText).workspace;
}

/**
 * Automatic Local Backup Rotation Ring:
 * Maintains up to MAX_ROTATED_BACKUPS (8) timestamped workspace snapshots inside
 * IndexedDB META_STORE (with localStorage fallback) so accidental edits or
 * imports can always be rolled back 100% offline.
 */
export async function listRotatedBackupSnapshots(): Promise<WorkspaceBackupEntry[]> {
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readonly');
    const list = await idbReq<WorkspaceBackupEntry[] | undefined>(
      tx.objectStore(META_STORE).get(BACKUP_RING_META_KEY)
    );
    if (Array.isArray(list)) {
      return [...list].sort((a, b) => b.createdAt - a.createdAt);
    }
  } catch {
    // Fall back to localStorage
  }
  try {
    const raw = localStorage.getItem(LS_BACKUP_RING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return (parsed as WorkspaceBackupEntry[]).sort((a, b) => b.createdAt - a.createdAt);
    }
  } catch {
    return [];
  }
  return [];
}

async function persistBackupRing(entries: WorkspaceBackupEntry[]): Promise<void> {
  const trimmed = entries
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_ROTATED_BACKUPS);
  try {
    const db = await openIndexedDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put(trimmed, BACKUP_RING_META_KEY);
    await txComplete(tx);
    return;
  } catch {
    // Fallback to localStorage (keep up to 3 smaller entries if IDB unavailable)
  }
  try {
    localStorage.setItem(LS_BACKUP_RING_KEY, JSON.stringify(trimmed.slice(0, 3)));
  } catch {
    // Storage quota exceeded; ignore silently
  }
}

export async function saveRotatedBackupSnapshot(
  workspace: WorkspaceData,
  reason: WorkspaceBackupEntry['reason'] = 'auto'
): Promise<WorkspaceBackupEntry> {
  const payloadJson = JSON.stringify(workspace);
  const livePageCount = Object.values(workspace.pages).filter((p) => p.trashedAt === null).length;
  const entry: WorkspaceBackupEntry = {
    id: `bak-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
    reason,
    pageCount: livePageCount,
    databaseCount: Object.keys(workspace.databases).length,
    workspaceName: workspace.workspaceName || 'Folio Workspace',
    sizeBytes: payloadJson.length,
    payloadJson,
  };

  const existing = await listRotatedBackupSnapshots();
  await persistBackupRing([entry, ...existing]);
  return entry;
}

export async function deleteRotatedBackupSnapshot(backupId: string): Promise<WorkspaceBackupEntry[]> {
  const existing = await listRotatedBackupSnapshots();
  const next = existing.filter((entry) => entry.id !== backupId);
  await persistBackupRing(next);
  return next;
}
