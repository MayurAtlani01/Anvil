import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Pencil,
  Play,
  Trash2,
  Clock,
} from 'lucide-react';
import { ExamBankQuestion, ExamQuestionAttempt } from '@/types';
import { BookmarkButton } from '@/components/BookmarkButton';
import { StarRating } from './StarRating';

interface ExamQuestionCardProps {
  question: ExamBankQuestion;
  attempts: ExamQuestionAttempt[];
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onPractice: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onQuickRate: (rating: 1 | 2 | 3 | 4 | 5) => void;
}

export const ExamQuestionCard: React.FC<ExamQuestionCardProps> = ({
  question,
  attempts,
  isDark,
  accentColor,
  contrastText,
  onPractice,
  onEdit,
  onDelete,
  onQuickRate,
}) => {
  const [showSolution, setShowSolution] = useState(false);

  const difficultyClass =
    question.difficulty === 'easy'
      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
      : question.difficulty === 'hard'
      ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
      : 'bg-amber-500/10 text-amber-400 border-amber-500/25';

  const hasVerifiedSource = Boolean(question.examYear || question.examSourceName);

  return (
    <div
      className={`p-3 rounded-xl border transition-colors space-y-2 ${
        isDark
          ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
          : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
      }`}
    >
      {/* Top Badges & Controls */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase border ${difficultyClass}`}>
            {question.difficulty}
          </span>

          {question.subjectName && (
            <span
              className="text-[9px] px-1.5 py-0.5 rounded font-semibold border"
              style={{
                backgroundColor: `${accentColor}16`,
                borderColor: `${accentColor}30`,
                color: accentColor,
              }}
            >
              {question.subjectName}
              {question.chapterTitle ? ` › ${question.chapterTitle}` : ''}
            </span>
          )}

          {question.topic && (
            <span className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
              • {question.topic}
            </span>
          )}

          {hasVerifiedSource && (
            <span
              className={`text-[9px] px-1.5 py-0.5 rounded font-mono border ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#D1D5DB]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]'
              }`}
            >
              {question.examSourceName ? `${question.examSourceName} ` : 'Exam '}
              {question.examYear ? `(${question.examYear})` : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <BookmarkButton
            contentId={question.id}
            url={`anvil://exam/question-bank/${question.id}`}
            title={question.questionText.slice(0, 80)}
            snippet={question.questionText}
            contentType="question"
            tags={['exam', ...question.tags]}
          />
          <button
            type="button"
            onClick={onEdit}
            title="Edit question"
            className={`p-1 rounded transition-colors cursor-pointer ${
              isDark
                ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete question"
            className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Question Text */}
      <p className={`text-xs font-medium leading-relaxed whitespace-pre-wrap ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
        {question.questionText}
      </p>

      {/* Personal Notes */}
      {question.personalNotes && (
        <div
          className={`p-2 rounded-lg border text-[10px] leading-relaxed ${
            isDark ? 'bg-[#17191C] border-[#24272B] text-[#A7A9AD]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563]'
          }`}
        >
          <span className="font-bold">Personal Note: </span>
          {question.personalNotes}
        </div>
      )}

      {/* Tags */}
      {question.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {question.tags.map((tag, idx) => (
            <span
              key={idx}
              className={`text-[9px] px-1.5 py-0.2 rounded border ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#73767C]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Optional Solution Reveal */}
      {question.solutionText && (
        <div className={`pt-1.5 border-t ${isDark ? 'border-[#202327]' : 'border-[#E5E7EB]'}`}>
          <button
            type="button"
            onClick={() => setShowSolution(!showSolution)}
            className={`w-full flex items-center justify-between text-[10px] font-semibold cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <span>{showSolution ? 'Hide Saved Answer / Solution' : 'Reveal Saved Answer / Solution'}</span>
            {showSolution ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {showSolution && (
            <div
              className={`mt-1.5 p-2 rounded-lg border text-[11px] leading-relaxed whitespace-pre-wrap ${
                isDark ? 'bg-[#0D0F10] border-[#24272B] text-[#D1D5DB]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]'
              }`}
            >
              {question.solutionText}
            </div>
          )}
        </div>
      )}

      {/* Footer: Star Rating, Source Link, Practice CTA */}
      <div className={`pt-2 border-t flex items-center justify-between gap-2 flex-wrap ${isDark ? 'border-[#202327]' : 'border-[#E5E7EB]'}`}>
        <div className="flex items-center gap-2">
          <StarRating value={question.personalRating} onChange={onQuickRate} />
          {attempts.length > 0 && (
            <span
              className={`text-[9px] font-mono inline-flex items-center gap-0.5 ${
                isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'
              }`}
            >
              <Clock className="w-2.5 h-2.5" />
              <span>{attempts.length} {attempts.length === 1 ? 'attempt' : 'attempts'}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {question.sourceUrl && (
            <a
              href={question.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={question.sourceTitle || question.sourceUrl}
              className={`px-2 py-1 rounded-lg text-[10px] font-semibold border inline-flex items-center gap-1 ${
                isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <ExternalLink className="w-2.5 h-2.5" />
              <span>Source</span>
            </a>
          )}

          <button
            type="button"
            onClick={onPractice}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Play className="w-2.5 h-2.5 fill-current" />
            <span>Practice</span>
          </button>
        </div>
      </div>
    </div>
  );
};
