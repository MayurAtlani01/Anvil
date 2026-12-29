"""PDFs in Cloudinary: signed direct uploads, private reads, ownership and cleanup."""
from datetime import timedelta

from fastapi.testclient import TestClient
import pytest

from app.core.config import Settings, settings
from app.routers import studio
from app.services import file_storage
from app.services.ai_service import ai_service
from tests import fake_cloudinary as fake
from tests.conftest import Account
from tests.studio.test_studio import _make_minimal_pdf_bytes

PDF = _make_minimal_pdf_bytes()


@pytest.fixture(autouse=True)
def cloud(monkeypatch):
    fake.files.clear()
    monkeypatch.setattr(settings, "STORAGE_BACKEND", "cloudinary")
    monkeypatch.setattr(
        file_storage, "_cloudinary", file_storage.CloudinaryStorageBackend(fake.URL, "anvil-test", TestClient(fake.app))
    )
    return fake.files


def send(ticket: dict, content: bytes = PDF):
    return TestClient(fake.app).post(ticket["url"], data=ticket["fields"], files={"file": ("a.pdf", content)})


def direct_upload(client, headers, purpose="resources", content=PDF) -> str:
    res = client.post(f"/api/studio/uploads?purpose={purpose}", headers=headers)
    assert res.status_code == 200, res.text
    assert fake.SECRET not in res.text
    assert send(res.json(), content).status_code == 200
    return res.json()["uploadKey"]


def add_resource(client, headers, key, name="notes.pdf"):
    return client.post("/api/studio/resources/upload", headers=headers, data={"upload_key": key, "upload_name": name})


def test_resource_goes_directly_to_storage_and_comes_back(client, cloud):
    user = Account(client)
    key = direct_upload(client, user.headers)
    res = add_resource(client, user.headers, key)
    assert res.status_code == 201, res.text
    assert res.json()["filename"] == "notes.pdf"
    assert list(cloud) == [f"anvil-test/{key}"] and cloud[f"anvil-test/{key}"]["type"] == "authenticated"

    path = f"/api/studio/resources/{res.json()['id']}"
    opened = client.get(f"{path}/file", headers=user.headers)
    assert opened.content == PDF and opened.headers["content-type"] == "application/pdf"
    # A response in one piece announces its length; the hosting rejects a large one of those.
    assert "content-length" not in opened.headers

    # The same upload cannot become a second record, and trying does not delete it.
    assert add_resource(client, user.headers, key).status_code == 409
    assert len(cloud) == 1
    assert client.delete(path, headers=user.headers).status_code == 204
    assert not cloud


def test_file_sent_through_the_backend_is_stored_in_cloudinary_too(client, cloud):
    user = Account(client)
    res = client.post("/api/studio/resources/upload", headers=user.headers, files={"file": ("a.pdf", PDF, "application/pdf")})
    assert res.status_code == 201, res.text
    assert len(cloud) == 1


def test_upload_key_of_another_user_or_purpose_is_refused(client, cloud):
    alice, bob = Account(client), Account(client)
    key = direct_upload(client, alice.headers)
    assert add_resource(client, bob.headers, key).status_code == 400
    sheet = direct_upload(client, alice.headers, "answer_sheets")
    for bad in (sheet, key + "/../x", key.replace(".pdf", ""), "x"):
        assert add_resource(client, alice.headers, bad).status_code == 400
    assert len(cloud) == 2
    assert client.post("/api/studio/uploads?purpose=transient", headers=alice.headers).status_code == 422
    assert client.post("/api/studio/uploads?purpose=resources").status_code == 401
    assert add_resource(client, alice.headers, None).status_code == 422


def test_ticket_cannot_be_changed_or_used_to_overwrite(client, cloud):
    user = Account(client)
    ticket = client.post("/api/studio/uploads?purpose=resources", headers=user.headers).json()
    tampered = {**ticket, "fields": {**ticket["fields"], "type": "upload"}}
    assert send(tampered).status_code == 401
    send(ticket)
    send(ticket, b"%PDF-1.4 replaced")
    assert cloud[f"anvil-test/{ticket['uploadKey']}"]["bytes"] == PDF


@pytest.mark.parametrize("content, code", [(b"<html>not a pdf</html>", 400), (b"%PDF-1.4" + b"0" * 2_000_000, 413)])
def test_rejected_direct_upload_is_deleted(client, cloud, monkeypatch, content, code):
    monkeypatch.setattr(settings, "CLOUDINARY_MAX_FILE_MB", 1)
    user = Account(client)
    assert add_resource(client, user.headers, direct_upload(client, user.headers, content=content)).status_code == code
    assert not cloud


def test_failed_answer_sheet_keeps_the_previous_one(client, cloud, monkeypatch):
    user = Account(client)
    monkeypatch.setattr(ai_service, "api_key", "test-key")

    async def exam_llm(*_, **__):
        return {"questions": [{"questionNumber": "1", "questionText": "Explain paging.", "questionType": "long_answer",
                               "marks": 10, "expectedAnswer": "Pages map to frames.", "markingCriteria": ["Defines pages"]}]}

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", exam_llm)
    exam = client.post(
        "/api/studio/exams/generate",
        headers=user.headers,
        json={"mode": "custom_practice", "totalMarks": 10, "durationMinutes": 30, "questionCount": 1, "focusTopics": ["Paging"]},
    ).json()
    attempt = client.post(
        "/api/studio/attempts/start", headers=user.headers, json={"examId": exam["id"], "submissionMode": "handwritten_pdf"}
    ).json()
    url = f"/api/studio/attempts/{attempt['id']}"

    async def ocr(**_):
        return {"answers": [], "warnings": [], "pageCount": 1}, {}

    async def broken_ocr(**_):
        raise ValueError("unreadable")

    def submit():
        key = direct_upload(client, user.headers, "answer_sheets")
        data = {"upload_key": key, "upload_name": "sheet.pdf"}
        return key, lambda: client.post(f"{url}/handwritten-upload", headers=user.headers, data=data)

    monkeypatch.setattr(studio, "process_handwritten_answer_sheet", ocr)
    first, post = submit()
    assert post().status_code == 200
    assert client.get(f"{url}/answer-sheet/file", headers=user.headers).content == PDF

    monkeypatch.setattr(studio, "process_handwritten_answer_sheet", broken_ocr)
    _, post = submit()
    with pytest.raises(ValueError):
        post()
    assert list(cloud) == [f"anvil-test/{first}"]

    monkeypatch.setattr(studio, "process_handwritten_answer_sheet", ocr)
    second, post = submit()
    assert post().status_code == 200
    assert list(cloud) == [f"anvil-test/{second}"]
    assert client.delete(f"/api/studio/exams/{exam['id']}", headers=user.headers).status_code == 204
    assert not cloud


def test_large_question_paper_and_resume_are_never_kept(client, cloud):
    user = Account(client)
    for path in ("/api/exam/pyq-patterns/extract-pdf", "/api/interview/resume/upload"):
        ticket = client.post("/api/uploads/transient", headers=user.headers).json()
        send(ticket)
        data = {"upload_key": ticket["uploadKey"], "upload_name": "paper.pdf"}
        assert client.post(path, data=data).status_code == 401
        assert len(cloud) == 1
        res = client.post(path, headers=user.headers, data=data)
        # The resume endpoint needs an AI key, which tests do not have.
        assert res.status_code == 200 or "interview" in path, res.text
        assert not cloud
    assert client.post("/api/uploads/transient").status_code == 401


def test_cleanup_removes_only_old_unused_files_of_the_owner(client, cloud):
    alice, bob = Account(client), Account(client)
    subject = client.post("/api/studio/subjects", headers=alice.headers, json={"name": "OS"}).json()
    kept = direct_upload(client, alice.headers)
    add_resource(client, alice.headers, kept)
    old, fresh, other = (direct_upload(client, u.headers) for u in (alice, alice, bob))
    for key in (kept, old, other):
        cloud[f"anvil-test/{key}"]["created_at"] -= timedelta(hours=3)
    assert client.delete(f"/api/studio/subjects/{subject['id']}", headers=alice.headers).status_code == 204
    assert set(cloud) == {f"anvil-test/{k}" for k in (kept, fresh, other)}


def test_outage_is_reported_without_details(client, cloud, monkeypatch):
    user = Account(client)
    key = direct_upload(client, user.headers)
    monkeypatch.setattr(file_storage._cloudinary, "_api_secret", "wrong")
    res = add_resource(client, user.headers, key)
    assert res.status_code == 502 and "wrong" not in res.text and fake.KEY not in res.text


def test_settings(monkeypatch):
    base = {"_env_file": None, "STORAGE_BACKEND": ""}
    assert Settings(**base, CLOUDINARY_URL="").STORAGE_BACKEND == "local"
    configured = Settings(**base, CLOUDINARY_URL=fake.URL, ENVIRONMENT="development")
    assert (configured.STORAGE_BACKEND, configured.CLOUDINARY_FOLDER, configured.max_pdf_mb) == ("cloudinary", "anvil-development", 10)
    with pytest.raises(ValueError):
        Settings(**base, CLOUDINARY_URL="cloudinary://<key>:<secret>@cloud")
    parts = {"CLOUDINARY_CLOUD_NAME": fake.CLOUD, "CLOUDINARY_API_KEY": fake.KEY, "CLOUDINARY_API_SECRET": fake.SECRET}
    assert Settings(**base, CLOUDINARY_URL="", **parts).CLOUDINARY_URL == fake.URL
    with pytest.raises(ValueError):
        Settings(**base, CLOUDINARY_URL="", CLOUDINARY_API_KEY=fake.KEY)
    assert client_capabilities_limit() == 10


def client_capabilities_limit() -> int:
    from app.services.exam_studio_service import get_studio_capabilities

    return get_studio_capabilities().maxPdfMb
