/** The interview for one job. It runs on the server only: without an account or a connection there is none. */
import type { ApiRequest } from '@/background/authSession';
import type { AnswerFeedback, InterviewSession, Question } from '@/types';
import { apiRequest, toUpload } from './apiClient';

export const LIVE_ROUND_ID = 'job';

export type Mood = 'friendly' | 'strict' | 'quiet';
export type Interviewer = 'people' | 'tech' | 'manager';

export interface LiveSetup {
  jobText: string;
  resumeText: string;
  mood: Mood;
  panel: boolean;
  codeRound: boolean;
}

export interface Delivery {
  spoken: boolean;
  seconds: number;
  startDelay: number;
  words: number;
  fillers: number;
}

export interface LiveQuestion extends Question {
  skill: string;
  interviewer: Interviewer;
  kind: 'talk' | 'code';
  followUpOf?: string;
  brief?: LiveBrief;
}

export interface LiveBrief {
  role: string;
  company: string;
  resumeSummary: string;
  mood: Mood;
  panel: boolean;
  codeRound: boolean;
}

export interface LiveAnswer {
  questionId: string;
  answerText: string;
  delivery: Delivery;
  reply: string;
  feedback: AnswerFeedback | null;
}

export interface SkillScore {
  name: string;
  score: number;
}

export interface LiveReport {
  totalScore: number;
  hired: boolean;
  hireScore: number;
  summary: string;
  strengths: string[];
  focusAreas: string[];
  recommendation: string;
  skills: SkillScore[];
  previous: { totalScore: number; skills: SkillScore[]; date: string } | null;
}

export type LiveSession = Omit<InterviewSession, 'questions' | 'answers' | 'overallFeedback'> & {
  questions: LiveQuestion[];
  answers: LiveAnswer[];
  overallFeedback?: LiveReport | null;
};

const BASE = '/api/interview/live';

export class LiveInterviewError extends Error {
  constructor(
    message: string,
    readonly kind: 'signed_out' | 'conflict' | 'other'
  ) {
    super(message);
  }
}

async function call<T>(path: string, options: ApiRequest = {}): Promise<T> {
  const result = await apiRequest(path, options);
  if (result.success) return result.data as T;
  if (result.reason === 'signed_out' || result.reason === 'session_expired') {
    throw new LiveInterviewError('Sign in with your ANVIL ID to start.', 'signed_out');
  }
  if (result.reason === 'network') {
    throw new LiveInterviewError('ANVIL could not be reached. Check your internet and try again.', 'other');
  }
  if (result.reason === 'http' && result.status === 409) throw new LiveInterviewError(result.error, 'conflict');
  if (/usage quota/i.test(result.error)) {
    throw new LiveInterviewError('You have used all interviews for today. Come back tomorrow.', 'other');
  }
  throw new LiveInterviewError(result.error, 'other');
}

const post = <T>(path: string, body: unknown = {}) =>
  call<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const liveInterview = {
  start: (setup: LiveSetup) => post<LiveSession>(BASE, setup),
  repeat: (session: LiveSession, resumeText: string) => {
    const { mood, panel, codeRound } = session.questions[0].brief!;
    return post<LiveSession>(BASE, { repeatOf: session.id, resumeText, mood, panel, codeRound });
  },
  get: (id: string) => call<LiveSession>(`/api/interview/sessions/${encodeURIComponent(id)}`),
  answer: (id: string, questionId: string, answerText: string, delivery: Delivery) =>
    post<LiveSession>(`${BASE}/${id}/answer`, { questionId, answerText, delivery }),
  nudge: (id: string, questionId: string, draft: string) =>
    post<{ reply: string }>(`${BASE}/${id}/nudge`, { questionId, draft }),
  finish: (id: string) => post<LiveSession>(`${BASE}/${id}/finish`),
  readResume: async (file: File) =>
    call<{ fileName: string; text: string }>(`${BASE}/resume-text`, { method: 'POST', upload: await toUpload(file) }),
};
