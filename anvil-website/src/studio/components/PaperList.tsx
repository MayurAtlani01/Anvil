import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useStudioStore } from '@/studio/store/useStudioStore';
import type { GeneratedExam } from '@/studio/types/studio';

/** Papers as one-tap rows. A row goes to whatever is next: the result, the unfinished exam, or the paper. */
export const PaperList: React.FC<{ papers: GeneratedExam[] }> = ({ papers }) => {
  const { attempts, openPaper, openAttempt } = useStudioStore();
  return (
    <ul className="space-y-3">
      {papers.map((paper) => {
        const last = attempts.find((a) => a.examId === paper.id);
        const scored = last?.status === 'evaluated';
        return (
          <li key={paper.id}>
            <button
              type="button"
              onClick={() => (last ? openAttempt(last) : openPaper(paper.id))}
              className="group w-full rounded-3xl bg-[#1B1B1B]/80 border border-[#2A2A2A] hover:border-[#FF6B5A]/60 px-5 sm:px-6 py-5 flex items-center gap-4 text-left transition cursor-pointer"
            >
              <span className="flex-1 min-w-0">
                <span className="block font-bold truncate">{paper.title}</span>
                <span className="block text-sm text-[#A7A7A7]">
                  {paper.totalMarks} marks · {paper.durationMinutes} min
                </span>
              </span>
              {scored ? (
                <span className="font-black tracking-tight text-3xl text-[#FF6B5A]">{Math.round(last.percentage ?? 0)}%</span>
              ) : (
                <span className="text-sm font-bold text-[#FF6B5A]">{last ? 'Continue' : 'Start'}</span>
              )}
              <ArrowRight className="w-5 h-5 text-[#737373] transition-transform group-hover:translate-x-1" />
            </button>
          </li>
        );
      })}
    </ul>
  );
};
