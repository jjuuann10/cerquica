import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";

export interface CachedFrameState {
  settings: FrameSettingsRecord;
  memories: MemoryRecord[];
  savedAt: string;
}

const DB_NAME = "cerquica-offline";
const STORE_NAME = "frame_state";
const STATE_KEY = "latest";
const LS_FALLBACK_KEY = "cerquica_frame_state_v1";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedFrameState(state: CachedFrameState): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(state, STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
    return;
  }
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }
}

export async function loadCachedFrameState(): Promise<CachedFrameState | null> {
  const db = await openDb();
  if (db) {
    const data = await new Promise<CachedFrameState | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
        req.onsuccess = () => resolve((req.result as CachedFrameState | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    db.close();
    if (data) return data;
  }
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      return raw ? (JSON.parse(raw) as CachedFrameState) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function clearCachedFrameState(): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(STATE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(LS_FALLBACK_KEY);
    } catch {
      // Ignore
    }
  }
}
