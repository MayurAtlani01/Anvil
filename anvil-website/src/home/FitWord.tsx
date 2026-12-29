import React, { useLayoutEffect, useRef } from 'react';

interface FitWordProps {
  text: string;
  /** Tallest the word may get, as a share of the viewport height. */
  maxHeight?: number;
  className?: string;
}

/** One word set as large as the available width allows. */
export const FitWord: React.FC<FitWordProps> = ({ text, maxHeight = 0.42, className = '' }) => {
  const box = useRef<HTMLSpanElement>(null);
  const word = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const fit = () => {
      if (!box.current || !word.current) return;
      word.current.style.fontSize = '100px';
      const size = (box.current.clientWidth / word.current.offsetWidth) * 100;
      word.current.style.fontSize = `${Math.min(size, window.innerHeight * maxHeight)}px`;
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text, maxHeight]);

  return (
    <span ref={box} className="block w-full text-center">
      {/* The key restarts the strike animation whenever the word changes. */}
      <span key={text} ref={word} className={`forge-word ${className}`}>
        {text}
      </span>
    </span>
  );
};
