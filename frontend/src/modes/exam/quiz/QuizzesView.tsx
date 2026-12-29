import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  HelpCircle,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { Modal } from '@/components/Modal';
import { ExamQuiz } from '@/types';
import { QuizBuilderModal } from './QuizBuilderModal';
import { QuizPlayer } from './QuizPlayer';
import { formatTimeAgo } from '@/utils/cn';

interface QuizzesViewProps {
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

export const QuizzesView: React.FC<QuizzesViewProps> = ({
  prefillCapture,
  onConsumePrefill,
  isDark,
  accentColor,
  contrastText,
}) => {
  const {
    quizzes,
    quizAttempts,
    syllabusSubjects,
    searchQuery,
    saveQuiz,
    deleteQuiz,
    recordQuizAttempt,
  } = useExamStore();

  const { addToast } = useToastStore();

  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingQuiz, setEditingQuiz] = useState<ExamQuiz | null>(null);
  const [selectionPrefill, setSelectionPrefill] = useState<{
    text: string;
    url?: string;
    title?: string;
  } | null>(null);

  const [activeQuiz, setActiveQuiz] = useState<ExamQuiz | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamQuiz | null>(null);

  useEffect(() => {
    if (prefillCapture && prefillCapture.text.trim()) {
      setActiveQuiz(null);
      setEditingQuiz(null);
      setSelectionPrefill(prefillCapture);
      setBuilderOpen(true);
      onConsumePrefill?.();
    }
  }, [prefillCapture, onConsumePrefill]);

  const selectedSubject = syllabusSubjects.find((s) => s.id === subjectFilter) || null;

  const filteredQuizzes = useMemo(() => {
    const sq = searchQuery.toLowerCase().trim();
    return quizzes.filter((qz) => {
      if (subjectFilter !== 'all' && qz.subjectId !== subjectFilter) return false;
      if (chapterFilter !== 'all' && qz.chapterId !== chapterFilter) return false;
      if (sq) {
        return (
          qz.title.toLowerCase().includes(sq) ||
          (qz.subjectName && qz.subjectName.toLowerCase().includes(sq)) ||
          (qz.chapterTitle && qz.chapterTitle.toLowerCase().includes(sq)) ||
          qz.questions.some((q) => q.questionText.toLowerCase().includes(sq))
        );
      }
      return true;
    });
  }, [quizzes, subjectFilter, chapterFilter, searchQuery]);

  if (activeQuiz) {
    return (
      <QuizPlayer
        quiz={activeQuiz}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onExit={() => setActiveQuiz(null)}
        onCompleteAttempt={async (attempt) => {
          await recordQuizAttempt(attempt);
          addToast({
            type: 'success',
            message: `Quiz completed: ${attempt.correctCount}/${attempt.totalCount} (${attempt.scorePercent}%)`,
          });
        }}
      />
    );
  }

  const selectClass = `px-2 py-1 rounded-lg text-[10px] font-semibold border focus:outline-none ${
    isDark
      ? 'bg-[#17191C] border-[#292C30] text-[#F5F5F4]'
      : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#111827]'
  }`;

  return (
    <div className="space-y-3">
      {/* Header Toolbar */}
      <div
        className={`p-3 rounded-xl border space-y-2 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingQuiz(null);
              setSelectionPrefill({ text: '' });
              setBuilderOpen(true);
            }}
            style={{
              backgroundColor: `${accentColor}18`,
              borderColor: `${accentColor}40`,
              color: accentColor,
            }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
            <span>AI Quiz from Text</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingQuiz(null);
              setSelectionPrefill(null);
              setBuilderOpen(true);
            }}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>New Quiz</span>
          </button>
        </div>

        {syllabusSubjects.length > 0 && (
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
              disabled={!selectedSubject || selectedSubject.chapters.length === 0}
              onChange={(e) => setChapterFilter(e.target.value)}
              className={`${selectClass} disabled:opacity-50`}
            >
              <option value="all">All Chapters</option>
              {selectedSubject?.chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Saved Quizzes */}
      {filteredQuizzes.length === 0 ? (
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
            {quizzes.length === 0 ? 'No Saved Quizzes Yet' : 'No Matching Quizzes'}
          </div>
          <p className={`text-[11px] max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            Select webpage text in Exam Mode and click "Generate Quiz", or build a custom MCQ quiz manually.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredQuizzes.map((qz) => {
            const qzAttempts = quizAttempts.filter((a) => a.quizId === qz.id);
            const lastAttempt = qzAttempts[0];
            return (
              <div
                key={qz.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  isDark
                    ? 'bg-[#111315] border-[#292C30] hover:border-[#383C42]'
                    : 'bg-[#F9FAFB] border-[#E5E7EB] hover:border-[#D1D5DB]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className={`text-xs font-bold leading-snug ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                      {qz.title}
                    </h4>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span
                        className="text-[9px] px-1.5 py-0.2 rounded font-mono font-bold border"
                        style={{
                          backgroundColor: `${accentColor}16`,
                          borderColor: `${accentColor}30`,
                          color: accentColor,
                        }}
                      >
                        {qz.questions.length} MCQs • {qz.difficulty.toUpperCase()}
                      </span>
                      {qz.subjectName && (
                        <span className={`text-[10px] ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
                          {qz.subjectName}
                          {qz.chapterTitle ? ` › ${qz.chapterTitle}` : ''}
                        </span>
                      )}
                      {qz.isAiGenerated && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                          AI-Generated
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingQuiz(qz);
                        setSelectionPrefill(null);
                        setBuilderOpen(true);
                      }}
                      title="Edit quiz"
                      className={`p-1 rounded cursor-pointer ${
                        isDark
                          ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#17191C]'
                          : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(qz)}
                      title="Delete quiz"
                      className="p-1 rounded text-[#73767C] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-zinc-200/60 dark:border-zinc-800">
                  <span className={`text-[10px] ${isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}`}>
                    {lastAttempt
                      ? `Last score: ${lastAttempt.correctCount}/${lastAttempt.totalCount} (${lastAttempt.scorePercent}%)`
                      : 'Not attempted yet'}
                  </span>

                  <button
                    type="button"
                    onClick={() => setActiveQuiz(qz)}
                    style={{ backgroundColor: accentColor, color: contrastText }}
                    className="px-3 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Start Quiz</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Attempt History */}
      {quizAttempts.length > 0 && (
        <div
          className={`p-3 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className={`text-[11px] font-bold flex items-center gap-1.5 ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
            <Clock className="w-3.5 h-3.5" style={{ color: accentColor }} />
            <span>Recent Quiz Attempts ({quizAttempts.length})</span>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {quizAttempts.slice(0, 10).map((att) => (
              <div
                key={att.id}
                className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-[10px] ${
                  isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                }`}
              >
                <div className="min-w-0">
                  <div className={`font-semibold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {att.quizTitle}
                  </div>
                  <div className={isDark ? 'text-[#73767C]' : 'text-[#9CA3AF]'}>
                    {formatTimeAgo(att.completedAt)}
                  </div>
                </div>
                <span className="font-mono font-bold shrink-0" style={{ color: accentColor }}>
                  {att.correctCount}/{att.totalCount} ({att.scorePercent}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quiz Builder Modal */}
      <QuizBuilderModal
        isOpen={builderOpen}
        initialQuiz={editingQuiz}
        prefillCapture={selectionPrefill}
        syllabusSubjects={syllabusSubjects}
        isDark={isDark}
        accentColor={accentColor}
        contrastText={contrastText}
        onClose={() => {
          setBuilderOpen(false);
          setEditingQuiz(null);
          setSelectionPrefill(null);
        }}
        onSave={async (quiz, startImmediately) => {
          const saved = await saveQuiz(quiz);
          addToast({ type: 'success', message: `Saved quiz "${saved.title}"` });
          if (startImmediately) {
            setActiveQuiz(saved);
          }
        }}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Quiz?"
        description="Saved questions in this quiz will be removed."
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
                await deleteQuiz(deleteTarget.id);
                addToast({ type: 'info', message: `Deleted quiz "${deleteTarget.title}"` });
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
        <p className={`text-xs ${isDark ? 'text-[#D1D5DB]' : 'text-[#374151]'}`}>
          Delete quiz <strong>{deleteTarget?.title}</strong>?
        </p>
      </Modal>
    </div>
  );
};
