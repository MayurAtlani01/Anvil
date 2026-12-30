// Canonical TypeScript contracts for the stateless Resume ATS API
// Mirrors backend/app/schemas/resume.py (camelCase JSON aliases).

export const SCORE_DIMENSION_WEIGHTS = {
  required_skill_coverage: 35,
  technical_evidence: 25,
  project_relevance: 20,
  education_experience_relevance: 10,
  resume_readability: 10,
} as const;

export type ScoreDimensionKey = keyof typeof SCORE_DIMENSION_WEIGHTS;

export type ResumeFileType = 'PDF' | 'DOCX' | 'TXT';

export type ExtractionStatus = 'success' | 'partial';

export type SkillCategory =
  | 'programming_language'
  | 'framework'
  | 'database'
  | 'tool'
  | 'cloud'
  | 'concept'
  | 'other';

export type SkillEvidenceLevel = 'demonstrated' | 'mentioned' | 'partial';

export type RequirementMatchStatus = 'matched' | 'partial' | 'not_detected';

export type AssessmentType = 'job_match' | 'role_readiness';

export type RecommendationPriority = 'high' | 'medium' | 'low';

export type RecommendationCategory =
  | 'resume_presentation'
  | 'skill_development'
  | 'project_improvement'
  | 'interview_preparation'
  | 'project_depth'
  | 'experience_framing'
  | 'other';

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface ResumeEvidence {
  quote: string;
  sourceSection: string;
  isVerified: boolean;
}

export interface ResumeDocumentInfo {
  fileName: string;
  fileType: ResumeFileType;
  pageCount?: number | null;
  extractedCharacters: number;
  extractionStatus: ExtractionStatus;
  warnings: string[];
}

export interface CandidateSkill {
  name: string;
  category: SkillCategory;
  evidenceLevel: SkillEvidenceLevel;
  supportingEvidence: ResumeEvidence[];
}

export interface CandidateProject {
  name: string;
  descriptionSummary: string;
  technologiesUsed: string[];
  contributions: string[];
  outcomes: string[];
  supportingEvidence: ResumeEvidence[];
  improvementObservations: string[];
}

export interface CandidateExperience {
  roleTitle: string;
  organization?: string | null;
  duration?: string | null;
  responsibilities: string[];
  achievements: string[];
  evidence: ResumeEvidence[];
}

export interface CandidateEducation {
  qualification: string;
  institution: string;
  fieldOfStudy?: string | null;
  graduationYear?: string | null;
  supportingEvidence: ResumeEvidence[];
}

export interface CandidateProfile {
  skills: CandidateSkill[];
  projects: CandidateProject[];
  experience: CandidateExperience[];
  education: CandidateEducation[];
}

export interface RequirementMatch {
  requirement: string;
  status: RequirementMatchStatus;
  supportingEvidence: ResumeEvidence[];
  explanation: string;
}

export interface RequirementMatchSummary {
  matched: RequirementMatch[];
  partial: RequirementMatch[];
  notDetected: RequirementMatch[];
}

export interface ScoreDimension {
  key: ScoreDimensionKey;
  label: string;
  score: number;
  weight: number;
  rationale: string;
  evidence: ResumeEvidence[];
  improvements: string[];
}

export interface RoleAssessment {
  targetRole: string;
  assessmentType: AssessmentType;
  overallScore: number;
  scoreLabel: string;
  jobDescriptionProvided: boolean;
  dimensions: ScoreDimension[];
  requirementMatches: RequirementMatchSummary;
}

export interface ResumeObservation {
  title: string;
  description: string;
  supportingEvidence: ResumeEvidence[];
  sourceSection: string;
}

export interface ImprovementRecommendation {
  priority: RecommendationPriority;
  category: RecommendationCategory;
  identifiedIssue: string;
  recommendedAction: string;
  whyItMatters: string;
  suggestedConcepts: string[];
}

export interface LearningRoadmapItem {
  topic: string;
  priority: RecommendationPriority;
  reason: string;
  expectedOutcome: string;
  practiceActivity: string;
}

export interface LearningRoadmap {
  summary: string;
  items: LearningRoadmapItem[];
}

export interface InterviewQuestionRecommendation {
  question: string;
  category: string;
  difficulty: QuestionDifficulty;
  supportingEvidence: ResumeEvidence[];
  rationale: string;
}

export interface ResumeConclusion {
  overallSummary: string;
  highestPriorityImprovements: string[];
  skillsToLearn: string[];
  interviewPrepFocus: string[];
  finalRecommendation: string;
}

export interface ResumeAnalysisResponse {
  analysisId: string;
  generatedAt: string; // ISO 8601 date-time string
  document: ResumeDocumentInfo;
  candidateProfile: CandidateProfile;
  roleAssessment: RoleAssessment;
  strengths: ResumeObservation[];
  improvementAreas: ResumeObservation[];
  recommendations: ImprovementRecommendation[];
  learningRoadmap: LearningRoadmap;
  interviewQuestions: InterviewQuestionRecommendation[];
  finalConclusion: ResumeConclusion;
}
