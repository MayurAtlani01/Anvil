import React, { useEffect, useState } from 'react';
import { isLatex, isTall, splitMath } from '@/utils/mathText';

type Render = (latex: string) => string | null;
let render: Render | null = null;
let loading: Promise<void> | null = null;

/** The formula library is big, so it is loaded the first time a formula is shown. */
function loadRenderer(): Promise<void> {
  loading ??= import('katex')
    .then(({ default: katex }) => {
      render = (latex) => {
        try {
          // MathML is drawn by the browser itself, so no fonts or styles are needed. KaTeX escapes all text.
          return katex.renderToString(isTall(latex) ? `\\displaystyle ${latex}` : latex, {
            output: 'mathml',
          });
        } catch {
          return null;
        }
      };
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

const Formula: React.FC<{ latex: string; block?: boolean }> = ({ latex, block }) => {
  const [, setReady] = useState(Boolean(render));
  useEffect(() => {
    if (!render) void loadRenderer().then(() => setReady(Boolean(render)));
  }, []);
  const html = render?.(latex);
  if (!html) return <span>{latex}</span>;
  return (
    <span
      style={{
        display: block ? 'block' : 'inline-block',
        maxWidth: '100%',
        overflowX: 'auto',
        overflowY: 'hidden',
        verticalAlign: 'middle',
        padding: isTall(latex) ? '0.25em 0' : undefined,
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

/** Text whose formulas (LaTeX between $ signs) are shown as real mathematics. */
export const MathText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {splitMath(text).map((part, i) =>
      part.math ? (
        <Formula key={i} latex={part.text} block={part.block} />
      ) : (
        <React.Fragment key={i}>{part.text}</React.Fragment>
      ),
    )}
  </>
);

/** A formula on its own, saved as LaTeX with or without $ signs, or as plain text. */
export const FormulaText: React.FC<{ formula: string }> = ({ formula }) => {
  const parts = splitMath(formula);
  if (parts.some((part) => part.math)) return <MathText text={formula} />;
  return isLatex(formula) ? <Formula latex={formula} block /> : <>{formula}</>;
};
