import { create } from 'zustand';
import { DifficultyLevel, InterviewRound, InterviewSession, Question } from '@/types';
import { interviewService, progressService } from '@/services';
import { storage } from '@/services/storage/storage';

export type InterviewSubTab = 'questions' | 'mock' | 'resume' | 'history';
export type InterviewQuestionsView = 'rounds' | 'bookmarked';
export type InterviewSidebarFeature = 'rounds' | 'resume' | 'stats' | 'bookmarks' | 'mock';

export interface InterviewNavState {
  activeFeature: InterviewSidebarFeature;
  activeSubTab: InterviewSubTab;
  questionsView: InterviewQuestionsView;
}

export const INTERVIEW_NAV_STORAGE_KEY = 'anvil_interview_nav';

const FEATURE_TO_SUBTAB: Record<InterviewSidebarFeature, { activeSubTab: InterviewSubTab; questionsView?: InterviewQuestionsView }> = {
  rounds: { activeSubTab: 'questions', questionsView: 'rounds' },
  bookmarks: { activeSubTab: 'questions', questionsView: 'bookmarked' },
  mock: { activeSubTab: 'mock' },
  resume: { activeSubTab: 'resume' },
  stats: { activeSubTab: 'history' },
};

export function mapFeatureToInterviewNav(
  feature: InterviewSidebarFeature,
  currentQuestionsView: InterviewQuestionsView = 'rounds'
): InterviewNavState {
  const mapped = FEATURE_TO_SUBTAB[feature] || FEATURE_TO_SUBTAB.rounds;
  return {
    activeFeature: feature,
    activeSubTab: mapped.activeSubTab,
    questionsView: mapped.questionsView ?? currentQuestionsView,
  };
}

interface InterviewState {
  rounds: InterviewRound[];
  questions: Question[];
  activeSession: InterviewSession | null;
  history: InterviewSession[];
  selectedDifficulty: DifficultyLevel | 'all';
  selectedRoundId: string;
  activeFeature: InterviewSidebarFeature;
  activeSubTab: InterviewSubTab;
  questionsView: InterviewQuestionsView;
  isEvaluatingAnswer: boolean;
  isLoading: boolean;
  sessionError: string | null;
  loadInitialData: () => Promise<void>;
  hydrateNav: () => Promise<void>;
  applyNavState: (nav: Partial<InterviewNavState>, persist?: boolean) => void;
  selectSidebarFeature: (feature: InterviewSidebarFeature, persist?: boolean) => void;
  setActiveSubTab: (subTab: InterviewSubTab, persist?: boolean) => void;
  setQuestionsView: (view: InterviewQuestionsView, persist?: boolean) => void;
  startInterview: (roundId: string, difficulty?: DifficultyLevel | 'all') => Promise<InterviewSession>;
  submitAnswer: (answerText: string) => Promise<void>;
  finishSession: () => Promise<InterviewSession>;
  setSelectedDifficulty: (difficulty: DifficultyLevel | 'all') => void;
  setSelectedRoundId: (roundId: string) => void;
  resetActiveSession: () => void;
}

export const useInterviewStore = create<InterviewState>((set, get) => ({
  rounds: [],
  questions: [],
  activeSession: null,
  history: [],
  selectedDifficulty: 'all',
  selectedRoundId: 'round-dsa',
  activeFeature: 'rounds',
  activeSubTab: 'questions',
  questionsView: 'rounds',
  isEvaluatingAnswer: false,
  isLoading: false,
  sessionError: null,

  hydrateNav: async () => {
    try {
      const saved = await storage.get<Partial<InterviewNavState> | null>(INTERVIEW_NAV_STORAGE_KEY, null);
      if (saved) {
        const activeFeature = saved.activeFeature || 'rounds';
        const fallback = mapFeatureToInterviewNav(activeFeature, saved.questionsView || 'rounds');
        set({
          activeFeature,
          activeSubTab: saved.activeSubTab || fallback.activeSubTab,
          questionsView: saved.questionsView || fallback.questionsView,
        });
      }
    } catch (err) {
      console.error('[InterviewStore] Failed to hydrate nav state:', err);
    }
  },

  applyNavState: (nav, persist = false) => {
    const state = get();
    const next: InterviewNavState = {
      activeFeature: nav.activeFeature ?? state.activeFeature,
      activeSubTab: nav.activeSubTab ?? state.activeSubTab,
      questionsView: nav.questionsView ?? state.questionsView,
    };
    set(next);
    if (persist) {
      storage.set(INTERVIEW_NAV_STORAGE_KEY, next);
    }
  },

  selectSidebarFeature: (feature, persist = true) => {
    const next = mapFeatureToInterviewNav(feature, get().questionsView);
    set(next);
    if (persist) {
      storage.set(INTERVIEW_NAV_STORAGE_KEY, next);
    }
  },

  setActiveSubTab: (activeSubTab, persist = true) => {
    const { questionsView } = get();
    const activeFeature: InterviewSidebarFeature =
      activeSubTab === 'questions'
        ? questionsView === 'bookmarked'
          ? 'bookmarks'
          : 'rounds'
        : activeSubTab === 'mock'
        ? 'mock'
        : activeSubTab === 'resume'
        ? 'resume'
        : 'stats';
    const next: InterviewNavState = { activeFeature, activeSubTab, questionsView };
    set(next);
    if (persist) {
      storage.set(INTERVIEW_NAV_STORAGE_KEY, next);
    }
  },

  setQuestionsView: (questionsView, persist = true) => {
    const { activeSubTab } = get();
    const activeFeature: InterviewSidebarFeature =
      activeSubTab === 'questions'
        ? questionsView === 'bookmarked'
          ? 'bookmarks'
          : 'rounds'
        : get().activeFeature;
    const next: InterviewNavState = { activeFeature, activeSubTab, questionsView };
    set(next);
    if (persist) {
      storage.set(INTERVIEW_NAV_STORAGE_KEY, next);
    }
  },

  loadInitialData: async () => {
    set({ isLoading: true, sessionError: null });
    try {
      const rounds = await interviewService.getRounds();
      const history = await interviewService.getSessionHistory();
      const questions = await interviewService.getQuestionsForRound('round-dsa');

      set({
        rounds,
        history,
        questions,
        isLoading: false,
      });
    } catch (err) {
      console.error('[InterviewStore] Failed to load data:', err);
      set({ isLoading: false });
    }
  },

  startInterview: async (roundId, difficulty) => {
    set({ isLoading: true, sessionError: null });
    try {
      const session = await interviewService.startSession(
        roundId,
        difficulty === 'all' ? undefined : difficulty
      );
      set({ activeSession: session, isLoading: false });
      return session;
    } catch (err: any) {
      set({ isLoading: false, sessionError: err.message || 'Unable to start interview session.' });
      throw err;
    }
  },

  submitAnswer: async (answerText: string) => {
    const { activeSession } = get();
    if (!activeSession) return;

    const currentQuestion = activeSession.questions[activeSession.currentQuestionIndex];
    if (!currentQuestion) return;

    set({ isEvaluatingAnswer: true });
    try {
      const updatedSession = await interviewService.submitAnswer(
        activeSession.id,
        currentQuestion.id,
        answerText
      );

      // Record activity in progress
      await progressService.recordActivity({
        mode: 'interview',
        activityType: 'interview_question_answered',
        score: 100,
        metadata: { questionTitle: currentQuestion.title },
      });

      set({ activeSession: updatedSession, isEvaluatingAnswer: false });
    } catch (err) {
      console.error('[InterviewStore] Failed to submit answer:', err);
      set({ isEvaluatingAnswer: false });
    }
  },

  finishSession: async () => {
    const { activeSession } = get();
    if (!activeSession) throw new Error('No active session');

    const finished = await interviewService.finishSession(activeSession.id);
    const history = await interviewService.getSessionHistory();

    await progressService.recordActivity({
      mode: 'interview',
      activityType: 'interview_session_completed',
      score: 100,
      metadata: { roundTitle: finished.roundTitle },
    });

    set({ activeSession: finished, history });
    return finished;
  },

  setSelectedDifficulty: (selectedDifficulty) => set({ selectedDifficulty }),
  setSelectedRoundId: (selectedRoundId) => set({ selectedRoundId }),
  resetActiveSession: () => set({ activeSession: null, sessionError: null }),
}));
