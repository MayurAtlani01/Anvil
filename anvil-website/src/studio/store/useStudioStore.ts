import { create } from 'zustand';
import { ApiError } from '@/features/auth/services/authService';
import { getWorkspaceId, setWorkspaceId, studioApi } from '@/studio/services/studioApi';
import { clearSubjectFromCachedEntities } from '@/studio/utils/studioReliability';
import type {
  ExamAttempt,
  GeneratedExam,
  NavPageId,
  StudioAnalytics,
  StudioCapabilities,
  StudioResource,
  StudioSubject,
  StudioMe,
  StudioUserInfo,
  StudioWorkflowStep,
} from '@/studio/types/studio';

/** Everything that belongs to one person. Cleared whenever the signed-in user changes. */
const NO_USER_DATA = {
  authUser: null,
  workspaces: [],
  subjects: [],
  resources: [],
  exams: [],
  attempts: [],
  analytics: null,
  activeExamId: null,
  activeAttemptId: null,
  studioStep: 'configure' as StudioWorkflowStep,
};

interface StudioStoreState {
  activeNav: NavPageId;
  studioStep: StudioWorkflowStep;
  capabilities: StudioCapabilities | null;
  authUser: StudioUserInfo | null;
  authRequired: boolean;
  workspaces: StudioMe['workspaces'];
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
  newPaper: () => void;
  openPaper: (examId: string) => void;
  openAttempt: (attempt: ExamAttempt) => void;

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
  ...NO_USER_DATA,
  capabilities: null,
  authRequired: false,
  bridgeSubjectHint: initialUrlState.subjectHint,

  isBootstrapping: false,
  errorMessage: null,

  setActiveNav: (activeNav) => {
    // Keeps the open section after a reload, and in a copied link.
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?section=${activeNav}`);
    set({ activeNav });
  },
  setStudioStep: (studioStep) => set({ studioStep }),
  newPaper: () => {
    set({ studioStep: 'configure' });
    get().setActiveNav('studio');
  },
  openPaper: (activeExamId) => {
    set({ activeExamId, studioStep: 'paper' });
    get().setActiveNav('studio');
  },
  openAttempt: (attempt) => {
    set({
      activeExamId: attempt.examId,
      activeAttemptId: attempt.id,
      studioStep:
        attempt.status === 'evaluated' ? 'results' : attempt.submissionMode === 'handwritten_pdf' ? 'handwritten' : 'exam',
    });
    get().setActiveNav('studio');
  },

  bootstrap: async () => {
    set({ isBootstrapping: true, errorMessage: null });
    try {
      const capabilities = await studioApi.getCapabilities();
      set({ capabilities });

      const me = await studioApi.getMe();
      if (me.user.id !== get().authUser?.id) set(NO_USER_DATA);
      if (!me.workspaces.some((w) => w.id === getWorkspaceId())) setWorkspaceId(me.workspaceId);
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
        authUser: me.user,
        workspaces: me.workspaces,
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
      const signedOut = err instanceof ApiError && err.status === 401;
      set({
        ...(signedOut ? NO_USER_DATA : {}),
        isBootstrapping: false,
        authRequired: signedOut || !get().authUser,
        errorMessage: signedOut ? null : err instanceof Error ? err.message : 'Failed to connect to the ANVIL server.',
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
        errorMessage: err instanceof Error ? err.message : 'Could not refresh.',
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
