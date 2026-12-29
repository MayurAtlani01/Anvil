import { pageUrl } from '@/config/pageUrl';
import { useReadingStore } from '@/store/useReadingStore';

interface PageContent {
  title: string;
  url: string;
  text: string;
}

function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return resolve(undefined);
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs?.[0]));
  });
}

/** Keeps the title and address in step with the tab the user is looking at. */
export async function syncActivePage(): Promise<void> {
  const tab = await getActiveTab();
  if (!tab?.url || !/^https?:/.test(tab.url)) return;
  const store = useReadingStore.getState();
  const url = pageUrl(tab.url);
  if (store.pageUrl !== url) store.openPage(tab.title || 'Web page', url);
  else if (tab.title && store.pageTitle !== tab.title) store.setPageContext(tab.title, url, '');
}

/** Reads the open page's text. Returns false when there is no page that can be read. */
export async function loadActivePage(): Promise<boolean> {
  const tab = await getActiveTab();
  if (!tab?.id) return false;
  const tabId = tab.id;
  const content = await new Promise<PageContent | null>((resolve) => {
    chrome.tabs.sendMessage(tabId, { type: 'EXTRACT_PAGE_CONTENT' }, (response) => {
      resolve(chrome.runtime.lastError ? null : (response as PageContent) ?? null);
    });
  });
  if (!content?.text?.trim()) return false;
  const store = useReadingStore.getState();
  if (store.pageUrl !== content.url) store.openPage(content.title, content.url);
  store.setPageContext(content.title, content.url, content.text);
  return true;
}
