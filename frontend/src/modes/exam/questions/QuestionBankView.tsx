import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { useToastStore } from '@/store/useToastStore';
import { QuestionCard } from '@/components/QuestionCard';
import { DeleteDialog, Facts, ListToolbar } from '@/panel/list';
import { Button, Card, Chips, Empty, SelectField, TextArea } from '@/panel/ui';
import { DifficultyLevel, ExamBankQuestion, ExamQuestionAttempt } from '@/types';
import { ExamQuestionCard } from './ExamQuestionCard';
import { SaveQuestionModal } from './SaveQuestionModal';
import { formatTimeAgo } from '@/utils/cn';
import { MathText } from '@/components/MathText';

interface QuestionBankViewProps {
  prefillCapture?: {
    text: string;
    url?: string;
    title?: string;
  } | null;
  onConsumePrefill?: () => void;
}

const ASSESSMENT_LABELS: Partial<Record<ExamQuestionAttempt['selfAssessment'], string>> = {
  confident: 'knew it',
  needs_review: 'needs revision',
};

export const QuestionBankView: React.FC<QuestionBankViewProps> = ({ prefillCapture, onConsumePrefill }) => {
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
  const [selfAssessment, setSelfAssessment] = useState<ExamQuestionAttempt['selfAssessment']>('unassessed');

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
    [syllabusSubjects, subjectFilter],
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
  }, [questionBank, subjectFilter, chapterFilter, difficultyFilter, tagFilter, minRating, searchQuery]);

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

  // PRACTICE VIEW
  if (practicingQuestion) {
    const history = attemptsByQuestion.get(practicingQuestion.id) || [];
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setPracticingQuestion(null);
            setPracticeAnswer('');
            setRevealSolutionInPractice(false);
            setSelfAssessment('unassessed');
          }}
          className="flex items-center gap-2 h-9 mb-2 text-sm font-bold text-accent"
        >
          <ArrowLeft className="w-4 h-4" />
          All questions
        </button>

        <Card>
          <Facts items={[practicingQuestion.subjectName, practicingQuestion.chapterTitle]} />
          <p className="mt-1 text-lg font-bold leading-snug tracking-tight whitespace-pre-wrap">
            <MathText text={practicingQuestion.questionText} />
          </p>
        </Card>

        <div className="mt-4 space-y-4">
          <TextArea
            label="Your answer"
            rows={5}
            value={practiceAnswer}
            onChange={(e) => setPracticeAnswer(e.target.value)}
          />

          {practicingQuestion.solutionText &&
            (revealSolutionInPractice ? (
              <Card className="text-sm leading-relaxed whitespace-pre-wrap">
                <MathText text={practicingQuestion.solutionText} />
              </Card>
            ) : (
              <Button onClick={() => setRevealSolutionInPractice(true)}>Show Answer</Button>
            ))}

          <div>
            <p className="mb-2 text-xs font-bold text-soft">How did it go?</p>
            <Chips
              label="How did it go?"
              options={[
                { id: 'unassessed', label: 'Just save' },
                { id: 'confident', label: 'I knew it' },
                { id: 'needs_review', label: 'Need to revise' },
              ]}
              value={selfAssessment}
              onChange={setSelfAssessment}
            />
          </div>

          <Button
            kind="main"
            wide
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
              addToast({ type: 'success', message: 'Answer saved' });
            }}
          >
            Save Answer
          </Button>
        </div>

        {history.length > 0 && (
          <section className="mt-7">
            <h2 className="text-base font-extrabold tracking-tight">Earlier answers</h2>
            <ul className="mt-1 divide-y divide-line">
              {history.map((att) => (
                <li key={att.id} className="py-2.5">
                  <Facts items={[formatTimeAgo(att.attemptedAt), ASSESSMENT_LABELS[att.selfAssessment]]} />
                  <p className="text-sm text-soft line-clamp-2">{att.userAnswer}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  const difficultyField = (
    <SelectField
      label="Difficulty"
      value={difficultyFilter}
      onChange={(e) => setDifficultyFilter(e.target.value as DifficultyLevel | 'all')}
    >
      <option value="all">All</option>
      <option value="easy">Easy</option>
      <option value="medium">Medium</option>
      <option value="hard">Hard</option>
    </SelectField>
  );

  return (
    <div>
      <ListToolbar
        onAdd={
          bankTab === 'personal'
            ? () => {
                setEditingQuestion(null);
                setSelectionPrefill(null);
                setModalOpen(true);
              }
            : undefined
        }
        filtersOn={
          difficultyFilter !== 'all' ||
          (bankTab === 'personal' && (subjectFilter !== 'all' || tagFilter !== 'all' || minRating > 0))
        }
        filters={
          bankTab === 'personal' ? (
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
                disabled={!selectedSyllabusSubject?.chapters.length}
                onChange={(e) => setChapterFilter(e.target.value)}
              >
                <option value="all">All</option>
                {selectedSyllabusSubject?.chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </SelectField>
              {difficultyField}
              <SelectField
                label="Stars"
                value={minRating}
                onChange={(e) => setMinRating(Number(e.target.value))}
              >
                <option value={0}>All</option>
                <option value={3}>3 or more</option>
                <option value={4}>4 or more</option>
                <option value={5}>5</option>
              </SelectField>
              {allTags.length > 0 && (
                <SelectField label="Tag" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
                  <option value="all">All</option>
                  {allTags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </SelectField>
              )}
            </>
          ) : (
            difficultyField
          )
        }
      >
        <Chips
          label="Whose questions"
          options={[
            { id: 'personal', label: `Mine ${questionBank.length}` },
            { id: 'curated', label: `Library ${allPyqs.length}` },
          ]}
          value={bankTab}
          onChange={setBankTab}
        />
      </ListToolbar>

      {bankTab === 'personal' && (
        <>
          {filteredPersonal.length === 0 ? (
            <Empty
              title={questionBank.length === 0 ? 'No questions yet.' : 'Nothing found.'}
              hint={questionBank.length === 0 ? 'Add one, or select it on a web page.' : undefined}
            />
          ) : (
            <div className="space-y-2.5">
              {filteredPersonal.map((q) => (
                <ExamQuestionCard
                  key={q.id}
                  question={q}
                  attempts={attemptsByQuestion.get(q.id) || []}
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

      {bankTab === 'curated' && (
        <>
          {filteredCurated.length === 0 ? (
            <Empty title={allPyqs.length === 0 ? 'The library is empty.' : 'Nothing found.'} />
          ) : (
            <div className="space-y-2.5">
              {filteredCurated.map((q) => (
                <QuestionCard key={q.id} question={q} onSolve={() => solvePYQ(q.id)} />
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

      <DeleteDialog
        title="Delete question?"
        name={deleteTarget?.questionText}
        onClose={() => setDeleteTarget(null)}
        onDelete={async () => {
          if (!deleteTarget) return;
          await deleteBankQuestion(deleteTarget.id);
          addToast({ type: 'info', message: 'Question deleted' });
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
