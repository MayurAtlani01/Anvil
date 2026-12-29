import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, RotateCcw, Trash2, X } from 'lucide-react';
import { Drawer, Facts, RowMenu } from '@/panel/list';
import { Button, Card, Chips, IconButton, fieldClass, labelClass } from '@/panel/ui';
import { PyqExtractedQuestion, PyqQuestionType, PyqSimilarityGroup, SyllabusSubject } from '@/types';
import { buildEditPatchWithoutAutoClear, filterReviewQuestions } from '@/utils/pyqReviewQueue';
import { MathText } from '@/components/MathText';

interface QuestionReviewStageProps {
  questions: PyqExtractedQuestion[];
  similarityGroups: PyqSimilarityGroup[];
  syllabusSubjects: SyllabusSubject[];
  onUpdateQuestion: (id: string, patch: Partial<PyqExtractedQuestion>) => void;
  onRemoveQuestion: (id: string) => void;
  onUpdateGroupStatus: (groupId: string, status: 'confirmed' | 'rejected') => void;
  onBackToUpload: () => void;
  onFinalizeReport: () => void;
}

const QUESTION_TYPES: PyqQuestionType[] = [
  'Theory',
  'Numerical',
  'Derivation',
  'Algorithm',
  'Construction',
  'Comparison',
  'Short answer',
  'Long answer',
  'MCQ',
  'Other',
];

export const QuestionReviewStage: React.FC<QuestionReviewStageProps> = ({
  questions,
  similarityGroups,
  syllabusSubjects,
  onUpdateQuestion,
  onRemoveQuestion,
  onUpdateGroupStatus,
  onBackToUpload,
  onFinalizeReport,
}) => {
  const [filterMode, setFilterMode] = useState<'review' | 'all'>('review');
  const [editedInSessionIds, setEditedInSessionIds] = useState<Set<string>>(() => new Set());

  const activeQuestions = useMemo(() => questions.filter((q) => !q.removed), [questions]);
  const reviewCount = useMemo(
    () =>
      activeQuestions.filter(
        (q) =>
          q.needsReview ||
          q.extractionConfidence === 'low' ||
          q.topicConfidence === 'low' ||
          q.topic === 'Unclassified' ||
          q.topic === 'General / Unmapped',
      ).length,
    [activeQuestions],
  );

  const visibleQuestions = useMemo(() => {
    if (filterMode === 'all') return activeQuestions;
    const baseIds = new Set(
      filterReviewQuestions(activeQuestions, 'review', editedInSessionIds).map((q) => q.id),
    );
    const filtered = activeQuestions.filter(
      (q) => baseIds.has(q.id) || q.topic === 'Unclassified' || q.topic === 'General / Unmapped',
    );
    return filtered.length > 0 ? filtered : activeQuestions;
  }, [activeQuestions, filterMode, editedInSessionIds]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackToUpload}
          className="flex items-center gap-2 h-9 text-sm font-bold text-accent"
        >
          <ArrowLeft className="w-4 h-4" />
          Papers
        </button>
        <Button kind="main" className="h-9" onClick={onFinalizeReport}>
          Show Report
        </Button>
      </div>

      <p className="text-sm text-soft">
        {reviewCount > 0
          ? 'Check the ones the reader was unsure about, or go straight to the report.'
          : 'All looks good.'}
      </p>
      <Chips
        label="Which questions"
        options={[
          { id: 'review', label: `To check ${reviewCount}` },
          { id: 'all', label: `All ${activeQuestions.length}` },
        ]}
        value={filterMode}
        onChange={setFilterMode}
      />

      {similarityGroups.length > 0 && (
        <Card>
          <h2 className="text-base font-extrabold tracking-tight">Are these the same?</h2>
          <ul className="mt-1 divide-y divide-line">
            {similarityGroups.map((grp) => (
              <li key={grp.id} className="flex items-center gap-1 py-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold leading-snug">{grp.conceptLabel}</p>
                  <Facts items={[`${grp.questionIds.length} questions`, grp.rationale]} />
                </div>
                <IconButton
                  icon={Check}
                  label="Yes, same"
                  aria-pressed={grp.reviewStatus === 'confirmed'}
                  className={grp.reviewStatus === 'confirmed' ? '!text-emerald-500' : undefined}
                  onClick={() => onUpdateGroupStatus(grp.id, 'confirmed')}
                />
                <IconButton
                  icon={X}
                  label="No, different"
                  aria-pressed={grp.reviewStatus === 'rejected'}
                  className={grp.reviewStatus === 'rejected' ? '!text-rose-500' : undefined}
                  onClick={() => onUpdateGroupStatus(grp.id, 'rejected')}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Editable Extracted Questions */}
      <div className="space-y-2">
        {visibleQuestions.map((q) => {
          const allChapters = syllabusSubjects.flatMap((s) =>
            s.chapters.map((ch) => ({
              subjectId: s.id,
              subjectName: s.name,
              chapterId: ch.id,
              chapterTitle: ch.title,
            })),
          );

          return (
            <Card key={q.id} className="space-y-3">
              <div className="flex items-start gap-1">
                <div className="flex-1 min-w-0">
                  <Facts items={[q.sourceFilename, `page ${q.pageNumber}`]} />
                  <p className={`text-xs font-bold ${q.needsReview ? 'text-accent' : 'text-faint'}`}>
                    {q.needsReview ? 'Please check' : 'Checked'}
                  </p>
                </div>
                <RowMenu
                  label="Question options"
                  className="-mr-2 -mt-1.5"
                  items={[
                    {
                      icon: q.needsReview ? Check : RotateCcw,
                      label: q.needsReview ? 'Looks right' : 'Check again',
                      onClick: () => {
                        const nextNeedsReview = !q.needsReview;
                        if (!nextNeedsReview) {
                          setEditedInSessionIds((prev) => {
                            const next = new Set(prev);
                            next.delete(q.id);
                            return next;
                          });
                        }
                        onUpdateQuestion(q.id, { needsReview: nextNeedsReview });
                      },
                    },
                    {
                      icon: Trash2,
                      label: 'Not a question',
                      onClick: () => onRemoveQuestion(q.id),
                      danger: true,
                    },
                  ]}
                />
              </div>

              <label className={labelClass}>
                Question
                <textarea
                  rows={3}
                  value={q.normalisedText}
                  onChange={(e) => {
                    setEditedInSessionIds((prev) => new Set(prev).add(q.id));
                    onUpdateQuestion(
                      q.id,
                      buildEditPatchWithoutAutoClear({
                        normalisedText: e.target.value,
                        extractionConfidence: 'high' as const,
                      }),
                    );
                  }}
                  className={`${fieldClass} resize-y`}
                />
              </label>

              <Drawer label="As printed">
                <MathText text={q.originalText} />
              </Drawer>

              <div className="grid grid-cols-3 gap-3">
                <label className={labelClass}>
                  Topic
                  <input
                    type="text"
                    value={q.topic}
                    onChange={(e) => {
                      setEditedInSessionIds((prev) => new Set(prev).add(q.id));
                      onUpdateQuestion(
                        q.id,
                        buildEditPatchWithoutAutoClear({
                          topic: e.target.value,
                          topicConfidence: 'high' as const,
                        }),
                      );
                    }}
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Marks
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={q.marks ?? ''}
                    onChange={(e) =>
                      onUpdateQuestion(q.id, {
                        marks: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="—"
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  Year
                  <input
                    type="number"
                    min={1950}
                    max={2100}
                    value={q.examYear ?? ''}
                    onChange={(e) =>
                      onUpdateQuestion(q.id, {
                        examYear: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    placeholder="Unknown"
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className={labelClass}>
                  Type
                  <select
                    value={q.questionType}
                    onChange={(e) =>
                      onUpdateQuestion(q.id, { questionType: e.target.value as PyqQuestionType })
                    }
                    className={fieldClass}
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={labelClass}>
                  Chapter
                  <select
                    value={q.chapterId || ''}
                    onChange={(e) => {
                      const ch = allChapters.find((c) => c.chapterId === e.target.value);
                      setEditedInSessionIds((prev) => new Set(prev).add(q.id));
                      onUpdateQuestion(
                        q.id,
                        buildEditPatchWithoutAutoClear({
                          subjectId: ch?.subjectId,
                          subjectName: ch?.subjectName || q.subjectName,
                          chapterId: ch?.chapterId,
                          chapterTitle: ch?.chapterTitle,
                          topicConfidence: ch ? 'high' : q.topicConfidence,
                        }),
                      );
                    }}
                    className={fieldClass}
                  >
                    <option value="">None</option>
                    {allChapters.map((c) => (
                      <option key={c.chapterId} value={c.chapterId}>
                        {c.subjectName} › {c.chapterTitle}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
