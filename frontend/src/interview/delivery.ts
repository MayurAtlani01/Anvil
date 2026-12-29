/** How an answer sounded: pace, pauses and filler words. */
import type { Delivery } from '@/services/api/liveInterview';

const FILLERS = /\b(u+m+|u+h+|e+r+m*|h+m+|basically|actually|literally|you know|i mean|matlab)\b/gi;

export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;
export const countFillers = (text: string) => text.match(FILLERS)?.length ?? 0;

export function wordsPerMinute(words: number, seconds: number): number | null {
  // Too short to say anything about the pace.
  return seconds < 5 || words < 5 ? null : Math.round((words / seconds) * 60);
}

export function paceLabel(wpm: number): string {
  if (wpm < 95) return 'slow';
  return wpm > 170 ? 'fast' : 'good pace';
}

/** One line about all spoken answers, or null when everything was typed. */
export function summarise(deliveries: Delivery[]) {
  const spoken = deliveries.filter((d) => d?.spoken);
  if (spoken.length === 0) return null;
  const sum = (pick: (d: Delivery) => number) => spoken.reduce((total, d) => total + pick(d), 0);
  return {
    wpm: wordsPerMinute(sum((d) => d.words), sum((d) => d.seconds)),
    fillers: sum((d) => d.fillers),
    startDelay: Math.round(sum((d) => d.startDelay) / spoken.length),
  };
}
