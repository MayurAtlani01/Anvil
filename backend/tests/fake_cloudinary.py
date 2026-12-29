"""Stand-in for the parts of the Cloudinary API that the storage uses. It checks every signature.

Run by itself for browser tests: python -m uvicorn tests.fake_cloudinary:app --port 8200
"""
import base64
from datetime import datetime, timezone
import hashlib
import time

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

CLOUD, KEY, SECRET = "demo-cloud", "111222333", "fake-secret"
URL = f"cloudinary://{KEY}:{SECRET}@{CLOUD}"
MAX_BYTES = 10 * 1024 * 1024

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
files: dict[str, dict] = {}


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": {"message": message}}, status_code=status)


def _signature_ok(params: dict) -> bool:
    signed = {k: v for k, v in params.items() if k not in ("signature", "api_key", "file", "resource_type", "cloud_name")}
    text = "&".join(f"{k}={signed[k]}" for k in sorted(signed)) + SECRET
    fresh = abs(time.time() - int(params.get("timestamp", 0))) < 3600
    return fresh and params.get("api_key") == KEY and params.get("signature") == hashlib.sha256(text.encode()).hexdigest()


@app.post(f"/v1_1/{CLOUD}/raw/upload")
async def upload(request: Request):
    form = dict(await request.form())
    if not _signature_ok(form):
        return _error(401, "Invalid Signature")
    content = await form["file"].read()
    if len(content) > MAX_BYTES:
        return _error(400, "File size too large.")
    public_id = form["public_id"]
    if form.get("overwrite") != "false" or public_id not in files:
        files[public_id] = {"bytes": content, "type": form["type"], "created_at": datetime.now(timezone.utc)}
    return {"public_id": public_id, "bytes": len(content)}


@app.get(f"/v1_1/{CLOUD}/raw/download")
def download(request: Request):
    params = dict(request.query_params)
    if not _signature_ok(params) or int(params["expires_at"]) < time.time():
        return _error(401, "Invalid Signature")
    found = files.get(params["public_id"])
    if not found or found["type"] != params["type"]:
        return _error(404, "Resource not found")
    return Response(found["bytes"], media_type="application/octet-stream")


@app.post(f"/v1_1/{CLOUD}/raw/destroy")
async def destroy(request: Request):
    form = dict(await request.form())
    if not _signature_ok(form):
        return _error(401, "Invalid Signature")
    return {"result": "ok" if files.pop(form["public_id"], None) else "not found"}


@app.get(f"/v1_1/{CLOUD}/resources/raw/authenticated")
def listing(request: Request, prefix: str = ""):
    expected = "Basic " + base64.b64encode(f"{KEY}:{SECRET}".encode()).decode()
    if request.headers.get("authorization") != expected:
        return _error(401, "Unauthorized")
    return {
        "resources": [
            {"public_id": k, "created_at": v["created_at"].strftime("%Y-%m-%dT%H:%M:%SZ")}
            for k, v in files.items()
            if k.startswith(prefix)
        ]
    }
