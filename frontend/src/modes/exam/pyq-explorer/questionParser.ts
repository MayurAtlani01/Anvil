import {
  PyqConfidence,
  PyqExamType,
  PyqExtractedQuestion,
  PyqPageText,
  PyqQuestionType,
  SyllabusSubject,
} from '@/types';
import { suggestSyllabusMatch } from '../utils/syllabusMatcher';

const COMMAND_WORDS: Array<[string, string]> = [
  ['differentiate', 'Differentiate'],
  ['distinguish', 'Differentiate'],
  ['compare', 'Compare'],
  ['contrast', 'Compare'],
  ['construct', 'Construct'],
  ['draw', 'Construct'],
  ['build', 'Construct'],
  ['design', 'Construct'],
  ['derive', 'Derive'],
  ['prove', 'Prove'],
  ['show that', 'Prove'],
  ['verify', 'Prove'],
  ['analyse', 'Analyse'],
  ['analyze', 'Analyse'],
  ['evaluate', 'Analyse'],
  ['justify', 'Justify'],
  ['explain', 'Explain'],
  ['describe', 'Explain'],
  ['elaborate', 'Explain'],
  ['illustrate', 'Explain'],
  ['define', 'Define'],
  ['state', 'Define'],
  ['what is', 'Define'],
  ['what are', 'Define'],
  ['solve', 'Solve'],
  ['compute', 'Solve'],
  ['calculate', 'Solve'],
  ['find', 'Solve'],
  ['discuss', 'Discuss'],
];

const QUESTION_START_RE =
  /^\s*(?:(?:Q(?:uestion)?\s*\.?\s*)(\d{1,2})[.)]?(?:\s*\(([a-z0-9ivx]+)\))?|(?:(\d{1,2})[.)]\s+(?:\(([a-z0-9ivx]+)\)\s*)?))(.*)$/i;
const SUBQUESTION_START_RE = /^\s*(?:\(([a-z]|i{1,4}|iv|v)\)|([a-z])[.)])\s+(.+)$/i;
const PAGE_NOISE_RE =
  /^\s*(?:page\s*\d+(?:\s*(?:of|\/)\s*\d+)?|[-–—]?\s*\d{1,3}\s*[-–—]?|p\.?\s*\d+|p\.?\s*t\.?\s*o\.?)\s*$/i;
const HEADER_BOILERPLATE_RE =
  /^(?:section\s*[-:]?\s*[a-d]|part\s*[-:]?\s*[a-d]|time\s*[:\-]|max(?:imum)?\s*marks|instructions?\s*:|note\s*:|attempt\s+any|all\s+questions)/i;

const MARKS_PATTERNS: RegExp[] = [
  /[\[\(]\s*(\d{1,2})\s*(?:marks?|pts?|m)\s*[\]\)]/i,
  /[\[\(]\s*\d{1,2}\s*(?:\+\s*\d{1,2})+\s*=\s*(\d{1,2})\s*(?:marks?|m)?\s*[\]\)]/i,
  /(?:max(?:imum)?\s+)?marks?\s*[:=-]\s*(\d{1,2})\b/i,
  /\[\s*(\d{1,2})\s*\]\s*$/,
  /\(\s*(\d{1,2})\s*\)\s*$/,
];

function normalizeHeaderFooterLine(line: string): string {
  return line
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\d+/g, '#');
}

export function cleanExtractedPages(
  rawPages: Array<{ pageNumber: number; text: string }>
): PyqPageText[] {
  if (rawPages.length === 0) return [];

  const lineFreq = new Map<string, number>();
  for (const page of rawPages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const edgeLines = lines.slice(0, 3).concat(lines.length > 3 ? lines.slice(-3) : []);
    const unique = new Set(
      edgeLines.filter((l) => l.length <= 120).map(normalizeHeaderFooterLine)
    );
    for (const norm of unique) {
      lineFreq.set(norm, (lineFreq.get(norm) || 0) + 1);
    }
  }

  const threshold = rawPages.length >= 3 ? Math.max(2, Math.round(rawPages.length * 0.4)) : 999;
  const repeatedNorms = new Set<string>();
  for (const [norm, cnt] of lineFreq.entries()) {
    if (cnt >= threshold) repeatedNorms.add(norm);
  }

  return rawPages.map((page) => {
    const kept = page.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((ln) => {
        if (!ln) return false;
        if (PAGE_NOISE_RE.test(ln)) return false;
        if (ln.length <= 120 && repeatedNorms.has(normalizeHeaderFooterLine(ln))) return false;
        return true;
      });
    const text = kept.join('\n');
    return {
      pageNumber: page.pageNumber,
      text,
      charCount: text.replace(/\s+/g, '').length,
    };
  });
}

export function extractPaperMetadataHints(
  textSample: string,
  filename: string
): { examYear?: number; paperCode: string; examType: PyqExamType } {
  const combined = `${filename}\n${textSample.slice(0, 2000)}`;

  const filenameYear = /(?<!\d)(199\d|20[0-3]\d)(?!\d)/.exec(filename);
  const headerYear = !filenameYear
    ? /(?:exam(?:ination)?|nov|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|summer|winter)\s*[-/,:\s]*(?<!\d)(199\d|20[0-3]\d)(?!\d)/i.exec(
        textSample.slice(0, 2000)
      )
    : null;
  const yearMatch = filenameYear || headerYear;

  const codeMatch = /(?<![A-Za-z0-9])([A-Z]{2,5}[-\s]?\d{3,5}[A-Z]?)(?![A-Za-z0-9])/.exec(
    combined
  );

  const lower = combined.toLowerCase();
  let examType: PyqExamType = 'Regular';
  if (lower.includes('supplementary') || lower.includes('backlog') || lower.includes('reappear')) {
    examType = 'Supplementary';
  }

  return {
    examYear: yearMatch ? Number(yearMatch[1]) : undefined,
    paperCode: codeMatch ? codeMatch[1].trim() : '',
    examType,
  };
}

function detectMarks(rawText: string): { marks: number | null; textWithoutMarks: string } {
  for (const pat of MARKS_PATTERNS) {
    const m = pat.exec(rawText);
    if (m) {
      const val = Number(m[1]);
      if (Number.isInteger(val) && val >= 1 && val <= 50) {
        return {
          marks: val,
          textWithoutMarks: rawText.replace(pat, '').trim(),
        };
      }
    }
  }
  return { marks: null, textWithoutMarks: rawText };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectCommandWord(text: string): string | undefined {
  const lower = text.toLowerCase().trim();
  const opening = lower.split(/\s+/).slice(0, 8).join(' ');

  for (const [needle, canonical] of COMMAND_WORDS) {
    if (new RegExp(`^(?:to\\s+|please\\s+)?${escapeRegex(needle)}\\b`, 'i').test(opening)) {
      return canonical;
    }
  }
  for (const [needle, canonical] of COMMAND_WORDS) {
    if (new RegExp(`\\b${escapeRegex(needle)}\\b`, 'i').test(opening)) {
      return canonical;
    }
  }
  for (const [needle, canonical] of COMMAND_WORDS) {
    if (new RegExp(`\\b${escapeRegex(needle)}\\b`, 'i').test(lower)) {
      return canonical;
    }
  }
  return undefined;
}

export function detectQuestionType(
  text: string,
  marks: number | null,
  hasSub: boolean
): PyqQuestionType {
  const lower = text.toLowerCase();
  if (/\(\s*[a-d]\s*\)[\s\S]*\(\s*[b-d]\s*\)/.test(lower) && (marks === null || marks <= 2)) {
    return 'MCQ';
  }
  if (/(derive\s|derivation|obtain an expression|prove that|show that)/.test(lower)) {
    return 'Derivation';
  }
  if (/(compare|differentiate|distinguish|contrast|\bvs\b|versus)/.test(lower)) {
    return 'Comparison';
  }
  if (/(construct|draw\s|avl tree|b-tree|b\+ tree|trace\s|build a\s)/.test(lower)) {
    return 'Construction';
  }
  if (/(algorithm|pseudocode|write a program|write a function|complexity)/.test(lower)) {
    return 'Algorithm';
  }
  if (/(calculate|compute|solve|find the value|numerical|evaluate the)/.test(lower)) {
    return 'Numerical';
  }
  if (marks !== null && marks <= 3 && text.length < 220 && !hasSub) {
    return 'Short answer';
  }
  if (marks !== null && marks >= 6) {
    return 'Long answer';
  }
  if (/(explain|define|what is|discuss|describe|short note)/.test(lower)) {
    return 'Theory';
  }
  return 'Other';
}

function normaliseQuestionText(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:Q(?:uestion)?\s*\.?\s*\d{1,2}\s*(?:\([a-z0-9]+\))?|\d{1,2}[.)]\s*)/i, '')
    .trim();
}

export function parseQuestionsLocally(
  pages: PyqPageText[],
  sourceDocId: string,
  filename: string,
  examYear?: number,
  subjectName?: string
): PyqExtractedQuestion[] {
  const blocks: Array<{
    questionNumber: string;
    pageNumber: number;
    lines: string[];
    hasSubQuestions: boolean;
  }> = [];

  let current: {
    questionNumber: string;
    pageNumber: number;
    lines: string[];
    hasSubQuestions: boolean;
  } | null = null;

  for (const page of pages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (HEADER_BOILERPLATE_RE.test(line) || /^(?:OR|or)$/.test(line)) {
        continue;
      }

      const qMatch = QUESTION_START_RE.exec(line);
      if (qMatch) {
        if (current && current.lines.length > 0) {
          blocks.push(current);
        }
        const qNum = qMatch[1] || qMatch[3];
        const subLbl = qMatch[2] || qMatch[4];
        current = {
          questionNumber: `Q${qNum}${subLbl ? `(${subLbl})` : ''}`,
          pageNumber: page.pageNumber,
          lines: [line],
          hasSubQuestions: Boolean(subLbl),
        };
        continue;
      }

      const subMatch = SUBQUESTION_START_RE.exec(line);
      if (subMatch && current) {
        current.hasSubQuestions = true;
        current.lines.push(line);
        continue;
      }

      // Multi-page continuation lines belong to active question
      if (current) {
        current.lines.push(line);
      }
    }
  }

  if (current && current.lines.length > 0) {
    blocks.push(current);
  }

  const result: PyqExtractedQuestion[] = [];
  blocks.forEach((blk, idx) => {
    const originalText = blk.lines.join('\n').trim();
    if (originalText.length < 12) return;

    const inlineSubParts = /\(\s*[a-d]\s*\)\s+[\s\S]+\(\s*[b-d]\s*\)\s+/i.test(originalText);
    const hasSubQuestions = blk.hasSubQuestions || inlineSubParts;

    const { marks, textWithoutMarks } = detectMarks(originalText);
    const normalisedText = normaliseQuestionText(textWithoutMarks) || originalText;
    const commandWord = detectCommandWord(normalisedText);
    const questionType = detectQuestionType(normalisedText, marks, hasSubQuestions);

    let extractionConfidence: PyqConfidence = 'high';
    if (normalisedText.length < 25) extractionConfidence = 'low';
    else if (marks === null && !commandWord) extractionConfidence = 'medium';

    result.push({
      id: `pyq_q_${sourceDocId}_${idx + 1}`,
      sourceDocId,
      sourceFilename: filename,
      pageNumber: blk.pageNumber,
      questionNumber: blk.questionNumber,
      originalText,
      normalisedText,
      examYear,
      subjectName,
      topic: 'Unclassified',
      marks,
      questionType,
      commandWord,
      hasSubQuestions,
      extractionConfidence,
      topicConfidence: 'low',
      needsReview: extractionConfidence === 'low',
    });
  });

  return result;
}

/**
 * Deterministically extracts a concise topic candidate from well-known academic phrasing
 * when AI is unavailable or hasn't run yet, and maps against existing Syllabus Tracker IDs.
 */
export function mapQuestionsToSyllabus(
  questions: PyqExtractedQuestion[],
  syllabusSubjects: SyllabusSubject[],
  preferredSubjectId?: string
): PyqExtractedQuestion[] {
  const scopedSyllabus = preferredSubjectId
    ? syllabusSubjects.filter((s) => s.id === preferredSubjectId)
    : syllabusSubjects;
  const subjectsToSearch = scopedSyllabus.length > 0 ? scopedSyllabus : syllabusSubjects;

  return questions.map((q) => {
    const suggestion = suggestSyllabusMatch(subjectsToSearch, {
      text: `${q.topic && q.topic !== 'Unclassified' ? q.topic : ''} ${q.normalisedText}`,
      title: q.subjectName,
    });

    if (suggestion.confidence !== 'none' && suggestion.subjectId) {
      const nextTopic =
        q.topic && q.topic !== 'Unclassified'
          ? q.topic
          : suggestion.chapterTitle || suggestion.subjectName || 'General';

      return {
        ...q,
        subjectId: q.subjectId || suggestion.subjectId,
        subjectName: q.subjectName || suggestion.subjectName,
        chapterId: q.chapterId || suggestion.chapterId,
        chapterTitle: q.chapterTitle || suggestion.chapterTitle,
        topic: nextTopic,
        topicConfidence:
          q.topicConfidence === 'high' ? 'high' : suggestion.confidence === 'high' ? 'high' : 'medium',
        needsReview: q.extractionConfidence === 'low' || suggestion.confidence !== 'high',
      };
    }

    // Fallback heuristic topic phrase extraction when unmapped
    let fallbackTopic = q.topic;
    if (!fallbackTopic || fallbackTopic === 'Unclassified') {
      const phrase = extractConciseTopicPhrase(q.normalisedText);
      fallbackTopic = phrase || 'General / Unmapped';
    }

    return {
      ...q,
      topic: fallbackTopic,
      needsReview: q.extractionConfidence === 'low' || q.topicConfidence === 'low',
    };
  });
}

function extractConciseTopicPhrase(text: string): string {
  const cleaned = text
    .replace(/^(?:explain|define|derive|compare|differentiate|construct|solve|discuss|prove|analyse|analyze|justify|write short notes? on|what is|what are|state)\s+/i, '')
    .replace(/\b(?:with example|with suitable example|in detail|briefly|clearly)\b/gi, '')
    .trim();

  const clause = cleaned.split(/[.,;?!\n]/)[0]?.trim() || '';
  const words = clause.split(/\s+/).filter(Boolean).slice(0, 5);
  const label = words.join(' ').trim();
  return label.length >= 3 ? label : 'General / Unmapped';
}
