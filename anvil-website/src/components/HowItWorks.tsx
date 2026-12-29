import React, { useEffect, useRef, useState } from 'react';

const STEPS = ['Install it.', 'Open any page.', 'Pick a mode.'];

export const HowItWorks: React.FC = () => {
  const list = useRef<HTMLOListElement>(null);
  const [hot, setHot] = useState<boolean[]>(STEPS.map(() => false));

  useEffect(() => {
    const items = Array.from(list.current!.children);
    const observer = new IntersectionObserver(
      (entries) =>
        setHot((prev) => {
          const next = [...prev];
          for (const entry of entries) {
            // Stay lit once passed; cool down again only when scrolled back below the line.
            next[items.indexOf(entry.target)] = entry.isIntersecting || entry.boundingClientRect.top < 0;
          }
          return next;
        }),
      { rootMargin: '0px 0px -38% 0px' }
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id="how-it-works"
      aria-label="How it works"
      className="relative z-10 bg-[#111111] border-t border-[#2A2A2A] px-[5vw] py-[18vh]"
    >
      <ol ref={list} className="space-y-[2vh]">
        {STEPS.map((step, i) => (
          <li
            key={step}
            data-hot={hot[i]}
            className="step-line font-black tracking-[-0.055em] leading-[0.98] text-[clamp(2.6rem,11vw,10.5rem)]"
          >
            <b className="mr-[0.12em]">{i + 1}</b>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
};
