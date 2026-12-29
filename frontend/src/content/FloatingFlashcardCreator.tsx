import React, { useState } from 'react';
import { flashcardsService } from '@/services';
import { pageUrl } from '@/config/pageUrl';
import { FloatCard } from './FloatCard';

interface FloatingFlashcardCreatorProps {
  initialText?: string;
  onClose: () => void;
  onSaved: () => void;
}

export const FloatingFlashcardCreator: React.FC<FloatingFlashcardCreatorProps> = ({
  initialText = '',
  onClose,
  onSaved,
}) => {
  const [front, setFront] = useState(
    initialText.length > 50
      ? `What is the main idea of “${initialText.slice(0, 48).trim()}…”?`
      : initialText && `What does “${initialText}” mean?`,
  );
  const [back, setBack] = useState(initialText);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const handleSave = async () => {
    setState('saving');
    try {
      await flashcardsService.create({
        front: front.trim(),
        back: back.trim(),
        sourceMode: 'reading',
        contentType: 'article',
        sourceUrl: pageUrl(),
      });
      setState('saved');
      window.setTimeout(() => {
        onSaved();
        onClose();
      }, 900);
    } catch {
      setState('failed');
    }
  };

  return (
    <FloatCard
      title="New flashcard"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="anvil-main"
          disabled={!front.trim() || !back.trim() || state === 'saving' || state === 'saved'}
          onClick={() => void handleSave()}
        >
          {state === 'saved' ? 'Saved' : state === 'failed' ? 'Try Again' : 'Save'}
        </button>
      }
    >
      <label className="anvil-field">
        Question
        <textarea autoFocus rows={2} value={front} onChange={(e) => setFront(e.target.value)} />
      </label>
      <label className="anvil-field">
        Answer
        <textarea rows={4} value={back} onChange={(e) => setBack(e.target.value)} />
      </label>
      {state === 'failed' && (
        <p className="anvil-card-error" role="alert">
          The card was not saved.
        </p>
      )}
    </FloatCard>
  );
};
