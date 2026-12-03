const DB_NAME = 'leappulse-v2';
const STORE_NAME = 'snapshots';
const LS_PREFIX = 'leappulse-snap:';
const MEMORY_FALLBACK = new Map<string, StoredSnapshot>();

export interface StoredSnapshot<T = unknown> {
  data: T;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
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

export async function saveCockpitSnapshot(
  vehicleKey: string,
  snapshot: unknown,
): Promise<void> {
  const record: StoredSnapshot = { data: snapshot, savedAt: Date.now() };
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record, vehicleKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return;
  }
  MEMORY_FALLBACK.set(vehicleKey, record);
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(`${LS_PREFIX}${vehicleKey}`, JSON.stringify(record));
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function loadCockpitSnapshot<T = unknown>(
  vehicleKey: string,
): Promise<StoredSnapshot<T> | null> {
  const db = await openDb();
  if (db) {
    const res = await new Promise<StoredSnapshot<T> | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(vehicleKey);
        req.onsuccess = () => resolve((req.result as StoredSnapshot<T>) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (res) return res;
  }
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(`${LS_PREFIX}${vehicleKey}`);
      if (raw) return JSON.parse(raw) as StoredSnapshot<T>;
    }
  } catch {
    // ignore
  }
  return (MEMORY_FALLBACK.get(vehicleKey) as StoredSnapshot<T> | undefined) ?? null;
}
