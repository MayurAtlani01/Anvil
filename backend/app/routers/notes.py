from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.url_utils import normalize_optional_http_url
from app.db.database import get_db
from app.db.models import Note
from app.dependencies import require_authenticated_persistence
from app.schemas.notes import NoteCreate, NoteUpdate, NoteResponse

router = APIRouter(
    prefix="/api/notes",
    tags=["Notes"],
    dependencies=[Depends(require_authenticated_persistence)],
)


def _require_user_id(user_id: Optional[str]) -> str:
    if not user_id or not user_id.strip():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authenticated user required.")
    return user_id


@router.get("", response_model=List[NoteResponse])
def list_notes(
    url: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    """List notes for the authenticated user, optionally filtered by exact normalized page URL."""
    uid = _require_user_id(user_id)
    query = db.query(Note).filter(Note.user_id == uid)

    if url is not None:
        try:
            clean_url = normalize_optional_http_url(url)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
        if clean_url:
            query = query.filter(Note.url == clean_url)

    notes = query.order_by(Note.created_at.desc()).all()
    return notes


@router.get("/search", response_model=List[NoteResponse])
def search_notes(
    q: str = Query(...),
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    """Search authenticated user's notes by content, page title, or tags."""
    uid = _require_user_id(user_id)
    query = db.query(Note).filter(Note.user_id == uid)

    term = f"%{q.strip().lower()}%"
    query = query.filter(
        (Note.content.ilike(term))
        | (Note.page_title.ilike(term))
        | (Note.selection_text.ilike(term))
    )
    return query.order_by(Note.created_at.desc()).all()


@router.post("", response_model=NoteResponse, status_code=status.HTTP_201_CREATED)
def create_note(
    note_in: NoteCreate,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    """Create a new note."""
    uid = _require_user_id(user_id)
    new_note = Note(
        user_id=uid,
        url=note_in.url,
        page_title=note_in.pageTitle or "Web Page Note",
        selection_text=note_in.selectionText,
        content=note_in.content,
        color=note_in.color or "#e0e7ff",
        tags=note_in.tags,
    )
    db.add(new_note)
    db.commit()
    db.refresh(new_note)
    return new_note


@router.get("/{id}", response_model=NoteResponse)
def get_note(
    id: str,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    uid = _require_user_id(user_id)
    query = db.query(Note).filter(Note.id == id, Note.user_id == uid)
    note = query.first()
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    return note


@router.put("/{id}", response_model=NoteResponse)
def update_note(
    id: str,
    note_in: NoteUpdate,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    uid = _require_user_id(user_id)
    query = db.query(Note).filter(Note.id == id, Note.user_id == uid)
    note = query.first()
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")

    if note_in.pageTitle is not None:
        note.page_title = note_in.pageTitle
    if note_in.selectionText is not None:
        note.selection_text = note_in.selectionText
    if note_in.content is not None:
        note.content = note_in.content
    if note_in.color is not None:
        note.color = note_in.color
    if note_in.tags is not None:
        note.tags = note_in.tags

    db.commit()
    db.refresh(note)
    return note


@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_note(
    id: str,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    uid = _require_user_id(user_id)
    query = db.query(Note).filter(Note.id == id, Note.user_id == uid)
    note = query.first()
    if not note:
        raise HTTPException(status_code=404, detail="Note not found")
    db.delete(note)
    db.commit()
    return None
