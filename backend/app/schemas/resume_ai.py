from typing import Any, Dict, List
from pydantic import Field

from app.schemas.resume import (
    CandidateProfile,
    ImprovementRecommendation,
    InterviewQuestionRecommendation,
    LearningRoadmap,
    RequirementMatchSummary,
    ResumeBaseModel,
    ResumeConclusion,
    ResumeObservation,
)


class ResumeAIAnalysisDraft(ResumeBaseModel):
    """Pre-scoring AI analysis draft returned by Gemini and validated by Pydantic."""

    candidate_profile: CandidateProfile
    requirement_matches: RequirementMatchSummary
    strengths: List[ResumeObservation] = Field(default_factory=list)
    improvement_areas: List[ResumeObservation] = Field(default_factory=list)
    recommendations: List[ImprovementRecommendation] = Field(default_factory=list)
    learning_roadmap: LearningRoadmap
    interview_questions: List[InterviewQuestionRecommendation] = Field(
        ..., min_length=5, max_length=10
    )
    final_conclusion: ResumeConclusion


def _evidence_array_schema(description: str) -> Dict[str, Any]:
    return {
        "type": "ARRAY",
        "description": description,
        "items": {
            "type": "OBJECT",
            "properties": {
                "quote": {
                    "type": "STRING",
                    "description": "Exact short excerpt copied verbatim from the resume.",
                },
                "sourceSection": {
                    "type": "STRING",
                    "description": "Resume section name (e.g., Skills, Projects, Experience, Education).",
                },
            },
            "required": ["quote", "sourceSection"],
        },
    }


def _requirement_match_array_schema(status_value: str) -> Dict[str, Any]:
    return {
        "type": "ARRAY",
        "items": {
            "type": "OBJECT",
            "properties": {
                "requirement": {"type": "STRING"},
                "status": {"type": "STRING", "enum": [status_value]},
                "supportingEvidence": _evidence_array_schema("Exact resume excerpts supporting this match."),
                "explanation": {"type": "STRING"},
            },
            "required": ["requirement", "status", "supportingEvidence", "explanation"],
        },
    }


def _observation_array_schema() -> Dict[str, Any]:
    return {
        "type": "ARRAY",
        "items": {
            "type": "OBJECT",
            "properties": {
                "title": {"type": "STRING"},
                "description": {"type": "STRING"},
                "supportingEvidence": _evidence_array_schema("Exact resume excerpts supporting this observation."),
                "sourceSection": {"type": "STRING"},
            },
            "required": ["title", "description", "supportingEvidence", "sourceSection"],
        },
    }


# Gemini GenerateContent REST responseSchema (no $ref/$defs/anyOf/oneOf/allOf).
RESUME_AI_DRAFT_RESPONSE_SCHEMA: Dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "candidateProfile": {
            "type": "OBJECT",
            "properties": {
                "skills": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "name": {"type": "STRING"},
                            "category": {
                                "type": "STRING",
                                "enum": [
                                    "programming_language",
                                    "framework",
                                    "database",
                                    "tool",
                                    "cloud",
                                    "concept",
                                    "other",
                                ],
                            },
                            "evidenceLevel": {
                                "type": "STRING",
                                "enum": ["demonstrated", "mentioned", "partial"],
                            },
                            "supportingEvidence": _evidence_array_schema(
                                "Exact excerpts showing skill usage or listing."
                            ),
                        },
                        "required": ["name", "category", "evidenceLevel", "supportingEvidence"],
                    },
                },
                "projects": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "name": {"type": "STRING"},
                            "descriptionSummary": {"type": "STRING"},
                            "technologiesUsed": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "contributions": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "outcomes": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "supportingEvidence": _evidence_array_schema(
                                "Exact excerpts from the project description."
                            ),
                            "improvementObservations": {"type": "ARRAY", "items": {"type": "STRING"}},
                        },
                        "required": [
                            "name",
                            "descriptionSummary",
                            "technologiesUsed",
                            "contributions",
                            "outcomes",
                            "supportingEvidence",
                            "improvementObservations",
                        ],
                    },
                },
                "experience": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "roleTitle": {"type": "STRING"},
                            "organization": {"type": "STRING", "nullable": True},
                            "duration": {"type": "STRING", "nullable": True},
                            "responsibilities": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "achievements": {"type": "ARRAY", "items": {"type": "STRING"}},
                            "evidence": _evidence_array_schema("Exact excerpts from experience entries."),
                        },
                        "required": [
                            "roleTitle",
                            "organization",
                            "duration",
                            "responsibilities",
                            "achievements",
                            "evidence",
                        ],
                    },
                },
                "education": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "qualification": {"type": "STRING"},
                            "institution": {"type": "STRING"},
                            "fieldOfStudy": {"type": "STRING", "nullable": True},
                            "graduationYear": {"type": "STRING", "nullable": True},
                            "supportingEvidence": _evidence_array_schema("Exact excerpts from education entries."),
                        },
                        "required": [
                            "qualification",
                            "institution",
                            "fieldOfStudy",
                            "graduationYear",
                            "supportingEvidence",
                        ],
                    },
                },
            },
            "required": ["skills", "projects", "experience", "education"],
        },
        "requirementMatches": {
            "type": "OBJECT",
            "properties": {
                "matched": _requirement_match_array_schema("matched"),
                "partial": _requirement_match_array_schema("partial"),
                "notDetected": _requirement_match_array_schema("not_detected"),
            },
            "required": ["matched", "partial", "notDetected"],
        },
        "strengths": _observation_array_schema(),
        "improvementAreas": _observation_array_schema(),
        "recommendations": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "priority": {"type": "STRING", "enum": ["high", "medium", "low"]},
                    "category": {
                        "type": "STRING",
                        "enum": [
                            "resume_presentation",
                            "skill_development",
                            "project_improvement",
                            "interview_preparation",
                            "other",
                        ],
                    },
                    "identifiedIssue": {"type": "STRING"},
                    "recommendedAction": {"type": "STRING"},
                    "whyItMatters": {"type": "STRING"},
                    "suggestedConcepts": {"type": "ARRAY", "items": {"type": "STRING"}},
                },
                "required": [
                    "priority",
                    "category",
                    "identifiedIssue",
                    "recommendedAction",
                    "whyItMatters",
                    "suggestedConcepts",
                ],
            },
        },
        "learningRoadmap": {
            "type": "OBJECT",
            "properties": {
                "summary": {"type": "STRING"},
                "items": {
                    "type": "ARRAY",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "topic": {"type": "STRING"},
                            "priority": {"type": "STRING", "enum": ["high", "medium", "low"]},
                            "reason": {"type": "STRING"},
                            "expectedOutcome": {"type": "STRING"},
                            "practiceActivity": {"type": "STRING"},
                        },
                        "required": [
                            "topic",
                            "priority",
                            "reason",
                            "expectedOutcome",
                            "practiceActivity",
                        ],
                    },
                },
            },
            "required": ["summary", "items"],
        },
        "interviewQuestions": {
            "type": "ARRAY",
            "minItems": 5,
            "maxItems": 10,
            "items": {
                "type": "OBJECT",
                "properties": {
                    "question": {"type": "STRING"},
                    "category": {"type": "STRING"},
                    "difficulty": {"type": "STRING", "enum": ["easy", "medium", "hard"]},
                    "supportingEvidence": _evidence_array_schema(
                        "Exact resume excerpts that motivate this interview question."
                    ),
                    "rationale": {"type": "STRING"},
                },
                "required": [
                    "question",
                    "category",
                    "difficulty",
                    "supportingEvidence",
                    "rationale",
                ],
            },
        },
        "finalConclusion": {
            "type": "OBJECT",
            "properties": {
                "overallSummary": {"type": "STRING"},
                "highestPriorityImprovements": {"type": "ARRAY", "items": {"type": "STRING"}},
                "skillsToLearn": {"type": "ARRAY", "items": {"type": "STRING"}},
                "interviewPrepFocus": {"type": "ARRAY", "items": {"type": "STRING"}},
                "finalRecommendation": {"type": "STRING"},
            },
            "required": [
                "overallSummary",
                "highestPriorityImprovements",
                "skillsToLearn",
                "interviewPrepFocus",
                "finalRecommendation",
            ],
        },
    },
    "required": [
        "candidateProfile",
        "requirementMatches",
        "strengths",
        "improvementAreas",
        "recommendations",
        "learningRoadmap",
        "interviewQuestions",
        "finalConclusion",
    ],
}
