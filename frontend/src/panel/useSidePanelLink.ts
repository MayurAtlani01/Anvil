import { useEffect } from 'react';
import { useModeStore } from '@/store/useModeStore';
import { useReadingStore } from '@/store/useReadingStore';
import { useNotesStore } from '@/store/useNotesStore';
import { useBookmarksStore } from '@/store/useBookmarksStore';
import { useFlashcardsStore } from '@/store/useFlashcardsStore';
import { computeReconnectDelayMs } from '@/utils/mv3Lifecycle';
import { resolveReadingToolbarActionTarget } from '@/utils/readingNav';
import { loadActivePage, syncActivePage } from './activePage';

const PENDING_READING = 'anvil_pending_reading_toolbar';
const OPEN_SETTINGS = 'anvil_open_settings';

export function loadReadingData() {
  void useNotesStore.getState().loadNotes();
  void useBookmarksStore.getState().loadBookmarks();
  void useFlashcardsStore.getState().loadFlashcards();
}

interface ReadingAction {
  action?: string;
  selection?: { text?: string; url?: string; title?: string };
}

let lastAction = { key: '', at: 0 };

/** Carries out what the user chose on a web page. */
function runReadingAction(message: ReadingAction) {
  // A panel that is just opening gets the same action from storage and as a message
  const key = `${message.action}|${message.selection?.text ?? ''}`;
  if (key === lastAction.key && Date.now() - lastAction.at < 2000) return;
  lastAction = { key, at: Date.now() };
  chrome.storage?.session?.remove([PENDING_READING]).catch(() => {});

  const section = resolveReadingToolbarActionTarget(message.action || '');
  useModeStore.getState().setMode('reading', section);
  const reading = useReadingStore.getState();
  const { text, title, url } = message.selection ?? {};
  if (url && url !== reading.pageUrl) reading.openPage(title || 'Web page', url);

  if (message.action === 'explain' && text) void reading.explainSelection(text);
  else if (message.action === 'read' && text) reading.startTTS(text);
  else if (message.action === 'summarize') {
    void loadActivePage().then((loaded) => {
      if (loaded) void useReadingStore.getState().generateSummary();
    });
  } else if (section === 'review') void useFlashcardsStore.getState().startReview();
  loadReadingData();
}

/** Keeps the panel in touch with the background worker, the web page and saved data. */
export function useSidePanelLink(onOpenSettings: () => void) {
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.connect) return;

    let port: chrome.runtime.Port | null = null;
    let reconnectTimer: number | undefined;
    let attempt = 0;
    let isDisposed = false;

    const setOpenFlag = (open: boolean) => {
      chrome.storage?.session?.set({ anvil_sidepanel_open: open }).catch(() => {});
      chrome.storage?.local?.set({ anvil_sidepanel_open: open }).catch(() => {});
    };

    // The open port tells the background worker that the panel is still open
    const connect = () => {
      if (isDisposed) return;
      try {
        port = chrome.runtime.connect({ name: 'anvil_sidepanel_port' });
        attempt = 0;
        setOpenFlag(true);
        port.onDisconnect.addListener(() => {
          port = null;
          if (!isDisposed) reconnectTimer = window.setTimeout(connect, computeReconnectDelayMs(attempt++));
        });
      } catch (err) {
        console.debug('[SidePanel] port connect error:', err);
      }
    };
    connect();

    const handleMessage = (message: any) => {
      if (message?.type === 'CLOSE_SIDE_PANEL') window.close();
      else if (message?.type === 'OPEN_SETTINGS') {
        chrome.storage?.session?.remove([OPEN_SETTINGS]).catch(() => {});
        onOpenSettings();
      } else if (message?.type === 'TOOLBAR_ACTION' && !String(message.action || '').startsWith('exam_')) {
        runReadingAction(message);
      } else if (message?.type === 'FLASHCARD_SAVED' || message?.type === 'FLASHCARD_DELETED') loadReadingData();
    };
    chrome.runtime.onMessage.addListener(handleMessage);

    // What was asked for before the panel had opened
    chrome.storage?.session
      ?.get([PENDING_READING, OPEN_SETTINGS])
      .then((waiting) => {
        if (waiting?.[PENDING_READING]) runReadingAction(waiting[PENDING_READING]);
        if (waiting?.[OPEN_SETTINGS]) {
          chrome.storage.session.remove([OPEN_SETTINGS]).catch(() => {});
          onOpenSettings();
        }
      })
      .catch(() => {});

    const handleStorage = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      const saved = ['anvil_notes_', 'anvil_bookmarks_', 'anvil_flashcards_'];
      if (Object.keys(changes).some((key) => saved.some((prefix) => key.startsWith(prefix)))) loadReadingData();
    };
    chrome.storage?.onChanged?.addListener(handleStorage);

    void syncActivePage();
    const handleTab = () => void syncActivePage();
    const handleTabUpdate = (_id: number, info: chrome.tabs.TabChangeInfo) => {
      if (info.url || info.title || info.status === 'complete') handleTab();
    };
    chrome.tabs?.onActivated?.addListener(handleTab);
    chrome.tabs?.onUpdated?.addListener(handleTabUpdate);

    const handleUnload = () => setOpenFlag(false);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      isDisposed = true;
      window.clearTimeout(reconnectTimer);
      chrome.runtime.onMessage.removeListener(handleMessage);
      chrome.storage?.onChanged?.removeListener(handleStorage);
      chrome.tabs?.onActivated?.removeListener(handleTab);
      chrome.tabs?.onUpdated?.removeListener(handleTabUpdate);
      window.removeEventListener('beforeunload', handleUnload);
      handleUnload();
      port?.disconnect();
    };
  }, [onOpenSettings]);
}
