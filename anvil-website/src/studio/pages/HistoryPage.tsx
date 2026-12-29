import React, { useEffect, useRef, useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import { Button, Empty, H2, IconButton, Notice, Panel, Title } from '@/studio/components/ui';
import { studioApi } from '@/studio/services/studioApi';
import { useStudioStore } from '@/studio/store/useStudioStore';

/** Scores, topics to work on, and every paper with its attempts. */
export const HistoryPage: React.FC = () => {
  const { exams, attempts, analytics, removeExam, refreshAll, openPaper, openAttempt, newPaper } = useStudioStore();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const blobUrls = useRef<string[]>([]);

  useEffect(() => () => blobUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const openAnswerSheet = async (attemptId: string) => {
    setError(null);
    try {
      const url = await studioApi.fetchAnswerSheetBlobUrl(attemptId);
      blobUrls.current.push(url);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the answer sheet.');
    }
  };

  const deletePaper = async (id: string) => {
    if (!window.confirm('Delete this paper and its results?')) return;
    setDeletingId(id);
    setError(null);
    try {
      await studioApi.deleteExam(id);
      removeExam(id);
      void refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this paper.');
    } finally {
      setDeletingId(null);
    }
  };

  const average = analytics?.averageScorePercentage;
  const topics = [...(analytics?.topicPerformance || [])].sort((a, b) => a.accuracyPercentage - b.accuracyPercentage);

  return (
    <>
      {average === null || average === undefined ? (
        <Title lead="Your" word="results." />
      ) : (
        <Title lead="Average" word={`${Math.round(average)}%.`} />
      )}
      {error && <Notice>{error}</Notice>}

      {topics.length > 0 && (
        <Panel className="space-y-4">
          <H2>Topics, weakest first</H2>
          <ul className="space-y-3">
            {topics.map((t) => (
              <li key={t.topic}>
                <div className="flex justify-between gap-3 text-sm mb-1.5">
                  <span className="font-semibold truncate">{t.topic}</span>
                  <span className="text-[#A7A7A7]">{Math.round(t.accuracyPercentage)}%</span>
                </div>
                <div className="h-2 rounded-full bg-[#2A2A2A] overflow-hidden">
                  <div className="h-full rounded-full bg-[#FF6B5A]" style={{ width: `${Math.min(100, Math.max(0, t.accuracyPercentage))}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {exams.length === 0 ? (
        <Empty>
          No papers yet. <Button look="quiet" onClick={newPaper}>Make your first one</Button>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {exams.map((exam) => {
            const tries = attempts.filter((a) => a.examId === exam.id);
            return (
              <li key={exam.id}>
                <Panel>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <h2 className="font-bold truncate">{exam.title}</h2>
                      <p className="text-sm text-[#A7A7A7]">
                        {exam.totalMarks} marks · {new Date(exam.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Button look="plain" onClick={() => openPaper(exam.id)}>
                      Open Paper
                    </Button>
                    <IconButton title="Delete paper" disabled={deletingId === exam.id} onClick={() => void deletePaper(exam.id)}>
                      <Trash2 className="w-4 h-4" />
                    </IconButton>
                  </div>
                  {tries.length > 0 && (
                    <ul className="mt-4 pt-2 border-t border-[#2A2A2A] divide-y divide-[#2A2A2A] text-sm">
                      {tries.map((att) => {
                        const scored = att.status === 'evaluated';
                        return (
                          <li key={att.id} className="flex items-center gap-4 py-2.5">
                            <span className="flex-1 min-w-0 truncate text-[#C9C9C9]">
                              {new Date(att.startedAt).toLocaleDateString()} · {att.submissionMode === 'typed' ? 'Typed' : 'Handwritten'}
                            </span>
                            {att.answerSheetFilename && (
                              <IconButton title="Open answer sheet" onClick={() => void openAnswerSheet(att.id)}>
                                <FileText className="w-4 h-4" />
                              </IconButton>
                            )}
                            {scored && <span className="font-black text-lg">{Math.round(att.percentage ?? 0)}%</span>}
                            <Button look="quiet" onClick={() => openAttempt(att)}>
                              {scored ? 'See result' : 'Continue'}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
};
