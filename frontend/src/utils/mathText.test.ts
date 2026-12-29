import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { isLatex, splitMath } from './mathText';

describe('formulas in text', () => {
  it('finds formulas between dollar signs', () => {
    expect(splitMath('Evaluate $\\int_0^1 x\\,dx$ and $y$.')).toEqual([
      { math: false, text: 'Evaluate ' },
      { math: true, text: '\\int_0^1 x\\,dx', block: false },
      { math: false, text: ' and ' },
      { math: true, text: 'y', block: false },
      { math: false, text: '.' },
    ]);
    expect(
      splitMath('$$a$$ \\[b\\] \\(c\\)')
        .filter((p) => p.math)
        .map((p) => p.text),
    ).toEqual(['a', 'b', 'c']);
  });

  it('leaves prices and plain text alone', () => {
    for (const text of ['It costs $5 and then $10.', 'PATH is $HOME', 'a $ b $ c', '']) {
      expect(splitMath(text).some((p) => p.math)).toBe(false);
    }
  });

  it('tells LaTeX from plain formulas', () => {
    expect(['\\frac{a}{b}', 'x^{2}', 'a_{ij}'].every(isLatex)).toBe(true);
    expect(['TAT = CT - AT', 'x^2 + y_1', 'P(A|B)'].some(isLatex)).toBe(false);
  });

  it('never lets a formula add its own HTML', () => {
    const html = katex.renderToString('\\text{<img src=x onerror=alert(1)>} \\href{javascript:alert(1)}{a}', {
      output: 'mathml',
      throwOnError: false,
    });
    expect(html).not.toContain('<img');
    expect(html).not.toMatch(/href="javascript/);
  });
});
