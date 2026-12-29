import { ExamService, FormulaFilter, PyqFilter } from '../api/exam';
import {
  ExamBankQuestion,
  ExamQuestionAttempt,
  ExamQuiz,
  ExamQuizAttempt,
  ExamQuizQuestion,
  Formula,
  Question,
  RevisionNote,
  SyllabusSubject,
} from '@/types';
import { storage } from './storage';
import { apiFetch } from '../api/apiClient';
import { normalizeSyllabusSubjects } from '@/modes/exam/syllabus/progressUtils';

// Strictly Exam-scoped chrome.storage.local keys
const EXAM_PYQS_KEY = 'anvil_exam_pyqs_data';
const EXAM_FORMULAS_KEY = 'anvil_exam_formulas_data';
const EXAM_REVISION_NOTES_KEY = 'anvil_exam_revision_notes_data';
const EXAM_SYLLABUS_KEY = 'anvil_exam_syllabus_data';
const EXAM_QUESTION_BANK_KEY = 'anvil_exam_question_bank';
const EXAM_QUESTION_ATTEMPTS_KEY = 'anvil_exam_question_attempts';
const EXAM_QUIZZES_KEY = 'anvil_exam_quizzes_data';
const EXAM_QUIZ_ATTEMPTS_KEY = 'anvil_exam_quiz_attempts';

// Read-only caches for public curated library data (never merged into personal keys)
const EXAM_LIBRARY_PYQS_CACHE_KEY = 'anvil_exam_library_pyqs_cache';
const EXAM_LIBRARY_FORMULAS_CACHE_KEY = 'anvil_exam_library_formulas_cache';

export const DEFAULT_EXAM_PYQS: Question[] = [];
export const DEFAULT_EXAM_FORMULAS: Formula[] = [];
export const DEFAULT_EXAM_REVISION_NOTES: RevisionNote[] = [];

const MOCK_EXAM_PYQ_IDS = new Set(['pyq-1', 'pyq-2', 'pyq-3', 'pyq-4', 'pyq-5']);
const MOCK_EXAM_FORMULA_IDS = new Set(['f-bayes', 'f-master', 'f-entropy', 'f-amdahl', 'f-littles-law']);
const MOCK_EXAM_REVISION_IDS = new Set(['note-os-sync', 'note-db-acid', 'note-dist-cap', 'note-net-osi']);

function filterPyqList(list: Question[], filter?: PyqFilter): Question[] {
  let result = list;
  if (filter?.subject && filter.subject.toLowerCase() !== 'all') {
    const sub = filter.subject.toLowerCase().trim();
    result = result.filter((q) => q.subject?.toLowerCase().trim() === sub);
  }
  if (filter?.topic && filter.topic.toLowerCase() !== 'all') {
    const top = filter.topic.toLowerCase().trim();
    result = result.filter((q) => q.topic?.toLowerCase().trim() === top);
  }
  if (filter?.year) {
    result = result.filter((q) => q.year === filter.year);
  }
  if (filter?.difficulty) {
    result = result.filter((q) => q.difficulty === filter.difficulty);
  }
  if (filter?.search && filter.search.trim()) {
    const q = filter.search.toLowerCase().trim();
    result = result.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.prompt.toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        (p.topic && p.topic.toLowerCase().includes(q)) ||
        (p.subject && p.subject.toLowerCase().includes(q))
    );
  }
  return result;
}

function filterFormulaList(list: Formula[], filter?: FormulaFilter): Formula[] {
  let result = list;
  if (filter?.subject && filter.subject.toLowerCase() !== 'all') {
    const sub = filter.subject.toLowerCase().trim();
    result = result.filter((f) => f.subject.toLowerCase().trim() === sub);
  }
  if (filter?.topic && filter.topic.toLowerCase() !== 'all') {
    const top = filter.topic.toLowerCase().trim();
    result = result.filter((f) => f.topic.toLowerCase().trim() === top);
  }
  if (filter?.search && filter.search.trim()) {
    const q = filter.search.toLowerCase().trim();
    result = result.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.formula.toLowerCase().includes(q) ||
        f.explanation.toLowerCase().includes(q) ||
        f.topic.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        (f.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        (f.variables || []).some(
          (v) => v.symbol.toLowerCase().includes(q) || v.meaning.toLowerCase().includes(q)
        )
    );
  }
  return result;
}

function mergeById<T extends { id: string }>(personal: T[], library: T[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of personal) {
    if (item && item.id && !seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  for (const item of library) {
    if (item && item.id && !seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function normalizeBankQuestions(raw: unknown): ExamBankQuestion[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const valid: ExamBankQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const q = item as Partial<ExamBankQuestion>;
    if (typeof q.id !== 'string' || !q.id || typeof q.questionText !== 'string' || !q.questionText.trim()) {
      continue;
    }
    const ratingNum = Number(q.personalRating);
    const personalRating: 1 | 2 | 3 | 4 | 5 =
      ratingNum === 1 || ratingNum === 2 || ratingNum === 3 || ratingNum === 4 || ratingNum === 5
        ? ratingNum
        : 3;
    const difficulty =
      q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'medium';

    valid.push({
      id: q.id,
      questionText: q.questionText.trim(),
      subjectId: typeof q.subjectId === 'string' ? q.subjectId : undefined,
      subjectName: typeof q.subjectName === 'string' ? q.subjectName : undefined,
      chapterId: typeof q.chapterId === 'string' ? q.chapterId : undefined,
      chapterTitle: typeof q.chapterTitle === 'string' ? q.chapterTitle : undefined,
      topic: typeof q.topic === 'string' ? q.topic : undefined,
      difficulty,
      personalRating,
      examYear: typeof q.examYear === 'number' && Number.isFinite(q.examYear) ? q.examYear : undefined,
      examSourceName: typeof q.examSourceName === 'string' ? q.examSourceName : undefined,
      sourceUrl: typeof q.sourceUrl === 'string' ? q.sourceUrl : undefined,
      sourceTitle: typeof q.sourceTitle === 'string' ? q.sourceTitle : undefined,
      tags: Array.isArray(q.tags) ? q.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [],
      personalNotes: typeof q.personalNotes === 'string' ? q.personalNotes : undefined,
      solutionText: typeof q.solutionText === 'string' ? q.solutionText : undefined,
      createdAt: typeof q.createdAt === 'string' ? q.createdAt : now,
      updatedAt: typeof q.updatedAt === 'string' ? q.updatedAt : now,
    });
  }
  return valid;
}

function normalizeQuestionAttempts(raw: unknown): ExamQuestionAttempt[] {
  if (!Array.isArray(raw)) return [];
  const valid: ExamQuestionAttempt[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Partial<ExamQuestionAttempt>;
    if (typeof a.id !== 'string' || !a.id || typeof a.questionId !== 'string' || !a.questionId) {
      continue;
    }
    valid.push({
      id: a.id,
      questionId: a.questionId,
      userAnswer: typeof a.userAnswer === 'string' ? a.userAnswer : '',
      selfAssessment:
        a.selfAssessment === 'confident' || a.selfAssessment === 'needs_review'
          ? a.selfAssessment
          : 'unassessed',
      attemptedAt: typeof a.attemptedAt === 'string' ? a.attemptedAt : new Date().toISOString(),
    });
  }
  return valid;
}

function normalizeQuizzes(raw: unknown): ExamQuiz[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const valid: ExamQuiz[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const qz = item as Partial<ExamQuiz>;
    if (typeof qz.id !== 'string' || !qz.id || typeof qz.title !== 'string' || !qz.title.trim()) {
      continue;
    }
    const rawQs = Array.isArray(qz.questions) ? qz.questions : [];
    const questions: ExamQuizQuestion[] = [];
    rawQs.forEach((rq, idx) => {
      if (!rq || typeof rq !== 'object') return;
      const itemQ = rq as Partial<ExamQuizQuestion>;
      const opts = Array.isArray(itemQ.options)
        ? itemQ.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
        : [];
      if (typeof itemQ.questionText !== 'string' || !itemQ.questionText.trim() || opts.length < 2) {
        return;
      }
      const correctIdx =
        typeof itemQ.correctOptionIndex === 'number' &&
        itemQ.correctOptionIndex >= 0 &&
        itemQ.correctOptionIndex < opts.length
          ? itemQ.correctOptionIndex
          : 0;
      questions.push({
        id: typeof itemQ.id === 'string' && itemQ.id ? itemQ.id : `qq_${idx}`,
        questionText: itemQ.questionText.trim(),
        options: opts,
        correctOptionIndex: correctIdx,
        explanation: typeof itemQ.explanation === 'string' ? itemQ.explanation : '',
        sourceReference: typeof itemQ.sourceReference === 'string' ? itemQ.sourceReference : undefined,
        isAiGenerated: itemQ.isAiGenerated !== undefined ? Boolean(itemQ.isAiGenerated) : true,
        isVerified: Boolean(itemQ.isVerified),
      });
    });
    if (questions.length === 0) continue;

    valid.push({
      id: qz.id,
      title: qz.title.trim(),
      subjectId: typeof qz.subjectId === 'string' ? qz.subjectId : undefined,
      subjectName: typeof qz.subjectName === 'string' ? qz.subjectName : undefined,
      chapterId: typeof qz.chapterId === 'string' ? qz.chapterId : undefined,
      chapterTitle: typeof qz.chapterTitle === 'string' ? qz.chapterTitle : undefined,
      difficulty: qz.difficulty === 'easy' || qz.difficulty === 'hard' ? qz.difficulty : 'medium',
      sourceUrl: typeof qz.sourceUrl === 'string' ? qz.sourceUrl : undefined,
      sourceTitle: typeof qz.sourceTitle === 'string' ? qz.sourceTitle : undefined,
      questions,
      isAiGenerated: qz.isAiGenerated !== undefined ? Boolean(qz.isAiGenerated) : true,
      createdAt: typeof qz.createdAt === 'string' ? qz.createdAt : now,
      updatedAt: typeof qz.updatedAt === 'string' ? qz.updatedAt : now,
    });
  }
  return valid;
}

function normalizeQuizAttempts(raw: unknown): ExamQuizAttempt[] {
  if (!Array.isArray(raw)) return [];
  const valid: ExamQuizAttempt[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Partial<ExamQuizAttempt>;
    if (typeof a.id !== 'string' || !a.id || typeof a.quizId !== 'string' || !a.quizId) {
      continue;
    }
    valid.push({
      id: a.id,
      quizId: a.quizId,
      quizTitle: typeof a.quizTitle === 'string' ? a.quizTitle : 'Quiz',
      answers: a.answers && typeof a.answers === 'object' ? a.answers : {},
      correctCount: typeof a.correctCount === 'number' ? a.correctCount : 0,
      totalCount: typeof a.totalCount === 'number' ? a.totalCount : 0,
      scorePercent: typeof a.scorePercent === 'number' ? a.scorePercent : 0,
      completedAt: typeof a.completedAt === 'string' ? a.completedAt : new Date().toISOString(),
    });
  }
  return valid;
}

const LIBRARY_REFRESH_MS = 5 * 60 * 1000;

export class StorageExamService implements ExamService {
  private libraryCheckedAt = new Map<string, number>();

  async getPersonalPYQs(filter?: PyqFilter): Promise<Question[]> {
    const stored = await storage.get<Question[]>(EXAM_PYQS_KEY, []);
    const personal = (Array.isArray(stored) ? stored : [])
      .filter((q) => q && !MOCK_EXAM_PYQ_IDS.has(q.id) && q.mode === 'exam' && !q.isLibrary)
      .map((q) => ({ ...q, isLibrary: false }));
    return filterPyqList(personal, filter);
  }

  /**
   * The shared library, from its saved copy. The page never waits for the server: a newer copy is fetched
   * now and then in the background, and saving it tells open pages to load again.
   */
  private async getLibrary<T extends object>(path: string, cacheKey: string): Promise<T[]> {
    if (Date.now() - (this.libraryCheckedAt.get(path) ?? 0) > LIBRARY_REFRESH_MS) {
      this.libraryCheckedAt.set(path, Date.now());
      void apiFetch<T[]>(path)
        .then((items) => (Array.isArray(items) ? storage.set(cacheKey, items) : undefined))
        .catch((err) => console.debug('[Anvil Exam] The library was not refreshed:', err));
    }
    const cached = await storage.get<T[]>(cacheKey, []);
    return (Array.isArray(cached) ? cached : []).map((item) => ({ ...item, isLibrary: true }));
  }

  async getLibraryPYQs(filter?: PyqFilter): Promise<Question[]> {
    const library = await this.getLibrary<Question>('/api/exam/pyqs/library', EXAM_LIBRARY_PYQS_CACHE_KEY);
    return filterPyqList(
      library.filter((q) => q.mode === 'exam'),
      filter
    );
  }

  async getPYQs(filter?: PyqFilter): Promise<Question[]> {
    const [personal, library] = await Promise.all([
      this.getPersonalPYQs(),
      this.getLibraryPYQs(),
    ]);
    return filterPyqList(mergeById(personal, library), filter);
  }

  async getPYQ(id: string): Promise<Question | null> {
    const personal = await this.getPersonalPYQs();
    const localHit = personal.find((q) => q.id === id);
    if (localHit) return localHit;

    const library = await this.getLibraryPYQs();
    const cachedHit = library.find((q) => q.id === id);
    if (cachedHit) return cachedHit;

    const apiData = await apiFetch<Question>(`/api/exam/pyqs/${encodeURIComponent(id)}`);
    return apiData ? { ...apiData, isLibrary: true } : null;
  }

  async addPYQ(pyq: Question): Promise<Question> {
    const personalItem: Question = {
      ...pyq,
      mode: 'exam',
      isLibrary: false,
    };
    const existing = await this.getPersonalPYQs();
    const updated = [personalItem, ...existing.filter((q) => q.id !== personalItem.id)];
    await storage.set(EXAM_PYQS_KEY, updated);
    return personalItem;
  }

  async getPersonalFormulas(filter?: FormulaFilter): Promise<Formula[]> {
    const stored = await storage.get<Formula[]>(EXAM_FORMULAS_KEY, []);
    const personal = (Array.isArray(stored) ? stored : [])
      .filter((f) => f && !MOCK_EXAM_FORMULA_IDS.has(f.id) && !f.isLibrary)
      .map((f) => ({ ...f, isLibrary: false }));
    return filterFormulaList(personal, filter);
  }

  async getLibraryFormulas(filter?: FormulaFilter): Promise<Formula[]> {
    return filterFormulaList(
      await this.getLibrary<Formula>('/api/exam/formulas/library', EXAM_LIBRARY_FORMULAS_CACHE_KEY),
      filter
    );
  }

  async getFormulas(filter?: FormulaFilter): Promise<Formula[]> {
    const [personal, library] = await Promise.all([
      this.getPersonalFormulas(),
      this.getLibraryFormulas(),
    ]);
    return filterFormulaList(mergeById(personal, library), filter);
  }

  async addFormula(formula: Formula): Promise<Formula> {
    const now = new Date().toISOString();
    const personalItem: Formula = {
      ...formula,
      createdAt: formula.createdAt || now,
      updatedAt: now,
      isLibrary: false,
    };
    const existing = await this.getPersonalFormulas();
    const updated = [personalItem, ...existing.filter((f) => f.id !== personalItem.id)];
    await storage.set(EXAM_FORMULAS_KEY, updated);
    return personalItem;
  }

  async updateFormula(id: string, patch: Partial<Formula>): Promise<Formula> {
    const existing = await this.getPersonalFormulas();
    const idx = existing.findIndex((f) => f.id === id);
    if (idx === -1) {
      throw new Error('Only personal formulas can be edited.');
    }
    const updatedItem: Formula = {
      ...existing[idx],
      ...patch,
      id,
      isLibrary: false,
      updatedAt: new Date().toISOString(),
    };
    existing[idx] = updatedItem;
    await storage.set(EXAM_FORMULAS_KEY, existing);
    return updatedItem;
  }

  async deleteFormula(id: string): Promise<void> {
    const existing = await this.getPersonalFormulas();
    const filtered = existing.filter((f) => f.id !== id);
    await storage.set(EXAM_FORMULAS_KEY, filtered);
  }

  async getRevisionNotes(subject?: string, topic?: string): Promise<RevisionNote[]> {
    const stored = await storage.get<RevisionNote[]>(EXAM_REVISION_NOTES_KEY, []);
    let notes = (Array.isArray(stored) ? stored : []).filter((n) => n && !MOCK_EXAM_REVISION_IDS.has(n.id));

    if (subject && subject.toLowerCase() !== 'all') {
      const sub = subject.toLowerCase().trim();
      notes = notes.filter((n) => n.subject.toLowerCase().trim() === sub);
    }
    if (topic && topic.toLowerCase() !== 'all') {
      const top = topic.toLowerCase().trim();
      notes = notes.filter((n) => n.topic.toLowerCase().trim() === top);
    }
    return notes;
  }

  async addRevisionNote(note: RevisionNote): Promise<RevisionNote> {
    const now = new Date().toISOString();
    const record: RevisionNote = {
      ...note,
      createdAt: note.createdAt || now,
      updatedAt: now,
    };
    const notes = await this.getRevisionNotes();
    const updated = [record, ...notes.filter((n) => n.id !== record.id)];
    await storage.set(EXAM_REVISION_NOTES_KEY, updated);
    return record;
  }

  async updateRevisionNote(id: string, patch: Partial<RevisionNote>): Promise<RevisionNote> {
    const notes = await this.getRevisionNotes();
    const idx = notes.findIndex((n) => n.id === id);
    if (idx === -1) {
      throw new Error(`Revision note ${id} not found.`);
    }
    const updatedItem: RevisionNote = {
      ...notes[idx],
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    };
    notes[idx] = updatedItem;
    await storage.set(EXAM_REVISION_NOTES_KEY, notes);
    return updatedItem;
  }

  async deleteRevisionNote(id: string): Promise<void> {
    const notes = await this.getRevisionNotes();
    await storage.set(
      EXAM_REVISION_NOTES_KEY,
      notes.filter((n) => n.id !== id)
    );
  }

  async getSubjects(): Promise<string[]> {
    const [apiSubjects, pyqs, formulas, notes, syllabus, bank, quizzes] = await Promise.all([
      apiFetch<string[]>('/api/exam/subjects'),
      this.getPYQs(),
      this.getFormulas(),
      this.getRevisionNotes(),
      this.getSyllabus(),
      this.getQuestionBank(),
      this.getQuizzes(),
    ]);

    const subjects = new Set<string>();
    if (Array.isArray(apiSubjects)) {
      apiSubjects.forEach((s) => s?.trim() && subjects.add(s.trim()));
    }
    pyqs.forEach((p) => p.subject?.trim() && subjects.add(p.subject.trim()));
    formulas.forEach((f) => f.subject?.trim() && subjects.add(f.subject.trim()));
    notes.forEach((n) => n.subject?.trim() && subjects.add(n.subject.trim()));
    syllabus.forEach((s) => s.name?.trim() && subjects.add(s.name.trim()));
    bank.forEach((b) => b.subjectName?.trim() && subjects.add(b.subjectName.trim()));
    quizzes.forEach((q) => q.subjectName?.trim() && subjects.add(q.subjectName.trim()));
    return Array.from(subjects).sort();
  }

  async getTopics(subject?: string): Promise<string[]> {
    const query = subject && subject !== 'all' ? `?subject=${encodeURIComponent(subject)}` : '';
    const [apiTopics, pyqs, formulas, notes, syllabus, bank] = await Promise.all([
      apiFetch<string[]>(`/api/exam/topics${query}`),
      this.getPYQs({ subject }),
      this.getFormulas({ subject }),
      this.getRevisionNotes(subject),
      this.getSyllabus(),
      this.getQuestionBank(),
    ]);

    const topics = new Set<string>();
    if (Array.isArray(apiTopics)) {
      apiTopics.forEach((t) => t?.trim() && topics.add(t.trim()));
    }
    pyqs.forEach((p) => p.topic?.trim() && topics.add(p.topic.trim()));
    formulas.forEach((f) => f.topic?.trim() && topics.add(f.topic.trim()));
    notes.forEach((n) => n.topic?.trim() && topics.add(n.topic.trim()));
    syllabus.forEach((sub) => {
      if (!subject || subject === 'all' || sub.name.toLowerCase().trim() === subject.toLowerCase().trim()) {
        sub.chapters.forEach((ch) => {
          ch.topics.forEach((top) => top.title?.trim() && topics.add(top.title.trim()));
        });
      }
    });
    bank.forEach((b) => {
      if (
        !subject ||
        subject === 'all' ||
        (b.subjectName || '').toLowerCase().trim() === subject.toLowerCase().trim()
      ) {
        if (b.topic?.trim()) topics.add(b.topic.trim());
      }
    });
    return Array.from(topics).sort();
  }

  async getFrequentlyAskedTopics(): Promise<Array<{ topic: string; subject: string; count: number; weight: number }>> {
    // Computed strictly from local + curated PYQs without calling unavailable backend endpoint
    const pyqs = await this.getPYQs();
    const topicCounts = new Map<string, { subject: string; count: number }>();

    pyqs.forEach((p) => {
      if (p.topic) {
        const current = topicCounts.get(p.topic) || { subject: p.subject || 'General', count: 0 };
        topicCounts.set(p.topic, { subject: current.subject, count: current.count + 1 });
      }
    });

    const total = pyqs.length;
    return Array.from(topicCounts.entries())
      .map(([topic, data]) => ({
        topic,
        subject: data.subject,
        count: data.count,
        weight: total > 0 ? Math.round((data.count / total) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }

  async getSyllabus(): Promise<SyllabusSubject[]> {
    try {
      const raw = await storage.get<unknown>(EXAM_SYLLABUS_KEY, []);
      return normalizeSyllabusSubjects(raw);
    } catch (err) {
      console.error('[ExamService] Failed to read syllabus from storage:', err);
      return [];
    }
  }

  async saveSyllabus(subjects: SyllabusSubject[]): Promise<SyllabusSubject[]> {
    const normalized = normalizeSyllabusSubjects(subjects);
    await storage.set(EXAM_SYLLABUS_KEY, normalized);
    return normalized;
  }

  async getQuestionBank(): Promise<ExamBankQuestion[]> {
    const raw = await storage.get<unknown>(EXAM_QUESTION_BANK_KEY, []);
    return normalizeBankQuestions(raw);
  }

  async addBankQuestion(question: ExamBankQuestion): Promise<ExamBankQuestion> {
    const existing = await this.getQuestionBank();
    const now = new Date().toISOString();
    const record: ExamBankQuestion = {
      ...question,
      createdAt: question.createdAt || now,
      updatedAt: now,
    };
    const updated = [record, ...existing.filter((q) => q.id !== record.id)];
    await storage.set(EXAM_QUESTION_BANK_KEY, updated);
    return record;
  }

  async updateBankQuestion(id: string, patch: Partial<ExamBankQuestion>): Promise<ExamBankQuestion> {
    const existing = await this.getQuestionBank();
    const idx = existing.findIndex((q) => q.id === id);
    if (idx === -1) {
      throw new Error(`Question ${id} not found in personal question bank.`);
    }
    const updatedItem: ExamBankQuestion = {
      ...existing[idx],
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    };
    existing[idx] = updatedItem;
    await storage.set(EXAM_QUESTION_BANK_KEY, existing);
    return updatedItem;
  }

  async deleteBankQuestion(id: string): Promise<void> {
    const existing = await this.getQuestionBank();
    await storage.set(
      EXAM_QUESTION_BANK_KEY,
      existing.filter((q) => q.id !== id)
    );
  }

  async getQuestionAttempts(questionId?: string): Promise<ExamQuestionAttempt[]> {
    const raw = await storage.get<unknown>(EXAM_QUESTION_ATTEMPTS_KEY, []);
    const all = normalizeQuestionAttempts(raw);
    return questionId ? all.filter((a) => a.questionId === questionId) : all;
  }

  async recordQuestionAttempt(attempt: ExamQuestionAttempt): Promise<ExamQuestionAttempt> {
    const existing = await this.getQuestionAttempts();
    const updated = [attempt, ...existing].slice(0, 500);
    await storage.set(EXAM_QUESTION_ATTEMPTS_KEY, updated);
    return attempt;
  }

  async getQuizzes(): Promise<ExamQuiz[]> {
    const raw = await storage.get<unknown>(EXAM_QUIZZES_KEY, []);
    return normalizeQuizzes(raw);
  }

  async saveQuiz(quiz: ExamQuiz): Promise<ExamQuiz> {
    const existing = await this.getQuizzes();
    const now = new Date().toISOString();
    const record: ExamQuiz = {
      ...quiz,
      createdAt: quiz.createdAt || now,
      updatedAt: now,
    };
    const updated = [record, ...existing.filter((q) => q.id !== record.id)];
    await storage.set(EXAM_QUIZZES_KEY, updated);
    return record;
  }

  async deleteQuiz(id: string): Promise<void> {
    const existing = await this.getQuizzes();
    await storage.set(
      EXAM_QUIZZES_KEY,
      existing.filter((q) => q.id !== id)
    );
  }

  async getQuizAttempts(quizId?: string): Promise<ExamQuizAttempt[]> {
    const raw = await storage.get<unknown>(EXAM_QUIZ_ATTEMPTS_KEY, []);
    const all = normalizeQuizAttempts(raw);
    return quizId ? all.filter((a) => a.quizId === quizId) : all;
  }

  async recordQuizAttempt(attempt: ExamQuizAttempt): Promise<ExamQuizAttempt> {
    const existing = await this.getQuizAttempts();
    const updated = [attempt, ...existing].slice(0, 200);
    await storage.set(EXAM_QUIZ_ATTEMPTS_KEY, updated);
    return attempt;
  }
}
