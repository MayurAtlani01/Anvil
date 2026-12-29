/** Whether ANVIL's page tools answer in this tab. */
export function pingContentScript(tabId: number): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { type: 'PING' }, (response) => {
      resolve(!chrome.runtime.lastError && Boolean(response?.alive));
    });
  });
}

/** Puts the page tools into an open tab. False on pages where Chrome allows no extension. */
export async function injectContentScript(tabId: number): Promise<boolean> {
  const file = chrome.runtime.getManifest().content_scripts?.[0]?.js?.[0];
  if (!file) return false;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
    return true;
  } catch (err) {
    console.debug('[Anvil] No page tools in this tab:', err);
    return false;
  }
}

/** False for browser pages, files and the Studio, which has its own tools. */
export function allowsPageButton(url: string | undefined): boolean {
  if (!url || !/^https?:\/\//.test(url)) return false;
  const excluded = chrome.runtime.getManifest().content_scripts?.[0]?.exclude_matches ?? [];
  return !excluded.some((pattern) => url.startsWith(pattern.replace(/\*$/, '')));
}

/** Makes sure the button is there, also in a tab that was open before ANVIL was updated. */
export async function ensurePageButton(tab: chrome.tabs.Tab | null): Promise<boolean> {
  if (!tab?.id || !allowsPageButton(tab.url)) return false;
  return (await pingContentScript(tab.id)) || injectContentScript(tab.id);
}
