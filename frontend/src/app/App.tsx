import React, { useEffect } from 'react';
import { SurfaceType } from '@/types';
import { useModeStore } from '@/store/useModeStore';
import { useExamStore } from '@/store/useExamStore';
import { onRuntimeMessage } from '@/messaging/helpers';
import { SidePanelShell } from '@/components/SidePanelShell';
import { PopupShell } from '@/components/PopupShell';
import { ToastContainer } from '@/components/Toast';
import { useThemeStore } from '@/store/useThemeStore';
import { DATA_OWNER_KEY } from '@/config/accountKeys';

interface AppProps {
  surface: SurfaceType;
}

export const App: React.FC<AppProps> = ({ surface }) => {
  const { hydrate, setMode, setTabContext } = useModeStore();

  useEffect(() => {
    hydrate();
    useThemeStore.getState().hydrate();

    // Query active tab information on mount
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const activeTab = tabs[0];
        if (activeTab) {
          setTabContext({
            id: activeTab.id,
            url: activeTab.url || '',
            title: activeTab.title || '',
          });
        }
      });
    }

    // Listen for runtime messages from content script or background
    const unsubscribe = onRuntimeMessage((message) => {
      if (message.type === 'TOOLBAR_ACTION') {
        const { action, selection } = message;

        // Exam-scoped toolbar actions route strictly to Exam Mode without touching Reading state
        if (
          action === 'exam_add_formula' ||
          action === 'exam_save_question' ||
          action === 'exam_quiz' ||
          action === 'exam_revision_note' ||
          action === 'exam_add_syllabus' ||
          action === 'exam_study_pomodoro'
        ) {
          useExamStore.getState().receiveToolbarCapture({
            id: message.captureId || `cap_${Date.now()}`,
            action,
            text: selection.text,
            url: selection.url,
            title: selection.title,
            createdAt: new Date().toISOString(),
          });
          setMode('exam', action);
          return;
        }
      } else if (message.type === 'NAVIGATE_MODE') {
        setMode(message.mode, message.subView);
      }
    });

    const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
      const owner = changes[DATA_OWNER_KEY];
      if (owner?.oldValue && owner.oldValue !== owner.newValue) {
        // Nothing of the previous account may stay in memory, or be saved into the new one
        window.location.reload();
        return;
      }
      if (changes.anvil_active_mode?.newValue?.mode) {
        const nextActive = changes.anvil_active_mode.newValue as { mode: any; subView?: string };
        setMode(nextActive.mode, nextActive.subView);
      } else if (changes.anvil_mode?.newValue) {
        const nextMode = changes.anvil_mode.newValue as any;
        if (useModeStore.getState().mode !== nextMode) {
          setMode(nextMode);
        }
      }
      if (changes.anvil_accent_color?.newValue) {
        useThemeStore.getState().setAccentColor(changes.anvil_accent_color.newValue, false);
      }
      if (changes.anvil_theme?.newValue) {
        useThemeStore.getState().setTheme(changes.anvil_theme.newValue as any, false);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(handleStorageChange);
    }

    return () => {
      unsubscribe();
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(handleStorageChange);
      }
    };
  }, [hydrate, setMode, setTabContext]);

  if (surface === 'popup') {
    return (
      <>
        <PopupShell />
        <ToastContainer />
      </>
    );
  }

  // Side Panel Surface
  return (
    <>
      <SidePanelShell />
      <ToastContainer />
    </>
  );
};
