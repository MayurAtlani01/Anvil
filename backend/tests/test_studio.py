import io
import json
from pypdf import PdfWriter

from app.services.ai_service import ai_service
from app.services.exam_studio_service import reconcile_question_marks


def _make_minimal_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=300, height=400)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _register_user(client, email: str, name: str = "Student User"):
    res = client.post(
        "/api/studio/auth/register",
        json={"email": email, "fullName": name, "password": "SecurePassword123!"},
    )
    assert res.status_code == 201, res.text
    data = res.json()
    headers = {
        "Authorization": f"Bearer {data['accessToken']}",
        "X-Anvil-Workspace-Id": data["workspaceId"],
    }
    return data, headers


def test_studio_capabilities_safe(client):
    res = client.get("/api/studio/capabilities")
    assert res.status_code == 200
    data = res.json()
    assert data["backendStatus"] == "ok"
    assert data["databaseDialect"] == "sqlite"
    assert data["storageBackend"] == "local"
    assert data["aiConfigured"] is False
    assert "AI_API_KEY" not in json.dumps(data).replace("AI_API_KEY is not configured", "")


def test_workspace_isolation_and_auth_enforcement(client):
    # Unauthenticated private requests must fail closed with 401
    assert client.get("/api/studio/subjects").status_code == 401
    assert client.get("/api/studio/subjects", headers={"X-Anvil-Workspace-Id": "ws_forged_header_12"}).status_code == 401

    user_a, headers_a = _register_user(client, "alice.studio@example.com", "Alice")
    _, headers_b = _register_user(client, "bob.studio@example.com", "Bob")

    res_a = client.post(
        "/api/studio/subjects",
        headers=headers_a,
        json={"name": "Data Structures", "code": "CS201"},
    )
    assert res_a.status_code == 201
    subj_id = res_a.json()["id"]

    # Bob cannot spoof Alice's workspace header (server rejects membership -> 403)
    forged = client.get(
        "/api/studio/subjects",
        headers={
            "Authorization": headers_b["Authorization"],
            "X-Anvil-Workspace-Id": user_a["workspaceId"],
        },
    )
    assert forged.status_code == 403

    # Bob cannot see or delete Alice's subject in his own workspace
    list_b = client.get("/api/studio/subjects", headers=headers_b)
    assert list_b.status_code == 200
    assert all(s["id"] != subj_id for s in list_b.json())
    assert client.delete(f"/api/studio/subjects/{subj_id}", headers=headers_b).status_code == 404


def test_resource_pdf_upload_validation_and_private_access(client):
    _, headers_a = _register_user(client, "res.alice@example.com", "Alice Res")
    _, headers_b = _register_user(client, "res.bob@example.com", "Bob Res")

    bad = client.post(
        "/api/studio/resources/upload",
        headers=headers_a,
        files={"file": ("fake.pdf", b"not-a-pdf-content", "application/pdf")},
        data={"resource_type": "notes"},
    )
    assert bad.status_code == 400

    pdf_bytes = _make_minimal_pdf_bytes()
    up = client.post(
        "/api/studio/resources/upload",
        headers=headers_a,
        files={"file": ("DS_Syllabus.pdf", pdf_bytes, "application/pdf")},
        data={"resource_type": "syllabus", "university": "Mumbai University", "exam_year": "2024"},
    )
    assert up.status_code == 201
    doc = up.json()
    res_id = doc["id"]
    assert doc["filename"] == "DS_Syllabus.pdf"
    assert doc["pageCount"] == 1
    assert doc["extractionStatus"] == "scanned"

    dl_a = client.get(f"/api/studio/resources/{res_id}/file", headers=headers_a)
    assert dl_a.status_code == 200
    assert dl_a.headers["content-type"] == "application/pdf"

    dl_b = client.get(f"/api/studio/resources/{res_id}/file", headers=headers_b)
    assert dl_b.status_code == 404

    assert client.delete(f"/api/studio/resources/{res_id}", headers=headers_a).status_code == 204


def test_reconcile_question_marks_exact_total():
    sample = [{"marks": 4}, {"marks": 6}, {"marks": 5}]
    reconciled = reconcile_question_marks(sample, target_total=20)
    assert sum(q["marks"] for q in reconciled) == 20


def test_mock_exam_and_evaluation_end_to_end(client, db_session, monkeypatch):
    user_data, headers_a = _register_user(client, "e2e.alice@example.com", "Alice E2E")

    subj = client.post(
        "/api/studio/subjects",
        headers=headers_a,
        json={"name": "Algorithms"},
    ).json()

    no_ai = client.post(
        "/api/studio/exams/generate",
        headers=headers_a,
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
        headers=headers_a,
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
    q1, _, q3 = exam["questions"]
    assert q1["evaluationSupported"] is True
    assert q3["evaluationSupported"] is False

    att = client.post(
        "/api/studio/attempts/start",
        headers=headers_a,
        json={"examId": exam["id"], "submissionMode": "typed"},
    ).json()

    sub = client.post(
        f"/api/studio/attempts/{att['id']}/submit",
        headers=headers_a,
        json={
            "answers": [
                {"questionId": q1["id"], "typedAnswer": "Binary search requires a sorted array and runs in O(log n).", "isMarkedForReview": False}
            ],
            "timeSpentSeconds": 420,
        },
    )
    assert sub.status_code == 200
    assert sub.json()["status"] == "submitted"

    ev = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers=headers_a)
    assert ev.status_code == 200
    ev_data = ev.json()
    assert ev_data["status"] == "evaluated"
    assert ev_data["maxMarks"] == 10.0
    assert ev_data["totalAwardedMarks"] == 4.0
    assert ev_data["percentage"] == 40.0

    # Student CANNOT override marks directly -> 403 Forbidden
    q1_eval_id = next(e["id"] for e in ev_data["evaluations"] if e["questionId"] == q1["id"])
    blocked = client.post(
        f"/api/studio/attempts/{att['id']}/evaluations/{q1_eval_id}/review",
        headers=headers_a,
        json={"studentOverrideMarks": 5.0, "studentChallengeNote": "Self grade attempt"},
    )
    assert blocked.status_code == 403

    # Student CAN file a dispute note cleanly without altering AI marks
    dispute = client.post(
        f"/api/studio/attempts/{att['id']}/evaluations/{q1_eval_id}/review",
        headers=headers_a,
        json={"studentChallengeNote": "Included edge case implicitly."},
    )
    assert dispute.status_code == 200
    assert dispute.json()["totalAwardedMarks"] == 4.0

    analytics = client.get("/api/studio/analytics", headers=headers_a).json()
    assert analytics["evaluatedAttempts"] >= 1
    assert any(t["topic"] == "Binary Search" for t in analytics["topicPerformance"])


def test_handwritten_pdf_mapping_review_and_evaluation(client, monkeypatch):
    _, headers_a = _register_user(client, "hw.alice@example.com", "Alice HW")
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
        headers=headers_a,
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
        headers=headers_a,
        json={"examId": exam["id"], "submissionMode": "handwritten_pdf"},
    ).json()

    up = client.post(
        f"/api/studio/attempts/{att['id']}/handwritten-upload",
        headers=headers_a,
        files={"file": ("handwritten.pdf", _make_minimal_pdf_bytes(), "application/pdf")},
    )
    assert up.status_code == 200
    att_data = up.json()
    assert att_data["status"] == "mapping_review"
    ans_id = att_data["answers"][0]["id"]
    assert att_data["answers"][0]["needsReview"] is True

    premature = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers=headers_a)
    assert premature.status_code == 400

    mapped = client.patch(
        f"/api/studio/attempts/{att['id']}/mappings",
        headers=headers_a,
        json={"mappings": [{"submittedAnswerId": ans_id, "questionId": q_id, "needsReview": False}]},
    )
    assert mapped.status_code == 200
    assert mapped.json()["status"] == "handwritten_uploaded"

    ev = client.post(f"/api/studio/attempts/{att['id']}/evaluate", headers=headers_a)
    assert ev.status_code == 200
    assert ev.json()["totalAwardedMarks"] == 8.0
    assert ev.json()["percentage"] == 80.0
