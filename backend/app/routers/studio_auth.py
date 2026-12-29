"""Who is using Studio. Sign-up, sign-in and sign-out are ANVIL ID's (`/api/auth`)."""
from typing import List

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import StudioWorkspace, WorkspaceMember
from app.dependencies.studio_auth import StudioAuthContext, require_studio_auth

router = APIRouter(prefix="/api/studio/auth", tags=["AI Exam Studio (Web)"])


class WorkspaceInfo(BaseModel):
    id: str
    name: str
    role: str


class StudioUserInfo(BaseModel):
    id: str
    anvilId: str
    email: str
    fullName: str
    role: str
    accountStatus: str = "active"


class StudioMeResponse(BaseModel):
    user: StudioUserInfo
    workspaceId: str
    workspaces: List[WorkspaceInfo]


@router.get("/me", response_model=StudioMeResponse)
def get_studio_me(
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(WorkspaceMember, StudioWorkspace)
        .join(StudioWorkspace, StudioWorkspace.id == WorkspaceMember.workspace_id)
        .filter(WorkspaceMember.user_id == auth.user_id)
        .order_by(WorkspaceMember.created_at.asc())
        .all()
    )
    return StudioMeResponse(
        user=StudioUserInfo(
            id=auth.user.id,
            anvilId=auth.user.anvil_id,
            email=auth.user.email,
            fullName=auth.user.full_name or "",
            role=auth.user.role,
        ),
        workspaceId=auth.workspace_id,
        workspaces=[WorkspaceInfo(id=w.id, name=w.name, role=m.role) for m, w in rows],
    )
