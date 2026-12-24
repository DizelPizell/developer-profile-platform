import logging
import secrets
import uuid
from collections.abc import Callable
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.consent import service as consent_service
from app.consent.schemas import TermsAcceptance
from app.dependencies import get_current_user, get_db
from app.errors import AppError, log_app_error, log_unhandled_exception
from app.identity import avatar, deletions, service
from app.identity.github_client import GitHubOAuthClient, get_github_client
from app.identity.schemas import MeResponse
from app.identity.yandex_client import YandexOAuthClient, get_yandex_client
from app.media import storage
from app.models.identity import User
from app.rate_limit import login_limiter, rate_limited, retry_after
from app.settings import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

_STATE_COOKIE = "oauth_state"
_STATE_MAX_AGE = 600
_GITHUB_AUTH_URL = "https://github.com/login/oauth/authorize"
_YANDEX_AUTH_URL = "https://oauth.yandex.ru/authorize"

# Codes the callback may put into ?error= on the frontend. Any other failure
# (SLUG_CONFLICT, unexpected exceptions) is reported as INTERNAL_ERROR.
_CALLBACK_ERROR_CODES = frozenset(
    {
        "ACCESS_DENIED",
        "INVALID_STATE",
        "MISSING_CODE",
        "OAUTH_CODE_INVALID",
        "GITHUB_UNAVAILABLE",
        "YANDEX_UNAVAILABLE",
        "RATE_LIMITED",
        "INTERNAL_ERROR",
    }
)


def _state_cookie_attrs(provider: str) -> dict:
    return {
        "key": _STATE_COOKIE,
        # Its own cookie per provider: a sign-in never reads the other's state.
        "path": f"/api/v1/auth/{provider}",
        "httponly": True,
        "samesite": "lax",
        "secure": settings.secure_cookies,
    }


def _session_cookie_attrs() -> dict:
    return {
        "key": settings.session_cookie_name,
        "path": "/",
        "httponly": True,
        "samesite": "lax",
        "secure": settings.secure_cookies,
    }


def _start_login(
    request: Request, provider: str, authorize_url: str, params: dict[str, str]
) -> RedirectResponse:
    # A link the browser follows, so the limit is a redirect too, not JSON.
    if retry_after(login_limiter, request) is not None:
        return _login_error_redirect("RATE_LIMITED")
    state = secrets.token_urlsafe(32)
    query = urlencode({**params, "state": state})
    resp = RedirectResponse(url=f"{authorize_url}?{query}", status_code=302)
    resp.set_cookie(value=state, max_age=_STATE_MAX_AGE, **_state_cookie_attrs(provider))
    return resp


@router.get("/github/login")
def github_login(request: Request) -> RedirectResponse:
    return _start_login(
        request,
        "github",
        _GITHUB_AUTH_URL,
        {
            "client_id": settings.github_client_id,
            "redirect_uri": str(settings.github_callback_url),
        },
    )


@router.get("/yandex/login")
def yandex_login(request: Request) -> RedirectResponse:
    """The sign-in of recruiters (ADR-0036)."""
    return _start_login(
        request,
        "yandex",
        _YANDEX_AUTH_URL,
        {
            "response_type": "code",
            "client_id": settings.yandex_client_id,
            "redirect_uri": str(settings.yandex_callback_url),
        },
    )


@router.get("/github/callback")
def github_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
    github_client: GitHubOAuthClient = Depends(get_github_client),
) -> Response:
    return _finish_login(
        request,
        "github",
        db,
        lambda: _complete_github_login(
            request, _checked_code(request, code, state, error), db, github_client
        ),
    )


@router.get("/yandex/callback")
def yandex_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
    yandex_client: YandexOAuthClient = Depends(get_yandex_client),
) -> Response:
    return _finish_login(
        request,
        "yandex",
        db,
        lambda: _complete_yandex_login(
            request, _checked_code(request, code, state, error), db, yandex_client
        ),
    )


def _finish_login(
    request: Request, provider: str, db: Session, complete: Callable[[], Response]
) -> Response:
    # The user reaches a callback by browser navigation, so every error goes back to
    # the frontend's sign-in screen instead of a JSON body. Errors are handled here so
    # the state cookie is removed on every exit.
    try:
        resp = complete()
    except AppError as exc:
        db.rollback()
        log_app_error(request, exc)
        if exc.code not in _CALLBACK_ERROR_CODES:
            logger.warning(
                "%s reported as INTERNAL_ERROR (request_id=%s)",
                exc.code,
                request.state.request_id,
            )
        resp = _login_error_redirect(exc.code)
    except Exception as exc:
        db.rollback()
        log_unhandled_exception(request, exc)
        resp = _login_error_redirect("INTERNAL_ERROR")
    resp.delete_cookie(**_state_cookie_attrs(provider))
    return resp


def _login_error_redirect(code: str) -> RedirectResponse:
    # Only a code from the closed list goes into the URL; nothing from the request or
    # from the provider. The address is built from FRONTEND_URL alone.
    if code not in _CALLBACK_ERROR_CODES:
        code = "INTERNAL_ERROR"
    return RedirectResponse(
        url=f"{_frontend_url('/login')}?{urlencode({'error': code})}", status_code=302
    )


def _frontend_url(path: str) -> str:
    return f"{str(settings.frontend_url).rstrip('/')}{path}"


def _checked_code(request: Request, code: str | None, state: str | None, error: str | None) -> str:
    # Counted before the state check: each callback may cost a code exchange.
    seconds = retry_after(login_limiter, request)
    if seconds is not None:
        raise rate_limited(seconds)
    if error:
        raise AppError("ACCESS_DENIED", "OAuth access was denied", 400)

    expected_state = request.cookies.get(_STATE_COOKIE)
    if (
        not expected_state
        or not state
        or not secrets.compare_digest(state.encode(), expected_state.encode())
    ):
        raise AppError("INVALID_STATE", "OAuth state mismatch or missing state cookie", 400)

    if not code:
        raise AppError("MISSING_CODE", "Missing OAuth authorization code", 400)
    return code


def _complete_github_login(
    request: Request, code: str, db: Session, github_client: GitHubOAuthClient
) -> Response:
    # All GitHub API calls first, then DB work
    access_token = github_client.exchange_code(
        code=code,
        client_id=settings.github_client_id,
        client_secret=settings.github_client_secret.get_secret_value(),
        redirect_uri=str(settings.github_callback_url),
    )
    github_user = github_client.get_user(access_token)
    # access_token is intentionally discarded here — never stored

    user, is_new = service.get_or_create_user(
        db, github_user.id, github_user.login, github_user.email, github_user.avatar_url
    )
    if not is_new:
        service.update_user_fields(
            db, user, github_user.login, github_user.email, avatar_url=github_user.avatar_url
        )
    resp = _sign_in(request, db, user.id, str(settings.frontend_url))
    # After the commit: a slow or failed copy delays sign-in but never breaks it.
    avatar.refresh_avatar(db, github_client, user.id, github_user.avatar_url)
    return resp


def _complete_yandex_login(
    request: Request, code: str, db: Session, yandex_client: YandexOAuthClient
) -> Response:
    access_token = yandex_client.exchange_code(
        code=code,
        client_id=settings.yandex_client_id,
        client_secret=settings.yandex_client_secret.get_secret_value(),
    )
    yandex_user = yandex_client.get_user(access_token)
    # access_token is never stored, as with GitHub.
    user_id = service.upsert_recruiter(db, yandex_user.id, yandex_user.login)
    return _sign_in(request, db, user_id, _frontend_url("/recruiter"))


def _sign_in(request: Request, db: Session, user_id: uuid.UUID, url: str) -> Response:
    """A new session in place of the browser's previous one; commits."""
    previous_token = request.cookies.get(settings.session_cookie_name)
    if previous_token:
        service.delete_session(db, previous_token)
    service.delete_expired_sessions(db)
    consent_service.delete_expired(db)
    token = service.create_session(db, user_id)
    db.commit()

    resp = RedirectResponse(url=url, status_code=302)
    resp.set_cookie(
        value=token,
        max_age=settings.session_ttl_days * 86400,
        **_session_cookie_attrs(),
    )
    return resp


@router.post("/logout", status_code=204)
def logout(request: Request, db: Session = Depends(get_db)) -> Response:
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        service.delete_session(db, token)
    db.commit()
    resp = Response(status_code=204)
    resp.delete_cookie(**_session_cookie_attrs())
    return resp


@router.delete("/me", status_code=204)
def delete_me(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Deletes the account at once and for good (ADR-0028). The confirmation is
    the frontend's dialog; the Origin check guards against CSRF."""
    user_id = current_user.id
    keys = service.delete_account(db, user_id) or []
    db.commit()
    # Right after the commit: a crash before the line lets a restore bring the
    # account back (ADR-0031, п. 5).
    deletions.record(user_id)
    # Files go only after the rows are gone (ADR-0022).
    storage.delete(keys)
    # For diagnostics; a restore deletes the account again by the journal
    # (ADR-0031). WARNING because the API process logs nothing below it.
    logger.warning("account deleted user_id=%s", user_id)
    resp = Response(status_code=204)
    resp.delete_cookie(**_session_cookie_attrs())
    return resp


@router.get("/me")
def me(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MeResponse:
    profile = service.get_user_profile(db, current_user.id)
    return MeResponse(
        id=current_user.id,
        kind=current_user.kind,
        github_login=current_user.github_login,
        yandex_login=current_user.yandex_login,
        email=current_user.email,
        profile_slug=profile.slug if profile else None,
        terms_accepted=consent_service.terms_accepted(db, current_user.id),
    )


@router.post("/me/terms", status_code=204)
def accept_terms(
    payload: TermsAcceptance,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Accepts the terms of use in the version the client has shown (ADR-0030, п. 8)."""
    consent_service.accept_terms(db, current_user, payload.version)
    db.commit()
    return Response(status_code=204)
