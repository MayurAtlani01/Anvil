import React, { useEffect, useMemo, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { FitWord } from '../home/FitWord';
import { strike } from '../home/sparks';
import { BrowserMockup } from './BrowserMockup';

const BLUE = '56,189,248';
const GREEN = '52,211,153';

const CARDS = [
  { front: 'PV = nRT', back: 'Ideal gas law' },
  { front: 'v² = u² + 2as', back: 'Motion without time' },
  { front: '∫ eˣ dx', back: 'eˣ + C' },
  { front: 'V = IR', back: "Ohm's law" },
  { front: 'O(log n)', back: 'Binary search' },
];

/** First tap flips the top card, the second throws it to the back of the deck. */
const FormulaDeck: React.FC = () => {
  const [top, setTop] = useState(0);
  const [flipped, setFlipped] = useState(false);

  const handleTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!flipped) {
      const box = e.currentTarget.getBoundingClientRect();
      strike(box.left + box.width / 2, box.top + box.height / 2, 60, BLUE);
    } else {
      setTop((t) => (t + 1) % CARDS.length);
    }
    setFlipped(!flipped);
  };

  return (
    <button
      type="button"
      onClick={handleTap}
      className="deck cursor-pointer"
      aria-label={flipped ? `${CARDS[top].back}. Next card` : `${CARDS[top].front}. Flip card`}
    >
      {CARDS.map((card, i) => {
        const depth = (i - top + CARDS.length) % CARDS.length;
        const side = depth % 2 ? 1 : -1;
        const turn = depth === 0 && flipped ? 180 : 0;
        return (
          <span
            key={card.front}
            className="deck-card"
            style={{
              zIndex: CARDS.length - depth,
              transform: `translate(${side * depth * 9}%, ${depth * -5}%) rotate(${side * depth * 5}deg) scale(${1 - depth * 0.04}) rotateY(${turn}deg)`,
            }}
          >
            <span className="deck-face font-mono font-bold text-3xl sm:text-4xl text-[#F5F5F5]">{card.front}</span>
            <span className="deck-face deck-back font-extrabold text-2xl sm:text-3xl tracking-tight">{card.back}</span>
          </span>
        );
      })}
    </button>
  );
};

const QUESTIONS = ['Reverse a linked list.', 'Tell me about yourself.', 'Design a URL shortener.', 'Why should we hire you?'];
const ANSWER_SECONDS = 60;

/** A visual taste of a mock interview. Nothing is recorded. */
const MockInterview: React.FC = () => {
  const [question, setQuestion] = useState(0);
  const [live, setLive] = useState(false);
  const [left, setLeft] = useState(ANSWER_SECONDS);

  const bars = useMemo(
    () =>
      Array.from({ length: 72 }, (_, i) => ({
        '--h': `${18 + 82 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.37))}%`,
        '--d': `${-((i * 137) % 900)}ms`,
      })) as React.CSSProperties[],
    []
  );

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [live]);

  const handleMic = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (live) {
      setQuestion((q) => (q + 1) % QUESTIONS.length);
    } else {
      const box = e.currentTarget.getBoundingClientRect();
      strike(box.left + box.width / 2, box.top, 60, GREEN);
      setLeft(ANSWER_SECONDS);
    }
    setLive(!live);
  };

  return (
    <div className="w-full flex flex-col items-center gap-[3vh]">
      <p className="px-5 text-center font-extrabold tracking-tight text-3xl sm:text-5xl min-h-[2.2em] sm:min-h-0 flex items-center">
        {QUESTIONS[question]}
      </p>
      <div className="relative w-full h-[20vh] overflow-hidden" aria-hidden="true">
        <div className="wave" data-live={live}>
          {bars.map((style, i) => (
            <i key={i} style={style} />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-5">
        <button
          type="button"
          onClick={handleMic}
          aria-label={live ? 'Finish the answer' : 'Start answering'}
          className="w-16 h-16 rounded-full bg-[#34D399] text-[#111111] flex items-center justify-center cursor-pointer active:scale-90 transition-transform"
        >
          {live ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-7 h-7" />}
        </button>
        <span className="font-mono font-bold text-4xl tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
      </div>
    </div>
  );
};

const MODES = [
  {
    id: 'reading',
    word: 'READ.',
    wordHeight: 0.23,
    // Tall preview, so it sits lower than the other two
    position: 'bottom-[15%] md:bottom-[13%]',
    accent: '#FF6B5A',
    name: 'Reading mode',
    line: 'Highlight, explain, translate or listen to any page.',
    visual: (
      <div className="w-[min(92vw,820px)]">
        <BrowserMockup />
      </div>
    ),
  },
  {
    id: 'exam',
    word: 'REVISE.',
    wordHeight: 0.36,
    position: 'bottom-[26%] md:bottom-[15%]',
    accent: '#38BDF8',
    name: 'Exam mode',
    line: 'Past papers, formulas and revision notes. Tap the card.',
    visual: <FormulaDeck />,
  },
  {
    id: 'interview',
    word: 'CRACK IT.',
    wordHeight: 0.36,
    position: 'bottom-[22%] md:bottom-[15%]',
    accent: '#34D399',
    name: 'Interview mode',
    line: 'Mock interviews, practice rounds and resume analysis.',
    visual: <MockInterview />,
  },
];

export const ThreeModes: React.FC = () => (
  <div id="features" className="mode-stack">
    {MODES.map((mode, i) => (
      <React.Fragment key={mode.id}>
        {/* A stuck panel cannot be scrolled to, so links target a marker at its original position. */}
        <span id={mode.id} className="absolute" style={{ top: `calc(${i} * var(--panel))` }} />
        <section className="mode-panel" aria-label={mode.name}>
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ background: `radial-gradient(ellipse at 50% 110%, ${mode.accent}40, transparent 60%)` }}
          />
          <div className="absolute inset-x-0 top-[11%] px-[5vw]" style={{ '--mode': mode.accent } as React.CSSProperties}>
            <h2>
              <FitWord text={mode.word} maxHeight={mode.wordHeight} className="mode-word" />
            </h2>
          </div>
          <div className={`absolute inset-x-0 flex justify-center ${mode.position}`}>{mode.visual}</div>
          <p className="absolute inset-x-5 bottom-[5%] text-center text-sm sm:text-lg text-[#C9C9C9]">
            <strong className="font-bold" style={{ color: mode.accent }}>
              {mode.name}.
            </strong>{' '}
            {mode.line}
          </p>
        </section>
      </React.Fragment>
    ))}
  </div>
);
