/**
 * Token storage for the background service worker.
 *
 * chrome.storage.local is readable by content scripts, so tokens are never kept there:
 *  - refresh token: IndexedDB of the extension origin (content scripts only see the page's IndexedDB)
 *  - access token: chrome.storage.session, in memory and limited to trusted contexts by default
 */
export interface RefreshRecord {
  refreshToken: string;
  /** Backend that issued the session. Tokens are never sent to any other address. */
  backendUrl: string;
}

export interface AccessRecord {
  accessToken: string;
  expiresAt: number;
}

export interface TokenVault {
  getRefresh(): Promise<RefreshRecord | null>;
  setRefresh(record: RefreshRecord): Promise<void>;
  getAccess(): Promise<AccessRecord | null>;
  setAccess(record: AccessRecord): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'anvil_auth';
const STORE = 'session';
const REFRESH_KEY = 'refresh';
const ACCESS_KEY = 'anvil_access';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const tokenVault: TokenVault = {
  async getRefresh() {
    return (await withStore<RefreshRecord | undefined>('readonly', (s) => s.get(REFRESH_KEY))) ?? null;
  },
  async setRefresh(record) {
    await withStore('readwrite', (s) => s.put(record, REFRESH_KEY));
  },
  async getAccess() {
    return ((await chrome.storage.session.get(ACCESS_KEY))[ACCESS_KEY] as AccessRecord) ?? null;
  },
  async setAccess(record) {
    await chrome.storage.session.set({ [ACCESS_KEY]: record });
  },
  async clear() {
    await Promise.all([
      withStore('readwrite', (s) => s.delete(REFRESH_KEY)),
      chrome.storage.session.remove(ACCESS_KEY),
    ]);
  },
};
