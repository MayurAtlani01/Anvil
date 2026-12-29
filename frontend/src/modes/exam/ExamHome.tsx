import React from 'react';
import { ArrowRight, ExternalLink, FileText, Repeat, ScrollText, Sigma, Sparkles, Timer } from 'lucide-react';
import { useExamStore } from '@/store/useExamStore';
import { ExamSectionId } from '@/store/useModeStore';
import { Button, Headline, Tile } from '@/panel/ui';
import { calculateOverallSyllabusProgress } from './syllabus/progressUtils';

interface ExamHomeProps {
  onOpen: (section: ExamSectionId) => void;
  studioUrl: string;
}

export const ExamHome: React.FC<ExamHomeProps> = ({ onOpen, studioUrl }) => {
  const { syllabusSubjects, allFormulas, allPyqs, questionBank, allRevisionNotes, quizzes, pomodoroState } =
    useExamStore();
  const progress = calculateOverallSyllabusProgress(syllabusSubjects);
  const chapters = syllabusSubjects.flatMap((s) => s.chapters);
  const nextTopic = chapters.flatMap((c) => c.topics).find((t) => !t.completed);
  const timerNote =
    pomodoroState.status === 'running' ? 'Running' : pomodoroState.status === 'paused' ? 'Paused' : undefined;

  return (
    <div className="px-4 pb-6">
      {progress.total > 0 ? (
        <>
          <Headline lead="Syllabus done" word={`${progress.percentage}%`} />
          <button
            type="button"
            onClick={() => onOpen('syllabus')}
            className="w-full mt-4 p-4 rounded-xl border border-line bg-card flex items-center gap-3 text-left transition hover:border-accent"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-xs font-bold text-faint">{nextTopic ? 'Next' : 'All done'}</span>
              <span className="block mt-0.5 text-base font-extrabold tracking-tight truncate">
                {nextTopic ? nextTopic.title : 'See your syllabus'}
              </span>
            </span>
            <ArrowRight className="w-5 h-5 text-accent shrink-0" />
          </button>
        </>
      ) : (
        <>
          <Headline lead="Exam soon?" word="LOCK IN." />
          <Button kind="main" wide iconAfter={ArrowRight} className="mt-4" onClick={() => onOpen('syllabus')}>
            {syllabusSubjects.length > 0 ? 'Open Syllabus' : 'Add Your Syllabus'}
          </Button>
        </>
      )}

      <div className="grid grid-cols-2 min-[330px]:grid-cols-3 gap-2.5 mt-3">
        <Tile icon={Timer} label="Timer" note={timerNote} on={Boolean(timerNote)} onClick={() => onOpen('timer')} />
        <Tile
          icon={Sigma}
          label="Formulas"
          note={allFormulas.length || undefined}
          onClick={() => onOpen('formulas')}
        />
        <Tile
          icon={FileText}
          label="Questions"
          note={questionBank.length + allPyqs.length || undefined}
          onClick={() => onOpen('pyqs')}
        />
        <Tile icon={Repeat} label="Repeats" onClick={() => onOpen('patterns')} />
        <Tile
          icon={ScrollText}
          label="Notes"
          note={allRevisionNotes.length || undefined}
          onClick={() => onOpen('revision')}
        />
        <Tile icon={Sparkles} label="Quiz" note={quizzes.length || undefined} onClick={() => onOpen('quizzes')} />
      </div>

      <a
        href={studioUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 h-12 rounded-full border border-line bg-card flex items-center justify-center gap-2 text-base font-extrabold transition hover:border-accent"
      >
        Make a Paper
        <ExternalLink className="w-4 h-4" />
      </a>
    </div>
  );
};
