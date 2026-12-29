import React from 'react';
import {
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  GraduationCap,
  Trash2,
} from 'lucide-react';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';

export const HistoryPage: React.FC = () => {
  const {
    exams,
    attempts,
    removeExam,
    setActiveExamId,
    setActiveAttemptId,
    setStudioStep,
    setActiveNav,
    refreshAll,
  } = useStudioStore();

  const [deletingExamId, setDeletingExamId] = React.useState<string | null>(null);
  const [historyError, setHistoryError] = React.useState<string | null>(null);
  const activeBlobUrlsRef = React.useRef<string[]>([]);

  React.useEffect(() => {
    return () => {
      for (const u of activeBlobUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      activeBlobUrlsRef.current = [];
    };
  }, []);

  const examMap = new Map(exams.map((e) => [e.id, e]));

  const openAnswerSheetPdf = async (attemptId: string) => {
    setHistoryError(null);
    try {
      const url = await studioApi.fetchAnswerSheetBlobUrl(attemptId);
      activeBlobUrlsRef.current.push(url);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
        activeBlobUrlsRef.current = activeBlobUrlsRef.current.filter((u) => u !== url);
      }, 60_000);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to open answer sheet PDF.');
    }
  };

  return (
    <div className="space-y-6">
      {historyError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200">
          {historyError}
        </div>
      )}
      {/* Generated Mock Exams */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[#34D399]" />
            <span>Generated Mock Papers ({exams.length})</span>
          </h2>
          <button
            type="button"
            onClick={() => {
              setStudioStep('configure');
              setActiveNav('studio');
            }}
            className="text-xs font-semibold text-[#34D399] hover:underline"
          >
            + New Mock Paper
          </button>
        </div>

        {exams.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#252A34] p-6 text-center text-xs text-[#9CA3AF]">
            No mock papers generated yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {exams.map((exam) => (
              <div
                key={exam.id}
                className="rounded-xl bg-[#171B22] border border-[#252A34] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-semibold text-white truncate">{exam.title}</div>
                  <div className="text-xs text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-1">
                    <span>{exam.subjectName || 'General Subject'}</span>
                    <span>{exam.totalMarks} Marks</span>
                    <span>{exam.durationMinutes} min</span>
                    <span className="capitalize">{exam.mode.replace('_', ' ')}</span>
                    <span>{new Date(exam.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveExamId(exam.id);
                      setStudioStep('paper');
                      setActiveNav('studio');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#34D399]/15 text-[#34D399] text-xs font-semibold hover:bg-[#34D399]/25"
                  >
                    Open Paper
                  </button>
                  <button
                    type="button"
                    disabled={deletingExamId === exam.id}
                    onClick={async () => {
                      if (deletingExamId) return;
                      setDeletingExamId(exam.id);
                      setHistoryError(null);
                      try {
                        await studioApi.deleteExam(exam.id);
                        removeExam(exam.id);
                        void refreshAll();
                      } catch (err) {
                        setHistoryError(
                          err instanceof Error ? err.message : 'Failed to delete exam paper.'
                        );
                      } finally {
                        setDeletingExamId(null);
                      }
                    }}
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                    title="Delete exam"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Attempt History */}
      <div className="rounded-2xl bg-[#12151A] border border-[#252A34] p-5 space-y-4">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#FF6B5A]" />
          <span>Attempt & Evaluation History ({attempts.length})</span>
        </h2>

        {attempts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#252A34] p-6 text-center text-xs text-[#9CA3AF]">
            No attempts recorded yet. Start a timed exam or upload a handwritten PDF from AI Exam Studio.
          </div>
        ) : (
          <div className="space-y-2.5">
            {attempts.map((att) => {
              const exam = examMap.get(att.examId);
              return (
                <div
                  key={att.id}
                  className="rounded-xl bg-[#171B22] border border-[#252A34] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {att.submissionMode === 'handwritten_pdf' ? (
                        <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                      ) : (
                        <FileCheck2 className="w-4 h-4 text-[#34D399] shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-white truncate">
                        {exam?.title || 'Mock Examination'}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#12151A] border border-[#252A34] text-[#9CA3AF] capitalize">
                        {att.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-xs text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        {att.submissionMode === 'handwritten_pdf' ? 'Handwritten PDF' : 'Timed Exam'}
                      </span>
                      <span>Started {new Date(att.startedAt).toLocaleString()}</span>
                      {att.status === 'evaluated' && (
                        <span className="font-semibold text-[#34D399]">
                          Score: {att.totalAwardedMarks ?? 0}/{att.maxMarks ?? 0} ({att.percentage ?? 0}%)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {att.answerSheetFilename && (
                      <button
                        type="button"
                        onClick={() => openAnswerSheetPdf(att.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#12151A] border border-[#252A34] text-xs text-[#E5E7EB]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Answer PDF</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveExamId(att.examId);
                        setActiveAttemptId(att.id);
                        setStudioStep(
                          att.status === 'evaluated'
                            ? 'results'
                            : att.submissionMode === 'handwritten_pdf'
                            ? 'handwritten'
                            : 'exam'
                        );
                        setActiveNav('studio');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#34D399] text-[#0B0D10] text-xs font-bold"
                    >
                      {att.status === 'evaluated' ? 'View Report' : 'Open Attempt'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
