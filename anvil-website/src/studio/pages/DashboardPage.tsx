import React from 'react';
import { ArrowRight, Upload } from 'lucide-react';
import { FitWord } from '@/home/FitWord';
import { StrikeAnvil } from '@/home/StrikeAnvil';
import { Button, H2 } from '@/studio/components/ui';
import { PaperList } from '@/studio/components/PaperList';
import { useStudioStore } from '@/studio/store/useStudioStore';

export const DashboardPage: React.FC = () => {
  const { exams, attempts, resources, newPaper, openAttempt, setActiveNav } = useStudioStore();
  const unfinished = attempts.find((a) => a.status === 'in_progress' && a.submissionMode === 'typed');

  return (
    <>
      <section className="relative">
        <h1>
          <span className="block text-center font-extrabold tracking-[-0.045em] leading-none text-[min(6vh,8vw,3.25rem)] mb-2">
            {unfinished ? 'You left an exam' : 'Ready for the'}
          </span>
          <FitWord text={unfinished ? 'HALFWAY.' : 'EXAM?'} maxHeight={0.34} />
        </h1>
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-x-10 gap-y-6">
          <StrikeAnvil className="w-36 sm:w-44" />
          <div className="flex flex-col items-center sm:items-start gap-4">
            {unfinished ? (
              <Button big onClick={() => openAttempt(unfinished)}>
                Continue <ArrowRight className="w-5 h-5" />
              </Button>
            ) : (
              <Button big onClick={newPaper}>
                Make a Paper <ArrowRight className="w-5 h-5" />
              </Button>
            )}
            <Button look="quiet" onClick={() => setActiveNav('resources')}>
              <Upload className="w-4 h-4" />
              {resources.length ? `My PDFs (${resources.length})` : 'Add your PDFs first'}
            </Button>
          </div>
        </div>
      </section>

      {exams.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <H2>Your papers</H2>
            {exams.length > 4 && (
              <Button look="quiet" onClick={() => setActiveNav('history')}>
                See all
              </Button>
            )}
          </div>
          <PaperList papers={exams.slice(0, 4)} />
        </div>
      )}
    </>
  );
};
