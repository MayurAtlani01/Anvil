import { create } from 'zustand';
import { getStoredAccessToken, studioApi } from '@/services/studioApi';
import { clearSubjectFromCachedEntities } from '@/utils/studioReliability';
import type {
  ExamAttempt,
  GeneratedExam,
  NavPageId,
  StudioAnalytics,
  StudioCapabilities,
  StudioResource,
  StudioSubject,
  StudioUserInfo,
  StudioWorkflowStep,
} from '@/types/studio';

interface StudioStoreState {
  activeNav: NavPageId;
  studioStep: StudioWorkflowStep;
  capabilities: StudioCapabilities | null;
  authUser: StudioUserInfo | null;
  authRequired: boolean;
  subjects: StudioSubject[];
  resources: StudioResource[];
  exams: GeneratedExam[];
  attempts: ExamAttempt[];
  analytics: StudioAnalytics | null;

  activeExamId: string | null;
  activeAttemptId: string | null;
  bridgeSubjectHint: string | null;

  isBootstrapping: boolean;
  errorMessage: string | null;

  setActiveNav: (nav: NavPageId) => void;
  setStudioStep: (step: StudioWorkflowStep) => void;
  setActiveExamId: (examId: string | null) => void;
  setActiveAttemptId: (attemptId: string | null) => void;
  clearError: () => void;

  bootstrap: () => Promise<void>;
  refreshAll: () => Promise<void>;
  loginUser: (email: string, password: string) => Promise<void>;
  registerUser: (email: string, fullName: string, password: string) => Promise<void>;
  logoutUser: () => Promise<void>;
  upsertExam: (exam: GeneratedExam) => void;
  upsertAttempt: (attempt: ExamAttempt) => void;
  upsertResource: (resource: StudioResource) => void;
  removeResource: (resourceId: string) => void;
  removeExam: (examId: string) => void;
  addSubject: (subject: StudioSubject) => void;
  removeSubject: (subjectId: string) => void;
}

function readInitialNavigationFromUrl(): { nav: NavPageId; subjectHint: string | null } {
  if (typeof window === 'undefined') return { nav: 'dashboard', subjectHint: null };
  const params = new URLSearchParams(window.location.search);
  const sectionParam = params.get('section') as NavPageId | null;
  const subjectParam = params.get('subject');
  const validNavs: NavPageId[] = [
    'dashboard',
    'studio',
    'resources',
    'pyq-explorer',
    'history',
    'analytics',
    'settings',
  ];
  const nav: NavPageId =
    sectionParam && validNavs.includes(sectionParam)
      ? sectionParam
      : subjectParam
      ? 'studio'
      : 'dashboard';
  return {
    nav,
    subjectHint: subjectParam ? subjectParam.trim().slice(0, 120) : null,
  };
}

const initialUrlState = readInitialNavigationFromUrl();

export const useStudioStore = create<StudioStoreState>((set, get) => ({
  activeNav: initialUrlState.nav,
  studioStep: 'configure',
  capabilities: null,
  authUser: null,
  authRequired: false,
  subjects: [],
  resources: [],
  exams: [],
  attempts: [],
  analytics: null,

  activeExamId: null,
  activeAttemptId: null,
  bridgeSubjectHint: initialUrlState.subjectHint,

  isBootstrapping: false,
  errorMessage: null,

  setActiveNav: (activeNav) => set({ activeNav }),
  setStudioStep: (studioStep) => set({ studioStep }),
  setActiveExamId: (activeExamId) => set({ activeExamId }),
  setActiveAttemptId: (activeAttemptId) => set({ activeAttemptId }),
  clearError: () => set({ errorMessage: null }),

  bootstrap: async () => {
    set({ isBootstrapping: true, errorMessage: null });
    try {
      const capabilities = await studioApi.getCapabilities();
      if (!getStoredAccessToken()) {
        set({
          capabilities,
          authUser: null,
          authRequired: true,
          isBootstrapping: false,
        });
        return;
      }

      const me = await studioApi.getMe();
      const [subjects, resources, exams, attempts, analytics] = await Promise.all([
        studioApi.listSubjects(),
        studioApi.listAllResources(),
        studioApi.listAllExams(),
        studioApi.listAllAttempts(),
        studioApi.getAnalytics(),
      ]);

      const currentExamId = get().activeExamId;
      const resolvedExamId =
        currentExamId && exams.some((e) => e.id === currentExamId)
          ? currentExamId
          : exams[0]?.id || null;

      set({
        capabilities,
        authUser: me.user,
        authRequired: false,
        subjects,
        resources,
        exams,
        attempts,
        analytics,
        activeExamId: resolvedExamId,
        isBootstrapping: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to ANVIL backend.';
      const unauth = /authentication required|invalid or expired|credentials/i.test(msg);
      set({
        isBootstrapping: false,
        authRequired: unauth,
        errorMessage: unauth ? null : msg,
      });
    }
  },

  refreshAll: async () => {
    try {
      const [subjects, resources, exams, attempts, analytics] = await Promise.all([
        studioApi.listSubjects(),
        studioApi.listAllResources(),
        studioApi.listAllExams(),
        studioApi.listAllAttempts(),
        studioApi.getAnalytics(),
      ]);
      set({ subjects, resources, exams, attempts, analytics });
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : 'Failed to refresh workspace.',
      });
    }
  },

  loginUser: async (email, password) => {
    const session = await studioApi.login({ email, password });
    set({ authUser: session.user, authRequired: false, errorMessage: null });
    await get().bootstrap();
  },

  registerUser: async (email, fullName, password) => {
    const session = await studioApi.register({ email, fullName, password });
    set({ authUser: session.user, authRequired: false, errorMessage: null });
    await get().bootstrap();
  },

  logoutUser: async () => {
    await studioApi.logout();
    set({
      authUser: null,
      authRequired: true,
      subjects: [],
      resources: [],
      exams: [],
      attempts: [],
      analytics: null,
      activeExamId: null,
      activeAttemptId: null,
    });
  },

  upsertExam: (exam) =>
    set((state) => ({
      exams: [exam, ...state.exams.filter((e) => e.id !== exam.id)],
      activeExamId: exam.id,
    })),

  upsertAttempt: (attempt) =>
    set((state) => ({
      attempts: [attempt, ...state.attempts.filter((a) => a.id !== attempt.id)],
      activeAttemptId: attempt.id,
    })),

  upsertResource: (resource) =>
    set((state) => ({
      resources: [resource, ...state.resources.filter((r) => r.id !== resource.id)],
    })),

  removeResource: (resourceId) =>
    set((state) => ({
      resources: state.resources.filter((r) => r.id !== resourceId),
    })),

  removeExam: (examId) =>
    set((state) => {
      const remaining = state.exams.filter((e) => e.id !== examId);
      return {
        exams: remaining,
        attempts: state.attempts.filter((a) => a.examId !== examId),
        activeExamId: state.activeExamId === examId ? remaining[0]?.id || null : state.activeExamId,
      };
    }),

  addSubject: (subject) =>
    set((state) => ({
      subjects: [subject, ...state.subjects.filter((s) => s.id !== subject.id)],
    })),

  removeSubject: (subjectId) =>
    set((state) => {
      const cleaned = clearSubjectFromCachedEntities(
        state.resources,
        state.exams,
        subjectId
      );
      return {
        subjects: state.subjects.filter((s) => s.id !== subjectId),
        resources: cleaned.resources,
        exams: cleaned.exams,
      };
    }),
}));
