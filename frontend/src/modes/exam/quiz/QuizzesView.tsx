import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Sparkles, Trash2 } from 'lucide-react';
import { DeleteDialog, Facts, ListToolbar, RowMenu } from '@/panel/list';
import { Button, Card, Empty, SelectField } from '@/panel/ui';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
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
}

export const QuizzesView: React.FC<QuizzesViewProps> = ({ prefillCapture, onConsumePrefill }) => {
  const { quizzes, quizAttempts, syllabusSubjects, searchQuery, saveQuiz, deleteQuiz, recordQuizAttempt } =
    useExamStore();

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

  const openBuilder = (prefill: { text: string } | null, quiz: ExamQuiz | null = null) => {
    setEditingQuiz(quiz);
    setSelectionPrefill(prefill);
    setBuilderOpen(true);
  };

  return (
    <div>
      <ListToolbar
        onAdd={() => openBuilder(null)}
        filtersOn={subjectFilter !== 'all'}
        filters={
          syllabusSubjects.length > 0 && (
            <>
              <SelectField
                label="Subject"
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value);
                  setChapterFilter('all');
                }}
              >
                <option value="all">All</option>
                {syllabusSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Chapter"
                value={chapterFilter}
                disabled={!selectedSubject?.chapters.length}
                onChange={(e) => setChapterFilter(e.target.value)}
              >
                <option value="all">All</option>
                {selectedSubject?.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </SelectField>
            </>
          )
        }
      >
        <Button icon={Sparkles} className="h-9" onClick={() => openBuilder({ text: '' })}>
          From Text
        </Button>
      </ListToolbar>

      {filteredQuizzes.length === 0 ? (
        <Empty
          title={quizzes.length === 0 ? 'No quizzes yet.' : 'Nothing found.'}
          hint={quizzes.length === 0 ? 'Paste text and let AI ask you, or write your own.' : undefined}
        />
      ) : (
        <div className="space-y-2.5">
          {filteredQuizzes.map((qz) => {
            const lastAttempt = quizAttempts.find((a) => a.quizId === qz.id);
            return (
              <Card key={qz.id}>
                <div className="flex items-start gap-1">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-base font-extrabold tracking-tight leading-snug">{qz.title}</h2>
                    <Facts
                      items={[
                        `${qz.questions.length} ${qz.questions.length === 1 ? 'question' : 'questions'}`,
                        qz.difficulty,
                        qz.subjectName,
                        qz.chapterTitle,
                        qz.isAiGenerated && 'made by AI',
                      ]}
                    />
                  </div>
                  <RowMenu
                    label={`Options for ${qz.title}`}
                    className="-mr-2 -mt-1.5"
                    items={[
                      { icon: Pencil, label: 'Edit', onClick: () => openBuilder(null, qz) },
                      { icon: Trash2, label: 'Delete', onClick: () => setDeleteTarget(qz), danger: true },
                    ]}
                  />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-sm text-soft">
                    {lastAttempt
                      ? `Last time ${lastAttempt.correctCount} of ${lastAttempt.totalCount}`
                      : 'Not tried yet'}
                  </span>
                  <Button kind="main" className="h-9" onClick={() => setActiveQuiz(qz)}>
                    Start
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {quizAttempts.length > 0 && (
        <section className="mt-7">
          <h2 className="text-base font-extrabold tracking-tight">Past scores</h2>
          <ul className="mt-1 divide-y divide-line">
            {quizAttempts.slice(0, 10).map((att) => (
              <li key={att.id} className="py-2.5 flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold truncate">{att.quizTitle}</span>
                  <span className="block text-xs text-faint">{formatTimeAgo(att.completedAt)}</span>
                </span>
                <span className="text-sm font-extrabold text-accent whitespace-nowrap">
                  {att.correctCount} of {att.totalCount}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Quiz Builder Modal */}
      <QuizBuilderModal
        isOpen={builderOpen}
        initialQuiz={editingQuiz}
        prefillCapture={selectionPrefill}
        syllabusSubjects={syllabusSubjects}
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

      <DeleteDialog
        title="Delete quiz?"
        name={deleteTarget?.title}
        onClose={() => setDeleteTarget(null)}
        onDelete={async () => {
          if (!deleteTarget) return;
          await deleteQuiz(deleteTarget.id);
          addToast({ type: 'info', message: 'Quiz deleted' });
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
