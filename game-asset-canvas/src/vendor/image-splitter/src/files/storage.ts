import type { CanvasBgSettings, FileTab, ThemeMode } from '../types/editor';

const THEME_STORAGE_KEY = 'image_splitter_theme_v1';
const CANVAS_BG_STORAGE_KEY = 'image_splitter_canvas_bg_v1';
const SESSION_META_KEY = 'image_splitter_session_v1';
const IDB_NAME = 'image_splitter_blobs_v1';
const IDB_STORE = 'images';

export function loadCanvasBgSettings(): CanvasBgSettings {
  try {
    const raw = localStorage.getItem(CANVAS_BG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CanvasBgSettings>;
      if (
        (parsed.mode === 'checker' || parsed.mode === 'solid') &&
        typeof parsed.color === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(parsed.color)
      ) {
        return { mode: parsed.mode, color: parsed.color };
      }
    }
  } catch {
    // Use default checker background
  }
  return { mode: 'checker', color: '#ffffff' };
}

export function saveCanvasBgSettings(settings: CanvasBgSettings): void {
  try {
    localStorage.setItem(CANVAS_BG_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSavedTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    return 'light';
  }
  return 'light';
}

export function saveTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota issues
  }
}

export function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function applyThemeToDom(mode: ThemeMode): 'light' | 'dark' {
  const resolved = resolveEffectiveTheme(mode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolved);
    root.classList.toggle('dark', resolved === 'dark');
  }
  return resolved;
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putImageBlob(imageId: string, blob: Blob): Promise<void> {
  const db = await openBlobDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, imageId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getImageBlob(imageId: string): Promise<Blob | null> {
  const db = await openBlobDb();
  const result = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(imageId);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

export async function pruneImageBlobs(keepIds: Set<string>): Promise<void> {
  const db = await openBlobDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      for (const k of req.result) {
        if (typeof k === 'string' && !keepIds.has(k)) {
          store.delete(k);
        }
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  db.close();
}

interface PersistedSession {
  activeTabId: string | null;
  tabs: Array<Omit<FileTab, 'thumbnailUrl' | 'hoveredId' | 'undoStack' | 'redoStack'>>;
}

export function saveSessionMetadata(tabs: FileTab[], activeTabId: string | null): void {
  try {
    const payload: PersistedSession = {
      activeTabId,
      tabs: tabs.map((t) => ({
        id: t.id,
        fileName: t.fileName,
        mimeType: t.mimeType,
        imageId: t.imageId,
        width: t.width,
        height: t.height,
        slices: t.slices,
        selectedIds: t.selectedIds,
        viewport: t.viewport,
        assetMode: t.assetMode,
        tool: t.tool === 'crop' ? 'select' : t.tool,
        detectParams: t.detectParams,
        gridParams: t.gridParams,
        cropRect: null,
        typeFilter: t.typeFilter,
        searchQuery: t.searchQuery,
        dirty: t.dirty,
      })),
    };
    localStorage.setItem(SESSION_META_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSessionMetadata(): PersistedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSession;
    if (!parsed || !Array.isArray(parsed.tabs)) return null;
    return parsed;
  } catch {
    return null;
  }
}
