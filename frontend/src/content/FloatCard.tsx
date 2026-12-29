import React from 'react';
import { Loader2, X } from 'lucide-react';
import { MathText } from '@/components/MathText';

/** The one card shape ANVIL opens on web pages. Its styles are in content.css. */
export const FloatCard = React.forwardRef<
  HTMLDivElement,
  {
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    tools?: React.ReactNode;
    footer?: React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
  }
>(({ title, onClose, children, tools, footer, className = 'anvil-card-docked', style }, ref) => (
  <div
    ref={ref}
    className={`anvil-card ${className}`}
    role="dialog"
    aria-label={title}
    style={style}
    onMouseDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => {
      // The page's own shortcuts must not react to typing here.
      e.stopPropagation();
      if (e.key === 'Escape') onClose();
    }}
  >
    <div className="anvil-card-head">
      <h2>{title}</h2>
      {tools}
      <button type="button" className="anvil-card-x" aria-label="Close" onClick={onClose}>
        <X size={16} />
      </button>
    </div>
    <div className="anvil-card-scroll">{children}</div>
    {footer && <div className="anvil-card-foot">{footer}</div>}
  </div>
));

export const FloatLoading: React.FC<{ label: string }> = ({ label }) => (
  <p className="anvil-card-quiet anvil-card-loading" role="status">
    <Loader2 size={16} className="anvil-spin" />
    {label}
  </p>
);

/** A saved thing in a card: its name, a quiet line under it, and more below if needed. */
export const FloatItem: React.FC<{
  title: string;
  facts?: Array<string | number | false | null | undefined>;
  children?: React.ReactNode;
}> = ({ title, facts = [], children }) => {
  const line = facts.filter(Boolean).join(' · ');
  return (
    <li>
      <strong>
        <MathText text={title} />
      </strong>
      {line && <small>{line}</small>}
      {children}
    </li>
  );
};
