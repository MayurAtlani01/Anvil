from fastapi import HTTPException, status
from app.db.database import get_db


def require_authenticated_persistence() -> None:
    """Temporarily disable user-scoped cloud persistence until new auth is implemented."""
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=(
            "Cloud persistence endpoints are temporarily disabled while authentication "
            "is being redesigned. Use local extension storage in the meantime."
        ),
    )


__all__ = ["get_db", "require_authenticated_persistence"]
