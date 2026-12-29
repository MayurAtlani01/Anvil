import type {
  ExamAttempt,
  GeneratedExam,
  MockExamGenerateRequest,
  PyqPaperExtractResponse,
  PyqPatternAnalyzeRequest,
  PyqPatternAnalyzeResponse,
  ResourceType,
  StudioAnalytics,
  StudioAuthSession,
  StudioCapabilities,
  StudioResource,
  StudioSubject,
  StudioUserInfo,
} from '@/types/studio';
import { createAuthRefreshCoordinator } from '@/utils/authRefreshManager';
import { fetchAllPaginated } from '@/utils/studioReliability';

const WORKSPACE_STORAGE_KEY = 'anvil_web_workspace_id';
const API_URL_STORAGE_KEY = 'anvil_web_api_url';
const AUTH_ACCESS_KEY = 'anvil_web_access_token';
const AUTH_REFRESH_KEY = 'anvil_web_refresh_token';
const AUTH_CSRF_KEY = 'anvil_web_csrf_token';

export function getApiBaseUrl(): string {
  const override =
    typeof window !== 'undefined' ? window.localStorage.getItem(API_URL_STORAGE_KEY) : null;
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  return (override || envUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

export function setCustomApiBaseUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) {
    window.localStorage.removeItem(API_URL_STORAGE_KEY);
  } else {
    window.localStorage.setItem(API_URL_STORAGE_KEY, clean);
  }
}

export function getWorkspaceId(): string {
  if (typeof window === 'undefined') return 'ws_anvil_local_01';
  const id = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  return id && /^[a-zA-Z0-9_-]{8,80}$/.test(id) ? id : '';
}

export function setWorkspaceId(newId: string): void {
  if (typeof window === 'undefined') return;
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

export function getStoredAccessToken(): string | null {
  return typeof window !== 'undefined' ? window.localStorage.getItem(AUTH_ACCESS_KEY) : null;
}

export function storeAuthSession(session: StudioAuthSession): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(AUTH_ACCESS_KEY, session.accessToken);
  window.localStorage.setItem(AUTH_REFRESH_KEY, session.refreshToken);
  window.localStorage.setItem(AUTH_CSRF_KEY, session.csrfToken);
  window.localStorage.setItem(WORKSPACE_STORAGE_KEY, session.workspaceId);
}

export function clearAuthSession(): void {
  authRefreshCoordinator.bumpEpoch();
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(AUTH_ACCESS_KEY);
  window.localStorage.removeItem(AUTH_REFRESH_KEY);
  window.localStorage.removeItem(AUTH_CSRF_KEY);
}

function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

const authRefreshCoordinator = createAuthRefreshCoordinator<StudioAuthSession>({
  getRefreshToken: () =>
    typeof window !== 'undefined' ? window.localStorage.getItem(AUTH_REFRESH_KEY) : null,
  onRefreshSuccess: (session) => storeAuthSession(session),
  onRefreshFailure: () => {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(AUTH_ACCESS_KEY);
    window.localStorage.removeItem(AUTH_REFRESH_KEY);
    window.localStorage.removeItem(AUTH_CSRF_KEY);
  },
  performRefreshRequest: async (refreshToken) => {
    const res = await fetch(`${getApiBaseUrl()}/api/studio/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      credentials: 'include',
    });
    if (!res.ok) {
      return { ok: false };
    }
    const data = (await res.json()) as StudioAuthSession;
    return { ok: true, session: data };
  },
});

async function tryRefreshSession(): Promise<boolean> {
  return authRefreshCoordinator.refreshOnce();
}

async function fetchWithAuth(
  path: string,
  options: RequestInit = {},
  includeAuthAndWorkspace = true,
  allowRetryRefresh = true,
  includeOptionalAuth = false
): Promise<Response> {
  const baseUrl = getApiBaseUrl();
  const headers = new Headers(options.headers || {});
  if (includeAuthAndWorkspace) {
    const ws = getWorkspaceId();
    if (ws) headers.set('X-Anvil-Workspace-Id', ws);
    const token = getStoredAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const csrf = typeof window !== 'undefined' ? window.localStorage.getItem(AUTH_CSRF_KEY) : null;
    if (csrf) headers.set('X-CSRF-Token', csrf);
  } else if (includeOptionalAuth) {
    const token = getStoredAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const requestEpoch = authRefreshCoordinator.getEpoch();
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error(
      `Cannot reach ANVIL backend at ${baseUrl}. Ensure FastAPI is running and CORS is enabled.`
    );
  }

  if (res.status === 401 && includeAuthAndWorkspace && allowRetryRefresh) {
    const refreshed = await tryRefreshSession();
    if (refreshed && authRefreshCoordinator.getEpoch() === requestEpoch) {
      return fetchWithAuth(path, options, includeAuthAndWorkspace, false, includeOptionalAuth);
    }
  }
  return res;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  includeAuthAndWorkspace = true,
  allowRetryRefresh = true,
  includeOptionalAuth = false
): Promise<T> {
  const res = await fetchWithAuth(
    path,
    options,
    includeAuthAndWorkspace,
    allowRetryRefresh,
    includeOptionalAuth
  );

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (typeof errBody?.detail === 'string') {
        detail = errBody.detail;
      } else if (Array.isArray(errBody?.detail)) {
        detail = errBody.detail.map((e: { msg?: string }) => e.msg || '').filter(Boolean).join('; ');
      }
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const studioApi = {
  getCapabilities: () => requestJson<StudioCapabilities>('/api/studio/capabilities', {}, false),

  register: async (payload: { email: string; fullName: string; password: string }) => {
    authRefreshCoordinator.bumpEpoch();
    const session = await requestJson<StudioAuthSession>(
      '/api/studio/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      false
    );
    storeAuthSession(session);
    return session;
  },

  login: async (payload: { email: string; password: string }) => {
    authRefreshCoordinator.bumpEpoch();
    const session = await requestJson<StudioAuthSession>(
      '/api/studio/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      false
    );
    storeAuthSession(session);
    return session;
  },

  logout: async () => {
    const refresh = typeof window !== 'undefined' ? window.localStorage.getItem(AUTH_REFRESH_KEY) : null;
    authRefreshCoordinator.bumpEpoch();
    try {
      await requestJson<{ status: string }>(
        '/api/studio/auth/logout',
        { method: 'POST', body: JSON.stringify({ refreshToken: refresh }) },
        false
      );
    } finally {
      clearAuthSession();
    }
  },

  getMe: () =>
    requestJson<{ user: StudioUserInfo | null; workspaceId: string }>('/api/studio/auth/me'),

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

  uploadResource: (payload: {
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
    const form = new FormData();
    form.append('file', payload.file);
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

  fetchResourceBlobUrl: async (resourceId: string): Promise<string> => {
    const res = await fetchWithAuth(
      `/api/studio/resources/${encodeURIComponent(resourceId)}/file`,
      { method: 'GET' },
      true,
      true
    );
    if (!res.ok) throw new Error('Unable to load stored PDF.');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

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

  uploadHandwrittenAnswerSheet: (attemptId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestJson<ExamAttempt>(
      `/api/studio/attempts/${encodeURIComponent(attemptId)}/handwritten-upload`,
      {
        method: 'POST',
        body: form,
      }
    );
  },

  fetchAnswerSheetBlobUrl: async (attemptId: string): Promise<string> => {
    const res = await fetchWithAuth(
      `/api/studio/attempts/${encodeURIComponent(attemptId)}/answer-sheet/file`,
      { method: 'GET' },
      true,
      true
    );
    if (!res.ok) throw new Error('Unable to load uploaded answer sheet PDF.');
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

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

  extractPyqPdf: (file: File, sourceDocId?: string, examYear?: number) => {
    const params = new URLSearchParams();
    if (sourceDocId) params.set('source_doc_id', sourceDocId);
    if (examYear !== undefined) params.set('exam_year', String(examYear));
    const form = new FormData();
    form.append('file', file);
    const qs = params.toString();
    return requestJson<PyqPaperExtractResponse>(
      `/api/exam/pyq-patterns/extract-pdf${qs ? `?${qs}` : ''}`,
      {
        method: 'POST',
        body: form,
      },
      false,
      false,
      true
    );
  },

  analyzePyqPatterns: (payload: PyqPatternAnalyzeRequest) =>
    requestJson<PyqPatternAnalyzeResponse>(
      '/api/exam/pyq-patterns/analyze',
      {
        method: 'POST',
        headers: { 'Idempotency-Key': makeIdempotencyKey('pyq_analyze') },
        body: JSON.stringify(payload),
      },
      false,
      false,
      true
    ),
};
