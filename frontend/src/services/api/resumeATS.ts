import {
  ResumeAnalysisResponse,
  SCORE_DIMENSION_WEIGHTS,
  ScoreDimensionKey,
} from '@/types/resumeATS';
import { getAPIConfig } from './apiClient';

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
export const RESUME_ATS_ANALYZE_PATH = '/api/interview/resume/ats/analyze';
export const RESUME_ATS_REPORT_PATH = '/api/interview/resume/ats/report';
export const RESUME_ATS_REPORT_FILENAME = 'ANVIL_Resume_ATS_Report.pdf';

const EXPECTED_DIMENSION_KEYS = new Set<ScoreDimensionKey>(
  Object.keys(SCORE_DIMENSION_WEIGHTS) as ScoreDimensionKey[]
);

export class ResumeATSApiError extends Error {
  readonly status?: number;
  readonly detail?: string;

  constructor(message: string, status?: number, detail?: string) {
    super(message);
    this.name = 'ResumeATSApiError';
    this.status = status;
    this.detail = detail;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function validateEvidenceArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (ev) =>
        isPlainObject(ev) &&
        hasNonEmptyString(ev.quote) &&
        hasNonEmptyString(ev.sourceSection) &&
        typeof ev.isVerified === 'boolean'
    )
  );
}

function validateRequirementMatchArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isPlainObject(item) &&
        hasNonEmptyString(item.requirement) &&
        (item.status === 'matched' || item.status === 'partial' || item.status === 'not_detected') &&
        validateEvidenceArray(item.supportingEvidence) &&
        hasNonEmptyString(item.explanation)
    )
  );
}

/**
 * Validate the backend JSON payload against the canonical ResumeAnalysisResponse contract.
 */
export function validateResumeATSResponse(payload: unknown): ResumeAnalysisResponse {
  if (!isPlainObject(payload)) {
    throw new ResumeATSApiError('Invalid Resume ATS response: expected a JSON object.');
  }

  if (!hasNonEmptyString(payload.analysisId) || !hasNonEmptyString(payload.generatedAt)) {
    throw new ResumeATSApiError('Invalid Resume ATS response: missing analysis metadata.');
  }

  const doc = payload.document;
  if (
    !isPlainObject(doc) ||
    !hasNonEmptyString(doc.fileName) ||
    (doc.fileType !== 'PDF' && doc.fileType !== 'DOCX' && doc.fileType !== 'TXT') ||
    typeof doc.extractedCharacters !== 'number' ||
    (doc.extractionStatus !== 'success' && doc.extractionStatus !== 'partial') ||
    !isStringArray(doc.warnings)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed document metadata.');
  }

  const profile = payload.candidateProfile;
  if (
    !isPlainObject(profile) ||
    !Array.isArray(profile.skills) ||
    !Array.isArray(profile.projects) ||
    !Array.isArray(profile.experience) ||
    !Array.isArray(profile.education)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed candidateProfile.');
  }

  const assessment = payload.roleAssessment;
  if (
    !isPlainObject(assessment) ||
    !hasNonEmptyString(assessment.targetRole) ||
    (assessment.assessmentType !== 'job_match' && assessment.assessmentType !== 'role_readiness') ||
    typeof assessment.overallScore !== 'number' ||
    !hasNonEmptyString(assessment.scoreLabel) ||
    typeof assessment.jobDescriptionProvided !== 'boolean' ||
    !Array.isArray(assessment.dimensions) ||
    !isPlainObject(assessment.requirementMatches)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed roleAssessment.');
  }

  const dimensionKeys = new Set<string>();
  for (const dim of assessment.dimensions) {
    if (
      !isPlainObject(dim) ||
      typeof dim.key !== 'string' ||
      !EXPECTED_DIMENSION_KEYS.has(dim.key as ScoreDimensionKey) ||
      !hasNonEmptyString(dim.label) ||
      typeof dim.score !== 'number' ||
      typeof dim.weight !== 'number' ||
      !hasNonEmptyString(dim.rationale) ||
      !validateEvidenceArray(dim.evidence) ||
      !isStringArray(dim.improvements)
    ) {
      throw new ResumeATSApiError('Invalid Resume ATS response: malformed scoring dimension.');
    }
    dimensionKeys.add(dim.key);
  }
  if (dimensionKeys.size !== EXPECTED_DIMENSION_KEYS.size) {
    throw new ResumeATSApiError('Invalid Resume ATS response: missing required scoring dimensions.');
  }

  const matches = assessment.requirementMatches;
  if (
    !validateRequirementMatchArray(matches.matched) ||
    !validateRequirementMatchArray(matches.partial) ||
    !validateRequirementMatchArray(matches.notDetected)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed requirementMatches.');
  }

  if (
    !Array.isArray(payload.strengths) ||
    !Array.isArray(payload.improvementAreas) ||
    !Array.isArray(payload.recommendations) ||
    !Array.isArray(payload.interviewQuestions)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed guidance collections.');
  }

  const roadmap = payload.learningRoadmap;
  if (!isPlainObject(roadmap) || !hasNonEmptyString(roadmap.summary) || !Array.isArray(roadmap.items)) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed learningRoadmap.');
  }

  const conclusion = payload.finalConclusion;
  if (
    !isPlainObject(conclusion) ||
    !hasNonEmptyString(conclusion.overallSummary) ||
    !isStringArray(conclusion.highestPriorityImprovements) ||
    !isStringArray(conclusion.skillsToLearn) ||
    !isStringArray(conclusion.interviewPrepFocus) ||
    !hasNonEmptyString(conclusion.finalRecommendation)
  ) {
    throw new ResumeATSApiError('Invalid Resume ATS response: malformed finalConclusion.');
  }

  return payload as unknown as ResumeAnalysisResponse;
}

async function extractErrorDetail(response: Response): Promise<string> {
  const fallback = `Request failed (${response.status} ${response.statusText})`.trim();
  const rawBody = await response.text().catch(() => '');
  if (!rawBody.trim()) {
    return fallback;
  }

  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (isPlainObject(parsed)) {
      if (hasNonEmptyString(parsed.detail)) {
        return parsed.detail.trim();
      }
      if (Array.isArray(parsed.detail)) {
        const messages = parsed.detail
          .map((item) => (isPlainObject(item) && hasNonEmptyString(item.msg) ? item.msg.trim() : ''))
          .filter(Boolean);
        if (messages.length > 0) {
          return messages.join('; ');
        }
      }
      if (hasNonEmptyString(parsed.message)) {
        return parsed.message.trim();
      }
    }
  } catch {
    // Response body is plain text rather than JSON; return trimmed body below.
  }

  return rawBody.trim();
}

export interface ResumeATSService {
  analyzeResumeATS(
    file: File,
    targetRole: string,
    jobDescription?: string
  ): Promise<ResumeAnalysisResponse>;
  generateResumeATSReport(analysis: ResumeAnalysisResponse): Promise<Blob>;
}

async function resolveRequestTarget(path: string): Promise<{ url: string; apiKey?: string }> {
  const config = await getAPIConfig();
  const baseUrl =
    config.backendUrl && config.backendUrl.trim()
      ? config.backendUrl.trim().replace(/\/+$/, '')
      : DEFAULT_BACKEND_URL;
  const apiKey = config.apiKey && config.apiKey.trim() ? config.apiKey.trim() : undefined;
  return { url: `${baseUrl}${path}`, apiKey };
}

/**
 * Upload a resume file to the stateless FastAPI Resume ATS endpoint and return the canonical analysis.
 * Strictly avoids legacy mock data, localStorage fallbacks, and manual multipart Content-Type headers.
 */
export async function analyzeResumeATS(
  file: File,
  targetRole: string,
  jobDescription?: string
): Promise<ResumeAnalysisResponse> {
  if (!file) {
    throw new ResumeATSApiError('A resume file (PDF, DOCX, or TXT) is required.');
  }

  const trimmedRole = targetRole.trim();
  if (!trimmedRole) {
    throw new ResumeATSApiError('Target role is required.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('target_role', trimmedRole);

  const trimmedJobDescription = jobDescription?.trim();
  if (trimmedJobDescription) {
    formData.append('job_description', trimmedJobDescription);
  }

  const { url, apiKey } = await resolveRequestTarget(RESUME_ATS_ANALYZE_PATH);

  // Do NOT set Content-Type; fetch/browser generates the multipart/form-data boundary automatically.
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
    });
  } catch (err) {
    const reason = err instanceof Error && err.message ? err.message : 'Network error';
    throw new ResumeATSApiError(
      `Unable to reach Resume ATS backend (${reason}). Ensure the ANVIL backend server is running.`
    );
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new ResumeATSApiError(detail, response.status, detail);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ResumeATSApiError('Resume ATS server returned invalid JSON.', response.status);
  }

  return validateResumeATSResponse(payload);
}

/**
 * Request an in-memory PDF report from the stateless Resume ATS report endpoint.
 * Sends the canonical analysis wrapped as `{ analysis }` and returns a validated non-empty PDF Blob.
 */
export async function generateResumeATSReport(
  analysis: ResumeAnalysisResponse
): Promise<Blob> {
  const validatedAnalysis = validateResumeATSResponse(analysis);
  const { url, apiKey } = await resolveRequestTarget(RESUME_ATS_REPORT_PATH);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(apiKey ? { 'X-API-Key': apiKey } : {}),
  };

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ analysis: validatedAnalysis }),
    });
  } catch (err) {
    const reason = err instanceof Error && err.message ? err.message : 'Network error';
    throw new ResumeATSApiError(
      `Unable to reach Resume ATS backend (${reason}). Ensure the ANVIL backend server is running.`
    );
  }

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new ResumeATSApiError(detail, response.status, detail);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/pdf')) {
    throw new ResumeATSApiError(
      'Unexpected response format from report endpoint: expected a PDF document.',
      response.status
    );
  }

  let pdfBlob: Blob;
  try {
    pdfBlob = await response.blob();
  } catch {
    throw new ResumeATSApiError('Failed to read generated PDF report response.', response.status);
  }

  if (!pdfBlob || pdfBlob.size <= 0) {
    throw new ResumeATSApiError('Resume ATS server returned an empty PDF report.', response.status);
  }

  return pdfBlob;
}

export const resumeATSService: ResumeATSService = {
  analyzeResumeATS,
  generateResumeATSReport,
};
