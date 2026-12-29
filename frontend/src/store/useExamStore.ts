import { create } from 'zustand';
import {
  DifficultyLevel,
  ExamBankQuestion,
  ExamPendingCapture,
  ExamQuestionAttempt,
  ExamQuiz,
  ExamQuizAttempt,
  Formula,
  PomodoroPreset,
  PomodoroSessionRecord,
  PomodoroState,
  Question,
  RevisionNote,
  SyllabusChapter,
  SyllabusSubject,
  SyllabusTopic,
} from '@/types';
import { examService, progressService } from '@/services';
import { storage } from '@/services/storage/storage';
import { generateSyllabusId } from '@/modes/exam/syllabus/progressUtils';
import {
  createDefaultPomodoroState,
  pausePomodoro,
  PomodoroTargetOverrides,
  reconcilePomodoroState,
  resetPomodoro,
  resumePomodoro,
  skipPomodoroPhase,
  startPomodoro,
  updatePomodoroConfig,
} from '@/modes/exam/timer/pomodoroEngine';

function applyExamFilters(
  allPyqs: Question[],
  allFormulas: Formula[],
  allRevisionNotes: RevisionNote[],
  selectedSubject: string,
  selectedTopic: string,
  selectedDifficulty: DifficultyLevel | 'all',
  searchQuery: string
) {
  const sub = selectedSubject !== 'all' ? selectedSubject.toLowerCase().trim() : null;
  const top = selectedTopic !== 'all' ? selectedTopic.toLowerCase().trim() : null;
  const sq = searchQuery.toLowerCase().trim();

  const pyqs = allPyqs.filter((q) => {
    if (sub && q.subject?.toLowerCase().trim() !== sub) return false;
    if (top && q.topic?.toLowerCase().trim() !== top) return false;
    if (selectedDifficulty !== 'all' && q.difficulty !== selectedDifficulty) return false;
    if (sq) {
      return (
        q.title.toLowerCase().includes(sq) ||
        q.prompt.toLowerCase().includes(sq) ||
        (q.subject && q.subject.toLowerCase().includes(sq)) ||
        (q.topic && q.topic.toLowerCase().includes(sq)) ||
        (q.tags || []).some((t) => t.toLowerCase().includes(sq))
      );
    }
    return true;
  });

  const formulas = allFormulas.filter((f) => {
    if (sub && f.subject.toLowerCase().trim() !== sub) return false;
    if (top && f.topic.toLowerCase().trim() !== top) return false;
    if (sq) {
      return (
        f.name.toLowerCase().includes(sq) ||
        f.formula.toLowerCase().includes(sq) ||
        f.explanation.toLowerCase().includes(sq) ||
        f.subject.toLowerCase().includes(sq) ||
        f.topic.toLowerCase().includes(sq) ||
        (f.tags || []).some((t) => t.toLowerCase().includes(sq)) ||
        (f.variables || []).some(
          (v) => v.symbol.toLowerCase().includes(sq) || v.meaning.toLowerCase().includes(sq)
        )
      );
    }
    return true;
  });

  const revisionNotes = allRevisionNotes.filter((n) => {
    if (sub && n.subject.toLowerCase().trim() !== sub) return false;
    if (top && n.topic.toLowerCase().trim() !== top) return false;
    if (sq) {
      return (
        n.title.toLowerCase().includes(sq) ||
        n.summary.toLowerCase().includes(sq) ||
        n.subject.toLowerCase().includes(sq) ||
        n.topic.toLowerCase().includes(sq) ||
        (n.keyPoints || []).some((kp) => kp.toLowerCase().includes(sq))
      );
    }
    return true;
  });

  return { pyqs, formulas, revisionNotes };
}

interface ExamState {
  allPyqs: Question[];
  allFormulas: Formula[];
  allRevisionNotes: RevisionNote[];
  pyqs: Question[];
  formulas: Formula[];
  revisionNotes: RevisionNote[];
  syllabusSubjects: SyllabusSubject[];
  questionBank: ExamBankQuestion[];
  questionAttempts: ExamQuestionAttempt[];
  quizzes: ExamQuiz[];
  quizAttempts: ExamQuizAttempt[];
  pendingCapture: ExamPendingCapture | null;
  lastConsumedCaptureId: string | null;
  subjects: string[];
  topics: string[];
  rankedTopics: Array<{ topic: string; subject: string; count: number; weight: number }>;
  selectedSubject: string;
  selectedTopic: string;
  selectedDifficulty: DifficultyLevel | 'all';
  searchQuery: string;
  selectedPYQ: Question | null;
  selectedFormula: Formula | null;
  isLoading: boolean;
  isSyllabusLoading: boolean;
  syllabusError: string | null;
  pomodoroState: PomodoroState;
  pomodoroSessions: PomodoroSessionRecord[];
  loadExamData: () => Promise<void>;
  loadSyllabus: () => Promise<void>;
  syncPomodoro: () => Promise<void>;
  startPomodoroTimer: () => Promise<void>;
  pausePomodoroTimer: () => Promise<void>;
  resumePomodoroTimer: () => Promise<void>;
  resetPomodoroTimer: () => Promise<void>;
  skipPomodoroTimerPhase: () => Promise<void>;
  setPomodoroPreset: (preset: PomodoroPreset, focusMinutes?: number, breakMinutes?: number) => Promise<void>;
  setPomodoroTarget: (target: PomodoroTargetOverrides) => Promise<void>;
  filterPYQs: () => Promise<void>;
  filterFormulas: () => Promise<void>;
  setSelectedSubject: (subject: string) => void;
  setSelectedTopic: (topic: string) => void;
  setSelectedDifficulty: (difficulty: DifficultyLevel | 'all') => void;
  setSearchQuery: (query: string) => void;
  setSelectedPYQ: (pyq: Question | null) => void;
  setSelectedFormula: (formula: Formula | null) => void;
  addRevisionNote: (note: RevisionNote) => Promise<RevisionNote>;
  updateRevisionNote: (id: string, patch: Partial<RevisionNote>) => Promise<RevisionNote>;
  deleteRevisionNote: (id: string) => Promise<void>;
  addFormula: (formula: Formula) => Promise<Formula>;
  updateFormula: (id: string, patch: Partial<Formula>) => Promise<Formula>;
  deleteFormula: (id: string) => Promise<void>;
  reviewFormula: (formula: Formula) => Promise<void>;
  solvePYQ: (questionId: string) => Promise<void>;

  // Personal Question Bank & Exam Capture actions
  consumePendingCapture: () => Promise<ExamPendingCapture | null>;
  receiveToolbarCapture: (capture: ExamPendingCapture) => void;
  redirectCaptureToRevisionNote: (capture: { text: string; url?: string; title?: string }) => void;
  clearPendingCapture: () => void;
  addBankQuestion: (question: ExamBankQuestion) => Promise<ExamBankQuestion>;
  updateBankQuestion: (id: string, patch: Partial<ExamBankQuestion>) => Promise<ExamBankQuestion>;
  deleteBankQuestion: (id: string) => Promise<void>;
  recordBankQuestionAttempt: (attempt: ExamQuestionAttempt) => Promise<ExamQuestionAttempt>;

  // Exam Quiz actions
  saveQuiz: (quiz: ExamQuiz) => Promise<ExamQuiz>;
  deleteQuiz: (id: string) => Promise<void>;
  recordQuizAttempt: (attempt: ExamQuizAttempt) => Promise<ExamQuizAttempt>;

  // Personal Syllabus Tracker actions
  addSubject: (input: { name: string; code?: string; description?: string; color?: string }) => Promise<SyllabusSubject>;
  updateSubject: (subjectId: string, patch: { name?: string; code?: string; description?: string; color?: string }) => Promise<void>;
  deleteSubject: (subjectId: string) => Promise<void>;
  addChapter: (subjectId: string, input: { title: string; description?: string }) => Promise<SyllabusChapter>;
  updateChapter: (subjectId: string, chapterId: string, patch: { title?: string; description?: string }) => Promise<void>;
  deleteChapter: (subjectId: string, chapterId: string) => Promise<void>;
  moveChapter: (subjectId: string, chapterId: string, direction: 'up' | 'down') => Promise<void>;
  addTopic: (subjectId: string, chapterId: string, input: { title: string; notes?: string }) => Promise<SyllabusTopic>;
  updateTopic: (subjectId: string, chapterId: string, topicId: string, patch: { title?: string; notes?: string }) => Promise<void>;
  deleteTopic: (subjectId: string, chapterId: string, topicId: string) => Promise<void>;
  toggleTopicCompletion: (subjectId: string, chapterId: string, topicId: string) => Promise<void>;
  importSyllabusStructure: (input: {
    targetSubjectId?: string;
    newSubjectName?: string;
    newSubjectCode?: string;
    chapters: Array<{ title: string; topics: string[] }>;
  }) => Promise<{
    subjectId: string;
    subjectName: string;
    addedChapters: number;
    addedTopics: number;
    skippedDuplicates: number;
  }>;
}

async function persistSyllabusAndSync(
  nextSubjects: SyllabusSubject[],
  set: (partial: Partial<ExamState>) => void
): Promise<SyllabusSubject[]> {
  try {
    const saved = await examService.saveSyllabus(nextSubjects);
    const [subjects, topics] = await Promise.all([
      examService.getSubjects(),
      examService.getTopics(),
    ]);
    set({
      syllabusSubjects: saved,
      subjects,
      topics,
      syllabusError: null,
    });
    return saved;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save syllabus changes.';
    set({ syllabusError: message });
    throw err;
  }
}

export const useExamStore = create<ExamState>((set, get) => ({
  allPyqs: [],
  allFormulas: [],
  allRevisionNotes: [],
  pyqs: [],
  formulas: [],
  revisionNotes: [],
  syllabusSubjects: [],
  questionBank: [],
  questionAttempts: [],
  quizzes: [],
  quizAttempts: [],
  pendingCapture: null,
  lastConsumedCaptureId: null,
  subjects: [],
  topics: [],
  rankedTopics: [],
  selectedSubject: 'all',
  selectedTopic: 'all',
  selectedDifficulty: 'all',
  searchQuery: '',
  selectedPYQ: null,
  selectedFormula: null,
  isLoading: false,
  isSyllabusLoading: false,
  syllabusError: null,
  pomodoroState: createDefaultPomodoroState(),
  pomodoroSessions: [],

  loadExamData: async () => {
    set({ isLoading: true });
    try {
      const [
        allPyqs,
        allFormulas,
        allRevisionNotes,
        syllabusSubjects,
        questionBank,
        questionAttempts,
        quizzes,
        quizAttempts,
        subjects,
        topics,
        rankedTopics,
      ] = await Promise.all([
        examService.getPYQs(),
        examService.getFormulas(),
        examService.getRevisionNotes(),
        examService.getSyllabus(),
        examService.getQuestionBank(),
        examService.getQuestionAttempts(),
        examService.getQuizzes(),
        examService.getQuizAttempts(),
        examService.getSubjects(),
        examService.getTopics(),
        examService.getFrequentlyAskedTopics(),
      ]);

      const { selectedSubject, selectedTopic, selectedDifficulty, searchQuery } = get();
      const filtered = applyExamFilters(
        allPyqs,
        allFormulas,
        allRevisionNotes,
        selectedSubject,
        selectedTopic,
        selectedDifficulty,
        searchQuery
      );

      set({
        allPyqs,
        allFormulas,
        allRevisionNotes,
        ...filtered,
        syllabusSubjects,
        questionBank,
        questionAttempts,
        quizzes,
        quizAttempts,
        subjects,
        topics,
        rankedTopics,
        isLoading: false,
        syllabusError: null,
      });
    } catch (err) {
      console.error('[ExamStore] Failed to load exam data:', err);
      set({ isLoading: false });
    }
  },

  loadSyllabus: async () => {
    set({ isSyllabusLoading: true, syllabusError: null });
    try {
      const syllabusSubjects = await examService.getSyllabus();
      set({ syllabusSubjects, isSyllabusLoading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load syllabus.';
      set({ isSyllabusLoading: false, syllabusError: message });
    }
  },

  syncPomodoro: async () => {
    const { state, sessions } = await reconcilePomodoroState();
    set({ pomodoroState: state, pomodoroSessions: sessions });
  },

  startPomodoroTimer: async () => {
    const state = await startPomodoro();
    set({ pomodoroState: state });
  },

  pausePomodoroTimer: async () => {
    const state = await pausePomodoro();
    set({ pomodoroState: state });
  },

  resumePomodoroTimer: async () => {
    const state = await resumePomodoro();
    set({ pomodoroState: state });
  },

  resetPomodoroTimer: async () => {
    const state = await resetPomodoro();
    set({ pomodoroState: state });
  },

  skipPomodoroTimerPhase: async () => {
    const state = await skipPomodoroPhase();
    set({ pomodoroState: state });
  },

  setPomodoroPreset: async (preset, focusMinutes, breakMinutes) => {
    const state = await updatePomodoroConfig({
      preset,
      focusMinutes,
      breakMinutes,
    });
    set({ pomodoroState: state });
  },

  setPomodoroTarget: async (target) => {
    const state = await updatePomodoroConfig(target);
    set({ pomodoroState: state });
  },

  filterPYQs: async () => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedSubject, selectedTopic, selectedDifficulty, searchQuery } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      selectedTopic,
      selectedDifficulty,
      searchQuery
    );
    set({ pyqs: filtered.pyqs });
  },

  filterFormulas: async () => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedSubject, selectedTopic, selectedDifficulty, searchQuery } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      selectedTopic,
      selectedDifficulty,
      searchQuery
    );
    set({ formulas: filtered.formulas });
  },

  setSelectedSubject: (selectedSubject) => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedDifficulty, searchQuery } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      'all',
      selectedDifficulty,
      searchQuery
    );
    set({ selectedSubject, selectedTopic: 'all', ...filtered });
  },

  setSelectedTopic: (selectedTopic) => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedSubject, selectedDifficulty, searchQuery } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      selectedTopic,
      selectedDifficulty,
      searchQuery
    );
    set({ selectedTopic, ...filtered });
  },

  setSelectedDifficulty: (selectedDifficulty) => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedSubject, selectedTopic, searchQuery } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      selectedTopic,
      selectedDifficulty,
      searchQuery
    );
    set({ selectedDifficulty, ...filtered });
  },

  setSearchQuery: (searchQuery) => {
    const { allPyqs, allFormulas, allRevisionNotes, selectedSubject, selectedTopic, selectedDifficulty } = get();
    const filtered = applyExamFilters(
      allPyqs,
      allFormulas,
      allRevisionNotes,
      selectedSubject,
      selectedTopic,
      selectedDifficulty,
      searchQuery
    );
    set({ searchQuery, ...filtered });
  },

  setSelectedPYQ: (selectedPYQ) => set({ selectedPYQ }),
  setSelectedFormula: (selectedFormula) => set({ selectedFormula }),

  addRevisionNote: async (note) => {
    const saved = await examService.addRevisionNote(note);
    await get().loadExamData();
    return saved;
  },

  updateRevisionNote: async (id, patch) => {
    const updated = await examService.updateRevisionNote(id, patch);
    await get().loadExamData();
    return updated;
  },

  deleteRevisionNote: async (id) => {
    await examService.deleteRevisionNote(id);
    await get().loadExamData();
  },

  addFormula: async (formula) => {
    const saved = await examService.addFormula(formula);
    await get().loadExamData();
    return saved;
  },

  updateFormula: async (id, patch) => {
    const updated = await examService.updateFormula(id, patch);
    await get().loadExamData();
    return updated;
  },

  deleteFormula: async (id) => {
    await examService.deleteFormula(id);
    await get().loadExamData();
  },

  reviewFormula: async (formula) => {
    await progressService
      .recordActivity({
        mode: 'exam',
        activityType: 'formula_reviewed',
        score: 100,
        metadata: {
          formulaId: formula.id,
          formulaName: formula.name,
          subject: formula.subject,
          topic: formula.topic,
        },
      })
      .catch(() => {});
  },

  solvePYQ: async (questionId) => {
    const { allPyqs } = get();
    const q = allPyqs.find((p) => p.id === questionId);
    if (q) {
      await progressService.recordActivity({
        mode: 'exam',
        activityType: 'pyq_solved',
        score: 100,
        metadata: { questionId: q.id, questionTitle: q.title, subject: q.subject, topic: q.topic },
      });
    }
  },

  consumePendingCapture: async () => {
    const raw = await storage.get<ExamPendingCapture | null>('anvil_exam_pending_capture', null);
    if (raw && typeof raw === 'object' && typeof raw.text === 'string' && raw.text.trim()) {
      await storage.remove('anvil_exam_pending_capture');
      if (get().lastConsumedCaptureId === raw.id) {
        return get().pendingCapture;
      }
      set({ pendingCapture: raw, lastConsumedCaptureId: raw.id });
      return raw;
    }
    return null;
  },

  receiveToolbarCapture: (capture) => {
    if (!capture?.text?.trim()) return;
    if (get().lastConsumedCaptureId === capture.id) return;
    storage.remove('anvil_exam_pending_capture').catch(() => {});
    set({ pendingCapture: capture, lastConsumedCaptureId: capture.id });
  },

  redirectCaptureToRevisionNote: (capture) => {
    const nextCapture: ExamPendingCapture = {
      id: `cap_redirect_${Date.now()}`,
      action: 'exam_revision_note',
      text: capture.text,
      url: capture.url || '',
      title: capture.title || '',
      createdAt: new Date().toISOString(),
    };
    set({ pendingCapture: nextCapture, lastConsumedCaptureId: nextCapture.id });
  },

  clearPendingCapture: () => set({ pendingCapture: null }),

  addBankQuestion: async (question) => {
    const saved = await examService.addBankQuestion(question);
    const questionBank = await examService.getQuestionBank();
    set({ questionBank });
    return saved;
  },

  updateBankQuestion: async (id, patch) => {
    const updated = await examService.updateBankQuestion(id, patch);
    const questionBank = await examService.getQuestionBank();
    set({ questionBank });
    return updated;
  },

  deleteBankQuestion: async (id) => {
    await examService.deleteBankQuestion(id);
    const questionBank = await examService.getQuestionBank();
    set({ questionBank });
  },

  recordBankQuestionAttempt: async (attempt) => {
    const saved = await examService.recordQuestionAttempt(attempt);
    const questionAttempts = await examService.getQuestionAttempts();
    set({ questionAttempts });
    return saved;
  },

  saveQuiz: async (quiz) => {
    const saved = await examService.saveQuiz(quiz);
    const quizzes = await examService.getQuizzes();
    set({ quizzes });
    return saved;
  },

  deleteQuiz: async (id) => {
    await examService.deleteQuiz(id);
    const quizzes = await examService.getQuizzes();
    set({ quizzes });
  },

  recordQuizAttempt: async (attempt) => {
    const saved = await examService.recordQuizAttempt(attempt);
    const quizAttempts = await examService.getQuizAttempts();
    set({ quizAttempts });
    await progressService
      .recordActivity({
        mode: 'exam',
        activityType: 'exam_quiz_completed',
        score: attempt.scorePercent,
        metadata: {
          quizId: attempt.quizId,
          quizTitle: attempt.quizTitle,
          correctCount: attempt.correctCount,
          totalCount: attempt.totalCount,
        },
      })
      .catch(() => {});
    return saved;
  },

  addSubject: async (input) => {
    const now = new Date().toISOString();
    const newSubject: SyllabusSubject = {
      id: generateSyllabusId('sub'),
      name: input.name.trim(),
      code: input.code?.trim() || undefined,
      description: input.description?.trim() || undefined,
      color: input.color,
      chapters: [],
      createdAt: now,
      updatedAt: now,
    };
    const next = [...get().syllabusSubjects, newSubject];
    await persistSyllabusAndSync(next, set);
    return newSubject;
  },

  updateSubject: async (subjectId, patch) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        name: patch.name !== undefined ? patch.name.trim() || sub.name : sub.name,
        code: patch.code !== undefined ? patch.code.trim() || undefined : sub.code,
        description: patch.description !== undefined ? patch.description.trim() || undefined : sub.description,
        color: patch.color !== undefined ? patch.color : sub.color,
        updatedAt: now,
      };
    });
    await persistSyllabusAndSync(next, set);
  },

  deleteSubject: async (subjectId) => {
    const next = get().syllabusSubjects.filter((sub) => sub.id !== subjectId);
    await persistSyllabusAndSync(next, set);
  },

  addChapter: async (subjectId, input) => {
    const now = new Date().toISOString();
    const subject = get().syllabusSubjects.find((s) => s.id === subjectId);
    const nextOrder = subject ? subject.chapters.length : 0;
    const newChapter: SyllabusChapter = {
      id: generateSyllabusId('ch'),
      title: input.title.trim(),
      description: input.description?.trim() || undefined,
      order: nextOrder,
      topics: [],
      createdAt: now,
      updatedAt: now,
    };
    const next = get().syllabusSubjects.map((sub) =>
      sub.id === subjectId
        ? { ...sub, chapters: [...sub.chapters, newChapter], updatedAt: now }
        : sub
    );
    await persistSyllabusAndSync(next, set);
    return newChapter;
  },

  updateChapter: async (subjectId, chapterId, patch) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        updatedAt: now,
        chapters: sub.chapters.map((ch) =>
          ch.id === chapterId
            ? {
                ...ch,
                title: patch.title !== undefined ? patch.title.trim() || ch.title : ch.title,
                description: patch.description !== undefined ? patch.description.trim() || undefined : ch.description,
                updatedAt: now,
              }
            : ch
        ),
      };
    });
    await persistSyllabusAndSync(next, set);
  },

  deleteChapter: async (subjectId, chapterId) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      const remaining = sub.chapters
        .filter((ch) => ch.id !== chapterId)
        .map((ch, idx) => ({ ...ch, order: idx }));
      return { ...sub, chapters: remaining, updatedAt: now };
    });
    await persistSyllabusAndSync(next, set);
  },

  moveChapter: async (subjectId, chapterId, direction) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      const chapters = [...sub.chapters];
      const index = chapters.findIndex((c) => c.id === chapterId);
      if (index === -1) return sub;

      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= chapters.length) return sub;

      const [moved] = chapters.splice(index, 1);
      chapters.splice(targetIndex, 0, moved);

      return {
        ...sub,
        updatedAt: now,
        chapters: chapters.map((ch, idx) => ({ ...ch, order: idx })),
      };
    });
    await persistSyllabusAndSync(next, set);
  },

  addTopic: async (subjectId, chapterId, input) => {
    const now = new Date().toISOString();
    const subject = get().syllabusSubjects.find((s) => s.id === subjectId);
    const chapter = subject?.chapters.find((c) => c.id === chapterId);
    const nextOrder = chapter ? chapter.topics.length : 0;

    const newTopic: SyllabusTopic = {
      id: generateSyllabusId('top'),
      title: input.title.trim(),
      completed: false,
      order: nextOrder,
      notes: input.notes?.trim() || undefined,
    };

    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        updatedAt: now,
        chapters: sub.chapters.map((ch) =>
          ch.id === chapterId
            ? { ...ch, topics: [...ch.topics, newTopic], updatedAt: now }
            : ch
        ),
      };
    });

    await persistSyllabusAndSync(next, set);
    return newTopic;
  },

  updateTopic: async (subjectId, chapterId, topicId, patch) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        updatedAt: now,
        chapters: sub.chapters.map((ch) => {
          if (ch.id !== chapterId) return ch;
          return {
            ...ch,
            updatedAt: now,
            topics: ch.topics.map((top) =>
              top.id === topicId
                ? {
                    ...top,
                    title: patch.title !== undefined ? patch.title.trim() || top.title : top.title,
                    notes: patch.notes !== undefined ? patch.notes.trim() || undefined : top.notes,
                  }
                : top
            ),
          };
        }),
      };
    });
    await persistSyllabusAndSync(next, set);
  },

  deleteTopic: async (subjectId, chapterId, topicId) => {
    const now = new Date().toISOString();
    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        updatedAt: now,
        chapters: sub.chapters.map((ch) => {
          if (ch.id !== chapterId) return ch;
          const remaining = ch.topics
            .filter((top) => top.id !== topicId)
            .map((top, idx) => ({ ...top, order: idx }));
          return { ...ch, topics: remaining, updatedAt: now };
        }),
      };
    });
    await persistSyllabusAndSync(next, set);
  },

  toggleTopicCompletion: async (subjectId, chapterId, topicId) => {
    const now = new Date().toISOString();
    let newlyCompletedMeta: { subject: string; chapter: string; topic: string } | null = null;

    const next = get().syllabusSubjects.map((sub) => {
      if (sub.id !== subjectId) return sub;
      return {
        ...sub,
        updatedAt: now,
        chapters: sub.chapters.map((ch) => {
          if (ch.id !== chapterId) return ch;
          return {
            ...ch,
            updatedAt: now,
            topics: ch.topics.map((top) => {
              if (top.id !== topicId) return top;
              const nextCompleted = !top.completed;
              if (nextCompleted) {
                newlyCompletedMeta = {
                  subject: sub.name,
                  chapter: ch.title,
                  topic: top.title,
                };
              }
              return {
                ...top,
                completed: nextCompleted,
                completedAt: nextCompleted ? now : undefined,
              };
            }),
          };
        }),
      };
    });

    await persistSyllabusAndSync(next, set);

    if (newlyCompletedMeta) {
      await progressService
        .recordActivity({
          mode: 'exam',
          activityType: 'syllabus_topic_completed',
          score: 100,
          metadata: newlyCompletedMeta,
        })
        .catch(() => {});
    }
  },

  importSyllabusStructure: async ({ targetSubjectId, newSubjectName, newSubjectCode, chapters }) => {
    const now = new Date().toISOString();
    const existingList = [...get().syllabusSubjects];
    let targetSubject = targetSubjectId
      ? existingList.find((s) => s.id === targetSubjectId)
      : undefined;

    if (!targetSubject) {
      const cleanName = (newSubjectName || 'Imported Subject').trim() || 'Imported Subject';
      // Check case-insensitive name match only if explicitly requested without targetSubjectId
      targetSubject = {
        id: generateSyllabusId('sub'),
        name: cleanName,
        code: newSubjectCode?.trim() || undefined,
        chapters: [],
        createdAt: now,
        updatedAt: now,
      };
      existingList.push(targetSubject);
    }

    let addedChapters = 0;
    let addedTopics = 0;
    let skippedDuplicates = 0;

    const updatedChapters: SyllabusChapter[] = targetSubject.chapters.map((ch) => ({
      ...ch,
      topics: [...ch.topics],
    }));

    for (const draftCh of chapters) {
      const chTitle = draftCh.title.trim();
      if (!chTitle) continue;
      const chNorm = chTitle.toLowerCase();

      let matchCh = updatedChapters.find((c) => c.title.toLowerCase().trim() === chNorm);
      if (!matchCh) {
        matchCh = {
          id: generateSyllabusId('ch'),
          title: chTitle,
          order: updatedChapters.length,
          topics: [],
          createdAt: now,
          updatedAt: now,
        };
        updatedChapters.push(matchCh);
        addedChapters++;
      } else {
        skippedDuplicates++;
      }

      const existingTopicNorms = new Set(matchCh.topics.map((t) => t.title.toLowerCase().trim()));
      for (const rawTopic of draftCh.topics) {
        const tTitle = rawTopic.trim();
        if (!tTitle) continue;
        const tNorm = tTitle.toLowerCase();
        if (existingTopicNorms.has(tNorm)) {
          skippedDuplicates++;
          continue;
        }
        existingTopicNorms.add(tNorm);
        matchCh.topics.push({
          id: generateSyllabusId('top'),
          title: tTitle,
          completed: false,
          order: matchCh.topics.length,
        });
        addedTopics++;
      }
      matchCh.updatedAt = now;
    }

    const nextSubjects = existingList.map((sub) =>
      sub.id === targetSubject!.id
        ? { ...sub, chapters: updatedChapters, updatedAt: now }
        : sub
    );

    await persistSyllabusAndSync(nextSubjects, set);

    return {
      subjectId: targetSubject.id,
      subjectName: targetSubject.name,
      addedChapters,
      addedTopics,
      skippedDuplicates,
    };
  },
}));
