import React, { useRef, useState } from 'react';
import { prefersCalm, strike } from './sparks';

interface StrikeAnvilProps {
  onStrike?: () => void;
  className?: string;
  /** Drawn on top of the mascot. */
  children?: React.ReactNode;
}

/** The mascot. A hammer follows the pointer over it, and every click lands a blow. */
export const StrikeAnvil: React.FC<StrikeAnvilProps> = ({ onStrike, className = '', children }) => {
  const root = useRef<HTMLButtonElement>(null);
  const hammer = useRef<HTMLSpanElement>(null);
  const [blow, setBlow] = useState(0);

  const handleMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || !root.current || !hammer.current) return;
    const box = root.current.getBoundingClientRect();
    hammer.current.style.left = `${e.clientX - box.left}px`;
    hammer.current.style.top = `${e.clientY - box.top}px`;
  };

  const handleClick = () => {
    const box = root.current!.getBoundingClientRect();
    strike(box.left + box.width / 2, box.top + box.height * 0.32, 130);
    setBlow((n) => n + 1);
    onStrike?.();
    if (!prefersCalm()) {
      root.current!.closest('section')?.animate(
        [
          { transform: 'none' },
          { transform: 'translate(-6px, 5px)' },
          { transform: 'translate(6px, -4px)' },
          { transform: 'translate(-3px, 2px)' },
          { transform: 'none' },
        ],
        280
      );
    }
  };

  return (
    <button
      ref={root}
      type="button"
      onClick={handleClick}
      onPointerEnter={handleMove}
      onPointerMove={handleMove}
      aria-label="Strike the anvil"
      className={`forge-anvil ${className}`}
    >
      <img key={blow} src="/mascot.png" alt="" draggable={false} className={blow ? 'forge-squash' : ''} />
      {children}
      <span ref={hammer} aria-hidden="true" className="forge-hammer">
        <svg key={blow} viewBox="0 0 100 100" className={blow ? 'forge-swing' : ''}>
          <rect x="46" y="34" width="11" height="62" rx="5" fill="#8A5A3C" />
          <rect x="46" y="72" width="11" height="24" rx="5" fill="#FF6B5A" />
          <path d="M20 12h50l12 6v18l-12 6H20z" fill="#3A3A3A" />
          <path d="M20 12h9v30h-9z" fill="#FF6B5A" />
          <path d="M29 12h41l12 6v3H29z" fill="#5A5A5A" />
        </svg>
      </span>
    </button>
  );
};
