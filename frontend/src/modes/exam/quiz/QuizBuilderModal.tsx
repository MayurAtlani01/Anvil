import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/Modal';
import {
  DifficultyLevel,
  ExamQuiz,
  ExamQuizQuestion,
  ExamQuizQuestionType,
  SyllabusSubject,
} from '@/types';
import { ExamAIError, generateExamQuiz } from '@/services/api/examAi';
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
  isDark: boolean;
  accentColor: string;
  contrastText: string;
  onClose: () => void;
  onSave: (quiz: ExamQuiz, startImmediately?: boolean) => Promise<void>;
}

export const QuizBuilderModal: React.FC<QuizBuilderModalProps> = ({
  isOpen,
  initialQuiz,
  prefillCapture,
  syllabusSubjects,
  isDark,
  accentColor,
  contrastText,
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
    [syllabusSubjects, prefillCapture, initialQuiz]
  );

  const runGeneration = useCallback(
    async (
      rawText: string,
      qCount: number,
      qDiff: DifficultyLevel,
      qType: ExamQuizQuestionType,
      subName?: string,
      chTitle?: string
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
    []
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
        runGeneration(
          capturedText,
          5,
          'medium',
          'mcq',
          appliedSubjectName,
          appliedChapterTitle
        );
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
      selectedChapter?.title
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

  const handleUpdateQuestion = (
    idx: number,
    patch: Partial<ExamQuizQuestion>
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const handleUpdateOption = (qIdx: number, optIdx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleRemoveQuestion = (idx: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const buildValidQuiz = (): ExamQuiz | null => {
    const cleanedQuestions = questions
      .map((q) => {
        const opts = q.options.map((o) => o.trim()).filter(Boolean);
        if (!q.questionText.trim() || opts.length < 2) return null;
        const safeIdx =
          q.correctOptionIndex >= 0 && q.correctOptionIndex < opts.length
            ? q.correctOptionIndex
            : 0;
        return {
          ...q,
          questionText: q.questionText.trim(),
          options: opts,
          correctOptionIndex: safeIdx,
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

  const canSave = Boolean(buildValidQuiz()) && !isSaving;

  const inputClass = `w-full p-2 rounded-md text-xs focus:outline-none border ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
  }`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initialQuiz ? 'Edit Quiz' : 'Quiz Generator & Builder'}
      description="Configure, generate, preview, and edit multiple-choice questions before saving."
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={async () => {
              const quiz = buildValidQuiz();
              if (!quiz) return;
              setIsSaving(true);
              try {
                await onSave(quiz, false);
                onClose();
              } finally {
                setIsSaving(false);
              }
            }}
            className={`px-3 py-1.5 text-xs font-bold rounded border cursor-pointer disabled:opacity-50 ${
              isDark
                ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4] hover:bg-[#1D2024]'
                : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] hover:bg-[#F3F4F6]'
            }`}
          >
            <span className="inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" />
              <span>Save Quiz</span>
            </span>
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={async () => {
              const quiz = buildValidQuiz();
              if (!quiz) return;
              setIsSaving(true);
              try {
                await onSave(quiz, true);
                onClose();
              } finally {
                setIsSaving(false);
              }
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3.5 py-1.5 text-xs font-bold disabled:opacity-50 rounded shadow-subtle flex items-center gap-1 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Save & Start</span>
          </button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        {/* Source Text + AI Config (for new quiz or regenerating) */}
        {!initialQuiz && (
          <div
            className={`p-2.5 rounded-xl border space-y-2.5 ${
              isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
            }`}
          >
            <div className="flex items-center justify-between">
              <label className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Source Content
              </label>
              <span className={`text-[9px] font-mono ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                {sourceText.trim().length}/15000
              </span>
            </div>

            <textarea
              rows={3}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Paste or review selected webpage text (min 30 characters)..."
              className={`${inputClass} resize-y`}
            />

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                  Count (1–15)
                </label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={count}
                  onChange={(e) => setCount(Math.min(15, Math.max(1, Number(e.target.value) || 5)))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                  Type
                </label>
                <select
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as ExamQuizQuestionType)}
                  className={inputClass}
                >
                  <option value="mcq">MCQ (4 opts)</option>
                  <option value="true_false">True / False</option>
                  <option value="mixed">Mixed</option>
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                  Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className={inputClass}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            <SyllabusSuggestionBanner
              suggestion={syllabusSuggestion}
              currentSubjectId={subjectId}
              currentChapterId={chapterId}
              isDark={isDark}
              accentColor={accentColor}
              onApply={(sid, cid) => {
                setSubjectId(sid);
                setChapterId(cid || '');
              }}
            />

            {aiError && (
              <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 text-[11px] flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isGenerating || sourceText.trim().length < 30}
              onClick={handleGenerate}
              style={{
                backgroundColor: `${accentColor}18`,
                borderColor: `${accentColor}45`,
                color: accentColor,
              }}
              className="w-full py-1.5 px-3 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating Quiz Questions...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{questions.length > 0 ? 'Regenerate Quiz with AI' : 'Generate Quiz with AI'}</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Quiz Metadata */}
        <div>
          <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Quiz Title *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Operating Systems: Virtual Memory Quiz"
            className={inputClass}
          />
        </div>

        {syllabusSubjects.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Syllabus Subject
              </label>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setChapterId('');
                }}
                className={inputClass}
              >
                <option value="">General</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                Syllabus Chapter
              </label>
              <select
                value={chapterId}
                disabled={!subjectId || availableChapters.length === 0}
                onChange={(e) => setChapterId(e.target.value)}
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="">None</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Editable Question Preview */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <span className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
              Questions Preview & Editor ({questions.length})
            </span>
            <button
              type="button"
              onClick={handleAddEmptyQuestion}
              style={{ color: accentColor }}
              className="text-[10px] font-bold flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Question</span>
            </button>
          </div>

          {questions.some((q) => q.isAiGenerated && !q.isVerified) && (
            <div
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] ${
                isDark
                  ? 'bg-amber-950/20 border-amber-800/40 text-amber-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              AI-generated questions are unverified. Please review questions and answer keys before starting.
            </div>
          )}

          {questions.length === 0 ? (
            <div
              className={`p-4 rounded-xl border border-dashed text-center text-[11px] ${
                isDark ? 'border-[#292C30] text-[#73767C]' : 'border-[#D1D5DB] text-[#6B7280]'
              }`}
            >
              Generate questions with AI above or click "+ Add Question" to build manually.
            </div>
          ) : (
            <div className="space-y-2.5">
              {questions.map((q, qIdx) => (
                <div
                  key={q.id}
                  className={`p-2.5 rounded-xl border space-y-2 ${
                    isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono font-bold" style={{ color: accentColor }}>
                        Q{qIdx + 1}
                      </span>
                      {q.isAiGenerated && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 font-semibold">
                          AI-Generated • Unverified
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveQuestion(qIdx)}
                      className="p-1 text-[#73767C] hover:text-rose-500 cursor-pointer"
                      title="Remove question"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <textarea
                    rows={2}
                    value={q.questionText}
                    onChange={(e) =>
                      handleUpdateQuestion(qIdx, { questionText: e.target.value })
                    }
                    placeholder="Question stem..."
                    className={`${inputClass} resize-none`}
                  />

                  <div className="space-y-1">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={`correct_${q.id}`}
                          checked={q.correctOptionIndex === optIdx}
                          onChange={() =>
                            handleUpdateQuestion(qIdx, { correctOptionIndex: optIdx })
                          }
                          title="Mark as correct option"
                          className="cursor-pointer"
                        />
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) =>
                            handleUpdateOption(qIdx, optIdx, e.target.value)
                          }
                          placeholder={`Option ${optIdx + 1}`}
                          className={inputClass}
                        />
                      </div>
                    ))}
                  </div>

                  <textarea
                    rows={2}
                    value={q.explanation}
                    onChange={(e) =>
                      handleUpdateQuestion(qIdx, { explanation: e.target.value })
                    }
                    placeholder="Explanation (shown after quiz submission)..."
                    className={`${inputClass} resize-none`}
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
