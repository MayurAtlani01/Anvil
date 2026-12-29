import React, { useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { Button, Card } from '@/panel/ui';
import { LiveSession, liveInterview } from '@/services/api/liveInterview';
import { paceLabel, summarise, wordsPerMinute } from './delivery';
import { getSavedResume } from './jobPage';

export const RoomReport: React.FC<{ session: LiveSession; onRepeat: (session: LiveSession) => void }> = ({
  session,
  onRepeat,
}) => {
  const report = session.overallFeedback!;
  const { previous } = report;
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState('');
  const voice = summarise(session.answers.map((a) => a.delivery));
  const change = previous ? report.totalScore - previous.totalScore : 0;

  const repeat = async () => {
    setIsStarting(true);
    setError('');
    try {
      onRepeat(await liveInterview.repeat(session, (await getSavedResume())?.text ?? ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Please try again.');
      setIsStarting(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-6 py-10 space-y-10">
      <header>
        <p className="text-xl font-extrabold tracking-tight">{session.roundTitle}</p>
        <h1 className="big-word room-word whitespace-nowrap">{report.hired ? 'HIRED.' : 'NOT YET.'}</h1>
        <p className="mt-3 text-2xl font-extrabold tracking-tight">
          {report.totalScore}% ready.{' '}
          <span className="text-soft">
            {!report.hired && `${report.hireScore - report.totalScore} more to get hired. `}
            {previous && `${change > 0 ? '+' : ''}${change} since last time.`}
          </span>
        </p>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-soft">{report.summary}</p>
        <Button
          kind="main"
          icon={RotateCcw}
          className="mt-6 h-12 px-6 text-base"
          disabled={isStarting}
          onClick={() => void repeat()}
        >
          {isStarting ? 'Preparing Questions...' : 'Beat This Score'}
        </Button>
        {error && (
          <p role="alert" className="mt-3 text-sm font-bold text-accent">
            {error}
          </p>
        )}
      </header>

      <div className="grid md:grid-cols-2 gap-4">
        <Card className="space-y-4 p-6 md:row-span-2">
          <h2 className="text-lg font-extrabold">Skills</h2>
          {report.skills.map((skill) => {
            const before = previous?.skills.find((s) => s.name === skill.name);
            return (
              <div key={skill.name}>
                <p className="flex justify-between gap-3 mb-1.5 text-sm font-bold">
                  <span className="first-letter:uppercase inline-block">{skill.name}</span>
                  <span className="tabular-nums">{skill.score}</span>
                </p>
                <div className="score-bar">
                  <i style={{ width: `${skill.score}%` }} />
                  {before && <b style={{ left: `calc(${before.score}% - 1px)` }} title={`Last time: ${before.score}`} />}
                </div>
              </div>
            );
          })}
          {previous && <p className="text-xs text-faint">The line shows your last attempt.</p>}
          {voice && (
            <p className="pt-1 text-sm text-soft">
              {[
                voice.wpm && `${voice.wpm} words/min, ${paceLabel(voice.wpm)}`,
                `${voice.fillers} fillers`,
                `${voice.startDelay}s before you start`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </Card>
        <Points title="Why" items={report.strengths} />
        <Points title="Practise next" items={report.focusAreas} />
      </div>

      <section>
        <h2 className="mb-4 text-2xl font-black tracking-tight">Replay</h2>
        <ol className="space-y-3">
          {session.questions.map((question, index) => {
            const answer = session.answers.find((a) => a.questionId === question.id);
            const feedback = answer?.feedback;
            const wpm = answer?.delivery.spoken
              ? wordsPerMinute(answer.delivery.words, answer.delivery.seconds)
              : null;
            return (
              <li key={question.id}>
                <details className="group rounded-xl border border-line bg-card">
                  <summary className="flex items-start gap-4 p-5 cursor-pointer list-none">
                    <span className="w-10 shrink-0 text-xl font-black text-accent tabular-nums">
                      {feedback?.score ?? '–'}
                    </span>
                    <span className="flex-1 text-base font-bold leading-snug">
                      {question.prompt}
                      {feedback?.keyTakeaway && (
                        <span className="block mt-1 text-sm font-medium text-soft">{feedback.keyTakeaway}</span>
                      )}
                    </span>
                    <ChevronDown className="w-4 h-4 mt-1 text-soft transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="px-5 pb-5 pl-[4.75rem] space-y-4 text-sm leading-relaxed">
                    {answer ? (
                      <Part title="You said">
                        <span className={question.kind === 'code' ? 'font-mono whitespace-pre-wrap' : ''}>
                          {answer.answerText}
                        </span>
                        {wpm && <span className="block mt-1 text-faint">{`${wpm} words/min, ${answer.delivery.fillers} fillers`}</span>}
                      </Part>
                    ) : (
                      <p className="text-soft">Not answered, counts as 0.</p>
                    )}
                    {feedback?.strengths.length ? <Part title="Worked">{feedback.strengths.join(' ')}</Part> : null}
                    {feedback?.improvements.length ? <Part title="Missing">{feedback.improvements.join(' ')}</Part> : null}
                    {feedback?.suggestedAnswerSnippet && (
                      <Part title="Stronger">
                        <span className="whitespace-pre-wrap">{feedback.suggestedAnswerSnippet}</span>
                      </Part>
                    )}
                  </div>
                </details>
                <span className="sr-only">Question {index + 1}</span>
              </li>
            );
          })}
        </ol>
        <p className="mt-6 text-xs text-faint">Practice only. An AI judged this, not the company.</p>
      </section>
    </main>
  );
};

const Points: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <Card className="p-6">
    <h2 className="text-lg font-extrabold">{title}</h2>
    <ul className="mt-2 space-y-2 text-sm leading-relaxed text-soft">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </Card>
);

const Part: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <h3 className="font-extrabold text-accent">{title}</h3>
    <div className="text-ink">{children}</div>
  </div>
);
