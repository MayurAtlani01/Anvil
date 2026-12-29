import React, { useEffect, useState } from 'react';
import { ExamFeatureId } from './railFeatures';
import { FloatCard, FloatItem, FloatLoading } from './FloatCard';
import { examService, progressService } from '@/services';
import {
  DifficultyLevel,
  ExamBankQuestion,
  ExamQuiz,
  Formula,
  Question,
  RevisionNote,
  SyllabusSubject,
} from '@/types';
import {
  calculateOverallSyllabusProgress,
  calculateSubjectProgress,
} from '@/modes/exam/syllabus/progressUtils';
import { reconcilePomodoroState } from '@/modes/exam/timer/pomodoroEngine';
import { FormulaText, MathText } from '@/components/MathText';

interface FloatingExamCardProps {
  feature: ExamFeatureId;
  onClose: () => void;
  onExpandToSidePanel: () => void;
}

const TITLES: Record<ExamFeatureId, string> = {
  syllabus: 'Syllabus',
  timer: 'Timer',
  quizzes: 'Quizzes',
  pyqs: 'Questions',
  patterns: 'Repeats',
  formulas: 'Formulas',
  revision: 'Notes',
};

const OPEN_LABELS: Partial<Record<ExamFeatureId, string>> = {
  timer: 'Open Timer',
  patterns: 'Add Papers',
};

type Data =
  | { feature: 'syllabus'; subjects: SyllabusSubject[] }
  | { feature: 'timer'; text: string }
  | { feature: 'quizzes'; quizzes: ExamQuiz[] }
  | { feature: 'pyqs'; mine: ExamBankQuestion[]; library: Question[] }
  | { feature: 'patterns' }
  | { feature: 'formulas'; formulas: Formula[] }
  | { feature: 'revision'; notes: RevisionNote[] };

async function load(feature: ExamFeatureId): Promise<Data> {
  switch (feature) {
    case 'syllabus':
      return { feature, subjects: await examService.getSyllabus() };
    case 'timer': {
      const { state } = await reconcilePomodoroState();
      const topic = state.focusTitle || state.subjectName;
      if (state.status === 'running') {
        return {
          feature,
          text: state.phase === 'break' ? 'Break time.' : topic ? `Studying ${topic}.` : 'Studying now.',
        };
      }
      return {
        feature,
        text:
          state.status === 'paused'
            ? 'Paused.'
            : `${state.focusMinutes} minutes of study, ${state.breakMinutes} off.`,
      };
    }
    case 'quizzes':
      return { feature, quizzes: await examService.getQuizzes() };
    case 'pyqs': {
      const [mine, library] = await Promise.all([examService.getQuestionBank(), examService.getPYQs()]);
      return { feature, mine, library };
    }
    case 'patterns':
      return { feature };
    case 'formulas':
      return { feature, formulas: await examService.getFormulas() };
    case 'revision':
      return { feature, notes: await examService.getRevisionNotes() };
  }
}

export const FloatingExamCard: React.FC<FloatingExamCardProps> = ({
  feature,
  onClose,
  onExpandToSidePanel,
}) => {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setData(null);
    setFailed(false);
    load(feature)
      .then((next) => current && setData(next))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [feature]);

  return (
    <FloatCard
      title={TITLES[feature]}
      onClose={onClose}
      footer={
        <button type="button" className="anvil-main" onClick={onExpandToSidePanel}>
          {OPEN_LABELS[feature] ?? 'Open All'}
        </button>
      }
    >
      {failed ? (
        <p className="anvil-card-error" role="alert">
          This could not be loaded.
        </p>
      ) : data?.feature === feature ? (
        <Body data={data} />
      ) : (
        <FloatLoading label="Loading" />
      )}
    </FloatCard>
  );
};

const Quiet: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="anvil-card-quiet">{children}</p>
);

const Body: React.FC<{ data: Data }> = ({ data }) => {
  switch (data.feature) {
    case 'syllabus':
      if (data.subjects.length === 0) return <Quiet>Nothing here yet. Add your first subject.</Quiet>;
      return (
        <>
          <p className="anvil-card-big">{calculateOverallSyllabusProgress(data.subjects).percentage}%</p>
          <ul className="anvil-list">
            {data.subjects.map((s) => {
              const { completed, total } = calculateSubjectProgress(s);
              return <FloatItem key={s.id} title={s.name} facts={[`${completed} of ${total} topics done`]} />;
            })}
          </ul>
        </>
      );
    case 'timer':
      return <Quiet>{data.text}</Quiet>;
    case 'quizzes':
      if (data.quizzes.length === 0)
        return <Quiet>No quizzes yet. Select text on the page and press Quiz.</Quiet>;
      return (
        <ul className="anvil-list">
          {data.quizzes.map((qz) => (
            <FloatItem
              key={qz.id}
              title={qz.title}
              facts={[
                `${qz.questions.length} question${qz.questions.length === 1 ? '' : 's'}`,
                qz.difficulty,
              ]}
            />
          ))}
        </ul>
      );
    case 'patterns':
      return <Quiet>Add old exam papers and see which questions keep coming back.</Quiet>;
    case 'formulas':
      if (data.formulas.length === 0)
        return <Quiet>No formulas yet. Select one on the page and press Formula.</Quiet>;
      return (
        <ul className="anvil-list">
          {data.formulas.map((f) => (
            <FloatItem key={f.id} title={f.name} facts={[f.subject, f.topic]}>
              <code>
                <FormulaText formula={f.formula} />
              </code>
              {f.explanation && (
                <p>
                  <MathText text={f.explanation} />
                </p>
              )}
            </FloatItem>
          ))}
        </ul>
      );
    case 'revision':
      if (data.notes.length === 0)
        return <Quiet>No notes yet. Select text on the page and press Note.</Quiet>;
      return (
        <ul className="anvil-list">
          {data.notes.map((n) => (
            <FloatItem key={n.id} title={n.title} facts={[n.subject, n.topic]}>
              {n.summary && (
                <p>
                  <MathText text={n.summary} />
                </p>
              )}
              {n.keyPoints?.length > 0 && (
                <ul className="anvil-points">
                  {n.keyPoints.slice(0, 3).map((point, i) => (
                    <li key={i}>
                      <MathText text={point} />
                    </li>
                  ))}
                </ul>
              )}
            </FloatItem>
          ))}
        </ul>
      );
    case 'pyqs':
      return <Questions mine={data.mine} library={data.library} />;
  }
};

const Questions: React.FC<{ mine: ExamBankQuestion[]; library: Question[] }> = ({ mine, library }) => {
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'all'>('all');
  const [solved, setSolved] = useState<Set<string>>(new Set());

  const markSolved = async (id: string, title: string) => {
    await progressService.recordActivity({
      mode: 'exam',
      activityType: 'pyq_solved',
      score: 100,
      metadata: { questionId: id, questionTitle: title },
    });
    setSolved((prev) => new Set(prev).add(id));
  };

  const rows = [
    ...mine.map((q) => ({
      id: q.id,
      title: q.questionText,
      text: undefined as string | undefined,
      difficulty: q.difficulty,
      facts: [q.subjectName, q.topic, q.examYear, q.difficulty],
    })),
    ...library.map((q) => ({
      id: q.id,
      title: q.title,
      text: q.prompt as string | undefined,
      difficulty: q.difficulty,
      facts: [q.subject, q.year, q.difficulty],
    })),
  ].filter((q) => difficulty === 'all' || q.difficulty === difficulty);

  if (mine.length + library.length === 0) {
    return <Quiet>No questions yet. Select one on the page and press Question.</Quiet>;
  }

  return (
    <>
      <DifficultyPills value={difficulty} onChange={setDifficulty} />
      {rows.length === 0 && <Quiet>None like that.</Quiet>}
      <ul className="anvil-list">
        {rows.map((q) => (
          <FloatItem key={q.id} title={q.title} facts={q.facts}>
            {q.text && (
              <p>
                <MathText text={q.text} />
              </p>
            )}
            <button
              type="button"
              className="anvil-small"
              disabled={solved.has(q.id)}
              onClick={() => void markSolved(q.id, q.title)}
            >
              {solved.has(q.id) ? 'Done' : 'Mark Done'}
            </button>
          </FloatItem>
        ))}
      </ul>
    </>
  );
};

export const DifficultyPills: React.FC<{
  value: DifficultyLevel | 'all';
  onChange: (value: DifficultyLevel | 'all') => void;
}> = ({ value, onChange }) => (
  <div className="anvil-pills" role="group" aria-label="Difficulty">
    {(['all', 'easy', 'medium', 'hard'] as const).map((d) => (
      <button key={d} type="button" aria-pressed={value === d} onClick={() => onChange(d)}>
        {d[0].toUpperCase() + d.slice(1)}
      </button>
    ))}
  </div>
);
