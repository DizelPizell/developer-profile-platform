"""The avatar copied into the media volume at sign-in (ADR-0032).

Visitors' browsers then load it from our origin and never from GitHub.
"""

import logging
import uuid

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.identity.github_client import GitHubOAuthClient
from app.media import storage
from app.media.images import ImageRejected, reencode
from app.models.identity import GitHubAccount

logger = logging.getLogger(__name__)

ALLOWED_PREFIX = "https://avatars.githubusercontent.com/"
MAX_BYTES = 1024 * 1024
MAX_SIDE = 256


def refresh_avatar(
    db: Session, client: GitHubOAuthClient, user_id: uuid.UUID, avatar_url: str | None
) -> None:
    """Replaces the user's copy. Never raises: a failure keeps the old copy and
    sign-in goes on. Runs after the session's commit and commits on its own."""
    if avatar_url is None or not avatar_url.startswith(ALLOWED_PREFIX):
        return
    try:
        image = reencode(client.get_avatar(avatar_url, MAX_BYTES), MAX_SIDE)
    except (httpx.HTTPError, ValueError, ImageRejected) as exc:
        # The type only: the URL names the GitHub user.
        logger.warning("avatar not copied: %s", type(exc).__name__)
        return
    key = storage.avatar_key()
    try:
        storage.save(key, image.data)
        # The row lock orders two sign-ins at once: each deletes the copy it replaced.
        account = db.execute(
            select(GitHubAccount).where(GitHubAccount.user_id == user_id).with_for_update()
        ).scalar_one_or_none()
        if account is None:  # the account was deleted meanwhile
            db.rollback()
            storage.delete([key])
            return
        old_key, account.avatar_key = account.avatar_key, key
        db.commit()
    except Exception:
        db.rollback()
        storage.delete([key])
        logger.exception("avatar not stored")
        return
    if old_key:
        storage.delete([old_key])
