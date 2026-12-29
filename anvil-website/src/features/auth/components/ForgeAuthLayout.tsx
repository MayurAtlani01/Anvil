import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { FitWord } from '../../../home/FitWord';
import { SparkCanvas } from '../../../home/SparkCanvas';
import { StrikeAnvil } from '../../../home/StrikeAnvil';
import { prefersCalm, setEmbers, strike } from '../../../home/sparks';
import { validatePasswordStrength } from '../services/authService';
import '../../../home/home.css';
import '../auth.css';

export type Mood = 'idle' | 'bad' | 'good';

export interface Stage {
  lead: string;
  word: string;
}

const NOT_LOOKING: Stage = { lead: 'Not looking.', word: 'SHHH.' };

/** Rates a new password as a metal. The rules match validatePasswordStrength. */
export function passwordMetal(password: string): Stage {
  if (!password) return NOT_LOOKING;
  const word = validatePasswordStrength(password) ? 'WEAK.' : password.length < 12 ? 'IRON.' : 'STEEL.';
  return { lead: 'That password is', word };
}

interface ForgeAuthLayoutProps {
  /** Small line above the giant word. */
  lead: string;
  word: string;
  mood: Mood;
  /** Shown while a password field is focused. */
  passwordStage?: Stage;
  onWordClick?: () => void;
  headerPrompt: string;
  headerActionLabel: string;
  onHeaderAction: () => void;
  onLogoClick: () => void;
  children: React.ReactNode;
}

/** Login and sign-up stage: the mascot reacts to the form, and puts on a welding mask for passwords. */
export const ForgeAuthLayout: React.FC<ForgeAuthLayoutProps> = ({
  lead,
  word,
  mood,
  passwordStage = NOT_LOOKING,
  onWordClick,
  headerPrompt,
  headerActionLabel,
  onHeaderAction,
  onLogoClick,
  children,
}) => {
  const anvil = useRef<HTMLDivElement>(null);
  const [onPassword, setOnPassword] = useState(false);
  const masked = onPassword && mood === 'idle';
  const stage = masked ? passwordStage : { lead, word };
  const giant = <FitWord text={stage.word} maxHeight={0.3} />;

  const sparkFromAnvil = (count: number) => {
    const box = anvil.current!.getBoundingClientRect();
    strike(box.left + box.width / 2, box.top + box.height * 0.32, count);
  };

  useEffect(() => {
    setEmbers(true);
    return () => setEmbers(false);
  }, []);

  useEffect(() => {
    if (mood === 'idle') return;
    // On small screens the form can be scrolled past the word that carries the result.
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (mood === 'good') sparkFromAnvil(260);
    if (mood === 'bad' && !prefersCalm()) {
      anvil.current!.animate(
        [0, -16, 16, -12, 12, -6, 0].map((x) => ({ transform: `translateX(${x}px)` })),
        420
      );
    }
  }, [mood]);

  const handleTyping = () => {
    sparkFromAnvil(12);
    if (!prefersCalm()) {
      anvil.current!.animate(
        [{ transform: 'none' }, { transform: 'scale(1.03, 0.94) translateY(3%)' }, { transform: 'none' }],
        130
      );
    }
  };

  return (
    <div className="relative min-h-[100svh] overflow-hidden bg-[#111111] text-[#F5F5F5] flex flex-col">
      <SparkCanvas />
      <div className="forge-heat" />

      <header className="relative z-20 w-full max-w-7xl mx-auto px-5 md:px-12 pt-5 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center gap-2.5 cursor-pointer"
          aria-label="Back to ANVIL home"
        >
          <img src="/icons/a-logo.png" alt="" className="w-8 h-8 rounded-lg bg-[#1D1D1D] border border-[#2A2A2A] p-1" />
          <span className="font-extrabold text-lg tracking-[0.15em]">ANVIL</span>
        </button>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-[#A7A7A7] hidden sm:inline">{headerPrompt}</span>
          <button
            type="button"
            onClick={onHeaderAction}
            className="inline-flex items-center gap-1.5 font-semibold text-[#FF6B5A] hover:text-[#FF7A6A] cursor-pointer"
          >
            {headerActionLabel}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="relative flex-1 flex flex-col px-5 md:px-[5vw] pt-[2vh] pb-8">
        <h1>
          <span className="block text-center font-extrabold tracking-[-0.045em] leading-none whitespace-nowrap text-[min(6vh,9vw,3.5rem)] mb-[1.2vh]">
            {stage.lead}
          </span>
          {/* Fixed height, so the form does not move while the word changes. */}
          <span className="flex items-center h-[min(28svh,29vw)]">
            {onWordClick ? (
              <button type="button" onClick={onWordClick} className="w-full cursor-copy" title="Copy">
                {giant}
              </button>
            ) : (
              giant
            )}
          </span>
        </h1>

        <div className="flex-1 grid content-center md:content-stretch md:grid-cols-2 items-center gap-y-8 gap-x-[6vw] w-full max-w-6xl mx-auto -mt-2 md:mt-0">
          <div ref={anvil} className="relative z-10 justify-self-center w-[min(44vw,22svh)] md:w-[min(34vw,50vh)]">
            <StrikeAnvil className="w-full">
              <span className="welding-mask" data-on={masked} aria-hidden="true">
                <svg viewBox="0 0 120 110">
                  <path d="M14 20Q60-8 106 20L110 62Q104 100 60 108 16 100 10 62Z" fill="#2B2B2B" stroke="#454545" strokeWidth="3" />
                  <rect x="25" y="33" width="70" height="27" rx="6" fill="#0C0C0C" stroke="#FF6B5A" strokeWidth="4" />
                  <path d="M32 39h22l-10 15H32z" fill="#FF6B5A" opacity=".45" />
                  <path d="M46 76h28M50 85h20" stroke="#5A5A5A" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>
            </StrikeAnvil>
          </div>

          <div
            className="relative z-20 w-full max-w-[460px] justify-self-center"
            onInput={handleTyping}
            onFocus={(e) => setOnPassword(e.target instanceof HTMLInputElement && e.target.id.includes('password'))}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setOnPassword(false);
            }}
          >
            {children}
          </div>
        </div>
      </main>
    </div>
  );
};

export const ForgeButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ children, ...props }) => (
  <button
    {...props}
    className="w-full h-14 rounded-2xl bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] active:scale-[0.98] text-[#111111] font-extrabold text-lg inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
  >
    {children}
  </button>
);

export const ForgeNotice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p role="status" className="text-sm text-center text-[#F5F5F5]">
    {children}
  </p>
);
