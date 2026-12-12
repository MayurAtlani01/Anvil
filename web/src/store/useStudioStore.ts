import { create } from 'zustand';
import { studioApi } from '@/services/studioApi';
import type {
  ExamAttempt,
  GeneratedExam,
  NavPageId,
  StudioAnalytics,
  StudioCapabilities,
  StudioResource,
  StudioSubject,
  StudioWorkflowStep,
} from '@/types/studio';

interface StudioStoreState {
  activeNav: NavPageId;
  studioStep: StudioWorkflowStep;
  capabilities: StudioCapabilities | null;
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
      const [capabilities, subjects, resources, exams, attempts, analytics] = await Promise.all([
        studioApi.getCapabilities(),
        studioApi.listSubjects(),
        studioApi.listResources(),
        studioApi.listExams(),
        studioApi.listAttempts(),
        studioApi.getAnalytics(),
      ]);

      const currentExamId = get().activeExamId;
      const resolvedExamId =
        currentExamId && exams.some((e) => e.id === currentExamId)
          ? currentExamId
          : exams[0]?.id || null;

      set({
        capabilities,
        subjects,
        resources,
        exams,
        attempts,
        analytics,
        activeExamId: resolvedExamId,
        isBootstrapping: false,
      });
    } catch (err) {
      set({
        isBootstrapping: false,
        errorMessage: err instanceof Error ? err.message : 'Failed to connect to ANVIL backend.',
      });
    }
  },

  refreshAll: async () => {
    try {
      const [subjects, resources, exams, attempts, analytics] = await Promise.all([
        studioApi.listSubjects(),
        studioApi.listResources(),
        studioApi.listExams(),
        studioApi.listAttempts(),
        studioApi.getAnalytics(),
      ]);
      set({ subjects, resources, exams, attempts, analytics });
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : 'Failed to refresh workspace.',
      });
    }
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
    set((state) => ({
      subjects: state.subjects.filter((s) => s.id !== subjectId),
    })),
}));
