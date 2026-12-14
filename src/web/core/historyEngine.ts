import type { PageRecord, PageSnapshot } from '../types';
import { countWordsInDoc } from './markdownCodec';

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/**
 * Computes a clean line-by-line diff between older and newer text for local version history.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  // Guard pathological huge docs with simple prefix/suffix fallback
  if (a.length * b.length > 250_000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      if (a[i] === b[i]) {
        out.push({ kind: 'same', text: a[i] });
      } else {
        if (i < a.length) out.push({ kind: 'removed', text: a[i] });
        if (i < b.length) out.push({ kind: 'added', text: b[i] });
      }
    }
    return out;
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'removed', text: a[i] });
      i++;
    } else {
      out.push({ kind: 'added', text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ kind: 'removed', text: a[i++] });
  }
  while (j < n) {
    out.push({ kind: 'added', text: b[j++] });
  }
  return out;
}

export function createSnapshotFromPage(page: PageRecord, label?: string): PageSnapshot {
  return {
    id: `snap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    pageId: page.id,
    title: page.title || 'Untitled',
    icon: page.icon,
    content: structuredClone(page.content),
    pageProperties: structuredClone(page.pageProperties),
    createdAt: Date.now(),
    wordCount: countWordsInDoc(page.content),
    label,
  };
}

const SNAPSHOT_DB_NAME = 'folio_version_history_v1';
const SNAPSHOT_STORE = 'snapshots';
const MAX_SNAPSHOTS_PER_PAGE = 30;
const memorySnapshots = new Map<string, PageSnapshot[]>();

let histDbPromise: Promise<IDBDatabase> | null = null;

function openHistoryDb(): Promise<IDBDatabase> {
  if (histDbPromise) return histDbPromise;
  histDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      histDbPromise = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SNAPSHOT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        const store = db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
        store.createIndex('by_page', 'pageId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      histDbPromise = null;
      reject(req.error ?? new Error('Failed to open history DB'));
    };
  });
  return histDbPromise;
}

export async function listPageSnapshots(pageId: string): Promise<PageSnapshot[]> {
  try {
    const db = await openHistoryDb();
    const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
    const idx = tx.objectStore(SNAPSHOT_STORE).index('by_page');
    const items = await new Promise<PageSnapshot[]>((resolve, reject) => {
      const req = idx.getAll(pageId);
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [...(memorySnapshots.get(pageId) ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export async function savePageSnapshot(snapshot: PageSnapshot): Promise<void> {
  try {
    const db = await openHistoryDb();
    const existing = await listPageSnapshots(snapshot.pageId);
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    const store = tx.objectStore(SNAPSHOT_STORE);
    store.put(snapshot);
    const toPrune = existing.slice(MAX_SNAPSHOTS_PER_PAGE - 1);
    for (const old of toPrune) {
      store.delete(old.id);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const cur = memorySnapshots.get(snapshot.pageId) ?? [];
    const next = [snapshot, ...cur].slice(0, MAX_SNAPSHOTS_PER_PAGE);
    memorySnapshots.set(snapshot.pageId, next);
  }
}

export async function deletePageSnapshot(snapshotId: string, pageId?: string): Promise<void> {
  try {
    const db = await openHistoryDb();
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    tx.objectStore(SNAPSHOT_STORE).delete(snapshotId);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    if (pageId) {
      const cur = memorySnapshots.get(pageId) ?? [];
      memorySnapshots.set(
        pageId,
        cur.filter((s) => s.id !== snapshotId)
      );
    }
  }
}
