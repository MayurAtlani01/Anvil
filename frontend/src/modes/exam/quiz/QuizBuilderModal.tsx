import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Button, IconButton, fieldClass, labelClass } from '@/panel/ui';
import { Modal } from '@/components/Modal';
import { DifficultyLevel, ExamQuiz, ExamQuizQuestion, ExamQuizQuestionType, SyllabusSubject } from '@/types';
import { ExamAIError, generateExamQuiz } from '@/services/api/examAi';
import { keepFilledOptions } from '@/utils/quizOptions';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';
import { SyllabusSuggestionBanner } from '../components/SyllabusSuggestionBanner';

interface QuizBuilderModalProps {
  isOpen: boolean;
  initialQuiz?: ExamQuiz | null;
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  syllabusSubjects: SyllabusSubject[];
  onClose: () => void;
  onSave: (quiz: ExamQuiz, startImmediately?: boolean) => Promise<void>;
}

export const QuizBuilderModal: React.FC<QuizBuilderModalProps> = ({
  isOpen,
  initialQuiz,
  prefillCapture,
  syllabusSubjects,
  onClose,
  onSave,
}) => {
  const [sourceText, setSourceText] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');

  const [title, setTitle] = useState('');
  const [count, setCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [questionType, setQuestionType] = useState<ExamQuizQuestionType>('mcq');
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [questions, setQuestions] = useState<ExamQuizQuestion[]>([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const autoTriggeredKeyRef = useRef<string | null>(null);
  const subjectsRef = useRef(syllabusSubjects);
  subjectsRef.current = syllabusSubjects;

  const syllabusSuggestion = useMemo(
    () =>
      prefillCapture && !initialQuiz
        ? suggestSyllabusMatch(syllabusSubjects, prefillCapture)
        : { confidence: 'none' as const },
    [syllabusSubjects, prefillCapture, initialQuiz],
  );

  const runGeneration = useCallback(
    async (
      rawText: string,
      qCount: number,
      qDiff: DifficultyLevel,
      qType: ExamQuizQuestionType,
      subName?: string,
      chTitle?: string,
    ) => {
      const trimmed = rawText.trim();
      if (trimmed.length < 30) {
        setAiError('Please provide at least 30 characters of source text to generate quiz questions.');
        return;
      }

      const safeCount = Math.min(15, Math.max(1, Math.round(qCount) || 5));
      setIsGenerating(true);
      setAiError(null);
      try {
        const generated = await generateExamQuiz({
          text: trimmed.slice(0, 15000),
          count: safeCount,
          difficulty: qDiff,
          questionType: qType,
          subject: subName || undefined,
          chapter: chTitle || undefined,
        });

        const mapped: ExamQuizQuestion[] = generated.questions.map((q, idx) => ({
          ...q,
          id: `qq_${Date.now()}_${idx}`,
          isAiGenerated: true,
          isVerified: false,
        }));

        setTitle((prev) => generated.title || prev || 'Practice Quiz');
        setQuestions(mapped);
      } catch (err) {
        const msg =
          err instanceof ExamAIError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Failed to generate quiz questions.';
        setAiError(msg);
      } finally {
        setIsGenerating(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      autoTriggeredKeyRef.current = null;
      return;
    }
    setAiError(null);
    setIsGenerating(false);
    setIsSaving(false);

    if (initialQuiz) {
      setSourceText('');
      setSourceUrl(initialQuiz.sourceUrl || '');
      setSourceTitle(initialQuiz.sourceTitle || '');
      setTitle(initialQuiz.title);
      setDifficulty(initialQuiz.difficulty);
      setSubjectId(initialQuiz.subjectId || '');
      setChapterId(initialQuiz.chapterId || '');
      setQuestions(initialQuiz.questions.map((q) => ({ ...q, options: [...q.options] })));
    } else {
      const capturedText = prefillCapture?.text || '';
      const capturedTitle = prefillCapture?.title || '';
      const match = prefillCapture
        ? suggestSyllabusMatch(subjectsRef.current, prefillCapture)
        : { confidence: 'none' as const };

      const appliedSubjectId = match.confidence === 'high' && match.subjectId ? match.subjectId : '';
      const appliedChapterId = match.confidence === 'high' && match.chapterId ? match.chapterId : '';
      const appliedSubjectName = match.confidence === 'high' ? match.subjectName : undefined;
      const appliedChapterTitle = match.confidence === 'high' ? match.chapterTitle : undefined;

      setSourceText(capturedText);
      setSourceUrl(prefillCapture?.url || '');
      setSourceTitle(capturedTitle);
      setTitle(capturedTitle ? `Quiz: ${capturedTitle.slice(0, 65)}` : '');
      setCount(5);
      setDifficulty('medium');
      setQuestionType('mcq');
      setSubjectId(appliedSubjectId);
      setChapterId(appliedChapterId);
      setQuestions([]);

      const triggerKey = `${capturedText.slice(0, 40)}_${prefillCapture?.url || ''}`;
      if (capturedText.trim().length >= 30 && autoTriggeredKeyRef.current !== triggerKey) {
        autoTriggeredKeyRef.current = triggerKey;
        runGeneration(capturedText, 5, 'medium', 'mcq', appliedSubjectName, appliedChapterTitle);
      }
    }
  }, [isOpen, initialQuiz, prefillCapture, runGeneration]);

  const selectedSubject = syllabusSubjects.find((s) => s.id === subjectId);
  const availableChapters = selectedSubject?.chapters || [];

  const handleGenerate = async () => {
    const selectedChapter = availableChapters.find((c) => c.id === chapterId);
    await runGeneration(
      sourceText,
      count,
      difficulty,
      questionType,
      selectedSubject?.name,
      selectedChapter?.title,
    );
  };

  const handleAddEmptyQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: `qq_${Date.now()}_${prev.length}`,
        questionText: '',
        options: ['Option A', 'Option B', 'Option C', 'Option D'],
        correctOptionIndex: 0,
        explanation: '',
        isAiGenerated: false,
        isVerified: false,
      },
    ]);
  };

  const handleUpdateQuestion = (idx: number, patch: Partial<ExamQuizQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const handleUpdateOption = (qIdx: number, optIdx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      }),
    );
  };

  const handleRemoveQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildValidQuiz = (): ExamQuiz | null => {
    const cleanedQuestions = questions
      .map((q) => {
        const { options: opts, correctOptionIndex } = keepFilledOptions(q.options, q.correctOptionIndex);
        if (!q.questionText.trim() || opts.length < 2 || correctOptionIndex === null) return null;
        return {
          ...q,
          questionText: q.questionText.trim(),
          options: opts,
          correctOptionIndex,
          explanation: q.explanation.trim(),
        };
      })
      .filter((q): q is ExamQuizQuestion => q !== null);

    if (cleanedQuestions.length === 0) return null;

    const selectedChapter = availableChapters.find((c) => c.id === chapterId);
    const now = new Date().toISOString();

    return {
      id: initialQuiz?.id || `quiz_${Date.now()}`,
      title: title.trim() || 'Exam Practice Quiz',
      subjectId: selectedSubject?.id || initialQuiz?.subjectId,
      subjectName: selectedSubject?.name || initialQuiz?.subjectName,
      chapterId: selectedChapter?.id || initialQuiz?.chapterId,
      chapterTitle: selectedChapter?.title || initialQuiz?.chapterTitle,
      difficulty,
      sourceUrl: sourceUrl.trim() || undefined,
      sourceTitle: sourceTitle.trim() || undefined,
      questions: cleanedQuestions,
      isAiGenerated: cleanedQuestions.some((q) => q.isAiGenerated),
      createdAt: initialQuiz?.createdAt || now,
      updatedAt: now,
    };
  };

  // The option marked as right was left blank: saving would mark another one as right
  const lacksAnswer = (q: ExamQuizQuestion) => {
    const kept = keepFilledOptions(q.options, q.correctOptionIndex);
    return Boolean(q.questionText.trim()) && kept.options.length >= 2 && kept.correctOptionIndex === null;
  };

  const canSave = Boolean(buildValidQuiz()) && !questions.some(lacksAnswer) && !isSaving;

  const save = async (startNow: boolean) => {
    const quiz = buildValidQuiz();
    if (!quiz) return;
    setIsSaving(true);
    try {
      await onSave(quiz, startNow);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialQuiz ? 'Edit quiz' : 'Make a quiz'}
      footer={
        <>
          <Button disabled={!canSave} onClick={() => save(false)}>
            Save
          </Button>
          <Button kind="main" className="flex-1" disabled={!canSave} onClick={() => save(true)}>
            Save and Start
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Source Text + AI Config (for new quiz or regenerating) */}
        {!initialQuiz && (
          <div className="space-y-3 pb-4 border-b border-line">
            <label className={labelClass}>
              Text for AI
              <textarea
                rows={3}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                className={`${fieldClass} resize-y`}
              />
              {sourceText.trim().length > 14000 && (
                <span className="font-medium text-faint">{sourceText.trim().length} of 15000 letters</span>
              )}
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className={labelClass}>
                How many
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={count}
                  onChange={(e) => setCount(Math.min(15, Math.max(1, Number(e.target.value) || 5)))}
                  className={fieldClass}
                />
              </label>
              <label className={labelClass}>
                Type
                <select
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as ExamQuizQuestionType)}
                  className={fieldClass}
                >
                  <option value="mcq">4 options</option>
                  <option value="true_false">True or false</option>
                  <option value="mixed">Mixed</option>
                </select>
              </label>
              <label className={labelClass}>
                Difficulty
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className={fieldClass}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>
            </div>

            <SyllabusSuggestionBanner
              suggestion={syllabusSuggestion}
              currentSubjectId={subjectId}
              currentChapterId={chapterId}
              onApply={(sid, cid) => {
                setSubjectId(sid);
                setChapterId(cid || '');
              }}
            />

            {aiError && (
              <p role="alert" className="text-sm text-rose-500">
                {aiError}
              </p>
            )}

            <Button
              kind="main"
              className="w-full"
              icon={Sparkles}
              disabled={isGenerating || sourceText.trim().length < 30}
              onClick={handleGenerate}
            >
              {isGenerating ? 'Writing…' : questions.length > 0 ? 'Write Again' : 'Make Questions'}
            </Button>
          </div>
        )}

        {/* Quiz Metadata */}
        <label className={labelClass}>
          Title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Operating Systems: Virtual Memory Quiz"
            className={fieldClass}
          />
        </label>

        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Subject
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setChapterId('');
                }}
                className={fieldClass}
              >
                <option value="">General</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Chapter
              <select
                value={chapterId}
                disabled={!subjectId || availableChapters.length === 0}
                onChange={(e) => setChapterId(e.target.value)}
                className={fieldClass}
              >
                <option value="">None</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {/* Editable Question Preview */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-extrabold tracking-tight">Questions</h4>
            <button type="button" onClick={handleAddEmptyQuestion} className="text-sm font-bold text-accent">
              Add
            </button>
          </div>

          {questions.some((q) => q.isAiGenerated && !q.isVerified) && (
            <p className="text-sm text-soft">AI wrote these. Check the answers before you start.</p>
          )}

          {questions.length > 0 && (
            <div className="space-y-2.5">
              {questions.map((q, qIdx) => (
                <div key={q.id} className="rounded-xl border border-line p-3 space-y-2">
                  <div className="flex items-center justify-between -mb-2">
                    <span className="text-sm font-extrabold text-accent">{qIdx + 1}</span>
                    <IconButton
                      icon={X}
                      label={`Remove question ${qIdx + 1}`}
                      className="-mr-1.5"
                      onClick={() => handleRemoveQuestion(qIdx)}
                    />
                  </div>

                  <textarea
                    rows={2}
                    value={q.questionText}
                    onChange={(e) => handleUpdateQuestion(qIdx, { questionText: e.target.value })}
                    className={`${fieldClass} resize-none`}
                  />

                  <div className="space-y-1">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`correct_${q.id}`}
                          checked={q.correctOptionIndex === optIdx}
                          onChange={() => handleUpdateQuestion(qIdx, { correctOptionIndex: optIdx })}
                          aria-label={`Option ${optIdx + 1} is the right answer`}
                          className="w-4 h-4 accent-accent shrink-0"
                        />
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => handleUpdateOption(qIdx, optIdx, e.target.value)}
                          placeholder={`Option ${optIdx + 1}`}
                          className={fieldClass}
                        />
                      </div>
                    ))}
                  </div>

                  {lacksAnswer(q) && (
                    <p role="alert" className="text-sm font-bold text-accent">
                      Pick the right answer.
                    </p>
                  )}

                  <textarea
                    rows={2}
                    value={q.explanation}
                    onChange={(e) => handleUpdateQuestion(qIdx, { explanation: e.target.value })}
                    className={`${fieldClass} resize-none`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
