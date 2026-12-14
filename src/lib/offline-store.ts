import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";

export interface CachedFrameState {
  settings: FrameSettingsRecord;
  memories: MemoryRecord[];
  savedAt: string;
}

const DB_NAME = "cerquica-offline";
const STORE_NAME = "frame_state";
const DEFAULT_STATE_KEY = "latest";
const LS_FALLBACK_PREFIX = "cerquica_frame_state_v1";

function stateKeyForFrame(frameId?: string): string {
  return frameId ? `frame:${frameId}` : DEFAULT_STATE_KEY;
}

function lsKeyForFrame(frameId?: string): string {
  return frameId ? `${LS_FALLBACK_PREFIX}:${frameId}` : LS_FALLBACK_PREFIX;
}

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

export async function saveCachedFrameState(state: CachedFrameState, frameId?: string): Promise<void> {
  const key = stateKeyForFrame(frameId);
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(state, key);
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
      localStorage.setItem(lsKeyForFrame(frameId), JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }
}

export async function loadCachedFrameState(frameId?: string): Promise<CachedFrameState | null> {
  const key = stateKeyForFrame(frameId);
  const db = await openDb();
  if (db) {
    const data = await new Promise<CachedFrameState | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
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
      const raw = localStorage.getItem(lsKeyForFrame(frameId));
      return raw ? (JSON.parse(raw) as CachedFrameState) : null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function clearCachedFrameState(frameId?: string): Promise<void> {
  const key = stateKeyForFrame(frameId);
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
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
      localStorage.removeItem(lsKeyForFrame(frameId));
    } catch {
      // Ignore
    }
  }
}
