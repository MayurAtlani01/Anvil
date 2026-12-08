import React from 'react';
import { BookMarked, Check } from 'lucide-react';
import { SyllabusSuggestion } from '../utils/syllabusMatcher';

interface SyllabusSuggestionBannerProps {
  suggestion: SyllabusSuggestion;
  currentSubjectId: string;
  currentChapterId: string;
  isDark: boolean;
  accentColor: string;
  onApply: (subjectId: string, chapterId?: string) => void;
}

export const SyllabusSuggestionBanner: React.FC<SyllabusSuggestionBannerProps> = ({
  suggestion,
  currentSubjectId,
  currentChapterId,
  isDark,
  accentColor,
  onApply,
}) => {
  if (suggestion.confidence === 'none' || !suggestion.subjectId) {
    return null;
  }

  const isAlreadyApplied =
    currentSubjectId === suggestion.subjectId &&
    (!suggestion.chapterId || currentChapterId === suggestion.chapterId);

  return (
    <div
      className={`p-2 rounded-lg border flex items-center justify-between gap-2 text-[10px] ${
        isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
      }`}
    >
      <div className="min-w-0 flex items-center gap-1.5">
        <BookMarked className="w-3.5 h-3.5 shrink-0" style={{ color: accentColor }} />
        <span className={`truncate ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
          <strong>Syllabus match:</strong> {suggestion.subjectName}
          {suggestion.chapterTitle ? ` → ${suggestion.chapterTitle}` : ''}
        </span>
      </div>

      {isAlreadyApplied ? (
        <span
          className="px-1.5 py-0.5 rounded font-semibold inline-flex items-center gap-0.5 shrink-0"
          style={{
            backgroundColor: `${accentColor}18`,
            color: accentColor,
          }}
        >
          <Check className="w-2.5 h-2.5" />
          <span>Applied</span>
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onApply(suggestion.subjectId!, suggestion.chapterId)}
          style={{
            backgroundColor: `${accentColor}18`,
            borderColor: `${accentColor}40`,
            color: accentColor,
          }}
          className="px-2 py-0.5 rounded border font-bold shrink-0 cursor-pointer"
        >
          Apply
        </button>
      )}
    </div>
  );
};
