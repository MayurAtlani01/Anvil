/**
 * Chrome Extension Local Storage Adapter
 * Backs user-generated application data with chrome.storage.local
 */

import { isStorageQuotaError } from '@/utils/sprint4Helpers';

const memoryStore = new Map<string, string>();

function isStorageAvailable(): boolean {
  try {
    return (
      typeof chrome !== 'undefined' &&
      Boolean(chrome.runtime?.id) &&
      Boolean(chrome.storage?.local)
    );
  } catch {
    return false;
  }
}

/**
 * In a content script, window.localStorage belongs to the web page the user is visiting.
 * Writing user data there would expose it to that site, so only extension pages may use it.
 */
function getLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && !/^https?:$/.test(window.location.protocol) ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Earlier versions also copied everything here. */
if (isStorageAvailable()) {
  const page = getLocalStorage();
  if (page) Object.keys(page).forEach((key) => key.startsWith('anvil_anvil_') && page.removeItem(key));
}

export const storage = {
  async get<T>(key: string, defaultValue: T): Promise<T> {
    if (isStorageAvailable()) {
      try {
        return await new Promise((resolve) => {
          chrome.storage.local.get([key], (result) => {
            try {
              if (chrome.runtime?.lastError) {
                console.warn(`[Anvil Storage] Error getting ${key}:`, chrome.runtime.lastError);
                resolve(defaultValue);
                return;
              }
              if (result && result[key] !== undefined) {
                resolve(result[key] as T);
              } else {
                resolve(defaultValue);
              }
            } catch {
              resolve(defaultValue);
            }
          });
        });
      } catch (err) {
        console.debug(`[Anvil Storage] Extension context invalidated or storage error on get ${key}:`, err);
      }
    }

    // Web / local fallback
    try {
      const item = getLocalStorage()?.getItem(`anvil_${key}`);
      if (item != null) {
        return JSON.parse(item) as T;
      }
    } catch {
      // ignore
    }

    if (memoryStore.has(key)) {
      try {
        return JSON.parse(memoryStore.get(key)!) as T;
      } catch {
        // ignore
      }
    }

    return defaultValue;
  },

  async set<T>(key: string, value: T): Promise<void> {
    if (isStorageAvailable()) {
      await new Promise<void>((resolve, reject) => {
        try {
          chrome.storage.local.set({ [key]: value }, () => {
            try {
              const lastErr = chrome.runtime?.lastError?.message;
              if (lastErr) {
                console.warn(`[Anvil Storage] Error setting ${key}:`, lastErr);
                if (isStorageQuotaError(lastErr)) {
                  reject(new Error(`Storage quota exceeded while saving "${key}": ${lastErr}`));
                  return;
                }
              }
            } catch {
              // Context invalidated during callback
            }
            resolve();
          });
        } catch (err) {
          console.debug(`[Anvil Storage] Extension context invalidated or storage error on set ${key}:`, err);
          resolve();
        }
      });
    }

    // Web / local fallback. With chrome.storage it would be a second copy that no account switch clears.
    try {
      if (!isStorageAvailable()) getLocalStorage()?.setItem(`anvil_${key}`, JSON.stringify(value));
    } catch (err: any) {
      if (isStorageQuotaError(err?.name) || isStorageQuotaError(err?.message)) {
        throw new Error(`Browser local storage quota exceeded while saving "${key}".`);
      }
    }

    memoryStore.set(key, JSON.stringify(value));
  },

  async remove(key: string): Promise<void> {
    if (isStorageAvailable()) {
      try {
        await new Promise<void>((resolve) => {
          chrome.storage.local.remove([key], () => {
            resolve();
          });
        });
      } catch (err) {
        console.debug(`[Anvil Storage] Extension context invalidated or storage error on remove ${key}:`, err);
      }
    }

    try {
      getLocalStorage()?.removeItem(`anvil_${key}`);
    } catch {
      // ignore
    }

    memoryStore.delete(key);
  },
};
