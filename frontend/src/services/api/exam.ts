import {
  Formula,
  Question,
  RevisionNote,
  DifficultyLevel,
  SyllabusSubject,
  ExamBankQuestion,
  ExamQuestionAttempt,
  ExamQuiz,
  ExamQuizAttempt,
} from '@/types';

export interface PyqFilter {
  subject?: string;
  topic?: string;
  year?: number;
  difficulty?: DifficultyLevel;
  search?: string;
}

export interface FormulaFilter {
  subject?: string;
  topic?: string;
  search?: string;
}

export interface ExamService {
  getPYQs(filter?: PyqFilter): Promise<Question[]>;
  getLibraryPYQs(filter?: PyqFilter): Promise<Question[]>;
  getPersonalPYQs(filter?: PyqFilter): Promise<Question[]>;
  getPYQ(id: string): Promise<Question | null>;
  addPYQ(pyq: Question): Promise<Question>;
  getFormulas(filter?: FormulaFilter): Promise<Formula[]>;
  getLibraryFormulas(filter?: FormulaFilter): Promise<Formula[]>;
  getPersonalFormulas(filter?: FormulaFilter): Promise<Formula[]>;
  addFormula(formula: Formula): Promise<Formula>;
  updateFormula(id: string, patch: Partial<Formula>): Promise<Formula>;
  deleteFormula(id: string): Promise<void>;
  getRevisionNotes(subject?: string, topic?: string): Promise<RevisionNote[]>;
  addRevisionNote(note: RevisionNote): Promise<RevisionNote>;
  updateRevisionNote(id: string, patch: Partial<RevisionNote>): Promise<RevisionNote>;
  deleteRevisionNote(id: string): Promise<void>;
  getSubjects(): Promise<string[]>;
  getTopics(subject?: string): Promise<string[]>;
  getFrequentlyAskedTopics(): Promise<Array<{ topic: string; subject: string; count: number; weight: number }>>;
  getSyllabus(): Promise<SyllabusSubject[]>;
  saveSyllabus(subjects: SyllabusSubject[]): Promise<SyllabusSubject[]>;
  getQuestionBank(): Promise<ExamBankQuestion[]>;
  addBankQuestion(question: ExamBankQuestion): Promise<ExamBankQuestion>;
  updateBankQuestion(id: string, patch: Partial<ExamBankQuestion>): Promise<ExamBankQuestion>;
  deleteBankQuestion(id: string): Promise<void>;
  getQuestionAttempts(questionId?: string): Promise<ExamQuestionAttempt[]>;
  recordQuestionAttempt(attempt: ExamQuestionAttempt): Promise<ExamQuestionAttempt>;
  getQuizzes(): Promise<ExamQuiz[]>;
  saveQuiz(quiz: ExamQuiz): Promise<ExamQuiz>;
  deleteQuiz(id: string): Promise<void>;
  getQuizAttempts(quizId?: string): Promise<ExamQuizAttempt[]>;
  recordQuizAttempt(attempt: ExamQuizAttempt): Promise<ExamQuizAttempt>;
}
