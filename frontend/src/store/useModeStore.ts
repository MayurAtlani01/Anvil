import { create } from 'zustand';
import { Mode } from '@/types';
import { storage } from '@/services/storage/storage';

export type ExamSectionId =
  | 'syllabus'
  | 'formulas'
  | 'timer'
  | 'pyqs'
  | 'patterns'
  | 'revision'
  | 'quizzes';

export type InterviewSectionId = 'questions' | 'mock' | 'resume' | 'history';

const EXAM_ACTION_TO_SECTION: Record<string, ExamSectionId> = {
  syllabus: 'syllabus',
  exam_add_syllabus: 'syllabus',
  progress: 'syllabus',
  formulas: 'formulas',
  exam_add_formula: 'formulas',
  timer: 'timer',
  exam_study_pomodoro: 'timer',
  pyqs: 'pyqs',
  patterns: 'patterns',
  all: 'pyqs',
  bookmarks: 'pyqs',
  frequent: 'pyqs',
  search: 'formulas',
  exam_save_question: 'pyqs',
  revision: 'revision',
  exam_revision_note: 'revision',
  quizzes: 'quizzes',
  exam_quiz: 'quizzes',
};

const INTERVIEW_ACTION_TO_SECTION: Record<string, InterviewSectionId> = {
  questions: 'questions',
  rounds: 'questions',
  bookmarks: 'questions',
  mock: 'mock',
  resume: 'resume',
  history: 'history',
  stats: 'history',
};

export function resolveExamSection(subView?: string | null): ExamSectionId {
  if (!subView) return 'syllabus';
  return EXAM_ACTION_TO_SECTION[subView] || 'syllabus';
}

export function resolveInterviewSection(subView?: string | null): InterviewSectionId {
  if (!subView) return 'questions';
  return INTERVIEW_ACTION_TO_SECTION[subView] || 'questions';
}

function resolveDefaultSubView(mode: Mode, rememberedExam: ExamSectionId, rememberedInterview: InterviewSectionId): string {
  if (mode === 'exam') return rememberedExam;
  if (mode === 'interview') return rememberedInterview;
  return 'notes';
}

interface ActiveTabContext {
  id?: number;
  url: string;
  title: string;
  extractedText?: string;
  wordCount?: number;
}

interface ModeState {
  mode: Mode;
  subView: string;
  examSection: ExamSectionId;
  interviewSection: InterviewSectionId;
  tabContext: ActiveTabContext;
  isHydrated: boolean;
  setMode: (mode: Mode, subView?: string) => void;
  setSubView: (subView: string) => void;
  setTabContext: (context: Partial<ActiveTabContext>) => void;
  hydrate: () => Promise<void>;
}

export const useModeStore = create<ModeState>((set, get) => ({
  mode: 'reading',
  subView: 'notes',
  examSection: 'syllabus',
  interviewSection: 'questions',
  tabContext: {
    url: '',
    title: '',
    extractedText: '',
    wordCount: 0,
  },
  isHydrated: false,

  setMode: (mode, subView) => {
    const state = get();
    const resolvedSubView = subView
      ? mode === 'exam'
        ? resolveExamSection(subView)
        : mode === 'interview'
        ? resolveInterviewSection(subView)
        : subView
      : resolveDefaultSubView(mode, state.examSection, state.interviewSection);

    const nextExamSection = mode === 'exam' ? resolveExamSection(resolvedSubView) : state.examSection;
    const nextInterviewSection =
      mode === 'interview' ? resolveInterviewSection(resolvedSubView) : state.interviewSection;

    set({
      mode,
      subView: resolvedSubView,
      examSection: nextExamSection,
      interviewSection: nextInterviewSection,
    });
    storage.set('anvil_active_mode', { mode, subView: resolvedSubView });
    storage.set('anvil_mode', mode);
  },

  setSubView: (subView) => {
    const { mode } = get();
    if (mode === 'exam') {
      const next = resolveExamSection(subView);
      set({ subView: next, examSection: next });
      storage.set('anvil_active_mode', { mode, subView: next });
      return;
    }
    if (mode === 'interview') {
      const next = resolveInterviewSection(subView);
      set({ subView: next, interviewSection: next });
      storage.set('anvil_active_mode', { mode, subView: next });
      return;
    }
    set({ subView });
    storage.set('anvil_active_mode', { mode, subView });
  },

  setTabContext: (context) => {
    set((state) => ({
      tabContext: { ...state.tabContext, ...context },
    }));
  },

  hydrate: async () => {
    const rawMode = await storage.get<string>('anvil_mode', 'reading');
    const saved = await storage.get<{ mode: Mode; subView: string }>('anvil_active_mode', {
      mode: (rawMode as Mode) || 'reading',
      subView: rawMode === 'interview' ? 'questions' : rawMode === 'exam' ? 'syllabus' : 'notes',
    });
    const effectiveMode = (rawMode as Mode) || saved.mode || 'reading';
    const rawSubView = saved.mode === effectiveMode ? saved.subView : undefined;
    const examSection = effectiveMode === 'exam' ? resolveExamSection(rawSubView) : 'syllabus';
    const interviewSection =
      effectiveMode === 'interview' ? resolveInterviewSection(rawSubView) : 'questions';
    const effectiveSubView =
      effectiveMode === 'exam'
        ? examSection
        : effectiveMode === 'interview'
        ? interviewSection
        : rawSubView || 'notes';

    set({
      mode: effectiveMode,
      subView: effectiveSubView,
      examSection,
      interviewSection,
      isHydrated: true,
    });
  },
}));
