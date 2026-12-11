import unicodedata

from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_evidence_service import (
    normalize_for_evidence_match,
    verify_analysis_draft,
    verify_quote,
)
from tests.test_resume_analysis_service import _sample_draft_dict


def test_exact_matching_evidence_verified():
    resume = "Built REST APIs using FastAPI and Python. Used PostgreSQL for persistent storage."
    norm = normalize_for_evidence_match(resume)
    assert verify_quote("Built REST APIs using FastAPI and Python.", norm) is True


def test_case_differences_handled():
    resume = "Built REST APIs using FastAPI and Python."
    norm = normalize_for_evidence_match(resume)
    assert verify_quote("built rest apis using fastapi and python.", norm) is True


def test_multiple_whitespace_characters_normalized():
    resume = "Built   REST\tAPIs\nusing   FastAPI and Python."
    norm = normalize_for_evidence_match(resume)
    assert verify_quote("Built REST APIs using FastAPI and Python.", norm) is True


def test_unicode_normalization_handled():
    # NFD decomposed 'e' + combining acute accent vs NFC precomposed 'é'
    nfd_resume = unicodedata.normalize("NFD", "Résumé — José Álvarez built FastAPI services.")
    nfc_quote = unicodedata.normalize("NFC", "José Álvarez built FastAPI services.")
    norm = normalize_for_evidence_match(nfd_resume)
    assert verify_quote(nfc_quote, norm) is True


def test_punctuation_differences_not_silently_ignored():
    resume = "Built C++ and Node.js services."
    norm = normalize_for_evidence_match(resume)
    assert verify_quote("Built C and Nodejs services.", norm) is False


def test_paraphrased_quotes_rejected():
    resume = "Built REST APIs using FastAPI and Python."
    norm = normalize_for_evidence_match(resume)
    assert verify_quote("Created Python FastAPI web endpoints.", norm) is False


def test_fabricated_quotes_marked_unverified():
    raw = _sample_draft_dict()
    raw["strengths"][0]["supportingEvidence"][0]["quote"] = "Led a 20-person platform team at Google."
    draft = ResumeAIAnalysisDraft.model_validate(raw)

    verified_draft, summary = verify_analysis_draft(
        draft,
        "Built REST APIs using FastAPI and Python.",
    )
    assert verified_draft.strengths[0].supporting_evidence[0].is_verified is False
    assert summary.unverified_evidence >= 1


def test_empty_quotes_handled_safely():
    norm = normalize_for_evidence_match("Some resume text")
    assert verify_quote("", norm) is False
    assert verify_quote("   \n\t ", norm) is False
    assert verify_quote("Some resume text", "") is False


def test_nested_evidence_in_skills_projects_experience_education_matches_and_questions():
    raw = _sample_draft_dict(with_jd=True)
    raw["candidateProfile"]["experience"] = [
        {
            "roleTitle": "Backend Intern",
            "organization": "Acme",
            "duration": "2025",
            "responsibilities": ["Maintained FastAPI endpoints."],
            "achievements": [],
            "evidence": [
                {"quote": "Maintained FastAPI endpoints at Acme.", "sourceSection": "Experience"}
            ],
        }
    ]
    # Even if AI payload tries to set isVerified=True on a fabricated quote, backend overwrites it!
    raw["improvementAreas"][0]["supportingEvidence"][0]["isVerified"] = True

    draft = ResumeAIAnalysisDraft.model_validate(raw)
    resume_text = (
        "Built REST APIs using FastAPI and Python. "
        "Used PostgreSQL for persistent storage. "
        "Maintained FastAPI endpoints at Acme. "
        "B.Tech Computer Science, State University (2026)."
    )

    verified_draft, summary = verify_analysis_draft(draft, resume_text)

    # Skills
    assert verified_draft.candidate_profile.skills[0].supporting_evidence[0].is_verified is True
    assert verified_draft.candidate_profile.skills[1].supporting_evidence[0].is_verified is False  # "Tools: Git, Docker" absent
    # Projects
    assert verified_draft.candidate_profile.projects[0].supporting_evidence[0].is_verified is True
    # Experience
    assert verified_draft.candidate_profile.experience[0].evidence[0].is_verified is True
    # Education
    assert verified_draft.candidate_profile.education[0].supporting_evidence[0].is_verified is True
    # Requirement matches
    assert verified_draft.requirement_matches.matched[0].supporting_evidence[0].is_verified is True
    assert verified_draft.requirement_matches.partial[0].supporting_evidence[0].is_verified is True
    # Strengths & improvement areas (AI self-certification overwritten to False!)
    assert verified_draft.strengths[0].supporting_evidence[0].is_verified is True
    assert verified_draft.improvement_areas[0].supporting_evidence[0].is_verified is False
    # Interview questions
    assert verified_draft.interview_questions[0].supporting_evidence[0].is_verified is True

    # Summary counts: 11 total evidence items (9 verified, 2 unverified)
    assert summary.total_evidence == 11
    assert summary.verified_evidence == 9
    assert summary.unverified_evidence == 2
    assert summary.outcome == "partially_verified"


def test_unverified_demonstrated_skill_downgraded_to_mentioned():
    raw = _sample_draft_dict(with_jd=False)
    # Python is marked 'demonstrated' with a fabricated quote not in resume_text
    raw["candidateProfile"]["skills"][0]["supportingEvidence"][0]["quote"] = "Architected Python kernel."
    draft = ResumeAIAnalysisDraft.model_validate(raw)

    verified_draft, _ = verify_analysis_draft(draft, "Skills: Python, Docker")
    python_skill = verified_draft.candidate_profile.skills[0]
    assert python_skill.supporting_evidence[0].is_verified is False
    assert python_skill.evidence_level == "mentioned"
