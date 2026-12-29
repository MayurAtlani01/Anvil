import React, { useLayoutEffect, useRef, useState } from 'react';
import { BookMarked, CircleHelp, Sigma, StickyNote, Timer, Zap } from 'lucide-react';
import { ExamSelectionAction } from '@/types';

interface ExamSelectionToolbarProps {
  rect: { top: number; left: number; width: number; bottom: number };
  onAction: (action: ExamSelectionAction) => void;
  onClose: () => void;
}

const MARGIN = 10;

const ACTIONS: Array<{ id: ExamSelectionAction; label: string; title: string; icon: typeof Sigma }> = [
  { id: 'exam_revision_note', label: 'Note', title: 'Make a note', icon: StickyNote },
  { id: 'exam_quiz', label: 'Quiz', title: 'Make a quiz', icon: Zap },
  { id: 'exam_add_formula', label: 'Formula', title: 'Save as formula', icon: Sigma },
  { id: 'exam_save_question', label: 'Question', title: 'Save as question', icon: CircleHelp },
  { id: 'exam_add_syllabus', label: 'Syllabus', title: 'Add to my syllabus', icon: BookMarked },
  { id: 'exam_study_pomodoro', label: 'Timer', title: 'Study this with the timer', icon: Timer },
];

export const ExamSelectionToolbar: React.FC<ExamSelectionToolbarProps> = ({ rect, onAction, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (ref.current) setSize({ width: ref.current.offsetWidth, height: ref.current.offsetHeight });
  }, []);

  const below = rect.bottom + MARGIN;
  const top =
    below + size.height + MARGIN <= window.innerHeight
      ? below
      : Math.max(MARGIN, rect.top - size.height - MARGIN);
  const left = Math.max(
    MARGIN,
    Math.min(rect.left + rect.width / 2 - size.width / 2, window.innerWidth - size.width - MARGIN),
  );

  return (
    <div
      ref={ref}
      className="anvil-reading-toolbar"
      role="toolbar"
      aria-label="ANVIL exam actions for the selected text"
      style={{ top, left, visibility: size.width ? 'visible' : 'hidden' }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      {ACTIONS.map(({ id, label, title, icon: Icon }, i) => (
        <button
          key={id}
          type="button"
          title={title}
          className={`anvil-reading-toolbar-btn ${i === 0 ? 'anvil-reading-toolbar-main' : ''}`}
          onClick={() => onAction(id)}
        >
          <Icon size={15} /> {label}
        </button>
      ))}
    </div>
  );
};
