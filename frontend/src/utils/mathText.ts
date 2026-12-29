export interface TextPart {
  math: boolean;
  text: string;
  /** Shown on a line of its own. */
  block?: boolean;
}

// $$..$$, \[..\], \(..\) and $..$. A single $ only counts with no space inside it and no digit after it, so
// "$5 and $10" stays text.
const MATH =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/g;

export function splitMath(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(MATH)) {
    if (match.index > end) parts.push({ math: false, text: text.slice(end, match.index) });
    const block = match[1] ?? match[2];
    parts.push({ math: true, text: (block ?? match[3] ?? match[4]).trim(), block: block !== undefined });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ math: false, text: text.slice(end) });
  return parts;
}

/** A saved formula is either plain ("TAT = CT - AT") or LaTeX ("\frac{a}{b}", "x^{2}"). */
export function isLatex(formula: string): boolean {
  return /\\[a-zA-Z]+|[\^_]\{/.test(formula);
}

/** Fractions, sums and matrices need full height, also inside a sentence. */
export function isTall(latex: string): boolean {
  return /\\(?:d?frac|sum|prod|int|iint|oint|lim|begin|binom)\b/.test(latex);
}
