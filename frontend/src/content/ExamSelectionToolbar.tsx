import React, { useState } from 'react';
import {
  BookMarked,
  BookmarkPlus,
  ChevronDown,
  FileCheck2,
  HelpCircle,
  Sigma,
  Timer,
  X,
} from 'lucide-react';
import { ExamSelectionAction } from '@/types';

interface ExamSelectionToolbarProps {
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
    bottom: number;
    right: number;
  };
  accentColor: string;
  onAction: (action: ExamSelectionAction) => void;
  onClose: () => void;
}

export const ExamSelectionToolbar: React.FC<ExamSelectionToolbarProps> = ({
  rect,
  accentColor,
  onAction,
  onClose,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const toolbarWidth = 468;
  const margin = 10;
  const placeAbove = rect.top > 56;
  const top = placeAbove
    ? rect.top - 44
    : Math.min(window.innerHeight - 54, rect.bottom + 8);
  const left = Math.max(
    margin,
    Math.min(
      window.innerWidth - toolbarWidth - margin,
      rect.left + rect.width / 2 - toolbarWidth / 2
    )
  );

  return (
    <div
      className="anvil-selection-toolbar"
      role="toolbar"
      aria-label="Anvil Exam Mode Selection Actions"
      style={{
        position: 'fixed',
        top: `${top}px`,
        left: `${left}px`,
        pointerEvents: 'auto',
        zIndex: 2147483647,
        overflow: 'visible',
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <button
        type="button"
        onClick={() => onAction('exam_add_formula')}
        className="anvil-toolbar-btn"
        style={{ color: accentColor }}
        title="Extract and add formula to Universal Formula Sheet"
      >
        <Sigma style={{ width: 13, height: 13 }} />
        <span>Add Formula</span>
      </button>

      <div className="anvil-toolbar-divider" />

      <button
        type="button"
        onClick={() => onAction('exam_save_question')}
        className="anvil-toolbar-btn"
        title="Save selected text to Personal Question Bank"
      >
        <BookmarkPlus style={{ width: 13, height: 13 }} />
        <span>Save Question</span>
      </button>

      <div className="anvil-toolbar-divider" />

      <button
        type="button"
        onClick={() => onAction('exam_quiz')}
        className="anvil-toolbar-btn"
        title="Generate AI Quiz directly from selection"
      >
        <HelpCircle style={{ width: 13, height: 13 }} />
        <span>Generate Quiz</span>
      </button>

      <div className="anvil-toolbar-divider" />

      <button
        type="button"
        onClick={() => onAction('exam_revision_note')}
        className="anvil-toolbar-btn"
        title="Create structured AI Revision Notes from selection"
      >
        <FileCheck2 style={{ width: 13, height: 13 }} />
        <span>Revision Notes</span>
      </button>

      <div className="anvil-toolbar-divider" />

      {/* Accessible More Menu for Syllabus Import & Study This (Pomodoro) */}
      <div style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          type="button"
          onClick={() => setMoreOpen((prev) => !prev)}
          className="anvil-toolbar-btn"
          aria-expanded={moreOpen}
          aria-haspopup="menu"
          title="More Exam Actions (Add to Syllabus, Study This Pomodoro)"
        >
          <span>More</span>
          <ChevronDown style={{ width: 12, height: 12 }} />
        </button>

        {moreOpen && (
          <div
            role="menu"
            style={{
              position: 'absolute',
              top: placeAbove ? 'auto' : 'calc(100% + 6px)',
              bottom: placeAbove ? 'calc(100% + 6px)' : 'auto',
              right: 0,
              minWidth: 185,
              padding: 5,
              borderRadius: 10,
              background: 'var(--anvil-card-bg, #151515)',
              border: '1px solid var(--anvil-border, #2A2A2A)',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.38)',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              zIndex: 2147483647,
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onAction('exam_add_syllabus');
              }}
              className="anvil-toolbar-btn"
              style={{ width: '100%', justifyContent: 'flex-start', padding: '6px 8px' }}
              title="Extract chapters & topics into Syllabus Tracker"
            >
              <BookMarked style={{ width: 13, height: 13, color: accentColor }} />
              <span>Add to Syllabus</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onAction('exam_study_pomodoro');
              }}
              className="anvil-toolbar-btn"
              style={{ width: '100%', justifyContent: 'flex-start', padding: '6px 8px' }}
              title="Start a focused Pomodoro session with this topic"
            >
              <Timer style={{ width: 13, height: 13, color: accentColor }} />
              <span>Study This (Pomodoro)</span>
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="anvil-toolbar-btn"
        style={{ padding: '4px', color: '#737373' }}
        title="Dismiss Exam toolbar"
        aria-label="Close Exam selection toolbar"
      >
        <X style={{ width: 13, height: 13 }} />
      </button>
    </div>
  );
};
