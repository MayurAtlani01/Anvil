import io
import json
from pypdf import PdfWriter

from app.services.ai_service import ai_service
from app.services.exam_studio_service import reconcile_question_marks


WS_A = "ws_student_alpha_01"
WS_B = "ws_student_beta_02"


def _make_minimal_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=400)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_studio_capabilities_safe(client):
    res = client.get("/api/studio/capabilities")
    assert res.status_code == 200
    data = res.json()
    assert data["backendStatus"] == "ok"
    assert data["databaseDialect"] == "sqlite"
    assert data["storageBackend"] == "local"
    assert data["aiConfigured"] is False
    assert "AI_API_KEY" not in json.dumps(data).replace("AI_API_KEY is not configured", "")


def test_workspace_isolation_and_validation(client):
    # Invalid / missing workspace ID rejected cleanly
    assert client.get("/api/studio/subjects").status_code == 400
    assert client.get("/api/studio/subjects", headers={"X-Anvil-Workspace-Id": "../bad"}).status_code == 400

    # Create subject in workspace A
    res_a = client.post(
        "/api/studio/subjects",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"name": "Data Structures", "code": "CS201"},
    )
    assert res_a.status_code == 201
    subj_id = res_a.json()["id"]

    # Workspace B cannot see or delete Workspace A's subject
    list_b = client.get("/api/studio/subjects", headers={"X-Anvil-Workspace-Id": WS_B})
    assert list_b.status_code == 200
    assert all(s["id"] != subj_id for s in list_b.json())

    del_b = client.delete(f"/api/studio/subjects/{subj_id}", headers={"X-Anvil-Workspace-Id": WS_B})
    assert del_b.status_code == 404


def test_resource_pdf_upload_validation_and_private_access(client):
    # Reject non-PDF payload disguised as .pdf
    bad = client.post(
        "/api/studio/resources/upload",
        headers={"X-Anvil-Workspace-Id": WS_A},
        files={"file": ("fake.pdf", b"not-a-pdf-content", "application/pdf")},
        data={"resource_type": "notes"},
    )
    assert bad.status_code == 400

    # Upload real PDF
    pdf_bytes = _make_minimal_pdf_bytes()
    up = client.post(
        "/api/studio/resources/upload",
        headers={"X-Anvil-Workspace-Id": WS_A},
        files={"file": ("DS_Syllabus.pdf", pdf_bytes, "application/pdf")},
        data={"resource_type": "syllabus", "university": "Mumbai University", "exam_year": "2024"},
    )
    assert up.status_code == 201
    doc = up.json()
    res_id = doc["id"]
    assert doc["filename"] == "DS_Syllabus.pdf"
    assert doc["pageCount"] == 1
    assert doc["extractionStatus"] == "scanned"  # blank PDF has minimal selectable text

    # Workspace A can download file; Workspace B receives 404
    dl_a = client.get(f"/api/studio/resources/{res_id}/file", headers={"X-Anvil-Workspace-Id": WS_A})
    assert dl_a.status_code == 200
    assert dl_a.headers["content-type"] == "application/pdf"

    dl_b = client.get(f"/api/studio/resources/{res_id}/file", headers={"X-Anvil-Workspace-Id": WS_B})
    assert dl_b.status_code == 404

    # Cleanup
    assert client.delete(f"/api/studio/resources/{res_id}", headers={"X-Anvil-Workspace-Id": WS_A}).status_code == 204


def test_reconcile_question_marks_exact_total():
    sample = [{"marks": 4}, {"marks": 6}, {"marks": 5}]
    reconciled = reconcile_question_marks(sample, target_total=20)
    assert sum(q["marks"] for q in reconciled) == 20


def test_mock_exam_and_evaluation_end_to_end(client, monkeypatch):
    # Without AI_API_KEY configured, exam generation returns 503 (never fake questions)
    subj = client.post(
        "/api/studio/subjects",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"name": "Algorithms"},
    ).json()

    no_ai = client.post(
        "/api/studio/exams/generate",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={
            "subjectId": subj["id"],
            "mode": "custom_practice",
            "totalMarks": 15,
            "durationMinutes": 30,
            "questionCount": 3,
            "focusTopics": ["Binary Search", "AVL Trees"],
        },
    )
    assert no_ai.status_code == 503

    async def fake_call_llm_exam_safe(prompt: str, system_instruction: str, **kwargs):
        if "Respond ONLY with raw JSON matching this exact structure" in prompt:
            return {
                "title": "Algorithms Practice Paper",
                "markingSchemeNote": "3 balanced questions totaling 15 marks",
                "questions": [
                    {
                        "questionNumber": "1",
                        "sectionName": "Section A",
                        "questionText": "Explain binary search complexity and preconditions.",
                        "questionType": "explain",
                        "marks": 5,
                        "topic": "Binary Search",
                        "difficulty": "easy",
                        "rubricPoints": ["Sorted array prerequisite", "O(log n) worst-case"],
                        "modelAnswerOutline": "Requires sorted input and halves search interval each step.",
                        "sourceProvenance": [],
                    },
                    {
                        "questionNumber": "2",
                        "sectionName": "Section A",
                        "questionText": "Compare LL and LR rotations in AVL trees.",
                        "questionType": "compare",
                        "marks": 5,
                        "topic": "AVL Trees",
                        "difficulty": "medium",
                        "rubricPoints": ["Balance factor +2", "Single vs double rotation"],
                        "modelAnswerOutline": "LL uses single right rotation; LR uses left then right rotation.",
                        "sourceProvenance": [],
                    },
                    {
                        "questionNumber": "3",
                        "sectionName": "Section B",
                        "questionText": "Write C code to trace Dijkstra.",
                        "questionType": "programming",
                        "marks": 5,
                        "topic": "Graphs",
                        "difficulty": "hard",
                        "rubricPoints": [],
                        "sourceProvenance": [],
                    },
                ],
            }
        # Answer evaluation response
        return {
            "awardedMarks": 4.0,
            "confidence": "high",
            "conceptualCorrectness": "Strong understanding of sorted array precondition and logarithmic halving.",
            "importantPointsCovered": ["Sorted array prerequisite"],
            "missingConcepts": ["Edge cases for empty array"],
            "explanationQuality": "Clear explanation.",
            "relevanceToQuestion": "Directly answers prompt.",
            "answerStructure": "Well-structured.",
            "technicalTerminology": "Accurate Big-O notation.",
            "factualErrors": [],
            "improvementSuggestions": ["Mention integer overflow safe midpoint calculation."],
            "rubricBreakdown": [
                {"criterion": "Precondition", "maxMarks": 2.0, "awardedMarks": 2.0, "comment": "Covered"},
                {"criterion": "Complexity", "maxMarks": 3.0, "awardedMarks": 2.0, "comment": "Covered briefly"},
            ],
        }

    monkeypatch.setattr(ai_service, "api_key", "test-key")
    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_call_llm_exam_safe)

    gen = client.post(
        "/api/studio/exams/generate",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={
            "subjectId": subj["id"],
            "mode": "custom_practice",
            "totalMarks": 15,
            "durationMinutes": 30,
            "questionCount": 3,
            "focusTopics": ["Binary Search", "AVL Trees", "Graphs"],
        },
    )
    assert gen.status_code == 201
    exam = gen.json()
    assert exam["totalMarks"] == 15
    assert len(exam["questions"]) == 3
    q1, q2, q3 = exam["questions"]
    assert q1["evaluationSupported"] is True
    assert q3["evaluationSupported"] is False  # programming placeholder flagged honestly

    # Start timed attempt, answer Q1 only (leave Q2 blank), submit & evaluate
    att = client.post(
        "/api/studio/attempts/start",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"examId": exam["id"], "submissionMode": "typed"},
    ).json()

    sub = client.post(
        f"/api/studio/attempts/{att['id']}/submit",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={
            "answers": [
                {"questionId": q1["id"], "typedAnswer": "Binary search requires a sorted array and runs in O(log n).", "isMarkedForReview": False}
            ],
            "timeSpentSeconds": 420,
        },
    )
    assert sub.status_code == 200
    assert sub.json()["status"] == "submitted"

    ev = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers={"X-Anvil-Workspace-Id": WS_A})
    assert ev.status_code == 200
    ev_data = ev.json()
    assert ev_data["status"] == "evaluated"
    # Max evaluable marks excludes q3 (programming placeholder) -> 5 + 5 = 10; q1 got 4.0, q2 blank got 0.0 -> 4/10 = 40%
    assert ev_data["maxMarks"] == 10.0
    assert ev_data["totalAwardedMarks"] == 4.0
    assert ev_data["percentage"] == 40.0

    # Student override marks on q1 to 5.0
    q1_eval_id = next(e["id"] for e in ev_data["evaluations"] if e["questionId"] == q1["id"])
    rev = client.post(
        f"/api/studio/attempts/{att['id']}/evaluations/{q1_eval_id}/review",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"studentOverrideMarks": 5.0, "studentChallengeNote": "Included edge case implicitly."},
    )
    assert rev.status_code == 200
    assert rev.json()["totalAwardedMarks"] == 5.0
    assert rev.json()["percentage"] == 50.0

    # Analytics reflects real evaluated attempt
    analytics = client.get("/api/studio/analytics", headers={"X-Anvil-Workspace-Id": WS_A}).json()
    assert analytics["evaluatedAttempts"] >= 1
    assert any(t["topic"] == "Binary Search" for t in analytics["topicPerformance"])


def test_handwritten_pdf_mapping_review_and_evaluation(client, monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "test-key")

    async def fake_llm(prompt: str, system_instruction: str, **kwargs):
        if "Respond ONLY with raw JSON matching this exact structure" in prompt:
            return {
                "title": "OS Mock Exam",
                "questions": [
                    {
                        "questionNumber": "1",
                        "sectionName": "Section A",
                        "questionText": "Explain virtual memory paging.",
                        "questionType": "explain",
                        "marks": 10,
                        "topic": "Virtual Memory",
                        "rubricPoints": ["Page table", "Address translation"],
                        "sourceProvenance": [],
                    }
                ],
            }
        if "Transcribe Page" in prompt:
            return {
                "segments": [
                    {
                        "detectedQuestionLabel": None,
                        "transcribedText": "Paging splits logical memory into pages mapped via page tables.",
                        "ocrConfidence": "medium",
                    }
                ]
            }
        return {
            "awardedMarks": 8.0,
            "confidence": "medium",
            "conceptualCorrectness": "Good explanation of paging.",
            "importantPointsCovered": ["Page table"],
            "missingConcepts": ["TLB speedup"],
            "explanationQuality": "Clear.",
            "relevanceToQuestion": "Direct.",
            "answerStructure": "Coherent.",
            "technicalTerminology": "Accurate.",
            "factualErrors": [],
            "improvementSuggestions": ["Mention TLB hit ratio impact."],
            "rubricBreakdown": [],
        }

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_llm)

    exam = client.post(
        "/api/studio/exams/generate",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={
            "mode": "custom_practice",
            "totalMarks": 10,
            "durationMinutes": 30,
            "questionCount": 1,
            "focusTopics": ["Virtual Memory"],
        },
    ).json()
    q_id = exam["questions"][0]["id"]

    att = client.post(
        "/api/studio/attempts/start",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"examId": exam["id"], "submissionMode": "handwritten_pdf"},
    ).json()

    # Upload blank scanned PDF -> triggers multimodal OCR branch and unlabeled mapping_review
    up = client.post(
        f"/api/studio/attempts/{att['id']}/handwritten-upload",
        headers={"X-Anvil-Workspace-Id": WS_A},
        files={"file": ("handwritten.pdf", _make_minimal_pdf_bytes(), "application/pdf")},
    )
    assert up.status_code == 200
    att_data = up.json()
    assert att_data["status"] == "mapping_review"
    ans_id = att_data["answers"][0]["id"]
    assert att_data["answers"][0]["needsReview"] is True

    # Evaluating before mapping unlabeled answer returns 400
    premature = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers={"X-Anvil-Workspace-Id": WS_A})
    assert premature.status_code == 400

    # Student assigns unlabeled answer to q_id cleanly
    mapped = client.patch(
        f"/api/studio/attempts/{att['id']}/mappings",
        headers={"X-Anvil-Workspace-Id": WS_A},
        json={"mappings": [{"submittedAnswerId": ans_id, "questionId": q_id, "needsReview": False}]},
    )
    assert mapped.status_code == 200
    assert mapped.json()["status"] == "handwritten_uploaded"

    # Evaluate now succeeds cleanly
    ev = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers={"X-Anvil-Workspace-Id": WS_A})
    assert ev.status_code == 200
    assert ev.json()["totalAwardedMarks"] == 8.0
    assert ev.json()["percentage"] == 80.0

