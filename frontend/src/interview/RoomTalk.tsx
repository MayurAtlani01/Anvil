import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { Button, IconButton } from '@/panel/ui';
import { Interviewer, LiveInterviewError, LiveSession, liveInterview } from '@/services/api/liveInterview';
import { cn } from '@/utils/cn';
import { countFillers, countWords, paceLabel, wordsPerMinute } from './delivery';
import { canListen, listen, speak } from './voice';

const PEOPLE: Record<Interviewer, { name: string; role: string }> = {
  people: { name: 'Meera', role: 'HR' },
  tech: { name: 'Arjun', role: 'Engineer' },
  manager: { name: 'Kavya', role: 'Manager' },
};

const NUDGE_AFTER = 25_000;
const NUDGE_NEW_CHARS = 40;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

type Phase = 'asking' | 'answering' | 'thinking';

export const RoomTalk: React.FC<{ session: LiveSession; onChange: (session: LiveSession) => void }> = ({
  session,
  onChange,
}) => {
  const question = session.questions[session.currentQuestionIndex];
  const brief = session.questions[0].brief!;
  const seats: Interviewer[] = brief.panel ? ['people', 'tech', 'manager'] : ['tech'];
  const lastReply = session.answers[session.answers.length - 1]?.reply || '';

  const [phase, setPhase] = useState<Phase>('asking');
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [nudge, setNudge] = useState('');
  const [error, setError] = useState('');
  const [micOn, setMicOn] = useState(canListen);
  const [soundOn, setSoundOn] = useState(true);
  const [isEnding, setIsEnding] = useState(false);
  const [now, setNow] = useState(Date.now);

  const readyAt = useRef(0);
  const firstWordAt = useRef(0);
  const lastWordAt = useRef(0);
  const wasSpoken = useRef(false);
  const voice = useRef<AbortController | null>(null);
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const say = useCallback((words: string, who: Interviewer) => {
    voice.current?.abort();
    voice.current = new AbortController();
    return soundRef.current ? speak(words, who, voice.current.signal) : Promise.resolve();
  }, []);

  // A new question: ask it, then give the floor.
  useEffect(() => {
    if (!question) return;
    let isCurrent = true;
    setPhase('asking');
    setText('');
    setInterim('');
    setNudge('');
    wasSpoken.current = false;
    firstWordAt.current = 0;
    void say(`${lastReply} ${question.prompt}`.trim(), question.interviewer).then(() => {
      if (!isCurrent) return;
      readyAt.current = Date.now();
      setPhase('answering');
    });
    return () => {
      isCurrent = false;
      voice.current?.abort();
    };
  }, [question?.id]);

  const isListening = phase === 'answering' && micOn && question?.kind === 'talk';
  useEffect(() => {
    if (!isListening) return;
    const heard = (words: string) => {
      if (!words) return;
      firstWordAt.current ||= Date.now();
      lastWordAt.current = Date.now();
      wasSpoken.current = true;
    };
    const stop = listen({
      onFinal: (words) => {
        heard(words);
        setText((before) => `${before} ${words}`.trim());
      },
      onInterim: (words) => {
        heard(words);
        setInterim(words);
      },
      onError: (message) => {
        setError(message);
        setMicOn(false);
      },
    });
    return () => {
      stop();
      setInterim('');
    };
  }, [isListening, question?.id]);

  // While code is written, the interviewer interrupts now and then. The server allows two per task.
  const draft = useRef('');
  draft.current = text;
  useEffect(() => {
    if (phase !== 'answering' || question?.kind !== 'code') return;
    let seen = '';
    let left = 2;
    let isCurrent = true;
    const timer = window.setInterval(async () => {
      if (left === 0 || draft.current.length - seen.length < NUDGE_NEW_CHARS) return;
      seen = draft.current;
      left -= 1;
      const reply = await liveInterview.nudge(session.id, question.id, seen).then((r) => r.reply, () => '');
      if (!isCurrent || !reply) return;
      setNudge(reply);
      void say(reply, question.interviewer);
    }, NUDGE_AFTER);
    return () => {
      isCurrent = false;
      window.clearInterval(timer);
    };
  }, [phase, question?.id]);

  const fullText = `${text} ${interim}`.trim();
  // Up to the last word heard: reading the text again before sending is not slow speech.
  const spokenSeconds = (lastWordAt.current - firstWordAt.current) / 1000;
  const wpm = wasSpoken.current ? wordsPerMinute(countWords(fullText), spokenSeconds) : null;

  const send = async () => {
    if (!question || !fullText || phase !== 'answering') return;
    const end = Date.now();
    const began = firstWordAt.current || end;
    voice.current?.abort();
    setPhase('thinking');
    setError('');
    try {
      onChange(
        await liveInterview.answer(session.id, question.id, fullText.slice(0, 8000), {
          spoken: wasSpoken.current,
          seconds: Math.min(7200, Math.max(0, ((wasSpoken.current ? lastWordAt.current : end) - began) / 1000)),
          startDelay: Math.min(7200, Math.max(0, (began - readyAt.current) / 1000)),
          words: countWords(fullText),
          fillers: countFillers(fullText),
        }),
      );
    } catch (err) {
      if (err instanceof LiveInterviewError && err.kind === 'conflict') {
        // The answer had arrived, only the reply was lost.
        const current = await liveInterview.get(session.id).catch(() => null);
        if (current) return onChange(current);
      }
      setText(fullText);
      setError(err instanceof Error ? err.message : 'Your answer was not sent. Please try again.');
      setPhase('answering');
    }
  };

  const finish = async () => {
    voice.current?.abort();
    setIsEnding(true);
    setError('');
    try {
      onChange(await liveInterview.finish(session.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The report did not arrive. Please try again.');
      setIsEnding(false);
    }
  };

  const isDone = !question;
  const hasFinished = useRef(false);
  useEffect(() => {
    if (!isDone || hasFinished.current) return;
    hasFinished.current = true;
    void finish();
  }, [isDone]);

  if (isDone || isEnding) {
    return (
      <main className="min-h-screen grid place-content-center justify-items-center gap-6 p-6 text-center">
        <div className="room-glow" data-on={isEnding} />
        <h1>
          <span className="block text-2xl font-extrabold tracking-tight">They are</span>
          <span className="big-word room-word block">DECIDING.</span>
        </h1>
        {error && <p role="alert">{error}</p>}
        {!isEnding && (
          <Button kind="main" onClick={() => void finish()}>
            Get My Report
          </Button>
        )}
      </main>
    );
  }

  const isCode = question.kind === 'code';
  return (
    <main className="relative min-h-screen flex flex-col max-w-5xl mx-auto px-6 py-6">
      <div className="room-glow" data-on={phase === 'answering'} />
      <header className="relative flex items-center gap-3 text-sm font-bold text-soft">
        <span className="flex-1 truncate text-ink">{session.roundTitle}</span>
        <span className="tabular-nums">
          {session.currentQuestionIndex + 1} / {session.questions.length}
        </span>
        <span className="tabular-nums">{clock((now - new Date(session.startTime).getTime()) / 1000)}</span>
        <IconButton
          icon={soundOn ? Volume2 : VolumeX}
          label={soundOn ? 'Mute interviewer' : 'Unmute interviewer'}
          onClick={() => {
            if (soundOn) voice.current?.abort();
            setSoundOn(!soundOn);
          }}
        />
        <Button
          className="h-9"
          disabled={session.answers.length === 0 || phase === 'thinking'}
          onClick={() => void finish()}
        >
          End
        </Button>
      </header>

      <section className="relative flex-1 grid content-center gap-8 py-8">
        <ul className="flex gap-7">
          {seats.map((seat) => (
            <li key={seat} className="grid justify-items-center gap-2.5 text-center">
              <span
                className="seat w-16 h-16 rounded-full grid place-items-center bg-card text-xl font-black"
                data-active={seat === question.interviewer}
                data-speaking={seat === question.interviewer && phase === 'asking'}
              >
                {PEOPLE[seat].name[0]}
              </span>
              <span className="text-xs font-bold text-soft">
                {PEOPLE[seat].name}
                <span className="block font-medium text-faint">{PEOPLE[seat].role}</span>
              </span>
            </li>
          ))}
        </ul>
        <div aria-live="polite">
          {lastReply && <p className="mb-3 text-lg text-soft">{lastReply}</p>}
          <h1
            className={cn(
              isCode ? 'text-2xl' : 'text-[clamp(1.5rem,3.4vw,2.6rem)]',
              'leading-tight font-black tracking-[-0.035em]',
            )}
          >
            {question.prompt}
          </h1>
          {nudge && <p className="mt-4 text-lg font-bold text-accent">{nudge}</p>}
        </div>
      </section>

      <section className="relative space-y-3 pb-2">
        <textarea
          aria-label="Your answer"
          rows={isCode ? 9 : 4}
          spellCheck={!isCode}
          readOnly={phase === 'thinking'}
          placeholder={isListening ? 'Listening...' : 'Type your answer'}
          value={isListening && interim ? `${text} ${interim}`.trim() : text}
          onChange={(e) => {
            firstWordAt.current ||= Date.now();
            setText(e.target.value);
          }}
          className={cn(
            'w-full rounded-xl border border-line bg-card p-4 resize-none leading-relaxed text-ink placeholder:text-faint',
            isCode ? 'font-mono text-sm' : 'text-lg',
          )}
        />
        {error && (
          <p role="alert" className="text-sm font-bold text-accent">
            {error}
          </p>
        )}
        <div className="flex items-center gap-3">
          {!isCode && canListen() && (
            <Button
              kind={isListening ? 'main' : 'plain'}
              icon={micOn ? Mic : MicOff}
              className="h-12"
              aria-pressed={micOn}
              onClick={() => {
                setError('');
                setMicOn(!micOn);
              }}
            >
              {micOn ? 'Mic On' : 'Mic Off'}
            </Button>
          )}
          <p className="flex-1 text-sm font-bold text-soft tabular-nums">
            {wasSpoken.current &&
              [wpm && `${wpm} words/min, ${paceLabel(wpm)}`, `${countFillers(fullText)} fillers`].filter(Boolean).join(' · ')}
          </p>
          <Button
            kind="main"
            className="h-12 px-7 text-base"
            iconAfter={phase === 'thinking' ? undefined : ArrowRight}
            disabled={phase !== 'answering' || !fullText}
            onClick={() => void send()}
          >
            {phase === 'thinking' ? <Loader2 className="w-5 h-5 animate-spin" aria-label="Sending" /> : 'Send Answer'}
          </Button>
        </div>
      </section>
    </main>
  );
};
