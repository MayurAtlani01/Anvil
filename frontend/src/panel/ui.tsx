import React from 'react';
import { ArrowLeft, LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

/** The building blocks every page of the side panel is made of. */

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'main' | 'plain' | 'quiet';
  icon?: LucideIcon;
  iconAfter?: LucideIcon;
  wide?: boolean;
};

const BUTTON_KINDS = {
  main: 'bg-accent text-on-accent font-extrabold hover:brightness-110',
  plain: 'bg-card text-ink border border-line font-bold hover:border-accent',
  quiet: 'text-soft font-bold hover:text-ink',
};

export const Button: React.FC<ButtonProps> = ({
  kind = 'plain',
  icon: Icon,
  iconAfter: IconAfter,
  wide,
  className,
  children,
  ...rest
}) => (
  <button
    type="button"
    className={cn(
      'inline-flex items-center justify-center gap-2 rounded-full px-4 h-10 text-sm transition disabled:opacity-40 disabled:pointer-events-none',
      BUTTON_KINDS[kind],
      wide && 'w-full h-12 text-base',
      className,
    )}
    {...rest}
  >
    {Icon && <Icon className="w-4 h-4 shrink-0" />}
    {children}
    {IconAfter && <IconAfter className="w-4 h-4 shrink-0" />}
  </button>
);

type IconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  label: string;
  on?: boolean;
};

export const IconButton: React.FC<IconButtonProps> = ({ icon: Icon, label, on, className, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={cn(
      'w-9 h-9 grid place-items-center rounded-full shrink-0 transition hover:bg-raised disabled:opacity-40',
      on ? 'text-accent' : 'text-soft hover:text-ink',
      className,
    )}
    {...rest}
  >
    <Icon className={cn('w-[1.125rem] h-[1.125rem]', on && 'fill-current')} />
  </button>
);

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...rest }) => (
  <div className={cn('rounded-xl border border-line bg-card p-4', className)} {...rest} />
);

interface TileProps {
  icon: LucideIcon;
  label: string;
  note?: string | number;
  on?: boolean;
  onClick: () => void;
}

export const Tile: React.FC<TileProps> = ({ icon: Icon, label, note, on, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="rounded-xl border border-line bg-card p-3.5 text-left transition hover:border-accent min-w-0"
  >
    <span className="flex items-start justify-between gap-1 h-7">
      <Icon className="w-5 h-5 text-accent shrink-0" />
      {note !== undefined && (
        <span className={cn('text-xs font-bold whitespace-nowrap', on ? 'text-accent' : 'text-faint')}>
          {note}
        </span>
      )}
    </span>
    <span className="block mt-1 text-sm font-bold text-ink truncate">{label}</span>
  </button>
);

/** A page inside a mode: the way back, one big title, then its content. */
export const Page: React.FC<{
  title: string;
  accent: string;
  onBack: () => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, accent, onBack, action, children }) => (
  <div className="px-4 pb-6">
    <div className="flex items-center justify-between min-h-[2.5rem]">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-2 -ml-1 px-1 h-9 text-sm font-bold text-soft hover:text-ink"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>
      {action}
    </div>
    <h1 className="mt-1 mb-4 text-[2rem] leading-none font-black tracking-[-0.045em] text-ink">
      {title} <span className="text-accent">{accent}</span>
    </h1>
    {children}
  </div>
);

export const Chips = <T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
}) => (
  <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4" role="group" aria-label={label}>
    {options.map((o) => (
      <button
        key={o.id}
        type="button"
        aria-pressed={value === o.id}
        onClick={() => onChange(o.id)}
        className={cn(
          'px-3.5 h-8 rounded-full text-xs font-bold whitespace-nowrap border transition',
          value === o.id ? 'bg-ink text-canvas border-ink' : 'text-soft border-line hover:text-ink',
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export const Empty: React.FC<{ title: string; hint?: string; children?: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <div className="py-10 text-center">
    <p className="text-lg font-extrabold text-ink tracking-tight">{title}</p>
    {hint && <p className="mt-1 text-sm text-soft">{hint}</p>}
    {children && <div className="mt-5">{children}</div>}
  </div>
);

export const Switch: React.FC<{ on: boolean; label: string; onChange: (on: boolean) => void }> = ({
  on,
  label,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => onChange(!on)}
    className="w-full flex items-center justify-between h-11 text-sm font-bold text-ink"
  >
    {label}
    <span className={cn('relative w-10 h-6 rounded-full transition', on ? 'bg-accent' : 'bg-zinc-500')}>
      <span
        className={cn(
          'absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition',
          on && 'translate-x-4',
        )}
      />
    </span>
  </button>
);

const FIELD = 'w-full rounded-xl border border-line bg-raised px-3.5 text-sm text-ink placeholder:text-faint';

/** The same look for fields inside larger forms. */
export const labelClass = 'block min-w-0 text-xs font-bold text-soft';
export const fieldClass = cn(FIELD, 'mt-1.5 py-2.5 font-medium disabled:opacity-50');

export const TextField: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label: string }> = ({
  label,
  className,
  ...rest
}) => (
  <label className="block text-xs font-bold text-soft">
    {label}
    <input className={cn(FIELD, 'mt-1.5 h-11 font-medium', className)} {...rest} />
  </label>
);

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }> = ({
  label,
  className,
  ...rest
}) => (
  <label className="block text-xs font-bold text-soft">
    {label}
    <textarea
      className={cn(FIELD, 'mt-1.5 py-3 font-medium resize-none leading-relaxed', className)}
      {...rest}
    />
  </label>
);

export const SelectField: React.FC<React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }> = ({
  label,
  className,
  ...rest
}) => (
  <label className="block min-w-0 text-xs font-bold text-soft">
    {label}
    <select className={cn(FIELD, 'mt-1.5 h-11 font-medium disabled:opacity-50', className)} {...rest} />
  </label>
);

/** The top of every Home: a short line and one huge word. */
export const Headline: React.FC<{ lead: string; word: string }> = ({ lead, word }) => (
  <h1 className="pt-3">
    <span className="block text-xl font-extrabold tracking-tight text-ink">{lead}</span>
    <span className="big-word block whitespace-nowrap">{word}</span>
  </h1>
);
