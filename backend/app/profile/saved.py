"""A recruiter's saved candidates (ADR-0037): links to profiles, read through the
consent in force every time."""

import uuid

from sqlalchemy import Row, delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.consent.service import distribution_of
from app.models.identity import Profile
from app.models.saved import SavedCandidate
from app.profile import catalog
from app.profile.service import normalized_slug


def find(
    db: Session, user_id: uuid.UUID, page: int
) -> tuple[list[tuple[Row, list[catalog.CardProject]]], bool]:
    """A page of the saved profiles that are open now, the last saved first. Hidden
    ones are left out without a trace and come back when published again."""
    distribution = distribution_of(Profile.user_id)
    stmt = (
        catalog.cards(distribution)
        .join(SavedCandidate, SavedCandidate.profile_id == Profile.id)
        .where(
            SavedCandidate.user_id == user_id,
            ~distribution.c.restrictions.contains({"no_processing": True}),
        )
        .order_by(SavedCandidate.created_at.desc(), Profile.id.desc())
    )
    return catalog.fetch_page(db, stmt, page)


def is_saved(db: Session, user_id: uuid.UUID, profile_id: uuid.UUID) -> bool:
    return db.get(SavedCandidate, (user_id, profile_id)) is not None


def save(db: Session, user_id: uuid.UUID, profile_id: uuid.UUID) -> None:
    """Saving again changes nothing, the place in the list included."""
    db.execute(
        insert(SavedCandidate)
        .values(user_id=user_id, profile_id=profile_id)
        .on_conflict_do_nothing()
    )


def remove(db: Session, user_id: uuid.UUID, slug: str) -> None:
    db.execute(
        delete(SavedCandidate).where(
            SavedCandidate.user_id == user_id,
            SavedCandidate.profile_id.in_(
                select(Profile.id).where(Profile.slug == normalized_slug(slug))
            ),
        )
    )
