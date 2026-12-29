export type NavPageId =
  | 'dashboard'
  | 'studio'
  | 'resources'
  | 'pyq-explorer'
  | 'history'
  | 'analytics'
  | 'settings';

export type StudioWorkflowStep =
  | 'configure'
  | 'paper'
  | 'exam'
  | 'handwritten'
  | 'results';

export type ResourceType =
  | 'syllabus'
  | 'pyq'
  | 'question_bank'
  | 'notes'
  | 'study_material';

export type ExamGenMode = 'university_pattern' | 'custom_practice';
export type ExamDifficulty = 'easy' | 'medium' | 'hard' | 'mixed';
export type ExamQuestionType =
  | 'short_answer'
  | 'long_answer'
  | 'definition'
  | 'explain'
  | 'compare'
  | 'descriptive'
  | 'numerical'
  | 'programming';

export interface StudioCapabilities {
  backendStatus: string;
  databaseDialect: string;
  storageBackend: string;
  aiConfigured: boolean;
  aiProvider: string;
  aiModel: string;
  multimodalHandwritingSupported: boolean;
  multimodalNote: string;
}

export interface StudioSubject {
  id: string;
  name: string;
  code?: string | null;
  university?: string | null;
  course?: string | null;
  semester?: string | null;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedResourceQuestion {
  id?: string;
  originalText?: string;
  pageNumber?: number;
  marks?: number | null;
  topic?: string | null;
  questionType?: string | null;
  commandWord?: string | null;
  examYear?: number | null;
}

export interface StudioResource {
  id: string;
  subjectId?: string | null;
  filename: string;
  mimeType: string;
  fileSizeBytes: number;
  resourceType: ResourceType;
  university?: string | null;
  course?: string | null;
  semester?: string | null;
  examYear?: number | null;
  examType?: string | null;
  paperCode?: string | null;
  pageCount: number;
  extractionStatus: 'extracted' | 'scanned' | 'failed';
  extractionWarnings: string[];
  extractedChapters: string[];
  extractedQuestions: ExtractedResourceQuestion[];
  extractedTextExcerpt?: string | null;
  metadataConfirmed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SectionPatternSpec {
  name: string;
  questionCount: number;
  marksPerQuestion: number;
  questionType: ExamQuestionType;
}

export interface MockExamGenerateRequest {
  title?: string;
  subjectId?: string;
  subjectName?: string;
  resourceIds: string[];
  mode: ExamGenMode;
  totalMarks: number;
  durationMinutes: number;
  difficulty: ExamDifficulty;
  questionCount: number;
  questionTypes: ExamQuestionType[];
  focusTopics: string[];
  includePyqInspired: boolean;
  confirmCustomScheme: boolean;
  sectionPattern?: SectionPatternSpec[];
}

export interface ProvenanceRef {
  resourceId?: string | null;
  filename: string;
  pageNumber?: number | null;
  snippet: string;
}

export interface GeneratedExamQuestion {
  id: string;
  orderIndex: number;
  questionNumber: string;
  sectionName?: string | null;
  questionText: string;
  questionType: ExamQuestionType;
  marks: number;
  topic?: string | null;
  chapter?: string | null;
  difficulty: string;
  rubricPoints: string[];
  modelAnswerOutline?: string | null;
  sourceProvenance: ProvenanceRef[];
  evaluationSupported: boolean;
  evaluationSupportNote?: string | null;
}

export interface GeneratedExam {
  id: string;
  subjectId?: string | null;
  subjectName?: string | null;
  title: string;
  mode: ExamGenMode;
  totalMarks: number;
  durationMinutes: number;
  difficulty: ExamDifficulty;
  questionCount: number;
  sourceResourceIds: string[];
  sectionsMeta: SectionPatternSpec[];
  includePyqInspired: boolean;
  markingSchemeConfirmed: boolean;
  markingSchemeNote?: string | null;
  status: string;
  createdAt: string;
  questions: GeneratedExamQuestion[];
}

export interface SubmittedAnswer {
  id: string;
  attemptId: string;
  questionId?: string | null;
  detectedQuestionLabel?: string | null;
  typedAnswer?: string | null;
  ocrExtractedText?: string | null;
  sourcePages: number[];
  ocrConfidence: 'high' | 'medium' | 'low' | 'unreadable';
  mappingConfidence: 'high' | 'medium' | 'low' | 'ambiguous';
  needsReview: boolean;
  isMarkedForReview: boolean;
}

export interface RubricBreakdownItem {
  criterion: string;
  maxMarks: number;
  awardedMarks: number;
  comment: string;
}

export interface EvaluationResult {
  id: string;
  attemptId: string;
  questionId: string;
  submittedAnswerId?: string | null;
  maxMarks: number;
  awardedMarks: number;
  confidence: 'high' | 'medium' | 'low';
  conceptualCorrectness?: string | null;
  importantPointsCovered: string[];
  missingConcepts: string[];
  explanationQuality?: string | null;
  relevanceToQuestion?: string | null;
  answerStructure?: string | null;
  technicalTerminology?: string | null;
  factualErrors: string[];
  improvementSuggestions: string[];
  rubricBreakdown: RubricBreakdownItem[];
  aiDisclaimer: string;
  studentOverrideMarks?: number | null;
  studentChallengeNote?: string | null;
  evaluatedAt: string;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  status: 'created' | 'in_progress' | 'submitted' | 'handwritten_uploaded' | 'mapping_review' | 'evaluating' | 'evaluation_failed' | 'needs_review' | 'evaluated';
  submissionMode: 'typed' | 'handwritten_pdf';
  startedAt: string;
  durationSeconds?: number;
  deadlineAt?: string | null;
  submittedAt?: string | null;
  timeSpentSeconds: number;
  version?: number;
  answerSheetFilename?: string | null;
  answerSheetPageCount?: number | null;
  totalAwardedMarks?: number | null;
  maxMarks?: number | null;
  percentage?: number | null;
  overallFeedback?: string | null;
  answers: SubmittedAnswer[];
  evaluations: EvaluationResult[];
}

export interface TopicAnalyticsItem {
  topic: string;
  attemptsCount: number;
  totalAwardedMarks: number;
  totalMaxMarks: number;
  accuracyPercentage: number;
}

export interface RecentScoreTrendItem {
  attemptId: string;
  examId: string;
  examTitle: string;
  percentage: number;
  awardedMarks: number;
  maxMarks: number;
  submissionMode: string;
  evaluatedAt: string;
}

export interface StudioUserInfo {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

export interface StudioAuthSession {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  expiresInSeconds: number;
  user: StudioUserInfo;
  workspaceId: string;
}

export interface StudioAnalytics {
  totalSubjects: number;
  totalResources: number;
  totalExamsGenerated: number;
  totalAttempts: number;
  evaluatedAttempts: number;
  averageScorePercentage?: number | null;
  topicPerformance: TopicAnalyticsItem[];
  recentScoreTrend: RecentScoreTrendItem[];
}

// Reused PYQ Pattern Explorer types
export interface PyqExtractedPage {
  pageNumber: number;
  text: string;
  charCount: number;
}

export interface PyqExtractedCandidate {
  id: string;
  sourceDocId: string;
  sourceFilename: string;
  pageNumber: number;
  questionNumber?: string | null;
  questionLabel?: string | null;
  originalText: string;
  normalisedText?: string;
  examYear?: number | null;
  marks?: number | null;
  questionType?: string | null;
  commandWord?: string | null;
  hasSubQuestions?: boolean;
  extractionConfidence?: 'high' | 'medium' | 'low';
  topicConfidence?: 'high' | 'medium' | 'low';
  needsReview?: boolean;
}

export interface PyqPaperExtractResponse {
  filename: string;
  status: 'extracted' | 'scanned' | 'encrypted' | 'error' | 'failed';
  error?: string | null;
  pageCount: number;
  pages: PyqExtractedPage[];
  metadataHints: {
    examYear?: number | null;
    paperCode?: string | null;
    examType?: string | null;
  };
  questions: PyqExtractedCandidate[];
}

export interface PyqPatternQuestionInput {
  id: string;
  text: string;
  examYear?: number;
  marks?: number;
}

export interface PyqPatternSyllabusChapterInput {
  id: string;
  title: string;
  topics: string[];
}

export interface PyqPatternSyllabusSubjectInput {
  id: string;
  name: string;
  chapters: PyqPatternSyllabusChapterInput[];
}

export interface PyqPatternAnalyzeRequest {
  questions: PyqPatternQuestionInput[];
  subjectHint?: string;
  syllabusSubjects: PyqPatternSyllabusSubjectInput[];
}

export interface PyqAiEnrichment {
  questionId: string;
  normalisedText?: string | null;
  topic: string;
  suggestedChapterId?: string | null;
  suggestedChapterTitle?: string | null;
  questionType: string;
  commandWord?: string | null;
  conceptTag?: string | null;
  topicConfidence: 'high' | 'medium' | 'low';
}

export interface PyqSimilarityGroup {
  groupId: string;
  conceptLabel: string;
  matchKind: 'exact' | 'paraphrase' | 'shared_concept';
  rationale: string;
  questionIds: string[];
  confidence: 'high' | 'medium' | 'low';
}

export interface PyqPatternAnalyzeResponse {
  enrichments: PyqAiEnrichment[];
  similarityGroups: PyqSimilarityGroup[];
  aiModel?: string | null;
}
