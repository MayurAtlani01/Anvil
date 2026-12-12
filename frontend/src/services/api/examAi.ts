import { getAPIConfig } from './apiClient';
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
 * Strict Exam-only AI fetch helper.
 * Never swallows errors or returns fake fallback data on non-2xx responses.
 */
export async function examAiPost<TReq, TRes>(
  path: string,
  payload: TReq
): Promise<TRes> {
  if (import.meta.env.DEV) {
    console.debug('[Anvil ExamAI] POST request', { path });
  }
  const isContentScript =
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime?.sendMessage);

  if (isContentScript) {
    const response = await new Promise<any>((resolve) => {
      chrome.runtime.sendMessage(
        {
          type: 'FORWARD_API_REQUEST',
          path,
          options: {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        },
        (res) => {
          if (chrome.runtime.lastError) {
            resolve({ success: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res);
          }
        }
      );
    });

    if (response && response.success) {
      return response.data as TRes;
    }
    const errMsg = response?.error || 'Unable to reach backend AI service.';
    const statusMatch = /^API\s+(\d+):/i.exec(errMsg);
    const status = statusMatch ? Number(statusMatch[1]) : 502;
    const rawDetail = statusMatch ? errMsg.replace(/^API\s+\d+:\s*/i, '') : errMsg;
    throw new ExamAIError(status, extractErrorDetail(rawDetail, status));
  }

  const config = await getAPIConfig();
  const baseUrl = (config.backendUrl?.trim() || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${cleanPath}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { 'X-API-Key': config.apiKey } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ExamAIError(
      0,
      `Cannot connect to backend at ${baseUrl}. Ensure the FastAPI server is running.`
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new ExamAIError(response.status, extractErrorDetail(errText, response.status));
  }

  return (await response.json()) as TRes;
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
  const config = await getAPIConfig();
  const baseUrl = (config.backendUrl?.trim() || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const params = new URLSearchParams({ source_doc_id: sourceDocId });
  if (examYear !== undefined) params.set('exam_year', String(examYear));
  const url = `${baseUrl}/api/exam/pyq-patterns/extract-pdf?${params.toString()}`;

  const formData = new FormData();
  formData.append('file', file, file.name);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: config.apiKey ? { 'X-API-Key': config.apiKey } : undefined,
      body: formData,
    });
  } catch {
    throw new ExamAIError(
      0,
      `Backend unavailable at ${baseUrl}. Falling back to local PDF extractor.`
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new ExamAIError(response.status, extractErrorDetail(errText, response.status));
  }

  return (await response.json()) as BackendPyqExtractResponse;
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
