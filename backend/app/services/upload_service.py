"""PDF uploads that go from the browser straight to storage.

The hosting limits a request to about 4.5 MB, so the browser asks for a signed ticket, sends the file
to storage itself and then gives the backend only the key. The backend reads the file back and
validates it exactly like a file sent in the request.
"""
from typing import Optional

from fastapi import HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.services.file_storage import get_file_storage, new_storage_key, require_own_key

# Files that are only read once, such as question papers and resumes, and then deleted.
TRANSIENT = "transient"


class UploadTicket(BaseModel):
    """`url` is null when the file must be sent to the backend instead."""

    uploadKey: Optional[str] = None
    url: Optional[str] = None
    fields: dict[str, str] = {}


def create_ticket(scope: str, category: str) -> UploadTicket:
    key = new_storage_key(scope, category)
    ticket = get_file_storage().create_upload_ticket(key)
    return UploadTicket(uploadKey=key, **ticket) if ticket else UploadTicket()


async def read_upload(
    file: Optional[UploadFile], upload_key: Optional[str], scope: Optional[str], category: str
) -> bytes:
    """Bytes of the file in the request, or of the one uploaded directly by the same owner."""
    if file is not None:
        raw_bytes = await file.read()
        await file.close()
        return raw_bytes
    if not upload_key:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A file is required.")
    if not scope:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sign in to upload this file.")
    key = require_own_key(upload_key, scope, category)
    storage = get_file_storage()
    try:
        return await run_in_threadpool(storage.read_bytes, key)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_413_REQUEST_ENTITY_TOO_LARGE:
            await run_in_threadpool(storage.delete, key)
        raise


async def read_transient_upload(
    file: Optional[UploadFile], upload_key: Optional[str], user_id: Optional[str]
) -> bytes:
    """Like read_upload, and the uploaded copy is always deleted."""
    try:
        return await read_upload(file, upload_key, user_id, TRANSIENT)
    finally:
        if file is None and upload_key and user_id and upload_key.startswith(f"{user_id}/{TRANSIENT}/"):
            await run_in_threadpool(get_file_storage().delete, upload_key)


def remove_abandoned_transient_uploads(user_id: str) -> None:
    """Delete files whose page closed before the backend could read them."""
    storage = get_file_storage()
    try:
        for key in storage.list_orphaned_keys([], prefix=f"{user_id}/{TRANSIENT}/"):
            storage.delete(key)
    except HTTPException:
        pass  # Already logged by the storage; the next upload tries again.
