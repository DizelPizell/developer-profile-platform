import hashlib
import re
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clock import utcnow
from app.consent import service as consent_service
from app.errors import AppError
from app.models.identity import AuthSession, GitHubAccount, Profile, User
from app.models.projects import Project, ProjectScreenshot
from app.settings import settings

RESERVED_SLUGS: frozenset[str] = frozenset(
    {
        "about",
        "admin",
        "api",
        "assets",
        "auth",
        "feed",
        "help",
        "login",
        "logout",
        "me",
        "privacy",
        "profile",
        "profiles",
        "public",
        "robots",
        "rss",
        "settings",
        "sitemap",
        "static",
        "support",
        "terms",
        "www",
    }
)

_INVALID_CHARS_RE = re.compile(r"[^a-z0-9-]")
_MULTI_HYPHEN_RE = re.compile(r"-{2,}")
_MAX_SLUG = 39
_MIN_SLUG = 3
_SUFFIX_LEN = 7  # '-' + 6 hex chars


def _generate_base_slug(github_login: str) -> str:
    slug = github_login.lower()
    slug = _INVALID_CHARS_RE.sub("-", slug)
    slug = _MULTI_HYPHEN_RE.sub("-", slug)
    slug = slug.strip("-")

    # Check reserved words before padding so "me" → "me-0", not "me0"
    if slug in RESERVED_SLUGS:
        slug = slug + "-0"

    # Pad to minimum length
    while len(slug) < _MIN_SLUG:
        slug = (slug + "0") if slug else "user"

    # Truncate and strip trailing hyphen
    slug = slug[:_MAX_SLUG].rstrip("-")

    return slug


def _slug_with_random_suffix(base: str) -> str:
    suffix = secrets.token_hex(3)  # 6 hex chars
    max_base = _MAX_SLUG - _SUFFIX_LEN  # 32
    trimmed = base[:max_base].rstrip("-")
    return f"{trimmed}-{suffix}"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _find_user_by_github_id(db: Session, github_user_id: int) -> User | None:
    return db.execute(
        select(User).where(User.github_user_id == github_user_id)
    ).scalar_one_or_none()


def get_or_create_user(
    db: Session,
    github_user_id: int,
    github_login: str,
    email: str | None,
    avatar_url: str | None = None,
) -> tuple[User, bool]:
    """
    Find or create User + GitHubAccount + Profile in one SAVEPOINT.

    Returns (user, is_new). A returning user is read first, so a repeat sign-in
    writes no failed INSERT into the database's error log. A concurrent first
    login is handled by catching IntegrityError and re-reading by github_user_id.
    If github_user_id is not found after IntegrityError, the conflict is a slug
    collision; we retry with a random suffix (up to 5 attempts total).
    """
    existing = _find_user_by_github_id(db, github_user_id)
    if existing is not None:
        return existing, False
    base_slug = _generate_base_slug(github_login)

    for attempt in range(5):
        slug = base_slug if attempt == 0 else _slug_with_random_suffix(base_slug)

        try:
            with db.begin_nested():
                # Objects are added INSIDE the SAVEPOINT so that begin_nested()'s
                # pre-flush snapshot (autoflush) finds nothing pending and the
                # SAVEPOINT is created before any INSERT is attempted.
                user = User(github_user_id=github_user_id, github_login=github_login, email=email)
                user.github_account = GitHubAccount(avatar_url=avatar_url)
                user.profile = Profile(slug=slug, status="PRIVATE")
                db.add(user)
                db.flush()
            return user, True
        except IntegrityError:
            existing = _find_user_by_github_id(db, github_user_id)
            if existing is not None:
                return existing, False
            # Slug conflict — retry with a different suffix

    raise AppError("SLUG_CONFLICT", "Could not generate a unique profile slug", 500)


def update_user_fields(
    db: Session,
    user: User,
    github_login: str,
    email: str | None,
    *,
    avatar_url: str | None,
) -> None:
    """Update mutable GitHub fields on repeat login. Slug is never changed here."""
    user.github_login = github_login
    user.email = email
    # A response without a usable avatar keeps the stored one.
    if avatar_url is not None:
        user.github_account.avatar_url = avatar_url
    db.flush()


def upsert_recruiter(db: Session, yandex_user_id: str, yandex_login: str) -> uuid.UUID:
    """The recruiter of this Yandex id, created on the first sign-in, with the
    current login (ADR-0036). One statement, so a concurrent first login is safe."""
    return db.execute(
        insert(User)
        .values(kind="RECRUITER", yandex_user_id=yandex_user_id, yandex_login=yandex_login)
        .on_conflict_do_update(
            index_elements=[User.yandex_user_id], set_={"yandex_login": yandex_login}
        )
        .returning(User.id)
    ).scalar_one()


def delete_expired_sessions(db: Session) -> None:
    """Expired sessions of every user, at each sign-in (ADR-0028): they are never
    read again, and nothing else removes them."""
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= utcnow()))


def delete_account(db: Session, user_id: uuid.UUID) -> list[str] | None:
    """Deletes the user and, by the database's cascades, the profile, contacts,
    projects, screenshots, links and sessions (ADR-0028). Shared GitHub
    repositories stay. Returns the media keys to delete after the commit, or None
    when there is no such user.

    The profile lock comes first, as in the project routes (ADR-015), so a
    concurrent project change waits and then finds no owner."""
    db.execute(select(Profile.id).where(Profile.user_id == user_id).with_for_update())
    # The user row too: a recruiter has no profile, so two deletions at once meet here.
    user = db.get(User, user_id, with_for_update=True)
    if user is None:
        return None
    # In the same transaction: the consent events outlive the account (ADR-0030).
    consent_service.record_account_deleted(db, user)
    keys = list(
        db.execute(
            select(ProjectScreenshot.storage_key)
            .join(Project, Project.id == ProjectScreenshot.project_id)
            .where(Project.owner_id == user_id)
        ).scalars()
    )
    if user.github_account and user.github_account.avatar_key:
        keys.append(user.github_account.avatar_key)
    db.execute(delete(User).where(User.id == user_id))
    # The ORM's copies of the deleted rows are stale now.
    db.expire_all()
    return keys


def create_session(db: Session, user_id: uuid.UUID) -> str:
    """Issue a new session token, storing only its hash. Returns the raw token."""
    token = secrets.token_urlsafe(32)
    token_hash = hash_token(token)
    expires_at = utcnow() + timedelta(days=settings.session_ttl_days)
    db.add(AuthSession(user_id=user_id, token_hash=token_hash, expires_at=expires_at))
    db.flush()
    return token


def get_session_user(db: Session, token: str) -> User | None:
    """Return the User for a valid, non-expired session token, or None."""
    token_hash = hash_token(token)
    row = db.execute(
        select(AuthSession, User)
        .join(User, AuthSession.user_id == User.id)
        .where(AuthSession.token_hash == token_hash)
        .where(AuthSession.expires_at > utcnow())
    ).first()
    return row[1] if row else None


def delete_session(db: Session, token: str) -> None:
    """Delete the session row for the given raw token (no-op if not found)."""
    token_hash = hash_token(token)
    session = db.execute(
        select(AuthSession).where(AuthSession.token_hash == token_hash)
    ).scalar_one_or_none()
    if session is not None:
        db.delete(session)
        db.flush()


def get_user_profile(db: Session, user_id: uuid.UUID) -> Profile | None:
    return db.execute(select(Profile).where(Profile.user_id == user_id)).scalar_one_or_none()
