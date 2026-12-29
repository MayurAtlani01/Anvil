"""AI Exam Studio access: an ANVIL ID account plus membership of a workspace."""
from dataclasses import dataclass
from typing import Optional

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import ApplicationAuditLog, StudioWorkspace, User, UserPreference, WorkspaceMember
from app.dependencies.auth import get_current_user, get_optional_user
from app.services.file_storage import validate_workspace_id


@dataclass
class StudioAuthContext:
    user: User
    user_id: str
    workspace_id: str
    role: str


def get_optional_studio_user_id(user: Optional[User] = Depends(get_optional_user)) -> Optional[str]:
    return user.id if user else None


def _first_membership(db: Session, user_id: str) -> Optional[WorkspaceMember]:
    return (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.user_id == user_id)
        .order_by(WorkspaceMember.created_at.asc())
        .first()
    )


def ensure_personal_workspace(db: Session, user: User) -> WorkspaceMember:
    """Return the user's first workspace, creating a personal one the first time they open Studio."""
    membership = _first_membership(db, user.id)
    if membership:
        return membership

    user_id = user.id
    # The ID follows from the user, so parallel first requests cannot create two workspaces.
    workspace_id = f"ws_{user_id.replace('-', '')}"
    first_name = ((user.full_name or "").split() or ["My"])[0]
    try:
        db.add(
            StudioWorkspace(
                id=workspace_id,
                name="My Exam Studio" if first_name == "My" else f"{first_name}'s Exam Studio",
                owner_user_id=user_id,
            )
        )
        db.flush()
        membership = WorkspaceMember(workspace_id=workspace_id, user_id=user_id, role="owner")
        db.add(membership)
        if not db.query(UserPreference.id).filter(UserPreference.user_id == user_id).first():
            db.add(UserPreference(user_id=user_id))
        db.add(
            ApplicationAuditLog(
                actor_user_id=user_id,
                workspace_id=workspace_id,
                event_type="studio_workspace_created",
                target_type="studio_workspace",
                target_id=workspace_id,
            )
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        membership = _first_membership(db, user_id)
        if not membership:
            raise
    return membership


def require_studio_auth(
    x_anvil_workspace_id: Optional[str] = Header(None, alias="X-Anvil-Workspace-Id"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StudioAuthContext:
    """Require a signed-in ANVIL ID and check workspace membership on the server."""
    if x_anvil_workspace_id and x_anvil_workspace_id.strip():
        requested = validate_workspace_id(x_anvil_workspace_id)
        membership = (
            db.query(WorkspaceMember)
            .filter(WorkspaceMember.workspace_id == requested, WorkspaceMember.user_id == user.id)
            .first()
        )
        if not membership:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: you are not a member of the requested workspace.",
            )
    else:
        membership = ensure_personal_workspace(db, user)

    return StudioAuthContext(
        user=user,
        user_id=user.id,
        workspace_id=membership.workspace_id,
        role=user.role if user.role in ("instructor", "admin") else membership.role,
    )
