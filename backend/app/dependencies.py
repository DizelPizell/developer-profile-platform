from collections.abc import Generator

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.consent.service import terms_accepted
from app.database import SessionLocal
from app.errors import AppError
from app.identity import service as identity_service
from app.models.identity import User
from app.settings import settings


def get_db() -> Generator[Session]:
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    """The user of a valid, non-expired session; otherwise 401."""
    token = request.cookies.get(settings.session_cookie_name)
    user = identity_service.get_session_user(db, token) if token else None
    if user is None:
        raise AppError("UNAUTHORIZED", "Authentication required", 401)
    return user


def _require_kind(user: User, kind: str) -> User:
    if user.kind != kind:
        raise AppError("ACCOUNT_KIND_NOT_ALLOWED", "Not available to this kind of account", 403)
    return user


def require_developer(user: User = Depends(get_current_user)) -> User:
    """403 for a recruiter, reads included (ADR-0036, п. 11). Before require_terms
    on a router: another kind is refused whatever it has accepted."""
    return _require_kind(user, "DEVELOPER")


def require_recruiter(user: User = Depends(get_current_user)) -> User:
    return _require_kind(user, "RECRUITER")


def require_terms(
    request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    """403 on a change in the cabinet until the current terms are accepted
    (ADR-0030, п. 9). Set on whole routers: reads pass, any new route is covered."""
    if request.method != "GET" and not terms_accepted(db, user.id):
        raise AppError("TERMS_NOT_ACCEPTED", "The terms of use are not accepted", 403)
