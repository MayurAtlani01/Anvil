import type {
  ExamAttempt,
  GeneratedExam,
  MockExamGenerateRequest,
  PyqPaperExtractResponse,
  PyqPatternAnalyzeRequest,
  PyqPatternAnalyzeResponse,
  ResourceType,
  StudioAnalytics,
  StudioCapabilities,
  StudioMe,
  StudioResource,
  StudioSubject,
} from '@/studio/types/studio';
import { apiRequest, sessionFetch } from '@/features/auth/services/authService';
import { fetchAllPaginated } from '@/studio/utils/studioReliability';

const WORKSPACE_STORAGE_KEY = 'anvil_studio_workspace_id';

/** The chosen workspace. Only a preference: the backend checks membership on every request. */
export function getWorkspaceId(): string {
  const id = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  return id && /^[a-zA-Z0-9_-]{8,80}$/.test(id) ? id : '';
}

export function setWorkspaceId(newId: string): void {
  const clean = newId.trim();
  if (!clean) {
    window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    return;
  }
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(clean)) {
    throw new Error('Workspace ID must be 8-80 alphanumeric, underscore, or hyphen characters.');
  }
  window.localStorage.setItem(WORKSPACE_STORAGE_KEY, clean);
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function withWorkspace(options: RequestInit): RequestInit {
  const headers = new Headers(options.headers);
  const workspace = getWorkspaceId();
  if (workspace) headers.set('X-Anvil-Workspace-Id', workspace);
  return { ...options, headers };
}

/** A Studio request with the ANVIL ID session, in the chosen workspace. */
const requestJson = <T>(path: string, options: RequestInit = {}): Promise<T> =>
  apiRequest<T>(path, withWorkspace(options), true);

async function fetchPdfBlobUrl(path: string, failure: string): Promise<string> {
  const res = await sessionFetch(path, withWorkspace({}));
  if (!res.ok) throw new Error(failure);
  return URL.createObjectURL(await res.blob());
}

/** Larger files do not fit in one request to the backend's hosting. */
const DIRECT_LIMIT_BYTES = 4 * 1024 * 1024;

interface UploadTicket {
  uploadKey: string | null;
  /** Null when the file must go through the backend. */
  url: string | null;
  fields: Record<string, string>;
}

/** Send a PDF straight to storage with a signed ticket, and describe it to the backend by its key. */
async function pdfForm(file: File, ticketPath: string): Promise<FormData> {
  const ticket = await requestJson<UploadTicket>(ticketPath, { method: 'POST' });
  const form = new FormData();
  if (!ticket.url || !ticket.uploadKey) {
    form.append('file', file);
    return form;
  }

  const upload = new FormData();
  for (const [name, value] of Object.entries(ticket.fields)) upload.append(name, value);
  upload.append('file', file);
  // No cookies: the ticket is the only permission the storage needs.
  const res = await fetch(ticket.url, { method: 'POST', body: upload, credentials: 'omit' }).catch(() => null);
  if (!res?.ok) throw new Error(`"${file.name}" could not be uploaded. Please try again.`);

  form.append('upload_key', ticket.uploadKey);
  form.append('upload_name', file.name);
  return form;
}

export const studioApi = {
  getCapabilities: () => apiRequest<StudioCapabilities>('/api/studio/capabilities'),

  /** Without a workspace, so a preference left by someone else on this browser cannot block it. */
  getMe: () => apiRequest<StudioMe>('/api/studio/auth/me', {}, true),

  listSubjects: () => requestJson<StudioSubject[]>('/api/studio/subjects'),

  createSubject: (payload: {
    name: string;
    code?: string;
    university?: string;
    course?: string;
    semester?: string;
    description?: string;
  }) =>
    requestJson<StudioSubject>('/api/studio/subjects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSubject: (subjectId: string) =>
    requestJson<void>(`/api/studio/subjects/${encodeURIComponent(subjectId)}`, {
      method: 'DELETE',
    }),

  listResources: (
    subjectId?: string,
    resourceType?: string,
    limit: number = 50,
    offset: number = 0
  ) => {
    const params = new URLSearchParams();
    if (subjectId) params.set('subject_id', subjectId);
    if (resourceType) params.set('resource_type', resourceType);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    return requestJson<StudioResource[]>(`/api/studio/resources?${params.toString()}`);
  },

  listAllResources: (subjectId?: string, resourceType?: string) =>
    fetchAllPaginated((limit, offset) =>
      studioApi.listResources(subjectId, resourceType, limit, offset)
    ),

  uploadResource: async (payload: {
    file: File;
    subjectId?: string;
    resourceType: ResourceType;
    university?: string;
    course?: string;
    semester?: string;
    examYear?: number;
    examType?: string;
    paperCode?: string;
  }) => {
    const form = await pdfForm(payload.file, '/api/studio/uploads?purpose=resources');
    if (payload.subjectId) form.append('subject_id', payload.subjectId);
    form.append('resource_type', payload.resourceType);
    if (payload.university) form.append('university', payload.university);
    if (payload.course) form.append('course', payload.course);
    if (payload.semester) form.append('semester', payload.semester);
    if (payload.examYear !== undefined) form.append('exam_year', String(payload.examYear));
    if (payload.examType) form.append('exam_type', payload.examType);
    if (payload.paperCode) form.append('paper_code', payload.paperCode);

    return requestJson<StudioResource>('/api/studio/resources/upload', {
      method: 'POST',
      body: form,
    });
  },

  updateResourceMetadata: (
    resourceId: string,
    payload: Partial<{
      subjectId: string | null;
      resourceType: ResourceType;
      university: string | null;
      course: string | null;
      semester: string | null;
      examYear: number | null;
      examType: string | null;
      paperCode: string | null;
      extractedChapters: string[];
      metadataConfirmed: boolean;
    }>
  ) =>
    requestJson<StudioResource>(`/api/studio/resources/${encodeURIComponent(resourceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  fetchResourceBlobUrl: (resourceId: string) =>
    fetchPdfBlobUrl(`/api/studio/resources/${encodeURIComponent(resourceId)}/file`, 'Unable to load stored PDF.'),

  deleteResource: (resourceId: string) =>
    requestJson<void>(`/api/studio/resources/${encodeURIComponent(resourceId)}`, {
      method: 'DELETE',
    }),

  listExams: (subjectId?: string, limit: number = 50, offset: number = 0) => {
    const params = new URLSearchParams();
    if (subjectId) params.set('subject_id', subjectId);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    return requestJson<GeneratedExam[]>(`/api/studio/exams?${params.toString()}`);
  },

  listAllExams: (subjectId?: string) =>
    fetchAllPaginated((limit, offset) => studioApi.listExams(subjectId, limit, offset)),

  generateExam: (payload: MockExamGenerateRequest) =>
    requestJson<GeneratedExam>('/api/studio/exams/generate', {
      method: 'POST',
      headers: { 'Idempotency-Key': makeIdempotencyKey('gen') },
      body: JSON.stringify(payload),
    }),

  updateExam: (
    examId: string,
    payload: {
      title?: string;
      markingSchemeConfirmed?: boolean;
      questions?: Array<{ id: string; questionText?: string; marks?: number; topic?: string }>;
    }
  ) =>
    requestJson<GeneratedExam>(`/api/studio/exams/${encodeURIComponent(examId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteExam: (examId: string) =>
    requestJson<void>(`/api/studio/exams/${encodeURIComponent(examId)}`, {
      method: 'DELETE',
    }),

  listAttempts: (examId?: string, limit: number = 50, offset: number = 0) => {
    const params = new URLSearchParams();
    if (examId) params.set('exam_id', examId);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    return requestJson<ExamAttempt[]>(`/api/studio/attempts?${params.toString()}`);
  },

  listAllAttempts: (examId?: string) =>
    fetchAllPaginated((limit, offset) => studioApi.listAttempts(examId, limit, offset)),

  startAttempt: (examId: string, submissionMode: 'typed' | 'handwritten_pdf') =>
    requestJson<ExamAttempt>('/api/studio/attempts/start', {
      method: 'POST',
      body: JSON.stringify({ examId, submissionMode }),
    }),

  saveAttemptAnswers: (
    attemptId: string,
    answers: Array<{ questionId: string; typedAnswer?: string; isMarkedForReview: boolean }>,
    timeSpentSeconds?: number,
    expectedVersion?: number
  ) =>
    requestJson<ExamAttempt>(`/api/studio/attempts/${encodeURIComponent(attemptId)}/answers`, {
      method: 'PUT',
      body: JSON.stringify({ answers, timeSpentSeconds, expectedVersion }),
    }),

  submitAttempt: (
    attemptId: string,
    answers?: Array<{ questionId: string; typedAnswer?: string; isMarkedForReview: boolean }>,
    timeSpentSeconds?: number
  ) =>
    requestJson<ExamAttempt>(`/api/studio/attempts/${encodeURIComponent(attemptId)}/submit`, {
      method: 'POST',
      headers: { 'Idempotency-Key': makeIdempotencyKey(`sub_${attemptId}`) },
      body: answers ? JSON.stringify({ answers, timeSpentSeconds }) : undefined,
    }),

  uploadHandwrittenAnswerSheet: async (attemptId: string, file: File) => {
    const form = await pdfForm(file, '/api/studio/uploads?purpose=answer_sheets');
    return requestJson<ExamAttempt>(
      `/api/studio/attempts/${encodeURIComponent(attemptId)}/handwritten-upload`,
      {
        method: 'POST',
        body: form,
      }
    );
  },

  fetchAnswerSheetBlobUrl: (attemptId: string) =>
    fetchPdfBlobUrl(
      `/api/studio/attempts/${encodeURIComponent(attemptId)}/answer-sheet/file`,
      'Unable to load uploaded answer sheet PDF.'
    ),

  updateAnswerMappings: (
    attemptId: string,
    mappings: Array<{
      submittedAnswerId: string;
      questionId?: string | null;
      ocrExtractedText?: string;
      needsReview?: boolean;
    }>
  ) =>
    requestJson<ExamAttempt>(`/api/studio/attempts/${encodeURIComponent(attemptId)}/mappings`, {
      method: 'PATCH',
      body: JSON.stringify({ mappings }),
    }),

  evaluateAttempt: (attemptId: string) =>
    requestJson<ExamAttempt>(`/api/studio/attempts/${encodeURIComponent(attemptId)}/evaluate`, {
      method: 'POST',
      headers: { 'Idempotency-Key': makeIdempotencyKey(`eval_${attemptId}`) },
    }),

  reviewEvaluation: (
    attemptId: string,
    evalId: string,
    payload: { studentOverrideMarks?: number; studentChallengeNote?: string }
  ) =>
    requestJson<ExamAttempt>(
      `/api/studio/attempts/${encodeURIComponent(attemptId)}/evaluations/${encodeURIComponent(evalId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  getAnalytics: () => requestJson<StudioAnalytics>('/api/studio/analytics'),

  // The PYQ helpers also work without an account; a session, if there is one, travels in the cookies.
  extractPyqPdf: async (file: File, sourceDocId?: string, examYear?: number) => {
    const params = new URLSearchParams();
    if (sourceDocId) params.set('source_doc_id', sourceDocId);
    if (examYear !== undefined) params.set('exam_year', String(examYear));
    let form = new FormData();
    if (file.size > DIRECT_LIMIT_BYTES) form = await pdfForm(file, '/api/uploads/transient');
    else form.append('file', file);
    const qs = params.toString();
    return apiRequest<PyqPaperExtractResponse>(
      `/api/exam/pyq-patterns/extract-pdf${qs ? `?${qs}` : ''}`,
      {
        method: 'POST',
        body: form,
      }
    );
  },

  analyzePyqPatterns: (payload: PyqPatternAnalyzeRequest) =>
    apiRequest<PyqPatternAnalyzeResponse>(
      '/api/exam/pyq-patterns/analyze',
      {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey('pyq_analyze') },
        body: JSON.stringify(payload),
      }
    ),
};
