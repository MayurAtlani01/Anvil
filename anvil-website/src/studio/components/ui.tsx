import React from 'react';
import { FitWord } from '@/home/FitWord';

/** The Studio's building blocks, in the main website's colours. */

export const INPUT =
  'w-full h-12 rounded-2xl bg-[#1B1B1B] border border-[#2A2A2A] px-4 text-sm text-[#F5F5F5] placeholder:text-[#737373] focus:outline-none focus:border-[#FF6B5A] transition-colors';

const BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-full font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: 'primary' | 'plain' | 'quiet';
  big?: boolean;
};

export const Button: React.FC<ButtonProps> = ({ look = 'primary', big, className = '', ...props }) => {
  const looks = {
    primary: 'bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] shadow-coral',
    plain: 'bg-[#1D1D1D] hover:bg-[#252525] border border-[#2A2A2A] text-[#F5F5F5]',
    quiet: 'text-[#FF6B5A] hover:text-[#FF7A6A]',
  };
  const size = look === 'quiet' ? 'text-sm' : big ? 'h-14 px-8 text-lg' : 'h-11 px-5 text-sm';
  return <button type="button" {...props} className={`${BUTTON} ${looks[look]} ${size} ${className}`} />;
};

/** A small round button that is only an icon, so its title says what it does. */
export const IconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { title: string }> = ({
  className = '',
  ...props
}) => (
  <button
    type="button"
    aria-label={props.title}
    {...props}
    className={`w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-full text-[#A7A7A7] hover:text-[#F5F5F5] hover:bg-[#252525] transition cursor-pointer disabled:opacity-40 ${className}`}
  />
);

export const Panel: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <section className={`rounded-3xl bg-[#1B1B1B]/80 border border-[#2A2A2A] p-5 sm:p-6 ${className}`}>{children}</section>
);

/** A page title in the website's voice: a quiet line, then one loud word. */
export const Title: React.FC<{ lead: string; word: string; children?: React.ReactNode }> = ({ lead, word, children }) => (
  <header className="no-print">
    <h1 className="font-black tracking-[-0.05em] leading-[0.95] text-5xl sm:text-7xl">
      <span className="text-[#F5F5F5]">{lead} </span>
      <span className="text-[#FF6B5A]">{word}</span>
    </h1>
    {children && <p className="mt-3 text-[#A7A7A7]">{children}</p>}
  </header>
);

export const H2: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="font-extrabold tracking-tight text-lg text-[#F5F5F5]">{children}</h2>
);

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block space-y-1.5">
    <span className="block text-sm font-semibold text-[#A7A7A7]">{label}</span>
    {children}
  </label>
);

export const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`h-11 px-5 rounded-full border text-sm font-semibold transition cursor-pointer ${
      on
        ? 'bg-[#FF6B5A] border-[#FF6B5A] text-[#111111]'
        : 'bg-[#1D1D1D] border-[#2A2A2A] text-[#C9C9C9] hover:border-[#FF6B5A]/60'
    }`}
  >
    {children}
  </button>
);

/** Settings most people never need. */
export const More: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <details className="group">
    <summary className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#A7A7A7] hover:text-[#F5F5F5] cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
      <span className="text-[#FF6B5A] transition-transform group-open:rotate-45">+</span>
      {label}
    </summary>
    <div className="pt-4 space-y-4">{children}</div>
  </details>
);

export const Notice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="no-print rounded-2xl bg-[#FF6B5A]/10 border border-[#FF6B5A]/40 px-4 py-3 text-sm text-[#F5F5F5]">
    {children}
  </div>
);

export const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="rounded-3xl border border-dashed border-[#2A2A2A] p-8 text-center text-[#A7A7A7]">{children}</p>
);

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div
    className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    onClick={(e) => e.target === e.currentTarget && onClose()}
    onKeyDown={(e) => e.key === 'Escape' && onClose()}
  >
    <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-[#1B1B1B] border border-[#2A2A2A] shadow-card p-6 space-y-5">
      <h2 className="font-extrabold tracking-tight text-xl">{title}</h2>
      {children}
    </div>
  </div>
);

/** Shown while the AI works, which can take up to a minute or two. */
export const Working: React.FC<{ lead: string; word: string }> = ({ lead, word }) => (
  <div role="status" className="py-[8vh] text-center">
    <p className="font-extrabold tracking-[-0.045em] text-2xl sm:text-4xl">{lead}</p>
    <div className="animate-pulse">
      <FitWord text={word} maxHeight={0.28} />
    </div>
    <p className="mt-4 text-[#A7A7A7]">This can take a minute. Keep this page open.</p>
  </div>
);
