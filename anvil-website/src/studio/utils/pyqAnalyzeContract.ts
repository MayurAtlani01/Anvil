import type {
  PyqExtractedCandidate,
  PyqPaperExtractResponse,
  PyqPatternAnalyzeRequest,
  PyqPatternQuestionInput,
  PyqPatternSyllabusSubjectInput,
} from '../types/studio';

export interface BuildPyqAnalyzePayloadInput {
  questions: readonly PyqExtractedCandidate[];
  subjectName?: string | null;
  syllabusSubjects?: readonly PyqPatternSyllabusSubjectInput[];
  maxQuestions?: number;
}

export function buildPyqAnalyzePayload({
  questions,
  subjectName,
  syllabusSubjects = [],
  maxQuestions = 120,
}: BuildPyqAnalyzePayloadInput): PyqPatternAnalyzeRequest {
  const limit = Math.max(1, Math.min(200, maxQuestions));
  const normalizedQuestions: PyqPatternQuestionInput[] = [];
  const seenIds = new Set<string>();

  for (const q of questions || []) {
    if (normalizedQuestions.length >= limit) break;
    const rawId = (q.id || '').trim();
    const rawText = (q.originalText || q.normalisedText || '').trim();
    if (!rawId || rawText.length < 5 || seenIds.has(rawId)) {
      continue;
    }
    seenIds.add(rawId);

    const validYear =
      typeof q.examYear === 'number' &&
      Number.isInteger(q.examYear) &&
      q.examYear >= 1950 &&
      q.examYear <= 2100
        ? q.examYear
        : undefined;

    const validMarks =
      typeof q.marks === 'number' &&
      Number.isInteger(q.marks) &&
      q.marks >= 1 &&
      q.marks <= 100
        ? q.marks
        : undefined;

    normalizedQuestions.push({
      id: rawId.slice(0, 120),
      text: rawText.slice(0, 3000),
      examYear: validYear,
      marks: validMarks,
    });
  }

  const trimmedSubject = (subjectName || '').trim();
  const normalizedSubjects: PyqPatternSyllabusSubjectInput[] = (syllabusSubjects || [])
    .slice(0, 10)
    .map((sub) => ({
      id: sub.id,
      name: sub.name,
      chapters: (sub.chapters || []).slice(0, 30).map((ch) => ({
        id: ch.id,
        title: ch.title,
        topics: (ch.topics || []).slice(0, 20),
      })),
    }));

  return {
    questions: normalizedQuestions,
    subjectHint: trimmedSubject ? trimmedSubject.slice(0, 128) : undefined,
    syllabusSubjects: normalizedSubjects,
  };
}

export interface PyqStatusBadge {
  tone: 'ok' | 'warn' | 'error';
  label: string;
}

export function getPyqDocumentStatusBadge(extracted: PyqPaperExtractResponse): PyqStatusBadge {
  if (extracted.status === 'extracted') {
    return {
      tone: 'ok',
      label: `${extracted.questions.length} question${extracted.questions.length === 1 ? '' : 's'}`,
    };
  }
  if (extracted.status === 'encrypted') {
    return {
      tone: 'error',
      label: 'Encrypted PDF',
    };
  }
  if (extracted.status === 'error' || extracted.status === 'failed') {
    return {
      tone: 'error',
      label: 'Error reading this PDF',
    };
  }
  return {
    tone: 'warn',
    label: 'Scanned PDF, could not read it. Try once more.',
  };
}
