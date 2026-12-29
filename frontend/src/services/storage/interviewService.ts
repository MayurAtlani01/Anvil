import { InterviewService } from '../api/interview';
import { DifficultyLevel, InterviewRound, InterviewSession, Question, ResumeAnalysis } from '@/types';
import { storage } from './storage';
import { apiFetch } from '../api/apiClient';
import { canonicalizeRoundId, readResumeFileContent } from '@/utils/interviewHelpers';

const SESSIONS_STORAGE_KEY = 'anvil_interview_sessions_data';
const RESUME_STORAGE_KEY = 'anvil_resume_analysis_data';
const INTERVIEW_QUESTIONS_KEY = 'anvil_interview_questions_data';

// Standard Practice Tracks definitions (canonical IDs matching backend /api/interview/rounds)
export const DEFAULT_INTERVIEW_ROUNDS: InterviewRound[] = [
  {
    id: 'round-dsa',
    title: 'Data Structures & Algorithms',
    category: 'dsa',
    description: 'Algorithmic problem-solving, complexity analysis, and edge-case handling.',
    estimatedDurationMin: 35,
    totalQuestions: 0,
    difficulty: 'medium',
  },
  {
    id: 'round-system_design',
    title: 'System Design & Architecture',
    category: 'system_design',
    description: 'Architecture, scalability, caching, load balancing, and data consistency.',
    estimatedDurationMin: 45,
    totalQuestions: 0,
    difficulty: 'hard',
  },
  {
    id: 'round-technical',
    title: 'Core Technical & Concurrency',
    category: 'technical',
    description: 'Operating systems, concurrency, database indexing, and networking protocols.',
    estimatedDurationMin: 30,
    totalQuestions: 0,
    difficulty: 'medium',
  },
  {
    id: 'round-hr',
    title: 'Behavioral & Leadership (STAR)',
    category: 'hr',
    description: 'Conflict resolution, leadership, ownership, and engineering collaboration.',
    estimatedDurationMin: 25,
    totalQuestions: 0,
    difficulty: 'easy',
  },
];

export const DEFAULT_INTERVIEW_QUESTIONS: Question[] = [];
export const DEFAULT_INTERVIEW_SESSIONS: InterviewSession[] = [];
export const DEFAULT_RESUME_ANALYSIS: ResumeAnalysis | null = null;

const MOCK_QUESTION_IDS = new Set([
  'q-dsa-1', 'q-dsa-2', 'q-dsa-3', 'q-dsa-4',
  'q-sys-1', 'q-sys-2', 'q-sys-3',
  'q-tech-1', 'q-tech-2', 'q-tech-3',
  'q-hr-1', 'q-hr-2',
]);

export class StorageInterviewService implements InterviewService {
  async getRounds(): Promise<InterviewRound[]> {
    const apiData = await apiFetch<InterviewRound[]>('/api/interview/rounds');
    if (apiData !== null) {
      return apiData;
    }

    const questions = await this.getAllQuestions();
    return DEFAULT_INTERVIEW_ROUNDS.map((round) => ({
      ...round,
      totalQuestions: questions.filter((q) => q.category === round.category).length,
    }));
  }

  async getAllQuestions(): Promise<Question[]> {
    let questions = await storage.get<Question[]>(INTERVIEW_QUESTIONS_KEY, []);
    if (!questions) questions = [];
    return questions.filter((q) => !MOCK_QUESTION_IDS.has(q.id));
  }

  async addQuestion(question: Question): Promise<Question> {
    const apiData = await apiFetch<Question>('/api/interview/questions', {
      method: 'POST',
      body: JSON.stringify(question),
    });
    if (apiData !== null) {
      return apiData;
    }

    const questions = await this.getAllQuestions();
    questions.unshift(question);
    await storage.set(INTERVIEW_QUESTIONS_KEY, questions);
    return question;
  }

  async getQuestionsForRound(roundId?: string, difficulty?: DifficultyLevel): Promise<Question[]> {
    const params = new URLSearchParams();
    if (roundId) params.append('roundId', roundId);
    if (difficulty) params.append('difficulty', difficulty);

    const queryStr = params.toString() ? `?${params.toString()}` : '';
    const apiData = await apiFetch<Question[]>(`/api/interview/questions${queryStr}`);
    if (apiData !== null) {
      return apiData;
    }

    let questions = await this.getAllQuestions();
    const round = DEFAULT_INTERVIEW_ROUNDS.find((r) => r.id === roundId);

    if (round) {
      questions = questions.filter((q) => q.category === round.category);
    }
    if (difficulty) {
      questions = questions.filter((q) => q.difficulty === difficulty);
    }
    return questions;
  }

  async startSession(roundId: string, difficulty?: DifficultyLevel): Promise<InterviewSession> {
    const apiData = await apiFetch<InterviewSession>('/api/interview/sessions', {
      method: 'POST',
      body: JSON.stringify({ roundId, difficulty }),
    });
    if (apiData !== null) {
      return apiData;
    }

    const round = DEFAULT_INTERVIEW_ROUNDS.find((r) => r.id === roundId) || DEFAULT_INTERVIEW_ROUNDS[0];
    let questions = await this.getQuestionsForRound(round.id, difficulty);

    if (questions.length === 0) {
      questions = await this.getAllQuestions();
    }

    if (questions.length === 0) {
      questions = [
        {
          id: `q-live-${Date.now()}`,
          title: `${round.title} Live Practice Prompt`,
          prompt: `Please explain your systematic approach to solving a core ${round.title} challenge. Outline your architecture or algorithm, complexity tradeoffs, and edge-case handling.`,
          description: 'Live interactive practice prompt',
          mode: 'interview',
          category: round.category,
          difficulty: difficulty || 'medium',
          tags: [round.category, 'practice'],
        },
      ];
    }

    const canonicalRoundId = canonicalizeRoundId(round.id);
    const newSession: InterviewSession = {
      id: `session-${Date.now()}`,
      roundId: canonicalRoundId,
      roundTitle: round.title,
      status: 'in_progress',
      startTime: new Date().toISOString(),
      currentQuestionIndex: 0,
      questions: questions.slice(0, 5),
      answers: [],
    };

    const sessions = await this.getSessionHistory();
    sessions.unshift(newSession);
    await storage.set(SESSIONS_STORAGE_KEY, sessions);

    return newSession;
  }

  async submitAnswer(sessionId: string, questionId: string, answerText: string): Promise<InterviewSession> {
    const apiData = await apiFetch<InterviewSession>(`/api/interview/sessions/${sessionId}/answer`, {
      method: 'POST',
      body: JSON.stringify({ questionId, answerText }),
    });
    if (apiData !== null) {
      return apiData;
    }

    const sessions = await this.getSessionHistory();
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);

    const existingAnswerIdx = session.answers.findIndex((a) => a.questionId === questionId);

    const feedback = {
      score: undefined as unknown as number,
      strengths: [],
      improvements: ['Backend AI evaluation is unavailable in offline mode; response recorded locally.'],
      keyTakeaway: 'Response recorded locally (AI grading requires backend connection).',
    };

    const answerEntry = {
      questionId,
      answerText,
      feedback,
    };

    if (existingAnswerIdx !== -1) {
      session.answers[existingAnswerIdx] = answerEntry;
    } else {
      session.answers.push(answerEntry);
    }

    if (session.currentQuestionIndex < session.questions.length - 1) {
      session.currentQuestionIndex += 1;
    }

    await storage.set(SESSIONS_STORAGE_KEY, sessions);
    return session;
  }

  async finishSession(sessionId: string): Promise<InterviewSession> {
    const apiData = await apiFetch<InterviewSession>(`/api/interview/sessions/${sessionId}/finish`, {
      method: 'POST',
    });
    if (apiData !== null) {
      return apiData;
    }

    const sessions = await this.getSessionHistory();
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`Session ${sessionId} not found`);

    session.status = 'completed';
    session.endTime = new Date().toISOString();

    const evaluatedScores = session.answers
      .map((a) => a.feedback?.score)
      .filter((s): s is number => typeof s === 'number' && !Number.isNaN(s));
    const totalScore =
      evaluatedScores.length > 0
        ? Math.round(evaluatedScores.reduce((acc, s) => acc + s, 0) / evaluatedScores.length)
        : (null as unknown as number);

    session.overallFeedback = {
      totalScore,
      summary:
        totalScore !== null
          ? `Completed ${session.roundTitle} with evaluated readiness score of ${totalScore}%.`
          : `Completed ${session.roundTitle} with ${session.answers.length} responses recorded (AI evaluation unavailable offline).`,
      strengths: [],
      focusAreas: [],
      recommendation:
        totalScore !== null
          ? totalScore >= 80
            ? 'Ready for onsite technical round.'
            : 'Recommend targeted practice.'
          : 'Connect to ANVIL backend for AI scoring and personalized coaching.',
    };

    await storage.set(SESSIONS_STORAGE_KEY, sessions);
    return session;
  }

  async getSession(sessionId: string): Promise<InterviewSession | null> {
    const apiData = await apiFetch<InterviewSession>(`/api/interview/sessions/${sessionId}`);
    if (apiData !== null) {
      return apiData;
    }

    const sessions = await this.getSessionHistory();
    return sessions.find((s) => s.id === sessionId) || null;
  }

  async getSessionHistory(): Promise<InterviewSession[]> {
    const apiData = await apiFetch<InterviewSession[]>('/api/interview/sessions');
    if (apiData !== null) {
      return apiData;
    }

    let sessions = await storage.get<InterviewSession[]>(SESSIONS_STORAGE_KEY, []);
    if (!sessions) sessions = [];
    return sessions.filter((s) => s.id !== 'session-seed-1');
  }

  async uploadResumeFile(file: File, targetRole?: string): Promise<ResumeAnalysis> {
    const payload = await readResumeFileContent(file);
    const isTxtOrMd = file.name.toLowerCase().endsWith('.txt') || file.name.toLowerCase().endsWith('.md');
    if (isTxtOrMd) {
      return await this.analyzeResume(file.name, payload.text);
    }

    // For PDF / DOCX, attempt direct backend multipart parsing via pypdf / XML extractor first
    const cfg = await storage.get<{ backendUrl?: string; apiKey?: string }>('anvil_api_config', {});
    const baseUrl = (cfg?.backendUrl && cfg.backendUrl.trim())
      ? cfg.backendUrl.trim().replace(/\/+$/, '')
      : 'http://127.0.0.1:8000';
    const formData = new FormData();
    formData.append('file', file);
    if (targetRole) formData.append('targetRole', targetRole);

    const headers: Record<string, string> = {};
    if (cfg?.apiKey) headers['X-API-Key'] = cfg.apiKey;

    try {
      const resp = await fetch(`${baseUrl}/api/interview/resume/upload`, {
        method: 'POST',
        headers,
        body: formData,
      });
      if (resp.ok) {
        const parsed = (await resp.json()) as ResumeAnalysis;
        await storage.set(RESUME_STORAGE_KEY, parsed);
        return parsed;
      }
    } catch {
      // Fall through to text analysis check if multipart fetch failed
    }

    return await this.analyzeResume(file.name, payload.text);
  }

  async analyzeResume(fileName: string, fileContent: string): Promise<ResumeAnalysis> {
    const cleanText = (fileContent || '').trim();
    if (cleanText.length < 5) {
      throw new Error('Resume file contains no readable text to analyze.');
    }

    const apiData = await apiFetch<ResumeAnalysis>('/api/interview/resume/analyze', {
      method: 'POST',
      body: JSON.stringify({ fileName, fileContent: cleanText }),
    });
    if (apiData !== null) {
      return apiData;
    }

    throw new Error(
      'Resume ATS analysis requires an active authenticated backend AI connection. No score was fabricated offline.'
    );
  }

  async getLastResumeAnalysis(): Promise<ResumeAnalysis | null> {
    const apiData = await apiFetch<ResumeAnalysis>('/api/interview/resume/latest');
    if (apiData !== null) {
      return apiData;
    }

    const resume = await storage.get<ResumeAnalysis | null>(RESUME_STORAGE_KEY, null);
    if (resume && (resume.id === 'resume-demo-01' || resume.id === 'resume-mock-01')) {
      return null;
    }
    return resume || null;
  }
}
