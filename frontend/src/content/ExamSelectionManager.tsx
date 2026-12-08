import React, { useEffect, useRef, useState } from 'react';
import { ExamSelectionAction } from '@/types';
import { ExamSelectionToolbar } from './ExamSelectionToolbar';

const SHADOW_HOST_ID = 'anvil-learning-shadow-root';

interface SelectionSnapshot {
  text: string;
  url: string;
  title: string;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
    right: number;
  };
  range: Range;
}

interface ExamSelectionManagerProps {
  accentColor: string;
}

/**
 * Exam-only webpage selection capture manager.
 * Mounted strictly when activeMode === 'exam' and cleans up all listeners on unmount.
 */
export const ExamSelectionManager: React.FC<ExamSelectionManagerProps> = ({ accentColor }) => {
  const [selection, setSelection] = useState<SelectionSnapshot | null>(null);
  const isSelectingRef = useRef(false);

  useEffect(() => {
    let debounceTimer: number | null = null;
    let scrollRaf: number | null = null;

    const evaluateCurrentSelection = () => {
      if (isSelectingRef.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        setSelection(null);
        return;
      }

      const text = sel.toString().trim();
      // Allow math/formula expressions (>= 2 non-whitespace chars containing alphanumeric or math symbols)
      if (!text || text.length < 2 || !/[A-Za-z0-9=∑∫√]/.test(text)) {
        setSelection(null);
        return;
      }

      try {
        const range = sel.getRangeAt(0);
        const r = range.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) {
          setSelection(null);
          return;
        }

        setSelection({
          text: text.slice(0, 15000),
          url: window.location.href,
          title: document.title || window.location.hostname,
          rect: {
            top: r.top,
            left: r.left,
            width: r.width,
            height: r.height,
            bottom: r.bottom,
            right: r.right,
          },
          range: range.cloneRange(),
        });
      } catch {
        setSelection(null);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest(`#${SHADOW_HOST_ID}`)) {
        return;
      }
      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      isSelectingRef.current = true;
      setSelection(null);
    };

    const handleMouseUp = (e: MouseEvent) => {
      isSelectingRef.current = false;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(`#${SHADOW_HOST_ID}`)) {
        return;
      }

      if (debounceTimer) {
        window.clearTimeout(debounceTimer);
      }

      debounceTimer = window.setTimeout(evaluateCurrentSelection, 90);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (e.shiftKey || e.key === 'a' || e.key === 'A') {
        if (debounceTimer) window.clearTimeout(debounceTimer);
        debounceTimer = window.setTimeout(evaluateCurrentSelection, 90);
      }
    };

    const handleSelectionChange = () => {
      if (isSelectingRef.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelection(null);
      }
    };

    const handleScroll = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        setSelection((prev) => {
          if (!prev) return null;
          try {
            const r = prev.range.getBoundingClientRect();
            if (r.bottom < 0 || r.top > window.innerHeight) {
              return null;
            }
            return {
              ...prev,
              rect: {
                top: r.top,
                left: r.left,
                width: r.width,
                height: r.height,
                bottom: r.bottom,
                right: r.right,
              },
            };
          } catch {
            return null;
          }
        });
      });
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keyup', handleKeyUp);
    document.addEventListener('selectionchange', handleSelectionChange);
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('keyup', handleKeyUp);
      document.removeEventListener('selectionchange', handleSelectionChange);
      window.removeEventListener('scroll', handleScroll);
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
      setSelection(null);
    };
  }, []);

  const handleAction = (action: ExamSelectionAction) => {
    if (!selection || !selection.text.trim()) return;

    const captureId = `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const captured = {
      id: captureId,
      action,
      text: selection.text,
      url: selection.url,
      title: selection.title,
      createdAt: new Date().toISOString(),
    };

    if (import.meta.env.DEV) {
      console.debug('[Anvil ExamSelection] Dispatching action', {
        action,
        captureId,
        textLength: captured.text.length,
      });
    }

    setSelection(null);

    try {
      // Send message synchronously first so MV3 chrome.sidePanel.open retains the user gesture
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        chrome.runtime
          .sendMessage({
            type: 'TOOLBAR_ACTION',
            action,
            captureId,
            selection: {
              text: captured.text,
              url: captured.url,
              title: captured.title,
              rect: selection.rect,
            },
          })
          .catch(() => {});
      }

      // Write durable storage snapshot in parallel as backup for cold Side Panel startup
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local
          .set({
            anvil_mode: 'exam',
            anvil_exam_pending_capture: captured,
          })
          .catch(() => {});
      }
    } catch (err) {
      console.debug('[Anvil ExamSelection] Action dispatch failed:', err);
    }
  };

  if (!selection) {
    return null;
  }

  return (
    <ExamSelectionToolbar
      rect={selection.rect}
      accentColor={accentColor}
      onAction={handleAction}
      onClose={() => setSelection(null)}
    />
  );
};
