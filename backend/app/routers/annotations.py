from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.url_utils import matches_page
from app.db.database import get_db
from app.db.models import Annotation, Note, User
from app.dependencies.auth import get_current_user
from app.schemas.annotations import AnnotationCreate, AnnotationResponse

router = APIRouter(prefix="/api/annotations", tags=["Annotations"])


@router.get("", response_model=List[AnnotationResponse])
def list_annotations(
    url: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List annotations, optionally filtered by URL."""
    query = db.query(Annotation).filter(Annotation.user_id == current_user.id)

    if url is not None:
        try:
            query = query.filter(matches_page(Annotation.url, url))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return query.order_by(Annotation.created_at.desc()).all()


@router.post("", response_model=AnnotationResponse, status_code=status.HTTP_201_CREATED)
def create_annotation(
    ann_in: AnnotationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new highlight/annotation."""
    # The link is optional: a note that is missing or belongs to someone else is not attached.
    note_id = ann_in.noteId
    if note_id and not db.query(Note.id).filter(Note.id == note_id, Note.user_id == current_user.id).first():
        note_id = None
    new_ann = Annotation(
        user_id=current_user.id,
        url=ann_in.url,
        text=ann_in.text,
        note_id=note_id,
        color=ann_in.color or "yellow",
        range_info=ann_in.rangeInfo,
    )
    db.add(new_ann)
    db.commit()
    db.refresh(new_ann)
    return new_ann


@router.delete("/clear", status_code=status.HTTP_204_NO_CONTENT)
def clear_annotations_for_url(
    url: str = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Clear all annotations for a specific URL."""
    try:
        on_page = matches_page(Annotation.url, url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    query = db.query(Annotation).filter(Annotation.user_id == current_user.id, on_page)

    query.delete(synchronize_session=False)
    db.commit()
    return None


@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_annotation(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(Annotation).filter(
        Annotation.id == id,
        Annotation.user_id == current_user.id,
    )
    ann = query.first()
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found")
    db.delete(ann)
    db.commit()
    return None
