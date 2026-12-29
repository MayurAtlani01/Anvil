import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, MessageCircle, ScrollText, Settings } from 'lucide-react';
import { useModeStore } from '@/store/useModeStore';
import { Button, IconButton, Switch } from '@/panel/ui';
import { sendRuntimeMessage, sendActiveTabMessage } from '@/messaging/helpers';
import { hideRailEverywhere, isRailHidden, loadVisibility, showRail, siteOf } from '@/utils/sideRail';
import { ensurePageButton } from '@/utils/pageButton';
import logoImg from '@/assets/logo.png';

type AppMode = 'reading' | 'exam' | 'interview';

const MODES = [
  { id: 'reading', label: 'Reading', icon: BookOpen },
  { id: 'exam', label: 'Exam', icon: ScrollText },
  { id: 'interview', label: 'Interview', icon: MessageCircle },
] as const;

async function getActiveWebTab(): Promise<chrome.tabs.Tab | null> {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) return null;
  return new Promise((resolve) => {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        if (tabs && tabs.length) {
          resolve(tabs[0]);
          return;
        }
        chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fallbackTabs) => {
          resolve(fallbackTabs && fallbackTabs.length ? fallbackTabs[0] : null);
        });
      });
    } catch {
      resolve(null);
    }
  });
}

/** Turns the button on the edge of web pages on or off. */
const SideButtonSwitch: React.FC = () => {
  const [site, setSite] = useState<string | null>(null);
  const [shown, setShown] = useState<boolean | null>(null);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    (async () => {
      const tab = await getActiveWebTab();
      const currentSite = siteOf(tab?.url);
      setAvailable(await ensurePageButton(tab));
      setSite(currentSite);
      setShown(!isRailHidden(await loadVisibility(), currentSite));
    })();
  }, []);

  const handleToggle = async () => {
    try {
      if (shown) await hideRailEverywhere();
      else await showRail(site);
    } finally {
      setShown(!isRailHidden(await loadVisibility(), site));
    }
  };

  if (shown === null) return <div className="h-11" />;
  if (!available) {
    return <p className="h-11 flex items-center text-sm text-soft">No side button on this page.</p>;
  }
  return <Switch on={shown} label="Side button" onChange={() => void handleToggle()} />;
};

export const PopupShell: React.FC = () => {
  const { setMode } = useModeStore();

  const handleSelectMode = async (mode: AppMode) => {
    setMode(mode);

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id != null) {
        await chrome.runtime.sendMessage({ type: 'ACTIVATE_MODE', mode, tabId: tab.id });
      }
    } catch (err) {
      console.error('Anvil: failed to activate mode', mode, err);
    } finally {
      window.close();
    }
  };

  const handleOpenFullPanel = async () => {
    const activeMode = useModeStore.getState().mode;
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.sidePanel) {
      try {
        const activeTab = await getActiveWebTab();
        if (activeTab?.id) {
          await chrome.sidePanel.open({ tabId: activeTab.id } as any);
          window.close();
          return;
        }
      } catch (err) {
        console.debug('[Anvil Popup] Error opening side panel:', err);
      }
    }
    await sendRuntimeMessage({ type: 'OPEN_SIDE_PANEL', mode: activeMode });
  };

  const handleOpenSettings = async () => {
    if (typeof chrome !== 'undefined' && chrome.storage?.session?.set) {
      await chrome.storage.session.set({ anvil_open_settings: true }).catch(() => {});
    }
    await handleOpenFullPanel();
    await sendRuntimeMessage({ type: 'OPEN_SETTINGS' as any }).catch(() => {});
  };

  return (
    <div className="relative w-[360px] px-5 pt-4 pb-3 bg-canvas text-ink font-sans overflow-hidden">
      <div className="flex items-center justify-between">
        <span className="text-lg font-black tracking-[-0.03em]">ANVIL</span>
        <IconButton
          icon={Settings}
          label="Settings"
          className="-mr-2"
          onClick={() => void handleOpenSettings()}
        />
      </div>

      <div className="relative h-36">
        <h1>
          <span className="block pt-2 text-xl font-extrabold tracking-tight">Time to</span>
          <span className="big-word block" style={{ fontSize: '4.5rem' }}>
            STRIKE.
          </span>
        </h1>
        <img src={logoImg} alt="" className="absolute -right-1 -top-3 w-24 h-24 object-contain" />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => void handleSelectMode(id)}
            className="rounded-xl border border-line bg-card py-4 flex flex-col items-center gap-2 text-sm font-bold transition hover:border-accent"
          >
            <Icon className="w-6 h-6 text-accent" />
            {label}
          </button>
        ))}
      </div>

      <Button
        kind="main"
        wide
        iconAfter={ArrowRight}
        className="mt-3 mb-1"
        onClick={() => void handleOpenFullPanel()}
      >
        Open Panel
      </Button>
      <SideButtonSwitch />
    </div>
  );
};
