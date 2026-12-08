import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { ExamQuiz, ExamQuizAttempt } from '@/types';

interface QuizPlayerProps {
  quiz: ExamQuiz;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onExit: () => void;
  onCompleteAttempt: (attempt: ExamQuizAttempt) => Promise<void>;
}

export const QuizPlayer: React.FC<QuizPlayerProps> = ({
  quiz,
  isDark,
  accentColor,
  contrastText,
  onExit,
  onCompleteAttempt,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submittedAttempt, setSubmittedAttempt] = useState<ExamQuizAttempt | null>(null);

  const questions = quiz.questions;
  const currentQ = questions[currentIndex];
  const answeredCount = Object.keys(answers).length;

  const handleSelectOption = (questionId: string, optionIdx: number) => {
    if (submittedAttempt) return;
    setAnswers((prev) => ({ ...prev, [questionId]: optionIdx }));
  };

  const handleSubmit = async () => {
    let correctCount = 0;
    for (const q of questions) {
      if (answers[q.id] === q.correctOptionIndex) {
        correctCount += 1;
      }
    }
    const totalCount = questions.length;
    const scorePercent =
      totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

    const attempt: ExamQuizAttempt = {
      id: `qza_${Date.now()}`,
      quizId: quiz.id,
      quizTitle: quiz.title,
      answers,
      correctCount,
      totalCount,
      scorePercent,
      completedAt: new Date().toISOString(),
    };

    await onCompleteAttempt(attempt);
    setSubmittedAttempt(attempt);
  };

  const handleRetake = () => {
    setAnswers({});
    setCurrentIndex(0);
    setSubmittedAttempt(null);
  };

  if (submittedAttempt) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={onExit}
            className={`text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Quizzes</span>
          </button>

          <button
            type="button"
            onClick={handleRetake}
            style={{ color: accentColor }}
            className="text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Retake</span>
          </button>
        </div>

        {/* Final Score Summary */}
        <div
          className={`p-3.5 rounded-xl border text-center space-y-1.5 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: accentColor }}>
            Quiz Results
          </div>
          <div className="text-2xl font-black font-mono" style={{ color: accentColor }}>
            {submittedAttempt.correctCount} / {submittedAttempt.totalCount} ({submittedAttempt.scorePercent}%)
          </div>
          <div className={`text-[11px] font-semibold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {quiz.title}
          </div>
          {quiz.isAiGenerated && (
            <div className={`text-[9px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              AI-generated questions — review explanations below to verify edge cases.
            </div>
          )}
        </div>

        {/* Question-by-Question Review with Explanations */}
        <div className="space-y-2.5">
          {questions.map((q, idx) => {
            const chosenIdx = submittedAttempt.answers[q.id];
            const isCorrect = chosenIdx === q.correctOptionIndex;
            return (
              <div
                key={q.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-mono font-bold" style={{ color: accentColor }}>
                    Question {idx + 1}
                  </span>
                  {isCorrect ? (
                    <span className="text-[10px] font-bold text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      Correct
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-rose-400 inline-flex items-center gap-1">
                      <XCircle className="w-3 h-3" />
                      {chosenIdx === undefined ? 'Unanswered' : 'Incorrect'}
                    </span>
                  )}
                </div>

                <p className={`text-xs font-semibold leading-snug ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                  {q.questionText}
                </p>

                <div className="space-y-1">
                  {q.options.map((opt, optIdx) => {
                    const isRightOpt = optIdx === q.correctOptionIndex;
                    const isChosenOpt = optIdx === chosenIdx;
                    return (
                      <div
                        key={optIdx}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                          isRightOpt
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold'
                            : isChosenOpt
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                            : isDark
                            ? 'bg-[#17191C] border-[#24272B] text-[#A7A9AD]'
                            : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563]'
                        }`}
                      >
                        <span>
                          {String.fromCharCode(65 + optIdx)}. {opt}
                        </span>
                        {isRightOpt && <span className="text-[9px] uppercase font-bold">Answer</span>}
                      </div>
                    );
                  })}
                </div>

                {q.explanation && (
                  <div
                    className={`p-2 rounded-lg border text-[10px] leading-relaxed ${
                      isDark ? 'bg-[#0D0F10] border-[#24272B] text-[#D1D5DB]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151]'
                    }`}
                  >
                    <span className="font-bold" style={{ color: accentColor }}>
                      Explanation:{' '}
                    </span>
                    {q.explanation}
                  </div>
                )}

                {q.sourceReference && (
                  <div className={`text-[9px] italic ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                    Source context: {q.sourceReference}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Quiz Player Header (NO answer key revealed!) */}
      <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
        <button
          type="button"
          onClick={onExit}
          className={`text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
            isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Exit Quiz</span>
        </button>

        <span className="text-[10px] font-mono font-bold" style={{ color: accentColor }}>
          Question {currentIndex + 1} of {questions.length}
        </span>
      </div>

      {/* Progress Dots */}
      <div
        className="anvil-exam-progress-track"
        style={{ backgroundColor: isDark ? '#111315' : '#E5E7EB' }}
      >
        <div
          className="anvil-exam-progress-fill"
          style={{
            width: `${Math.round(((currentIndex + 1) / questions.length) * 100)}%`,
            backgroundColor: accentColor,
          }}
        />
      </div>

      {/* Active Question Card */}
      {currentQ && (
        <div
          className={`p-3.5 rounded-xl border space-y-3 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold truncate ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
              {quiz.title}
            </span>
            {currentQ.isAiGenerated && !currentQ.isVerified && (
              <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                AI-Generated
              </span>
            )}
          </div>

          <p className={`text-xs font-semibold leading-relaxed ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {currentQ.questionText}
          </p>

          <div className="space-y-1.5">
            {currentQ.options.map((opt, optIdx) => {
              const isSelected = answers[currentQ.id] === optIdx;
              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() => handleSelectOption(currentQ.id, optIdx)}
                  style={
                    isSelected
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: accentColor,
                          color: isDark ? '#F5F5F4' : '#111827',
                        }
                      : undefined
                  }
                  className={`w-full p-2.5 rounded-lg border text-left text-[11px] transition-colors cursor-pointer flex items-center gap-2 ${
                    isSelected
                      ? 'font-semibold'
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#D1D5DB] hover:border-[#383C42]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#374151] hover:border-[#D1D5DB]'
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold shrink-0"
                    style={
                      isSelected
                        ? {
                            backgroundColor: accentColor,
                            borderColor: accentColor,
                            color: contrastText,
                          }
                        : undefined
                    }
                  >
                    {String.fromCharCode(65 + optIdx)}
                  </span>
                  <span className="leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Navigation & Submit */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isDark
              ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD] hover:text-[#F5F5F4]'
              : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#4B5563] hover:text-[#111827]'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>

        <span className={`text-[10px] font-mono ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
          {answeredCount}/{questions.length} answered
        </span>

        {currentIndex < questions.length - 1 ? (
          <button
            type="button"
            onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <span>Next</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Submit Quiz</span>
          </button>
        )}
      </div>
    </div>
  );
};
