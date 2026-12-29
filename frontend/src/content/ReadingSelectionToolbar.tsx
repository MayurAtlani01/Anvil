import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check, Languages, Layers, Lightbulb, Pencil, StickyNote, Volume2 } from 'lucide-react';

export type ReadingSelectionAction = 'meaning' | 'translate' | 'flashcards' | 'mark' | 'listen';

interface ReadingSelectionToolbarProps {
  rect: { top: number; left: number; width: number; bottom: number };
  onAction: (action: ReadingSelectionAction) => void;
  onSaveNote: (note: string) => Promise<void>;
  onClose: () => void;
}

const ICON = { width: 15, height: 15 };
const MARGIN = 10;

/** Named buttons next to selected text, so nothing has to be switched on first. */
export const ReadingSelectionToolbar: React.FC<ReadingSelectionToolbarProps> = ({
  rect,
  onAction,
  onSaveNote,
  onClose,
}) => {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (ref.current) setSize({ width: ref.current.offsetWidth, height: ref.current.offsetHeight });
  }, [writing, state]);

  const below = rect.bottom + MARGIN;
  const top = below + size.height + MARGIN <= window.innerHeight ? below : Math.max(MARGIN, rect.top - size.height - MARGIN);
  const left = Math.max(
    MARGIN,
    Math.min(rect.left + rect.width / 2 - size.width / 2, window.innerWidth - size.width - MARGIN)
  );

  const save = async () => {
    if (!note.trim() || state === 'saving') return;
    setState('saving');
    try {
      await onSaveNote(note.trim());
      setState('saved');
      window.setTimeout(onClose, 900);
    } catch {
      setState('failed');
    }
  };

  return (
    <div
      ref={ref}
      className="anvil-reading-toolbar"
      role="toolbar"
      aria-label="ANVIL actions for the selected text"
      style={{ top, left, visibility: size.width ? 'visible' : 'hidden' }}
      onMouseDown={(e) => {
        e.stopPropagation();
        // Keep the page's selection, but let the note field take focus.
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
      onKeyDown={(e) => {
        // The page's own shortcuts must not react to typing here.
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      {writing ? (
        state === 'saved' ? (
          <span className="anvil-reading-toolbar-btn" role="status">
            <Check style={ICON} /> Saved
          </span>
        ) : (
          <>
            <input
              autoFocus
              className="anvil-reading-toolbar-input"
              aria-label="Your note"
              placeholder="Your note"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setState('idle');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void save();
              }}
            />
            {state === 'failed' && <span role="alert">Not saved</span>}
            <button
              type="button"
              className="anvil-reading-toolbar-btn anvil-reading-toolbar-main"
              disabled={!note.trim() || state === 'saving'}
              onClick={() => void save()}
            >
              {state === 'failed' ? 'Try Again' : 'Save'}
            </button>
          </>
        )
      ) : (
        <>
          <button
            type="button"
            className="anvil-reading-toolbar-btn anvil-reading-toolbar-main"
            onClick={() => onAction('meaning')}
          >
            <Lightbulb style={ICON} /> Explain
          </button>
          <button type="button" className="anvil-reading-toolbar-btn" onClick={() => onAction('mark')}>
            <Pencil style={ICON} /> Mark
          </button>
          <button type="button" className="anvil-reading-toolbar-btn" onClick={() => setWriting(true)}>
            <StickyNote style={ICON} /> Note
          </button>
          <button type="button" className="anvil-reading-toolbar-btn" onClick={() => onAction('flashcards')}>
            <Layers style={ICON} /> Card
          </button>
          <button type="button" className="anvil-reading-toolbar-btn" onClick={() => onAction('translate')}>
            <Languages style={ICON} /> Translate
          </button>
          <button type="button" className="anvil-reading-toolbar-btn" onClick={() => onAction('listen')}>
            <Volume2 style={ICON} /> Listen
          </button>
        </>
      )}
    </div>
  );
};
