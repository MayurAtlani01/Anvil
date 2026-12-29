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

/** The first page of every mode, from which its sections open. */
export const HOME_VIEW = 'home';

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

function resolveSubView(mode: Mode, subView?: string): string {
  if (!subView || subView === HOME_VIEW) return HOME_VIEW;
  if (mode === 'exam') return resolveExamSection(subView);
  if (mode === 'interview') return resolveInterviewSection(subView);
  return subView;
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
  tabContext: ActiveTabContext;
  isHydrated: boolean;
  setMode: (mode: Mode, subView?: string) => void;
  setSubView: (subView: string) => void;
  setTabContext: (context: Partial<ActiveTabContext>) => void;
  hydrate: () => Promise<void>;
}

export const useModeStore = create<ModeState>((set, get) => ({
  mode: 'reading',
  subView: HOME_VIEW,
  tabContext: {
    url: '',
    title: '',
    extractedText: '',
    wordCount: 0,
  },
  isHydrated: false,

  setMode: (mode, subView) => {
    const next = resolveSubView(mode, subView);
    set({ mode, subView: next });
    storage.set('anvil_active_mode', { mode, subView: next });
    storage.set('anvil_mode', mode);
  },

  setSubView: (subView) => {
    const { mode } = get();
    const next = resolveSubView(mode, subView);
    set({ subView: next });
    storage.set('anvil_active_mode', { mode, subView: next });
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
      subView: HOME_VIEW,
    });
    const mode = (rawMode as Mode) || saved.mode || 'reading';
    set({
      mode,
      subView: resolveSubView(mode, saved.mode === mode ? saved.subView : undefined),
      isHydrated: true,
    });
  },
}));
