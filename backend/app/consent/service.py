"""Consent events (ADR-0030): the terms of use and the consent to distribution.

The current state is the latest event of a kind; nothing is ever updated."""

import uuid
from datetime import timedelta
from typing import get_args

from sqlalchemy import ColumnElement, Lateral, delete, exists, or_, select
from sqlalchemy.orm import Session, aliased

from app.clock import utcnow
from app.consent.schemas import Category, DistributionGrant
from app.errors import AppError
from app.models.consent import ConsentEvent
from app.models.identity import User

# The texts are frontend/src/legal/terms-v<N>.md and distribution-v<N>.md;
# a published text is never edited, a change is a new file and a new version.
TERMS_VERSION = "2"
DISTRIBUTION_VERSION = "2"

CATEGORIES: tuple[str, ...] = get_args(Category)
REQUIRED_CATEGORIES = ("DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN")
RETENTION = timedelta(days=3 * 365)

TERMS_ACCEPTED = "TERMS_ACCEPTED"
DISTRIBUTION_GRANTED = "DISTRIBUTION_GRANTED"
DISTRIBUTION_REVOKED = "DISTRIBUTION_REVOKED"
ACCOUNT_DELETED = "ACCOUNT_DELETED"


def _record(db: Session, user: User, kind: str, **fields) -> None:
    db.add(
        ConsentEvent(
            user_id=user.id,
            github_user_id=user.github_user_id,
            github_login=user.github_login,
            yandex_user_id=user.yandex_user_id,
            yandex_login=user.yandex_login,
            kind=kind,
            created_at=utcnow(),
            **fields,
        )
    )
    db.flush()


def _latest(db: Session, user_id: uuid.UUID, kinds: tuple[str, ...]) -> ConsentEvent | None:
    return db.execute(
        select(ConsentEvent)
        .where(ConsentEvent.user_id == user_id, ConsentEvent.kind.in_(kinds))
        .order_by(ConsentEvent.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()


def _outdated() -> AppError:
    return AppError(
        "CONSENT_VERSION_OUTDATED", "The text version shown is not the current one", 409
    )


def terms_accepted(db: Session, user_id: uuid.UUID) -> bool:
    """The current version of the terms is accepted; a new version asks again."""
    event = _latest(db, user_id, (TERMS_ACCEPTED,))
    return event is not None and event.text_version == TERMS_VERSION


def accept_terms(db: Session, user: User, version: str) -> None:
    if version != TERMS_VERSION:
        raise _outdated()
    if not terms_accepted(db, user.id):
        _record(db, user, TERMS_ACCEPTED, text_version=version)


def current_distribution(db: Session, user_id: uuid.UUID) -> ConsentEvent | None:
    """The consent in force: the latest DISTRIBUTION_GRANTED unless revoked since."""
    event = _latest(db, user_id, (DISTRIBUTION_GRANTED, DISTRIBUTION_REVOKED))
    return event if event is not None and event.kind == DISTRIBUTION_GRANTED else None


def distribution_of(user_id: ColumnElement[uuid.UUID]) -> Lateral:
    """current_distribution as a join: the categories and restrictions of the user's
    latest event. A withdrawal has neither, so a condition on either leaves it out."""
    return (
        select(ConsentEvent.categories, ConsentEvent.restrictions)
        .where(
            ConsentEvent.user_id == user_id,
            ConsentEvent.kind.in_((DISTRIBUTION_GRANTED, DISTRIBUTION_REVOKED)),
        )
        .order_by(ConsentEvent.created_at.desc())
        .limit(1)
        .lateral("distribution")
    )


def check_grant(grant: DistributionGrant) -> None:
    """The checks of a consent before the profile's own (ADR-0030, п. 15)."""
    if grant.version != DISTRIBUTION_VERSION:
        raise _outdated()
    # A catalog card is the person's projects (ADR-0035, п. 2).
    required = REQUIRED_CATEGORIES + (("PROJECTS",) if "CATALOG" in grant.categories else ())
    missing = [c for c in required if c not in grant.categories]
    if missing:
        raise AppError(
            "CONSENT_CATEGORIES_REQUIRED",
            "The consent lacks required categories",
            422,
            {"missing_categories": missing},
        )


def grant_distribution(db: Session, user: User, grant: DistributionGrant) -> None:
    """Records the consent unless the one in force says the same."""
    categories = [c for c in CATEGORIES if c in grant.categories]
    restrictions = grant.restrictions.model_dump()
    current = current_distribution(db, user.id)
    if current is not None and (
        current.text_version,
        current.categories,
        current.restrictions,
    ) == (grant.version, categories, restrictions):
        return
    _record(
        db,
        user,
        DISTRIBUTION_GRANTED,
        text_version=grant.version,
        categories=categories,
        restrictions=restrictions,
    )


def revoke_distribution(db: Session, user: User) -> None:
    if current_distribution(db, user.id) is not None:
        _record(db, user, DISTRIBUTION_REVOKED)


def record_account_deleted(db: Session, user: User) -> None:
    """Before the user's row goes: the events stay, user_id becomes NULL."""
    _record(db, user, ACCOUNT_DELETED)


def delete_expired(db: Session) -> None:
    """Events of deleted accounts 3 years after ACCOUNT_DELETED, at each sign-in.
    A person may delete an account and sign up again, so a row expires with the
    first deletion of the same GitHub or Yandex id at or after it."""
    deletion = aliased(ConsentEvent)
    db.execute(
        delete(ConsentEvent).where(
            ConsentEvent.user_id.is_(None),
            exists().where(
                deletion.kind == ACCOUNT_DELETED,
                deletion.user_id.is_(None),
                # NULL equals nothing, so only the filled pair can match.
                or_(
                    deletion.github_user_id == ConsentEvent.github_user_id,
                    deletion.yandex_user_id == ConsentEvent.yandex_user_id,
                ),
                deletion.created_at >= ConsentEvent.created_at,
                deletion.created_at < utcnow() - RETENTION,
            ),
        )
    )
