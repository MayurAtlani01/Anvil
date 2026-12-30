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
        "Docker. "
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
    # Interview questions (all 5 verified)
    assert len(verified_draft.interview_questions) == 5
    assert all(q.supporting_evidence[0].is_verified is True for q in verified_draft.interview_questions)

    # Summary counts: 15 total evidence items (13 verified, 2 unverified)
    assert summary.total_evidence == 15
    assert summary.verified_evidence == 13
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


def test_unverified_partial_skill_downgraded_to_mentioned_when_present():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"][2]["supportingEvidence"][0]["quote"] = "Fabricated PostgreSQL quote."
    draft = ResumeAIAnalysisDraft.model_validate(raw)

    verified_draft, _ = verify_analysis_draft(draft, "Skills: Python, Docker, PostgreSQL")
    pg_skill = next(s for s in verified_draft.candidate_profile.skills if s.name == "PostgreSQL")
    assert pg_skill.supporting_evidence[0].is_verified is False
    assert pg_skill.evidence_level == "mentioned"


def test_skills_absent_from_resume_are_removed_regardless_of_level():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "Python",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "Rust",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Wrote Rust microservices.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "GraphQL",
            "category": "concept",
            "evidenceLevel": "partial",
            "supportingEvidence": [
                {"quote": "Designed GraphQL schemas.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "Terraform",
            "category": "tool",
            "evidenceLevel": "mentioned",
            "supportingEvidence": [
                {"quote": "Tools: Terraform", "sourceSection": "Skills"}
            ],
        },
    ]
    draft = ResumeAIAnalysisDraft.model_validate(raw)

    verified_draft, _ = verify_analysis_draft(draft, "Built REST APIs using FastAPI and Python.")
    names = [s.name for s in verified_draft.candidate_profile.skills]
    assert names == ["Python"]
    assert verified_draft.candidate_profile.skills[0].supporting_evidence[0].is_verified is True


def test_unrelated_verified_quote_downgrades_skill_consistently():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "Docker",
            "category": "tool",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
            ],
        }
    ]
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    resume = "Skills: Python, Docker\nProjects\nBuilt REST APIs using FastAPI and Python."
    verified_draft, _ = verify_analysis_draft(draft, resume)

    docker = verified_draft.candidate_profile.skills[0]
    assert docker.supporting_evidence[0].is_verified is True
    assert docker.evidence_level == "mentioned"


def test_canonical_technical_skill_variants_supported_with_verified_project_quotes():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "Express.js",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built backend services with Express and React.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "React.js",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built backend services with Express and React.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "JWT Authentication",
            "category": "concept",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Implemented authentication with JWT and middleware.", "sourceSection": "Projects"}
            ],
        },
    ]
    resume = (
        "Skills: Express.js, React.js, JWT Authentication\n"
        "Projects\n"
        "Built backend services with Express and React.\n"
        "Implemented authentication with JWT and middleware."
    )
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, resume)

    levels = {s.name: s.evidence_level for s in verified_draft.candidate_profile.skills}
    assert levels == {
        "Express.js": "demonstrated",
        "React.js": "demonstrated",
        "JWT Authentication": "demonstrated",
    }


def test_skills_section_listing_remains_mentioned_even_when_ai_spoofs_source_section():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": name,
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {
                    "quote": "Languages: C, C++, Java, Python, SQL",
                    # Spoofed AI sourceSection must not override real Technical Skills context
                    "sourceSection": "Projects",
                }
            ],
        }
        for name in ("C", "C++", "Java", "Python", "SQL")
    ] + [
        {
            "name": "Express",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "GearGrid: Built REST backend using Express.", "sourceSection": "Projects"}
            ],
        }
    ]
    resume = (
        "Technical Skills\n"
        "Languages: C, C++, Java, Python, SQL\n\n"
        "Projects\n"
        "GearGrid: Built REST backend using Express."
    )
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, resume)

    levels = {s.name: s.evidence_level for s in verified_draft.candidate_profile.skills}
    assert levels == {
        "C": "mentioned",
        "C++": "mentioned",
        "Java": "mentioned",
        "Python": "mentioned",
        "SQL": "mentioned",
        "Express": "demonstrated",
    }


def test_learning_and_coursework_distinguished_from_demonstrated_and_mentions():
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "Kubernetes",
            "category": "tool",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Tools: Docker, Kubernetes (currently learning)", "sourceSection": "Skills"}
            ],
        },
        {
            "name": "C",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built an OS thread scheduler in C.", "sourceSection": "Coursework"}
            ],
        },
    ]
    resume = (
        "Technical Skills\n"
        "Tools: Docker, Kubernetes (currently learning)\n\n"
        "Relevant Coursework\n"
        "Built an OS thread scheduler in C."
    )
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, resume)
    levels = {s.name: s.evidence_level for s in verified_draft.candidate_profile.skills}
    assert levels == {"Kubernetes": "partial", "C": "demonstrated"}


def test_canonical_skill_deduplication_express_react_jwt_and_no_false_upgrade():
    resume = (
        "Technical Skills\n"
        "Languages: Express, Express.js, React, React.js, JWT, JWT Authentication, Go\n\n"
        "Projects\n"
        "Built APIs in Express and frontend in React with JWT auth."
    )
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "Express",
            "category": "framework",
            "evidenceLevel": "mentioned",
            "supportingEvidence": [
                {"quote": "Languages: Express, Express.js, React, React.js, JWT, JWT Authentication, Go", "sourceSection": "Skills"}
            ],
        },
        {
            "name": "Express.js",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built APIs in Express and frontend in React with JWT auth.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "React.js",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built APIs in Express and frontend in React with JWT auth.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "React",
            "category": "framework",
            "evidenceLevel": "mentioned",
            "supportingEvidence": [],
        },
        {
            "name": "JWT",
            "category": "concept",
            "evidenceLevel": "mentioned",
            "supportingEvidence": [],
        },
        {
            "name": "JWT Authentication",
            "category": "concept",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built APIs in Express and frontend in React with JWT auth.", "sourceSection": "Projects"}
            ],
        },
        # Duplicate Go with unrelated quote and Skills-only quote must never upgrade above mentioned
        {
            "name": "Go",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built APIs in Express and frontend in React with JWT auth.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "go",
            "category": "programming_language",
            "evidenceLevel": "partial",
            "supportingEvidence": [
                {"quote": "Languages: Express, Express.js, React, React.js, JWT, JWT Authentication, Go", "sourceSection": "Skills"}
            ],
        },
    ]
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, resume)

    skills = verified_draft.candidate_profile.skills
    assert len(skills) == 4
    by_name = {s.name: s for s in skills}
    assert by_name["Express.js"].evidence_level == "demonstrated"
    assert by_name["React.js"].evidence_level == "demonstrated"
    assert by_name["JWT Authentication"].evidence_level == "demonstrated"
    go_skill = next(s for s in skills if s.name.lower() == "go")
    assert go_skill.evidence_level == "mentioned"


def test_javascript_es6_canonical_alias_promotes_only_with_project_evidence():
    # 1) Technical Skills only -> must remain mentioned
    skills_only_resume = (
        "Technical Skills\n"
        "Frontend: JavaScript (ES6+), TypeScript, React.js\n\n"
        "Projects\n"
        "FrameKit - UI Library | React, TypeScript, CSS Variables\n"
        "- Built typed components with Java and TypeScript examples."
    )
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["skills"] = [
        {
            "name": "JavaScript (ES6+)",
            "category": "programming_language",
            "evidenceLevel": "mentioned",
            "supportingEvidence": [
                {"quote": "JavaScript (ES6+)", "sourceSection": "Technical Skills"}
            ],
        }
    ]
    raw["candidateProfile"]["projects"] = [
        {
            "name": "FrameKit - UI Library",
            "descriptionSummary": "Component library in TypeScript.",
            "technologiesUsed": ["React", "TypeScript", "CSS Variables"],
            "contributions": ["Built typed components with Java and TypeScript examples."],
            "outcomes": [],
            "supportingEvidence": [
                {
                    "quote": "Built typed components with Java and TypeScript examples.",
                    "sourceSection": "Projects",
                }
            ],
        }
    ]
    verified_skills_only, _ = verify_analysis_draft(
        ResumeAIAnalysisDraft.model_validate(raw),
        skills_only_resume,
    )
    assert verified_skills_only.candidate_profile.skills[0].evidence_level == "mentioned"

    # 2) Project tech stack + practical project evidence in CampusConnect -> promotes to demonstrated
    with_project_resume = (
        "Technical Skills\n"
        "Frontend: JavaScript (ES6+), React.js\n\n"
        "Projects\n"
        "CampusConnect - Student Clubs & Events Portal | React, JavaScript, CSS Modules, Firebase\n"
        "- Added keyboard-friendly controls and tested RSVP flows with React Testing Library."
    )
    raw_proj = _sample_draft_dict(with_jd=False)
    raw_proj["candidateProfile"]["skills"] = raw["candidateProfile"]["skills"]
    raw_proj["candidateProfile"]["projects"] = [
        {
            "name": "CampusConnect - Student Clubs & Events Portal",
            "descriptionSummary": "Event discovery portal.",
            "technologiesUsed": ["React", "JavaScript", "CSS Modules", "Firebase"],
            "contributions": [
                "Added keyboard-friendly controls and tested RSVP flows with React Testing Library."
            ],
            "outcomes": [],
            "supportingEvidence": [
                {
                    "quote": "Added keyboard-friendly controls and tested RSVP flows with React Testing Library.",
                    "sourceSection": "Projects",
                }
            ],
        }
    ]
    verified_proj, _ = verify_analysis_draft(
        ResumeAIAnalysisDraft.model_validate(raw_proj),
        with_project_resume,
    )
    js_skill = verified_proj.candidate_profile.skills[0]
    assert js_skill.name == "JavaScript (ES6+)"
    assert js_skill.evidence_level == "demonstrated"
    assert any(
        ev.is_verified and "CampusConnect" in ev.quote
        for ev in js_skill.supporting_evidence
    )


def test_hackathons_and_leadership_extracted_when_experience_and_ai_strengths_empty():
    resume = (
        "Technical Skills\n"
        "Frontend: React.js, TypeScript\n\n"
        "Projects\n"
        "LumaCart | React, TypeScript\n"
        "- Built responsive product catalog UI.\n\n"
        "HACKATHONS & LEADERSHIP\n"
        "Frontend Team Lead — Campus Innovation Sprint (2026): Coordinated UI tasks, review-ready pull-\n"
        "request reviews and component integration across a 4-member team.\n"
        "Finalist — Inter-College Web Experience Challenge (2025): Built an accessible responsive web\n"
        "prototype within 24 hours.\n"
    )
    raw = _sample_draft_dict(with_jd=False)
    raw["candidateProfile"]["experience"] = []
    raw["strengths"] = []
    raw["candidateProfile"]["skills"] = [
        {
            "name": "React.js",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [{"quote": "LumaCart | React, TypeScript", "sourceSection": "Projects"}],
        }
    ]
    raw["candidateProfile"]["projects"] = [
        {
            "name": "LumaCart",
            "descriptionSummary": "Product catalog UI.",
            "technologiesUsed": ["React", "TypeScript"],
            "contributions": ["Built responsive product catalog UI."],
            "outcomes": [],
            "supportingEvidence": [
                {"quote": "Built responsive product catalog UI.", "sourceSection": "Projects"}
            ],
        }
    ]
    verified_draft, _ = verify_analysis_draft(
        ResumeAIAnalysisDraft.model_validate(raw),
        resume,
    )
    assert verified_draft.candidate_profile.experience == []
    assert len(verified_draft.strengths) == 2
    assert all(s.source_section == "HACKATHONS & LEADERSHIP" for s in verified_draft.strengths)
    assert all(
        ev.is_verified and ev.source_section == "HACKATHONS & LEADERSHIP"
        for s in verified_draft.strengths
        for ev in s.supporting_evidence
    )
    combined = " ".join(
        f"{s.title} {s.description} {s.supporting_evidence[0].quote}"
        for s in verified_draft.strengths
    )
    assert "Frontend Team Lead — Campus Innovation Sprint (2026)" in combined
    assert "pull-request reviews" in combined
    assert "Finalist — Inter-College Web Experience Challenge (2025)" in combined
    assert "within 24 hours." in combined
