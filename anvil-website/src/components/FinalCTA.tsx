import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { FitWord } from '../home/FitWord';
import { StrikeAnvil } from '../home/StrikeAnvil';

interface FinalCTAProps {
  onGetAnvil: () => void;
}

const WORDS = ['HOT.', 'HOTTER.', 'MELTING.'];

export const FinalCTA: React.FC<FinalCTAProps> = ({ onGetAnvil }) => {
  const [index, setIndex] = useState(0);

  return (
    <section className="relative z-10 h-[100svh] min-h-[640px] overflow-hidden bg-[#111111]">
      <div className="forge-heat" />
      <h2 className="absolute inset-x-0 top-[14%] px-[5vw]">
        <span className="block text-center font-extrabold tracking-[-0.045em] leading-none text-[min(8vh,10.5vw,4.75rem)] whitespace-nowrap mb-[2vh]">
          Strike while it&rsquo;s
        </span>
        <FitWord text={WORDS[index]} maxHeight={0.4} />
      </h2>
      <StrikeAnvil
        onStrike={() => setIndex((i) => (i + 1) % WORDS.length)}
        className="!absolute left-1/2 -translate-x-1/2 bottom-[18%] w-[min(60vw,40vh)] z-10"
      />
      <div className="absolute z-20 inset-x-5 bottom-[6%] flex justify-center">
        <button
          type="button"
          onClick={onGetAnvil}
          className="w-full sm:w-auto justify-center inline-flex items-center gap-3 px-9 py-4 rounded-full bg-[#FF6B5A] hover:bg-[#FF7A6A] active:bg-[#FF5A48] text-[#111111] font-extrabold text-lg transition-colors shadow-coral cursor-pointer"
        >
          Get Anvil for Chrome
          <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
};
