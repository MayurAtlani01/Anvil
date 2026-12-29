import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronsUpDown, X } from 'lucide-react';
import type { ActiveMode } from './ModeSwitchToast';
import { MODE_NAMES, RAIL_FEATURES } from './railFeatures';

const EDGE_GAP = 8;
const DRAG_START = 5;
const CLOSE_DELAY = 250;
const HINT_TIME = 3500;

type View = 'features' | 'modes' | 'hide';

interface SideRailProps {
  mode: ActiveMode;
  activeFeature: string | null;
  onToggleFeature: (id: string) => void;
  onSelectMode: (mode: ActiveMode) => void;
  onTogglePanel: () => void;
  isSidePanelOpen: boolean;
  /** Middle of the button, as a share of the window height. */
  position: number;
  onPositionChange: (position: number) => void;
  /** null when the page has no site name, so only "everywhere" can be offered. */
  site: string | null;
  onHideHere: () => void;
  onHideEverywhere: () => void;
}

const Mark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 18L12 5L19 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A small button on the page edge that opens into a named menu. */
export const SideRail: React.FC<SideRailProps> = ({
  mode,
  activeFeature,
  onToggleFeature,
  onSelectMode,
  onTogglePanel,
  isSidePanelOpen,
  position,
  onPositionChange,
  site,
  onHideHere,
  onHideEverywhere,
}) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('features');
  const [hint, setHint] = useState<string | null>(null);
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const [top, setTop] = useState(0);

  const railRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const hintTimer = useRef<number | null>(null);
  const drag = useRef<{ startY: number; startPosition: number; last: number; moved: boolean } | null>(null);
  const ignoreClick = useRef(false);
  // The button and the menu replace each other, so keyboard focus has to be carried across
  const carryFocus = useRef(false);

  const features = RAIL_FEATURES[mode];
  const active = features.find((f) => f.id === activeFeature);
  const middle = dragPosition ?? position;

  const stopTimer = (timer: React.MutableRefObject<number | null>) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const close = useCallback(() => {
    stopTimer(closeTimer);
    setOpen(false);
    setView('features');
  }, []);

  useEffect(
    () => () => {
      stopTimer(closeTimer);
      stopTimer(hintTimer);
    },
    []
  );

  // Keep the whole button or menu inside the window, whatever its height is right now.
  const place = useCallback((wantedTop: (current: number, height: number) => number) => {
    const height = railRef.current?.offsetHeight ?? 0;
    setTop((current) =>
      Math.max(EDGE_GAP, Math.min(wantedTop(current, height), window.innerHeight - height - EDGE_GAP))
    );
  }, []);

  const placeAtMiddle = useCallback(
    () => place((_, height) => middle * window.innerHeight - height / 2),
    [place, middle]
  );

  // An open menu that changes height keeps its top, or it would slide away from under the mouse.
  useLayoutEffect(() => place((current) => current), [place, view, mode]);
  useLayoutEffect(placeAtMiddle, [placeAtMiddle, open, open ? null : activeFeature]);

  useEffect(() => {
    if (!carryFocus.current) return;
    carryFocus.current = false;
    railRef.current?.querySelector<HTMLElement>(open ? '.anvil-rail-item' : '.anvil-rail-tab')?.focus();
  }, [open]);

  useEffect(() => {
    window.addEventListener('resize', placeAtMiddle);
    return () => window.removeEventListener('resize', placeAtMiddle);
  }, [placeAtMiddle]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    ignoreClick.current = false;
    const box = railRef.current?.getBoundingClientRect();
    const current = box ? (box.top + box.height / 2) / window.innerHeight : middle;
    drag.current = { startY: e.clientY, startPosition: current, last: current, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(e.clientY - d.startY) < DRAG_START) return;
      d.moved = true;
      // Capture only once it is a drag, so a plain click still reaches its button.
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    d.last = Math.min(0.95, Math.max(0.05, d.startPosition + (e.clientY - d.startY) / window.innerHeight));
    setDragPosition(d.last);
  };

  const handlePointerEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    ignoreClick.current = true;
    onPositionChange(d.last);
    setDragPosition(null);
  };

  const dragHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerEnd,
    onPointerCancel: handlePointerEnd,
    onClickCapture: (e: React.MouseEvent) => {
      if (!ignoreClick.current) return;
      ignoreClick.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };

  const pickFeature = (id: string) => {
    const turningOn = activeFeature !== id;
    const nextHint = turningOn ? features.find((f) => f.id === id)?.hint : undefined;
    onToggleFeature(id);
    close();
    stopTimer(hintTimer);
    setHint(nextHint ?? null);
    if (nextHint) hintTimer.current = window.setTimeout(() => setHint(null), HINT_TIME);
  };

  return (
    <div
      ref={railRef}
      className={`anvil-rail ${open ? 'anvil-rail-open' : ''} ${dragPosition !== null ? 'anvil-rail-dragging' : ''}`}
      style={{ top }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseEnter={() => {
        stopTimer(closeTimer);
        setHint(null);
        setOpen(true);
      }}
      onMouseLeave={() => {
        if (drag.current?.moved) return;
        drag.current = null;
        stopTimer(closeTimer);
        closeTimer.current = window.setTimeout(close, CLOSE_DELAY);
      }}
      onBlur={(e) => {
        // Only when focus really moves elsewhere; a button that disappears reports no target.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          carryFocus.current = true;
          close();
        }
      }}
    >
      {!open && (
        <button
          type="button"
          className="anvil-rail-tab"
          aria-label={active ? `Open ANVIL menu, ${active.label} is on` : 'Open ANVIL menu'}
          aria-expanded={false}
          onClick={(e) => {
            carryFocus.current = e.detail === 0; // 0 means Enter or Space, not the mouse
            setOpen(true);
          }}
          {...dragHandlers}
        >
          <Mark size={22} />
          {active && (
            <span className="anvil-rail-on">
              <active.icon style={{ width: 16, height: 16 }} />
            </span>
          )}
        </button>
      )}

      {!open && hint && (
        <div className="anvil-rail-hint" role="status">
          {hint}
        </div>
      )}

      {open && (
        <div className="anvil-rail-menu" role="group" aria-label="ANVIL menu">
          <div className="anvil-rail-head" title="Drag to move" {...dragHandlers}>
            <button
              type="button"
              className="anvil-rail-mode"
              aria-expanded={view === 'modes'}
              aria-label={`${MODE_NAMES[mode]}, change mode`}
              onClick={() => setView(view === 'modes' ? 'features' : 'modes')}
            >
              <span className="anvil-rail-mark">
                <Mark size={18} />
              </span>
              <span>{MODE_NAMES[mode]}</span>
              <ChevronsUpDown style={{ width: 15, height: 15 }} />
            </button>
            <button
              type="button"
              className="anvil-rail-close"
              aria-label="Hide this button"
              title="Hide"
              aria-expanded={view === 'hide'}
              onClick={() => setView(view === 'hide' ? 'features' : 'hide')}
            >
              <X style={{ width: 16, height: 16 }} />
            </button>
          </div>

          {view === 'features' && (
            <>
              {features.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`anvil-rail-item ${f.id === activeFeature ? 'anvil-rail-item-on' : ''}`}
                  aria-pressed={f.id === activeFeature}
                  onClick={() => pickFeature(f.id)}
                >
                  <f.icon style={{ width: 18, height: 18 }} />
                  <span>{f.label}</span>
                </button>
              ))}
              <button type="button" className="anvil-rail-wide" onClick={onTogglePanel}>
                <span>{isSidePanelOpen ? 'Close ANVIL' : 'Open ANVIL'}</span>
                {!isSidePanelOpen && <ArrowRight style={{ width: 16, height: 16 }} />}
              </button>
            </>
          )}

          {view === 'modes' &&
            (Object.keys(MODE_NAMES) as ActiveMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className="anvil-rail-item"
                aria-pressed={m === mode}
                onClick={() => {
                  if (m !== mode) onSelectMode(m);
                  setView('features');
                }}
              >
                <span style={{ flex: 1 }}>{MODE_NAMES[m]}</span>
                {m === mode && <Check style={{ width: 18, height: 18 }} />}
              </button>
            ))}

          {view === 'hide' && (
            <>
              <div className="anvil-rail-title">Hide this button?</div>
              {site && (
                <button type="button" className="anvil-rail-wide" onClick={onHideHere}>
                  On This Site
                </button>
              )}
              <button type="button" className="anvil-rail-wide" onClick={onHideEverywhere}>
                Everywhere
              </button>
              <div className="anvil-rail-note">Bring it back from the ANVIL icon at the top of your browser.</div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
