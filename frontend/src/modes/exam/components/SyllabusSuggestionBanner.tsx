import React from 'react';
import { SyllabusSuggestion } from '../utils/syllabusMatcher';

interface SyllabusSuggestionBannerProps {
  suggestion: SyllabusSuggestion;
  currentSubjectId: string;
  currentChapterId: string;
  onApply: (subjectId: string, chapterId?: string) => void;
}

export const SyllabusSuggestionBanner: React.FC<SyllabusSuggestionBannerProps> = ({
  suggestion,
  currentSubjectId,
  currentChapterId,
  onApply,
}) => {
  if (suggestion.confidence === 'none' || !suggestion.subjectId) {
    return null;
  }

  if (
    currentSubjectId === suggestion.subjectId &&
    (!suggestion.chapterId || currentChapterId === suggestion.chapterId)
  ) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => onApply(suggestion.subjectId!, suggestion.chapterId)}
      className="w-full px-3.5 py-2.5 rounded-xl border border-line text-left text-sm text-soft hover:border-accent"
    >
      Put it in{' '}
      <span className="font-bold text-accent">
        {[suggestion.subjectName, suggestion.chapterTitle].filter(Boolean).join(' · ')}
      </span>
      ?
    </button>
  );
};
