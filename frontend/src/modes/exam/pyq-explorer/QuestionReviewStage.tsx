import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  PyqExtractedQuestion,
  PyqQuestionType,
  PyqSimilarityGroup,
  SyllabusSubject,
} from '@/types';
import {
  buildEditPatchWithoutAutoClear,
  filterReviewQuestions,
} from '@/utils/pyqReviewQueue';

interface QuestionReviewStageProps {
  questions: PyqExtractedQuestion[];
  similarityGroups: PyqSimilarityGroup[];
  syllabusSubjects: SyllabusSubject[];
  isDark: boolean;
  accentColor: string;
  contrastText: string;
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
  isDark,
  accentColor,
  contrastText,
  onUpdateQuestion,
  onRemoveQuestion,
  onUpdateGroupStatus,
  onBackToUpload,
  onFinalizeReport,
}) => {
  const [filterMode, setFilterMode] = useState<'review' | 'all'>('review');
  const [showOriginalId, setShowOriginalId] = useState<string | null>(null);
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
          q.topic === 'General / Unmapped'
      ).length,
    [activeQuestions]
  );

  const visibleQuestions = useMemo(() => {
    if (filterMode === 'all') return activeQuestions;
    const baseIds = new Set(
      filterReviewQuestions(activeQuestions, 'review', editedInSessionIds).map((q) => q.id)
    );
    const filtered = activeQuestions.filter(
      (q) =>
        baseIds.has(q.id) ||
        q.topic === 'Unclassified' ||
        q.topic === 'General / Unmapped'
    );
    return filtered.length > 0 ? filtered : activeQuestions;
  }, [activeQuestions, filterMode, editedInSessionIds]);

  const inputClass = `w-full px-2 py-1 rounded-md text-[11px] border focus:outline-none ${
    isDark
      ? 'bg-[#0D0F10] border-[#292C30] text-[#F5F5F4] placeholder:text-[#73767C]'
      : 'bg-[#FFFFFF] border-[#D1D5DB] text-[#111827] placeholder:text-[#9CA3AF]'
  }`;

  return (
    <div className="space-y-3">
      {/* Review Top Bar */}
      <div
        className={`p-2.5 rounded-xl border space-y-2 ${
          isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToUpload}
            className={`text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
              isDark ? 'text-[#A7A9AD] hover:text-[#F5F5F4]' : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={onFinalizeReport}
            style={{ backgroundColor: accentColor, color: contrastText }}
            className="px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Open Visual Report</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className={`text-[10px] flex items-center gap-1 ${isDark ? 'text-[#A7A9AD]' : 'text-[#6B7280]'}`}>
            <AlertTriangle className="w-3 h-3 text-amber-400" />
            <span>
              {reviewCount} flagged for review • {activeQuestions.length} total active
            </span>
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFilterMode('review')}
              style={
                filterMode === 'review'
                  ? {
                      backgroundColor: `${accentColor}18`,
                      borderColor: `${accentColor}40`,
                      color: accentColor,
                    }
                  : undefined
              }
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                filterMode === 'review'
                  ? ''
                  : isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              Needs Review ({reviewCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              style={
                filterMode === 'all'
                  ? {
                      backgroundColor: `${accentColor}18`,
                      borderColor: `${accentColor}40`,
                      color: accentColor,
                    }
                  : undefined
              }
              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                filterMode === 'all'
                  ? ''
                  : isDark
                  ? 'bg-[#17191C] border-[#292C30] text-[#A7A9AD]'
                  : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              All ({activeQuestions.length})
            </button>
          </div>
        </div>
      </div>

      {/* Similarity Groups Review */}
      {similarityGroups.length > 0 && (
        <div
          className={`p-2.5 rounded-xl border space-y-2 ${
            isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#F9FAFB] border-[#E5E7EB]'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
            Confirm / Reject Similarity Groups ({similarityGroups.length})
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {similarityGroups.map((grp) => (
              <div
                key={grp.id}
                className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${
                  isDark ? 'bg-[#17191C] border-[#24272B]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
                }`}
              >
                <div className="min-w-0">
                  <div className={`text-[11px] font-bold truncate ${isDark ? 'text-[#F5F5F4]' : 'text-[#111827]'}`}>
                    {grp.conceptLabel} ({grp.questionIds.length} Qs • {grp.matchKind.replace('_', ' ')})
                  </div>
                  <div className={`text-[9px] truncate ${isDark ? 'text-[#73767C]' : 'text-[#6B7280]'}`}>
                    {grp.rationale}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateGroupStatus(grp.id, 'confirmed')}
                    title="Confirm grouping"
                    className={`p-1 rounded cursor-pointer ${
                      grp.reviewStatus === 'confirmed'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'text-[#73767C] hover:text-emerald-400'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateGroupStatus(grp.id, 'rejected')}
                    title="Reject grouping"
                    className={`p-1 rounded cursor-pointer ${
                      grp.reviewStatus === 'rejected'
                        ? 'bg-rose-500/20 text-rose-400'
                        : 'text-[#73767C] hover:text-rose-400'
                    }`}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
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
            }))
          );
          const showingOrig = showOriginalId === q.id;

          return (
            <div
              key={q.id}
              className={`p-2.5 rounded-xl border space-y-2 ${
                isDark ? 'bg-[#111315] border-[#292C30]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap text-[9px]">
                  <span
                    className="px-1.5 py-0.5 rounded font-bold border"
                    style={{
                      backgroundColor: `${accentColor}16`,
                      borderColor: `${accentColor}35`,
                      color: accentColor,
                    }}
                  >
                    {q.sourceFilename} • p.{q.pageNumber}
                  </span>
                  {q.needsReview && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-semibold">
                      Review
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const nextNeedsReview = !q.needsReview;
                      if (!nextNeedsReview) {
                        setEditedInSessionIds((prev) => {
                          const next = new Set(prev);
                          next.delete(q.id);
                          return next;
                        });
                      }
                      onUpdateQuestion(q.id, { needsReview: nextNeedsReview });
                    }}
                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border cursor-pointer ${
                      q.needsReview
                        ? 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10'
                        : 'border-zinc-500/30 text-[#73767C] hover:text-amber-400'
                    }`}
                  >
                    {q.needsReview ? 'Mark Reviewed' : 'Reviewed'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOriginalId(showingOrig ? null : q.id)}
                    className="text-[9px] font-semibold underline text-[#73767C] hover:text-[#F5F5F4] cursor-pointer"
                  >
                    {showingOrig ? 'Hide Original' : 'View Original'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveQuestion(q.id)}
                    title="Remove non-question or false positive"
                    className="p-1 text-[#73767C] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showingOrig && (
                <div
                  className={`p-2 rounded-lg text-[10px] whitespace-pre-wrap border font-mono ${
                    isDark ? 'bg-[#0D0F10] border-[#202327] text-[#A7A9AD]' : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#4B5563]'
                  }`}
                >
                  {q.originalText}
                </div>
              )}

              <div>
                <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                  Normalised Question Text (Original preserved separately)
                </label>
                <textarea
                  rows={2}
                  value={q.normalisedText}
                  onChange={(e) => {
                    setEditedInSessionIds((prev) => new Set(prev).add(q.id));
                    onUpdateQuestion(
                      q.id,
                      buildEditPatchWithoutAutoClear({
                        normalisedText: e.target.value,
                        extractionConfidence: 'high' as const,
                      })
                    );
                  }}
                  className={`${inputClass} resize-y`}
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Topic
                  </label>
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
                        })
                      );
                    }}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Marks
                  </label>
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
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Year
                  </label>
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
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Question Type
                  </label>
                  <select
                    value={q.questionType}
                    onChange={(e) =>
                      onUpdateQuestion(q.id, { questionType: e.target.value as PyqQuestionType })
                    }
                    className={inputClass}
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={`block text-[9px] font-semibold mb-0.5 ${isDark ? 'text-[#A7A9AD]' : 'text-[#4B5563]'}`}>
                    Syllabus Chapter
                  </label>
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
                        })
                      );
                    }}
                    className={inputClass}
                  >
                    <option value="">Unmapped</option>
                    {allChapters.map((c) => (
                      <option key={c.chapterId} value={c.chapterId}>
                        {c.subjectName} › {c.chapterTitle}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
