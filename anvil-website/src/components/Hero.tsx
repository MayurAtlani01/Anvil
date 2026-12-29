import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { FitWord } from '../home/FitWord';
import { StrikeAnvil } from '../home/StrikeAnvil';
import { setEmbers } from '../home/sparks';

interface HeroProps {
  onGetAnvil: () => void;
}

const WORDS = ['SHARPER.', 'READ.', 'REVISE.', 'CRACK IT.'];

export const Hero: React.FC<HeroProps> = ({ onGetAnvil }) => {
  const root = useRef<HTMLElement>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setEmbers(entry.isIntersecting));
    observer.observe(root.current!);
    return () => {
      observer.disconnect();
      setEmbers(false);
    };
  }, []);

  return (
    <section ref={root} className="relative h-[100svh] min-h-[640px] overflow-hidden">
      <div className="forge-heat" />

      <h1 className="absolute inset-x-0 top-[17%] md:top-[15%] px-[5vw] font-black">
        <span className="block text-center font-extrabold tracking-[-0.045em] leading-none text-[min(8.4vh,12vw,5rem)] whitespace-nowrap mb-[2.5vh]">
          Your browser.
        </span>
        <FitWord text={WORDS[index]} />
      </h1>

      <StrikeAnvil
        onStrike={() => setIndex((i) => (i + 1) % WORDS.length)}
        className="!absolute left-1/2 -translate-x-1/2 bottom-[19%] md:bottom-[5%] w-[min(66vw,46vh)] md:w-[min(38vw,54vh)] z-10"
      />

      <p
        aria-hidden="true"
        className="absolute z-10 right-[6vw] md:right-[13vw] bottom-[47%] md:bottom-[30%] font-handwritten font-bold text-[#FF6B5A] text-2xl md:text-4xl leading-none -rotate-6 pointer-events-none"
      >
        hit me
        <br />
        &#8601;
      </p>

      <div className="absolute z-20 inset-x-5 md:inset-x-auto md:left-[5vw] bottom-[6%] md:bottom-[11%]">
        <button
          type="button"
          onClick={onGetAnvil}
          className="w-full md:w-auto justify-center inline-flex items-center gap-3 px-8 py-4 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] font-extrabold text-lg transition-colors shadow-coral cursor-pointer"
        >
          Get Anvil
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
};
