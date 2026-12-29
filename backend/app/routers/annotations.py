from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.url_utils import normalize_http_url, normalize_optional_http_url
from app.db.database import get_db
from app.db.models import Annotation
from app.dependencies import require_authenticated_persistence
from app.schemas.annotations import AnnotationCreate, AnnotationResponse

router = APIRouter(
    prefix="/api/annotations",
    tags=["Annotations"],
    dependencies=[Depends(require_authenticated_persistence)],
)


def _require_user_id(user_id: Optional[str]) -> str:
    if not user_id or not user_id.strip():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authenticated user required.")
    return user_id


@router.get("", response_model=List[AnnotationResponse])
def list_annotations(
    url: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    """List annotations for the authenticated user, optionally filtered by exact normalized URL."""
    uid = _require_user_id(user_id)
    query = db.query(Annotation).filter(Annotation.user_id == uid)

    if url is not None:
        try:
            clean_url = normalize_optional_http_url(url)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
        if clean_url:
            query = query.filter(Annotation.url == clean_url)

    return query.order_by(Annotation.created_at.desc()).all()


@router.post("", response_model=AnnotationResponse, status_code=status.HTTP_201_CREATED)
def create_annotation(
    ann_in: AnnotationCreate,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    """Create a new highlight/annotation."""
    uid = _require_user_id(user_id)
    new_ann = Annotation(
        user_id=uid,
        url=ann_in.url,
        text=ann_in.text,
        note_id=ann_in.noteId,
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
    user_id: Optional[str] = None,
):
    """Clear all annotations belonging to the current user for an exact normalized HTTP(S) URL."""
    uid = _require_user_id(user_id)
    try:
        clean_url = normalize_http_url(url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    query = db.query(Annotation).filter(
        Annotation.user_id == uid,
        Annotation.url == clean_url,
    )

    query.delete(synchronize_session=False)
    db.commit()
    return None


@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_annotation(
    id: str,
    db: Session = Depends(get_db),
    user_id: Optional[str] = None,
):
    uid = _require_user_id(user_id)
    query = db.query(Annotation).filter(Annotation.id == id, Annotation.user_id == uid)
    ann = query.first()
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found")
    db.delete(ann)
    db.commit()
    return None
