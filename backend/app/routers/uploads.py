from fastapi import APIRouter, BackgroundTasks, Depends

from app.db.models import User
from app.dependencies.auth import get_current_user
from app.services.rate_limiter import rate_limit
from app.services.upload_service import (
    TRANSIENT,
    UploadTicket,
    create_ticket,
    remove_abandoned_transient_uploads,
)

router = APIRouter(prefix="/api/uploads", tags=["Uploads"])


@router.post("/transient", response_model=UploadTicket, dependencies=[Depends(rate_limit("upload"))])
def create_transient_upload(background: BackgroundTasks, user: User = Depends(get_current_user)):
    """Ticket for a file that is read once and never kept, when it is too large for a request."""
    ticket = create_ticket(user.id, TRANSIENT)
    if ticket.url:
        background.add_task(remove_abandoned_transient_uploads, user.id)
    return ticket
