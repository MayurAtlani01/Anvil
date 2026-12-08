import { SyllabusSubject } from '@/types';

export interface SyllabusSuggestion {
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  confidence: 'high' | 'medium' | 'none';
  reason?: string;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantTokens(value: string): string[] {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'that',
    'this',
    'into',
    'chapter',
    'unit',
    'module',
    'part',
    'introduction',
    'overview',
    'notes',
    'study',
    'exam',
  ]);
  return normalizeText(value)
    .split(' ')
    .filter((w) => w.length >= 3 && !stopWords.has(w));
}

function scorePhraseMatch(
  phrase: string,
  haystackNorm: string,
  haystackTokens: Set<string>
): number {
  const phraseNorm = normalizeText(phrase);
  if (!phraseNorm || phraseNorm.length < 2) return 0;

  // Exact phrase match inside text or title is a strong signal
  const paddedHaystack = ` ${haystackNorm} `;
  if (paddedHaystack.includes(` ${phraseNorm} `)) {
    return phraseNorm.split(' ').length >= 2 ? 12 : 8;
  }

  const tokens = significantTokens(phrase);
  if (tokens.length === 0) return 0;

  let hitCount = 0;
  for (const tok of tokens) {
    if (haystackTokens.has(tok)) hitCount++;
  }

  if (hitCount === 0) return 0;
  const ratio = hitCount / tokens.length;
  if (ratio >= 0.75) return 7;
  if (hitCount >= 2 || ratio >= 0.5) return 4;
  return 1;
}

/**
 * Suggests a Syllabus Subject and Chapter ID from captured webpage text/title.
 * Never guesses randomly: returns confidence === 'none' when uncertain so the UI
 * can show suggestions transparently and always let the user correct them.
 */
export function suggestSyllabusMatch(
  syllabusSubjects: SyllabusSubject[],
  capture: { text?: string; title?: string; url?: string } | null | undefined
): SyllabusSuggestion {
  if (!capture || syllabusSubjects.length === 0) {
    return { confidence: 'none' };
  }

  const combinedSource = `${capture.title || ''} ${(capture.text || '').slice(0, 2500)}`.trim();
  const haystackNorm = normalizeText(combinedSource);
  if (!haystackNorm) {
    return { confidence: 'none' };
  }
  const haystackTokens = new Set(haystackNorm.split(' ').filter(Boolean));

  let bestScore = 0;
  let bestSubject: SyllabusSubject | undefined;
  let bestChapterId: string | undefined;
  let bestChapterTitle: string | undefined;
  let bestReason: string | undefined;

  for (const sub of syllabusSubjects) {
    let subScore = scorePhraseMatch(sub.name, haystackNorm, haystackTokens);
    if (sub.code && haystackNorm.includes(normalizeText(sub.code))) {
      subScore += 10;
    }

    let topChapterScore = 0;
    let topChapterId: string | undefined;
    let topChapterTitle: string | undefined;
    let topicHitTitle: string | undefined;

    for (const ch of sub.chapters) {
      let chScore = scorePhraseMatch(ch.title, haystackNorm, haystackTokens);
      let matchedTopic: string | undefined;

      for (const top of ch.topics) {
        const tScore = scorePhraseMatch(top.title, haystackNorm, haystackTokens);
        if (tScore > 0) {
          chScore += Math.min(8, tScore);
          if (!matchedTopic && tScore >= 4) {
            matchedTopic = top.title;
          }
        }
      }

      if (chScore > topChapterScore) {
        topChapterScore = chScore;
        topChapterId = ch.id;
        topChapterTitle = ch.title;
        topicHitTitle = matchedTopic;
      }
    }

    const totalScore = subScore + topChapterScore;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestSubject = sub;
      if (topChapterScore >= 4) {
        bestChapterId = topChapterId;
        bestChapterTitle = topChapterTitle;
        bestReason = topicHitTitle
          ? `Matched topic "${topicHitTitle}" in ${sub.name}`
          : `Matched chapter "${topChapterTitle}" in ${sub.name}`;
      } else {
        bestChapterId = undefined;
        bestChapterTitle = undefined;
        bestReason = `Matched subject "${sub.name}"`;
      }
    }
  }

  if (!bestSubject || bestScore < 4) {
    return { confidence: 'none' };
  }

  return {
    subjectId: bestSubject.id,
    subjectName: bestSubject.name,
    chapterId: bestChapterId,
    chapterTitle: bestChapterTitle,
    confidence: bestScore >= 10 ? 'high' : 'medium',
    reason: bestReason,
  };
}
