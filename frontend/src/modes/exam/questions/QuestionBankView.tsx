import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, CheckCircle2, HelpCircle, Plus, Trash2 } from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { Modal } from '@/components/Modal';
import { QuestionCard } from '@/components/QuestionCard';
import { DifficultySelector } from '@/components/DifficultySelector';
import { DifficultyLevel, ExamBankQuestion, ExamQuestionAttempt } from '@/types';
import { ExamQuestionCard } from './ExamQuestionCard';
import { SaveQuestionModal } from './SaveQuestionModal';
import { formatTimeAgo } from '@/utils/cn';

interface QuestionBankViewProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
  isDark: boolean;
  accentColor: string;
  contrastText: string;
}

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({
  prefillCapture,
  onConsumePrefill,
  isDark,
  accentColor,
  contrastText,
}) => {
  const {
    questionBank,
    questionAttempts,
    allPyqs,
    syllabusSubjects,
    searchQuery,
    addBankQuestion,
    updateBankQuestion,
    deleteBankQuestion,
    recordBankQuestionAttempt,
    solvePYQ,
  } = useExamStore();

  const { addToast } = useToastStore();

  const [bankTab, setBankTab] = useState<'personal' | 'curated'>('personal');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyLevel | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [minRating, setMinRating] = useState<number>(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<ExamBankQuestion | null>(null);
  const [selectionPrefill, setSelectionPrefill] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamBankQuestion | null>(null);

  // Practice mode state
  const [practicingQuestion, setPracticingQuestion] = useState<ExamBankQuestion | null>(null);
  const [practiceAnswer, setPracticeAnswer] = useState('');
  const [revealSolutionInPractice, setRevealSolutionInPractice] = useState(false);
  const [selfAssessment, setSelfAssessment] =
    useState<ExamQuestionAttempt['selfAssessment']>('unassessed');

  // Auto-open SaveQuestionModal when webpage capture arrives
  useEffect(() => {
    if (prefillCapture && prefillCapture.text.trim()) {
      setBankTab('personal');
      setEditingQuestion(null);
      setSelectionPrefill(prefillCapture);
      setModalOpen(true);
      onConsumePrefill?.();
    }
  }, [prefillCapture, onConsumePrefill]);

  const selectedSyllabusSubject = useMemo(
    () => syllabusSubjects.find((s) => s.id === subjectFilter) || null,
    [syllabusSubjects, subjectFilter]
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    questionBank.forEach((q) => q.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [questionBank]);

  const attemptsByQuestion = useMemo(() => {
    const map = new Map<string, ExamQuestionAttempt[]>();
    for (const att of questionAttempts) {
      const list = map.get(att.questionId) || [];
      list.push(att);
      map.set(att.questionId, list);
    }
    return map;
  }, [questionAttempts]);

  const filteredPersonal = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return questionBank.filter((q) => {
      if (subjectFilter !== 'all' && q.subjectId !== subjectFilter) return false;
      if (chapterFilter !== 'all' && q.chapterId !== chapterFilter) return false;
      if (difficultyFilter !== 'all' && q.difficulty !== difficultyFilter) return false;
      if (tagFilter !== 'all' && !q.tags.includes(tagFilter)) return false;
      if (minRating > 0 && q.personalRating < minRating) return false;
      if (sq) {
        return (
          q.questionText.toLowerCase().includes(sq) ||
          (q.subjectName && q.subjectName.toLowerCase().includes(sq)) ||
          (q.chapterTitle && q.chapterTitle.toLowerCase().includes(sq)) ||
          (q.topic && q.topic.toLowerCase().includes(sq)) ||
          (q.personalNotes && q.personalNotes.toLowerCase().includes(sq)) ||
          q.tags.some((t) => t.toLowerCase().includes(sq))
        );
      }
      return true;
    });
  }, [
    questionBank,
    subjectFilter,
    chapterFilter,
    difficultyFilter,
    tagFilter,
    minRating,
    searchQuery,
  ]);

  const filteredCurated = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return allPyqs.filter((q) => {
      if (difficultyFilter !== 'all' && q.difficulty !== difficultyFilter) return false;
      if (sq) {
        return (
          q.title.toLowerCase().includes(sq) ||
          q.prompt.toLowerCase().includes(sq) ||
          (q.subject && q.subject.toLowerCase().includes(sq)) ||
          (q.topic && q.topic.toLowerCase().includes(sq))
        );
      }
      return true;
    });
  }, [allPyqs, difficultyFilter, searchQuery]);

  const selectClass = `px-2 py-1 rounded-lg text-[10px] font-semibold border focus:outline-none ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4]'
      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  // PRACTICE VIEW
  if (practicingQuestion) {
    const history = attemptsByQuestion.get(practicingQuestion.id) || [];
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => {
              setPracticingQuestion(null);
              setPracticeAnswer('');
              setRevealSolutionInPractice(false);
              setSelfAssessment('unassessed');
            }}
            className={`text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Question Bank</span>
          </button>

          <span
            className="text-[10px] px-2 py-0.5 rounded-full font-bold uppercase"
            style={{ backgroundColor: `${accentColor}18`, color: accentColor }}
          >
            Practice Mode
          </span>
        </div>

        <div
          className={`p-3 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          {practicingQuestion.subjectName && (
            <span className="text-[10px] font-semibold" style={{ color: accentColor }}>
              {practicingQuestion.subjectName}
              {practicingQuestion.chapterTitle ? ` › ${practicingQuestion.chapterTitle}` : ''}
            </span>
          )}
          <p className={`text-xs font-semibold leading-relaxed whitespace-pre-wrap ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            {practicingQuestion.questionText}
          </p>
        </div>

        <div className="space-y-2">
          <label className={`block text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Your Practice Answer
          </label>
          <textarea
            rows={4}
            value={practiceAnswer}
            onChange={(e) => setPracticeAnswer(e.target.value)}
            placeholder="Write your answer, key steps, or final value..."
            className={`w-full p-2.5 rounded-xl text-xs border focus:outline-none resize-y ${
              isDark
                ? 'bg-[#111315] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
                : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827] placeholder:text-[#9CA3AF]'
            }`}
          />

          {practicingQuestion.solutionText && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setRevealSolutionInPractice(!revealSolutionInPractice)}
                style={{ color: accentColor }}
                className="text-[11px] font-bold cursor-pointer hover:underline"
              >
                {revealSolutionInPractice ? 'Hide Reference Solution' : 'Reveal Reference Solution'}
              </button>
              {revealSolutionInPractice && (
                <div
                  className={`p-2.5 rounded-lg border text-[11px] leading-relaxed whitespace-pre-wrap ${
                    isDark ? 'bg-[#111315] border-[#292C30] text-[#D1D5DB]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#374151]'
                  }`}
                >
                  {practicingQuestion.solutionText}
                </div>
              )}
            </div>
          )}

          {/* Honest Self-Assessment (never auto-fabricated 100%) */}
          <div className="space-y-1">
            <span className={`block text-[10px] font-bold uppercase ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              Self-Assessment (Optional)
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'unassessed', label: 'Record Only' },
                  { id: 'confident', label: 'Confident' },
                  { id: 'needs_review', label: 'Needs Review' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelfAssessment(opt.id)}
                  style={
                    selfAssessment === opt.id
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}45`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    selfAssessment === opt.id
                      ? ''
                      : isDark
                      ? 'bg-[#111315] border-[#292C30] text-[#A7A9AD]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!practiceAnswer.trim()}
            onClick={async () => {
              await recordBankQuestionAttempt({
                id: `qatt_${Date.now()}`,
                questionId: practicingQuestion.id,
                userAnswer: practiceAnswer.trim(),
                selfAssessment,
                attemptedAt: new Date().toISOString(),
              });
              setPracticeAnswer('');
              addToast({ type: 'success', message: 'Practice attempt recorded.' });
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Save Practice Attempt</span>
          </button>
        </div>

        {/* Attempt History */}
        <div
          className={`p-3 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className={`text-[11px] font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            Attempt History ({history.length})
          </div>
          {history.length === 0 ? (
            <p className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
              No attempts recorded for this question yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {history.map((att) => (
                <div
                  key={att.id}
                  className={`p-2 rounded-lg border text-[10px] space-y-1 ${
                    isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold capitalize" style={{ color: accentColor }}>
                      {att.selfAssessment.replace('_', ' ')}
                    </span>
                    <span className={isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}>
                      {formatTimeAgo(att.attemptedAt)}
                    </span>
                  </div>
                  <p className={`line-clamp-2 ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
                    {att.userAnswer}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Header Controls */}
      <div
        className={`p-3 rounded-xl border space-y-2.5 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'personal', label: `My Bank (${questionBank.length})` },
                { id: 'curated', label: `Curated PYQs (${allPyqs.length})` },
              ] as const
            ).map((t) => {
              const active = bankTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBankTab(t.id)}
                  style={
                    active
                      ? {
                          backgroundColor: `${accentColor}18`,
                          borderColor: `${accentColor}40`,
                          color: accentColor,
                        }
                      : undefined
                  }
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    active
                      ? ''
                      : isDark
                      ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {bankTab === 'personal' && (
            <button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setSelectionPrefill(null);
                setModalOpen(true);
              }}
              style={{ backgroundColor: accentColor, color: contrastText }}
              className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Add Question</span>
            </button>
          )}
        </div>

        {/* Filters */}
        {bankTab === 'personal' ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value);
                  setChapterFilter('all');
                }}
                className={selectClass}
              >
                <option value="all">All Subjects</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={chapterFilter}
                disabled={!selectedSyllabusSubject || selectedSyllabusSubject.chapters.length === 0}
                onChange={(e) => setChapterFilter(e.target.value)}
                className={`${selectClass} disabled:opacity-50`}
              >
                <option value="all">All Chapters</option>
                {selectedSyllabusSubject?.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1.5">
                <select
                  value={minRating}
                  onChange={(e) => setMinRating(Number(e.target.value))}
                  className={selectClass}
                >
                  <option value={0}>All Ratings</option>
                  <option value={3}>3+ Stars</option>
                  <option value={4}>4+ Stars</option>
                  <option value={5}>5 Stars</option>
                </select>

                {allTags.length > 0 && (
                  <select
                    value={tagFilter}
                    onChange={(e) => setTagFilter(e.target.value)}
                    className={selectClass}
                  >
                    <option value="all">All Tags</option>
                    {allTags.map((tag) => (
                      <option key={tag} value={tag}>
                        #{tag}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <DifficultySelector
                value={difficultyFilter}
                onChange={setDifficultyFilter}
                size="sm"
              />
            </div>
          </div>
        ) : (
          <div className="flex justify-end">
            <DifficultySelector
              value={difficultyFilter}
              onChange={setDifficultyFilter}
              size="sm"
            />
          </div>
        )}
      </div>

      {/* Personal Bank List */}
      {bankTab === 'personal' && (
        <>
          {filteredPersonal.length === 0 ? (
            <div
              className={`p-5 rounded-2xl border text-center space-y-2.5 ${
                isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
              }`}
            >
              <div
                className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center border"
                style={{
                  backgroundColor: `${accentColor}18`,
                  borderColor: `${accentColor}35`,
                  color: accentColor,
                }}
              >
                <HelpCircle className="w-5 h-5" />
              </div>
              <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                {questionBank.length === 0
                  ? 'Your Question Bank Is Empty'
                  : 'No Matching Questions'}
              </div>
              <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                {questionBank.length === 0
                  ? 'Select text on any webpage in Exam Mode and click "Save Question", or add a question manually.'
                  : 'Adjust your subject, chapter, rating, tag, or search filters.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredPersonal.map((q) => (
                <ExamQuestionCard
                  key={q.id}
                  question={q}
                  attempts={attemptsByQuestion.get(q.id) || []}
                  isDark={isDark}
                  accentColor={accentColor}
                  contrastText={contrastText}
                  onPractice={() => setPracticingQuestion(q)}
                  onEdit={() => {
                    setEditingQuestion(q);
                    setSelectionPrefill(null);
                    setModalOpen(true);
                  }}
                  onDelete={() => setDeleteTarget(q)}
                  onQuickRate={async (rating) => {
                    await updateBankQuestion(q.id, { personalRating: rating });
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Curated Library PYQs List (Read-Only from Phase 0) */}
      {bankTab === 'curated' && (
        <>
          {filteredCurated.length === 0 ? (
            <div
              className={`p-5 rounded-2xl border text-center space-y-2.5 ${
                isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
              }`}
            >
              <BookOpen className="w-6 h-6 mx-auto opacity-40" />
              <div className={`text-xs font-bold ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                No Curated Library PYQs Loaded
              </div>
              <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                Connect to the backend server with curated PYQs to browse verified library questions.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredCurated.map((q) => (
                <QuestionCard
                  key={q.id}
                  question={q}
                  onSolve={() => solvePYQ(q.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Save/Edit Modal */}
      <SaveQuestionModal
        isOpen={modalOpen}
        initialQuestion={editingQuestion}
        prefillSelection={selectionPrefill}
        syllabusSubjects={syllabusSubjects}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onClose={() => {
          setModalOpen(false);
          setEditingQuestion(null);
          setSelectionPrefill(null);
        }}
        onSubmit={async (question) => {
          if (editingQuestion) {
            await updateBankQuestion(editingQuestion.id, question);
            addToast({ type: 'success', message: 'Updated question in Question Bank' });
          } else {
            await addBankQuestion(question);
            addToast({ type: 'success', message: 'Saved question to Question Bank' });
          }
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Saved Question?"
        description="This will permanently remove the question from your personal bank."
        maxWidth="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className={`px-3 py-1.5 text-xs rounded cursor-pointer ${
                isDark ? 'text-[#A7A9AD] hover:bg-[#17191C]' : 'text-[#6B7280] hover:bg-[#F3F4F6]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!deleteTarget) return;
                await deleteBankQuestion(deleteTarget.id);
                addToast({ type: 'info', message: 'Question deleted' });
                setDeleteTarget(null);
              }}
              className="px-3.5 py-1.5 text-xs font-bold rounded bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </>
        }
      >
        <p className={`text-xs line-clamp-3 ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
          {deleteTarget?.questionText}
        </p>
      </Modal>
    </div>
  );
};
