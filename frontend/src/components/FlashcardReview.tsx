import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useFlashcardsStore } from '@/store/useFlashcardsStore';
import { useToastStore } from '@/store/useToastStore';
import { Button, Empty, IconButton } from '@/panel/ui';

const RATINGS = [
  { value: 1, label: 'Forgot' },
  { value: 3, label: 'Hard' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Easy' },
] as const;

export const FlashcardReview: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { reviewQueue, activeReviewIndex, submitReviewRating, nextCard, prevCard, startReview, endReview } =
    useFlashcardsStore();
  const { addToast } = useToastStore();
  const [isFlipped, setIsFlipped] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [finished, setFinished] = useState(false);

  // Opened from outside the cards page, for example from the text toolbar
  useEffect(() => {
    if (!useFlashcardsStore.getState().isReviewing) void startReview();
  }, [startReview]);

  useEffect(() => setIsFlipped(false), [activeReviewIndex]);

  const leave = () => {
    endReview();
    onDone();
  };

  const card = reviewQueue[activeReviewIndex];

  if (finished || !card) {
    return (
      <Empty title="All caught up.">
        <Button kind="main" onClick={leave}>
          Done
        </Button>
      </Empty>
    );
  }

  const handleRate = async (rating: 1 | 3 | 4 | 5) => {
    const isLast = activeReviewIndex === reviewQueue.length - 1;
    setIsSaving(true);
    try {
      await submitReviewRating(rating);
      setIsFlipped(false);
      if (isLast) setFinished(true);
    } catch {
      addToast({ type: 'error', message: 'Could not save that. Try again.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        aria-label={isFlipped ? 'Show the question' : 'Show the answer'}
        onClick={() => setIsFlipped(!isFlipped)}
        className="w-full min-h-[17rem] rounded-2xl border border-line bg-card p-6 flex flex-col items-center justify-center gap-3 text-center transition hover:border-accent"
      >
        <span className="text-xs font-bold text-faint">
          {isFlipped ? 'Answer' : `${activeReviewIndex + 1} of ${reviewQueue.length}`}
        </span>
        <span className="text-xl font-extrabold tracking-tight text-ink whitespace-pre-line [overflow-wrap:anywhere]">
          {isFlipped ? card.back : card.front}
        </span>
      </button>

      {isFlipped ? (
        <div className="grid grid-cols-4 gap-2 mt-3" role="group" aria-label="How well did you remember it?">
          {RATINGS.map((r) => (
            <Button
              key={r.value}
              className="px-1"
              disabled={isSaving}
              onClick={() => void handleRate(r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-1 mt-3">
          <IconButton
            icon={ChevronLeft}
            label="Previous card"
            disabled={activeReviewIndex === 0}
            onClick={prevCard}
          />
          <Button kind="main" wide onClick={() => setIsFlipped(true)}>
            Show Answer
          </Button>
          <IconButton
            icon={ChevronRight}
            label="Next card"
            disabled={activeReviewIndex === reviewQueue.length - 1}
            onClick={nextCard}
          />
        </div>
      )}
    </div>
  );
};
