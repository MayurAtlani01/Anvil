from typing import Any, Dict, List
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import Annotation, Bookmark, Flashcard, Note, User
from app.dependencies.auth import get_current_user

router = APIRouter(prefix="/api/sync", tags=["Synchronization"])


class InitialSyncRequest(BaseModel):
    notes: List[Dict[str, Any]] = Field(default_factory=list)
    bookmarks: List[Dict[str, Any]] = Field(default_factory=list)
    annotations: List[Dict[str, Any]] = Field(default_factory=list)
    flashcards: List[Dict[str, Any]] = Field(default_factory=list)


@router.post("/initial")
def initial_local_to_cloud_sync(
    body: InitialSyncRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Idempotently upload local chrome.storage.local records under current_user.id."""
    synced = {"notes": 0, "bookmarks": 0, "annotations": 0, "flashcards": 0}

    for item in body.notes:
        item_id = item.get("id")
        if not item_id or db.query(Note).filter(Note.id == item_id).first():
            continue
        db.add(
            Note(
                id=item_id,
                user_id=current_user.id,
                url=item.get("url", ""),
                page_title=item.get("pageTitle"),
                selection_text=item.get("selectionText"),
                content=item.get("content", ""),
                color=item.get("color", "#e0e7ff"),
                tags=item.get("tags", []),
            )
        )
        synced["notes"] += 1

    for item in body.bookmarks:
        item_id = item.get("id")
        if not item_id or db.query(Bookmark).filter(Bookmark.id == item_id).first():
            continue
        db.add(
            Bookmark(
                id=item_id,
                user_id=current_user.id,
                title=item.get("title", "Untitled"),
                url=item.get("url", ""),
                snippet=item.get("snippet"),
                content_type=item.get("contentType", "article"),
                content_id=item.get("contentId"),
                tags=item.get("tags", []),
            )
        )
        synced["bookmarks"] += 1

    db.flush()
    own_note_ids = {row[0] for row in db.query(Note.id).filter(Note.user_id == current_user.id)}

    for item in body.annotations:
        item_id = item.get("id")
        if not item_id or db.query(Annotation).filter(Annotation.id == item_id).first():
            continue
        db.add(
            Annotation(
                id=item_id,
                user_id=current_user.id,
                url=item.get("url", ""),
                text=item.get("text", ""),
                note_id=item.get("noteId") if item.get("noteId") in own_note_ids else None,
                color=item.get("color", "yellow"),
                range_info=item.get("rangeInfo"),
            )
        )
        synced["annotations"] += 1

    for item in body.flashcards:
        item_id = item.get("id")
        if not item_id or db.query(Flashcard).filter(Flashcard.id == item_id).first():
            continue
        db.add(
            Flashcard(
                id=item_id,
                user_id=current_user.id,
                front=item.get("front", ""),
                back=item.get("back", ""),
                deck_id=item.get("deckId", "default"),
                source_url=item.get("sourceUrl"),
                source_mode=item.get("sourceMode", "reading"),
                content_type=item.get("contentType", "note"),
                difficulty=item.get("difficulty", "medium"),
                interval=item.get("interval", 1),
                repetition=item.get("repetition", 0),
                ease_factor=item.get("easeFactor", 2.5),
            )
        )
        synced["flashcards"] += 1

    db.commit()
    return {"status": "ok", "anvilId": current_user.anvil_id, "synced": synced}
