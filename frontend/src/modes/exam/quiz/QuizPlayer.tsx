import React, { useState } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import { Facts } from '@/panel/list';
import { Button, Card } from '@/panel/ui';
import { cn } from '@/utils/cn';
import { ExamQuiz, ExamQuizAttempt } from '@/types';
import { MathText } from '@/components/MathText';

interface QuizPlayerProps {
  quiz: ExamQuiz;
  onExit: () => void;
  onCompleteAttempt: (attempt: ExamQuizAttempt) => Promise<void>;
}

export const QuizPlayer: React.FC<QuizPlayerProps> = ({ quiz, onExit, onCompleteAttempt }) => {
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
    const scorePercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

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

  const exit = (
    <button
      type="button"
      onClick={onExit}
      className="flex items-center gap-2 h-9 mb-2 text-sm font-bold text-accent"
    >
      <ArrowLeft className="w-4 h-4" />
      All quizzes
    </button>
  );

  if (submittedAttempt) {
    return (
      <div>
        {exit}
        <p className="text-7xl font-black tracking-[-0.06em] leading-none text-accent">
          {submittedAttempt.correctCount}
          <span className="ml-2 text-3xl tracking-normal text-faint">of {submittedAttempt.totalCount}</span>
        </p>
        <p className="mt-2 text-sm text-soft">
          {quiz.title}
          {quiz.isAiGenerated && '. Made by AI, so check anything that looks wrong.'}
        </p>
        <Button kind="main" className="mt-4" onClick={handleRetake}>
          Try Again
        </Button>

        <div className="mt-6 space-y-2.5">
          {questions.map((q, idx) => {
            const chosenIdx = submittedAttempt.answers[q.id];
            const isCorrect = chosenIdx === q.correctOptionIndex;
            return (
              <Card key={q.id}>
                <Facts
                  items={[
                    `Question ${idx + 1}`,
                    isCorrect ? 'right' : chosenIdx === undefined ? 'skipped' : 'wrong',
                  ]}
                />
                <p className="mt-1 text-sm font-bold leading-snug">
                  <MathText text={q.questionText} />
                </p>
                <ul className="mt-3 space-y-1.5">
                  {q.options.map((opt, optIdx) => {
                    const isRight = optIdx === q.correctOptionIndex;
                    const isWrongPick = optIdx === chosenIdx && !isRight;
                    return (
                      <li
                        key={optIdx}
                        className={cn(
                          'flex items-start gap-2 text-sm',
                          isRight ? 'font-bold text-ink' : isWrongPick ? 'text-rose-500' : 'text-faint',
                        )}
                      >
                        <span className="w-4 h-5 grid place-items-center shrink-0">
                          {isRight && (
                            <Check
                              className="w-4 h-4 text-emerald-500"
                              strokeWidth={3}
                              aria-label="Right answer"
                            />
                          )}
                          {isWrongPick && <X className="w-4 h-4" strokeWidth={3} aria-label="Your answer" />}
                        </span>
                        <MathText text={opt} />
                      </li>
                    );
                  })}
                </ul>
                {q.explanation && (
                  <p className="mt-3 text-sm leading-relaxed text-soft">
                    <MathText text={q.explanation} />
                  </p>
                )}
                {q.sourceReference && <p className="mt-2 text-xs text-faint">From: {q.sourceReference}</p>}
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  const isLast = currentIndex === questions.length - 1;

  return (
    <div>
      {exit}
      <div className="flex items-center gap-3 mb-4">
        <div className="anvil-exam-progress-track flex-1 bg-raised">
          <div
            className="anvil-exam-progress-fill bg-accent"
            style={{ width: `${Math.round(((currentIndex + 1) / questions.length) * 100)}%` }}
          />
        </div>
        <span className="text-xs font-bold text-soft whitespace-nowrap">
          {currentIndex + 1} of {questions.length}
        </span>
      </div>

      {currentQ && (
        <>
          <p className="text-xl font-extrabold tracking-tight leading-snug">
            <MathText text={currentQ.questionText} />
          </p>
          {currentQ.isAiGenerated && !currentQ.isVerified && (
            <p className="mt-1 text-xs text-faint">Made by AI</p>
          )}
          <div className="mt-4 space-y-2" role="radiogroup" aria-label="Answers">
            {currentQ.options.map((opt, optIdx) => {
              const isSelected = answers[currentQ.id] === optIdx;
              return (
                <button
                  key={optIdx}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectOption(currentQ.id, optIdx)}
                  className={cn(
                    'w-full p-4 rounded-xl border bg-card flex items-center gap-3 text-left text-sm font-semibold transition',
                    isSelected ? 'border-accent' : 'border-line hover:border-faint',
                  )}
                >
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full grid place-items-center text-xs font-black shrink-0',
                      isSelected ? 'bg-accent text-on-accent' : 'bg-raised text-soft',
                    )}
                  >
                    {String.fromCharCode(65 + optIdx)}
                  </span>
                  <MathText text={opt} />
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="flex gap-2 mt-4">
        <Button
          className="flex-1 h-12"
          disabled={currentIndex === 0}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
        >
          Previous
        </Button>
        <Button
          kind="main"
          className="flex-1 h-12"
          onClick={() => (isLast ? void handleSubmit() : setCurrentIndex((i) => i + 1))}
        >
          {isLast ? 'Finish' : 'Next'}
        </Button>
      </div>
      {isLast && answeredCount < questions.length && (
        <p className="mt-3 text-center text-sm text-soft">
          {questions.length - answeredCount}{' '}
          {questions.length - answeredCount === 1 ? 'question' : 'questions'} left blank
        </p>
      )}
    </div>
  );
};
