// Exam-only domain types (kept isolated from Reading and Interview modes)

export interface SyllabusTopic {
  id: string;
  title: string;
  completed: boolean;
  completedAt?: string;
  order: number;
  notes?: string;
}

export interface SyllabusChapter {
  id: string;
  title: string;
  description?: string;
  order: number;
  topics: SyllabusTopic[];
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusSubject {
  id: string;
  name: string;
  code?: string;
  description?: string;
  color?: string;
  chapters: SyllabusChapter[];
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusProgressSummary {
  completed: number;
  total: number;
  percentage: number;
}

export type PomodoroPreset = '25_5' | '50_10' | 'custom';
export type PomodoroPhase = 'focus' | 'break';
export type PomodoroStatus = 'idle' | 'running' | 'paused';

export interface PomodoroState {
  status: PomodoroStatus;
  phase: PomodoroPhase;
  preset: PomodoroPreset;
  focusMinutes: number;
  breakMinutes: number;
  startTimestamp: number | null;
  endTimestamp: number | null;
  remainingMs: number;
  completedCycles: number;
  lastCompletedPhaseId: string | null;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  focusTitle?: string;
  focusContext?: string;
  sourceUrl?: string;
  sourceTitle?: string;
}

export interface PomodoroSessionRecord {
  id: string;
  phase: 'focus';
  preset: PomodoroPreset;
  plannedMinutes: number;
  actualMinutes: number;
  actualSeconds: number;
  startedAt: string;
  endedAt: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  focusTitle?: string;
}

export type ExamSelectionAction =
  | 'exam_add_formula'
  | 'exam_save_question'
  | 'exam_quiz'
  | 'exam_revision_note'
  | 'exam_add_syllabus'
  | 'exam_study_pomodoro';

export interface ExamPendingCapture {
  id: string;
  action: ExamSelectionAction;
  text: string;
  url: string;
  title: string;
  createdAt: string;
}

export interface ExamBankQuestion {
  id: string;
  questionText: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  topic?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  personalRating: 1 | 2 | 3 | 4 | 5;
  examYear?: number;
  examSourceName?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  tags: string[];
  personalNotes?: string;
  solutionText?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamQuestionAttempt {
  id: string;
  questionId: string;
  userAnswer: string;
  selfAssessment: 'unassessed' | 'confident' | 'needs_review';
  attemptedAt: string;
}

export interface ExamRevisionHeading {
  heading: string;
  subheadings: string[];
  points: string[];
}

export interface ExamRevisionDefinition {
  term: string;
  definition: string;
}

export interface ExamRevisionNoteGeneratePayload {
  text: string;
  title?: string;
  subject?: string;
  chapter?: string;
}

export interface ExamRevisionNoteGenerated {
  title: string;
  summary: string;
  headings: ExamRevisionHeading[];
  keyPoints: string[];
  definitions: ExamRevisionDefinition[];
  importantConcepts: string[];
  examples: string[];
  formulas: string[];
}

export type ExamQuizQuestionType = 'mcq' | 'true_false' | 'mixed';

export interface ExamQuizGeneratePayload {
  text: string;
  count: number;
  difficulty: 'easy' | 'medium' | 'hard';
  questionType?: ExamQuizQuestionType;
  subject?: string;
  chapter?: string;
}

export interface ExamQuizQuestion {
  id: string;
  questionText: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  sourceReference?: string;
  isAiGenerated: boolean;
  isVerified: boolean;
}

export interface ExamQuizGenerateResponse {
  title: string;
  questions: Array<Omit<ExamQuizQuestion, 'id'>>;
  isAiGenerated: boolean;
  isVerified: boolean;
}

export interface ExamQuiz {
  id: string;
  title: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  sourceUrl?: string;
  sourceTitle?: string;
  questions: ExamQuizQuestion[];
  isAiGenerated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExamQuizAttempt {
  id: string;
  quizId: string;
  quizTitle: string;
  answers: Record<string, number>;
  correctCount: number;
  totalCount: number;
  scorePercent: number;
  completedAt: string;
}

export interface ExtractedFormulaCandidate {
  id: string;
  name: string;
  expression: string;
  variables: Array<{ symbol: string; meaning: string }>;
  explanation: string;
  example: string;
}

export interface ParsedSyllabusChapterDraft {
  id: string;
  title: string;
  topics: string[];
  include: boolean;
}

export interface SyllabusParseResult {
  isRecognizable: boolean;
  reason?: string;
  detectedSubjectName: string;
  chapters: ParsedSyllabusChapterDraft[];
}

// ==========================================
// PYQ PATTERN EXPLORER TYPES (EXAM-ONLY)
// ==========================================

export type PyqExamType = 'Regular' | 'Supplementary' | 'Other';

export type PyqQuestionType =
  | 'Theory'
  | 'Numerical'
  | 'Derivation'
  | 'Algorithm'
  | 'Construction'
  | 'Comparison'
  | 'Short answer'
  | 'Long answer'
  | 'MCQ'
  | 'Other';

export type PyqConfidence = 'high' | 'medium' | 'low';

export type PyqDocumentStatus =
  | 'pending'
  | 'extracting'
  | 'extracted'
  | 'scanned'
  | 'encrypted'
  | 'error';

export interface PyqPageText {
  pageNumber: number;
  text: string;
  charCount: number;
}

export interface PyqPaperMetadata {
  subjectId?: string;
  subjectName: string;
  university: string;
  branch: string;
  semester: string;
  examYear?: number;
  examType: PyqExamType;
  paperCode: string;
}

export interface PyqPaperDocument {
  id: string;
  filename: string;
  fileSizeBytes: number;
  pageCount: number;
  status: PyqDocumentStatus;
  errorMessage?: string;
  extractionSource?: 'backend_pypdf' | 'client_fallback';
  metadata: PyqPaperMetadata;
  pages?: PyqPageText[];
}

export interface PyqExtractedQuestion {
  id: string;
  sourceDocId: string;
  sourceFilename: string;
  pageNumber: number;
  questionNumber?: string;
  originalText: string;
  normalisedText: string;
  examYear?: number;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  topic: string;
  conceptTag?: string;
  marks?: number | null;
  questionType: PyqQuestionType;
  commandWord?: string;
  hasSubQuestions?: boolean;
  extractionConfidence: PyqConfidence;
  topicConfidence: PyqConfidence;
  needsReview?: boolean;
  removed?: boolean;
}

export interface PyqSimilarityGroup {
  id: string;
  conceptLabel: string;
  matchKind: 'exact' | 'paraphrase' | 'shared_concept';
  rationale: string;
  questionIds: string[];
  confidence: PyqConfidence;
  source: 'deterministic' | 'ai';
  reviewStatus: 'suggested' | 'confirmed' | 'rejected';
}

export interface PyqTopicFrequencyRow {
  topic: string;
  chapterId?: string;
  chapterTitle?: string;
  questionCount: number;
  distinctPaperCount: number;
  paperFrequencyPct: number;
  totalMarksObserved: number;
  questionIds: string[];
}

export interface PyqYearTrendRow {
  topic: string;
  yearCounts: Record<string, number>;
  total: number;
}

export interface PyqMarksSummary {
  questionsWithMarks: number;
  questionsWithoutMarks: number;
  totalObservedMarks: number;
  shortCount: number;
  longCount: number;
  byTopic: Array<{ topic: string; totalMarks: number; count: number }>;
  byChapter: Array<{ chapterTitle: string; totalMarks: number; count: number }>;
  byType: Array<{ questionType: PyqQuestionType; totalMarks: number; count: number }>;
}

export interface PyqSyllabusCoverage {
  hasSyllabus: boolean;
  coveredTopics: Array<{
    subjectId: string;
    subjectName: string;
    chapterId: string;
    chapterTitle: string;
    topicTitle: string;
    questionCount: number;
    distinctPaperCount: number;
  }>;
  uncoveredTopics: Array<{
    subjectId: string;
    subjectName: string;
    chapterId: string;
    chapterTitle: string;
    topicTitle: string;
  }>;
  unmappedChapters: Array<{
    subjectName: string;
    chapterTitle: string;
  }>;
  unmatchedQuestionIds: string[];
}

export interface PyqPatternReportSummary {
  papersUploaded: number;
  papersProcessed: number;
  papersSkippedOrFailed: number;
  totalExtractedQuestions: number;
  uniqueQuestions: number;
  topicsIdentified: number;
  questionsWithMarks: number;
  questionsNeedingReview: number;
}

export interface PyqPatternStats {
  commandWords: Array<{ word: string; count: number }>;
  questionTypes: Array<{ type: PyqQuestionType; count: number }>;
  theoryCount: number;
  numericalCount: number;
  derivationCount: number;
  constructionCount: number;
  comparisonCount: number;
  multiPartCount: number;
}

export interface PyqPatternReport {
  id: string;
  title: string;
  subjectName: string;
  createdAt: string;
  updatedAt: string;
  aiAnalysisStatus: 'completed' | 'deterministic_only' | 'ai_unavailable';
  aiNotice?: string;
  documents: PyqPaperDocument[];
  questions: PyqExtractedQuestion[];
  similarityGroups: PyqSimilarityGroup[];
  summary: PyqPatternReportSummary;
  topicFrequencies: PyqTopicFrequencyRow[];
  yearTrends: {
    years: number[];
    hasUnknownYear: boolean;
    rows: PyqYearTrendRow[];
  };
  marksSummary: PyqMarksSummary;
  patternStats: PyqPatternStats;
  syllabusCoverage: PyqSyllabusCoverage;
}

export interface PyqPatternReportMeta {
  id: string;
  title: string;
  subjectName: string;
  createdAt: string;
  updatedAt: string;
  papersCount: number;
  questionsCount: number;
  aiAnalysisStatus: PyqPatternReport['aiAnalysisStatus'];
}
