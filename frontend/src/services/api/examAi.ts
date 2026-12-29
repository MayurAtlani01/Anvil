import type { ApiRequest } from '@/background/authSession';
import { apiRequest, toUpload } from './apiClient';
import {
  ExamQuizGeneratePayload,
  ExamQuizGenerateResponse,
  ExamRevisionNoteGeneratePayload,
  ExamRevisionNoteGenerated,
  PyqConfidence,
  PyqQuestionType,
} from '@/types';

export class ExamAIError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ExamAIError';
    this.status = status;
  }
}

function extractErrorDetail(rawText: string, status: number): string {
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed.detail === 'string') {
        return parsed.detail;
      }
    } catch {
      // plain text fallback
    }
    return rawText;
  }
  if (status === 503) {
    return 'AI service is not configured on the backend. Set AI_API_KEY in backend/.env.';
  }
  if (status === 429) {
    return 'AI provider rate limit reached. Please wait a moment and retry.';
  }
  if (status === 504) {
    return 'AI request timed out. Try with a shorter text selection.';
  }
  if (status === 502) {
    return 'AI provider returned an invalid response. Please retry.';
  }
  return `AI request failed with status ${status}.`;
}

/**
 * Strict Exam-only AI request helper.
 * Never swallows errors or returns fake fallback data when the request did not succeed.
 */
async function examRequest<TRes>(path: string, options: ApiRequest): Promise<TRes> {
  const result = await apiRequest(path, { method: 'POST', ...options });
  if (result.success) return result.data as TRes;
  const status = result.status ?? 0;
  // The worker reports a bare "Request failed (503)." when the backend gave no reason.
  const detail = /^Request failed \(\d+\)\.$/.test(result.error) ? '' : result.error;
  if (result.reason === 'network') {
    throw new ExamAIError(0, 'Cannot reach the ANVIL backend. Check your connection and try again.');
  }
  throw new ExamAIError(status, extractErrorDetail(detail, status));
}

export function examAiPost<TReq, TRes>(path: string, payload: TReq): Promise<TRes> {
  return examRequest<TRes>(path, { body: JSON.stringify(payload) });
}

export async function generateExamRevisionNote(
  payload: ExamRevisionNoteGeneratePayload
): Promise<ExamRevisionNoteGenerated> {
  return examAiPost<ExamRevisionNoteGeneratePayload, ExamRevisionNoteGenerated>(
    '/api/exam/revision-notes/generate',
    payload
  );
}

export async function generateExamQuiz(
  payload: ExamQuizGeneratePayload
): Promise<ExamQuizGenerateResponse> {
  return examAiPost<ExamQuizGeneratePayload, ExamQuizGenerateResponse>(
    '/api/exam/quiz/generate',
    payload
  );
}

export interface BackendPyqExtractResponse {
  filename: string;
  status: 'extracted' | 'scanned' | 'encrypted' | 'error';
  error?: string | null;
  pageCount: number;
  pages: Array<{ pageNumber: number; text: string; charCount: number }>;
  metadataHints: {
    examYear?: number | null;
    paperCode?: string | null;
    examType?: string | null;
  };
  questions: Array<{
    id: string;
    sourceDocId: string;
    sourceFilename: string;
    pageNumber: number;
    questionNumber?: string;
    originalText: string;
    normalisedText: string;
    examYear?: number | null;
    marks?: number | null;
    questionType: PyqQuestionType;
    commandWord?: string;
    hasSubQuestions?: boolean;
    extractionConfidence: PyqConfidence;
    topicConfidence: PyqConfidence;
  }>;
}

export async function extractPyqPdfViaBackend(
  file: File,
  sourceDocId: string,
  examYear?: number
): Promise<BackendPyqExtractResponse> {
  const params = new URLSearchParams({ source_doc_id: sourceDocId });
  if (examYear !== undefined) params.set('exam_year', String(examYear));
  return examRequest<BackendPyqExtractResponse>(`/api/exam/pyq-patterns/extract-pdf?${params.toString()}`, {
    upload: await toUpload(file),
  });
}

export interface PyqPatternAnalyzePayload {
  questions: Array<{
    id: string;
    text: string;
    examYear?: number;
    marks?: number;
  }>;
  subjectHint?: string;
  syllabusSubjects: Array<{
    id: string;
    name: string;
    chapters: Array<{ id: string; title: string; topics: string[] }>;
  }>;
}

export interface PyqPatternAnalyzeApiResponse {
  enrichments: Array<{
    questionId: string;
    normalisedText?: string;
    topic: string;
    suggestedChapterId?: string;
    suggestedChapterTitle?: string;
    questionType: PyqQuestionType;
    commandWord?: string;
    conceptTag?: string;
    topicConfidence: PyqConfidence;
  }>;
  similarityGroups: Array<{
    groupId: string;
    conceptLabel: string;
    matchKind: 'exact' | 'paraphrase' | 'shared_concept';
    rationale: string;
    questionIds: string[];
    confidence: PyqConfidence;
  }>;
  aiModel?: string;
}

export async function analyzePyqPatternsWithAi(
  payload: PyqPatternAnalyzePayload
): Promise<PyqPatternAnalyzeApiResponse> {
  return examAiPost<PyqPatternAnalyzePayload, PyqPatternAnalyzeApiResponse>(
    '/api/exam/pyq-patterns/analyze',
    payload
  );
}

export interface ReadFormula {
  name: string;
  /** LaTeX without $ signs. */
  formula: string;
  explanation: string;
  variables: Array<{ symbol: string; meaning: string }>;
}

/** The hosting takes about 4.5 MB in one request; a phone photo can be more, and needs far less to be read. */
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_PHOTO_SIDE = 2200;

async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= MAX_PHOTO_BYTES) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new File([await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], 'photo.jpg', { type: 'image/jpeg' });
}

/** Read the formulas in a photo or a short PDF. */
export async function readFormulasFromFile(file: File): Promise<ReadFormula[]> {
  const { formulas } = await examRequest<{ formulas: ReadFormula[] }>('/api/exam/formulas/read', {
    upload: await toUpload(await shrinkPhoto(file)),
  });
  return formulas;
}
