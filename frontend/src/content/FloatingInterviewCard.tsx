import React, { useEffect, useState } from 'react';
import { InterviewFeatureId } from './railFeatures';
import { FloatCard, FloatItem } from './FloatCard';
import { DifficultyPills } from './FloatingExamCard';
import { bookmarksService, interviewService } from '@/services';
import { Bookmark, DifficultyLevel, InterviewRound, InterviewSession } from '@/types';
import { DEFAULT_INTERVIEW_ROUNDS } from '@/services/storage/interviewService';

interface FloatingInterviewCardProps {
  feature: InterviewFeatureId;
  onClose: () => void;
  onExpandToSidePanel: () => void;
}

const TITLES: Record<InterviewFeatureId, string> = {
  rounds: 'Rounds',
  resume: 'Resume',
  stats: 'Stats',
  bookmarks: 'Saved',
  mock: 'Mock interview',
};

export const FloatingInterviewCard: React.FC<FloatingInterviewCardProps> = ({
  feature,
  onClose,
  onExpandToSidePanel,
}) => {
  const [rounds, setRounds] = useState<InterviewRound[]>(DEFAULT_INTERVIEW_ROUNDS);
  const [difficulty, setDifficulty] = useState<DifficultyLevel | 'all'>('all');
  const [session, setSession] = useState<InterviewSession | null>(null);
  const [history, setHistory] = useState<InterviewSession[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    interviewService
      .getRounds()
      .then(setRounds)
      .catch(() => {});
    interviewService
      .getSessionHistory()
      .then(setHistory)
      .catch(() => {});
    interviewService
      .getLastResumeAnalysis()
      .then((res) => res?.fileName && setResumeName(res.fileName))
      .catch(() => {});
    bookmarksService
      .list({ contentType: 'question' })
      .then(setBookmarks)
      .catch(() => {});
  }, [feature]);

  /** Runs one action at a time and shows why it failed, if it did. */
  const run = async (action: () => Promise<void>, fallback: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err instanceof Error && err.message) || fallback);
    } finally {
      setIsBusy(false);
    }
  };

  const startRound = (roundId: string) =>
    run(async () => {
      setSession(await interviewService.startSession(roundId, difficulty === 'all' ? undefined : difficulty));
      setAnswer('');
    }, 'There are no questions here yet.');

  const question = session?.questions[session.currentQuestionIndex];
  const showsSession = Boolean(session) && (feature === 'mock' || feature === 'rounds');

  const saveAnswer = () =>
    run(async () => {
      if (!session || !question) return;
      setSession(await interviewService.submitAnswer(session.id, question.id, answer.trim()));
      setAnswer('');
    }, 'Your answer was not saved.');

  const uploadResume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void run(async () => {
      await interviewService.uploadResumeFile(file);
      setResumeName(file.name);
    }, 'This file could not be read.');
  };

  return (
    <FloatCard
      title={showsSession && session ? session.roundTitle : TITLES[feature]}
      onClose={onClose}
      footer={
        showsSession && question ? (
          <button
            type="button"
            className="anvil-main"
            disabled={!answer.trim() || isBusy}
            onClick={saveAnswer}
          >
            Save Answer
          </button>
        ) : (
          <button type="button" className="anvil-main" onClick={onExpandToSidePanel}>
            Open All
          </button>
        )
      }
    >
      {error && (
        <p className="anvil-card-error" role="alert">
          {error}
        </p>
      )}

      {showsSession && session ? (
        question ? (
          <>
            <p className="anvil-card-quiet">
              Question {session.currentQuestionIndex + 1} of {session.questions.length}
            </p>
            <h3>{question.title}</h3>
            <p>{question.prompt}</p>
            <label className="anvil-field">
              Your answer
              <textarea rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <p className="anvil-card-quiet">All done. Your answers are saved.</p>
            <button type="button" className="anvil-small" onClick={() => setSession(null)}>
              Another Round
            </button>
          </>
        )
      ) : feature === 'rounds' ? (
        <>
          <DifficultyPills value={difficulty} onChange={setDifficulty} />
          <ul className="anvil-list">
            {rounds.map((round) => (
              <FloatItem
                key={round.id}
                title={round.title}
                facts={[
                  `${round.estimatedDurationMin} min`,
                  round.totalQuestions > 0 && `${round.totalQuestions} questions`,
                ]}
              >
                <p>{round.description}</p>
                <button
                  type="button"
                  className="anvil-small"
                  disabled={isBusy}
                  onClick={() => startRound(round.id)}
                >
                  Start
                </button>
              </FloatItem>
            ))}
          </ul>
        </>
      ) : feature === 'mock' ? (
        <>
          <p className="anvil-card-quiet">Answer real coding questions one by one. Your answers are saved.</p>
          <button
            type="button"
            className="anvil-small"
            disabled={isBusy}
            onClick={() => startRound('round-dsa')}
          >
            Start
          </button>
        </>
      ) : feature === 'resume' ? (
        <>
          {resumeName ? (
            <h3>{resumeName}</h3>
          ) : (
            <p className="anvil-card-quiet">Add your resume to get questions about your own work.</p>
          )}
          <label className="anvil-small">
            {isBusy ? 'Reading…' : resumeName ? 'Change File' : 'Choose File'}
            <input type="file" accept=".pdf,.doc,.docx,.txt" disabled={isBusy} onChange={uploadResume} />
          </label>
        </>
      ) : feature === 'stats' ? (
        history.length === 0 ? (
          <p className="anvil-card-quiet">Nothing here yet. Finish a round first.</p>
        ) : (
          <>
            <p className="anvil-card-big">{history.reduce((sum, h) => sum + (h.answers?.length || 0), 0)}</p>
            <p className="anvil-card-quiet">
              answers in {history.length === 1 ? '1 round' : `${history.length} rounds`}
            </p>
            <ul className="anvil-list">
              {history.map((h) => (
                <FloatItem key={h.id} title={h.roundTitle} facts={[`${h.answers?.length || 0} answered`]} />
              ))}
            </ul>
          </>
        )
      ) : bookmarks.length === 0 ? (
        <p className="anvil-card-quiet">No saved questions yet.</p>
      ) : (
        <ul className="anvil-list">
          {bookmarks.map((bm) => (
            <FloatItem key={bm.id} title={bm.title}>
              {bm.snippet && <p>{bm.snippet}</p>}
            </FloatItem>
          ))}
        </ul>
      )}
    </FloatCard>
  );
};
