import { describe, expect, it } from 'vitest';
import { countFillers, paceLabel, summarise, wordsPerMinute } from './delivery';

const spoken = (extra = {}) => ({ spoken: true, seconds: 30, startDelay: 2, words: 60, fillers: 1, ...extra });

describe('delivery', () => {
  it('counts filler words, but not words that contain one', () => {
    expect(countFillers('Umm, so basically I uhh used Redis, you know')).toBe(4);
    expect(countFillers('The summer album is actuallyish human')).toBe(0);
  });

  it('says nothing about the pace of a very short answer', () => {
    expect(wordsPerMinute(3, 2)).toBeNull();
    expect(wordsPerMinute(60, 30)).toBe(120);
    expect([80, 130, 200].map(paceLabel)).toEqual(['slow', 'good pace', 'fast']);
  });

  it('leaves typed answers out', () => {
    expect(summarise([spoken({ spoken: false })])).toBeNull();
    expect(summarise([spoken(), spoken({ startDelay: 4 }), spoken({ spoken: false, words: 999 })])).toEqual({
      wpm: 120,
      fillers: 2,
      startDelay: 3,
    });
  });
});
