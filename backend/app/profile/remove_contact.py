"""Removes a disputed contact on a complaint (ADR-0030, п. 19; DEPLOY.md).

    python -m app.profile.remove_contact <profile_slug> <type>

Removes every contact of the type, so OTHER removes all other links; the owner
adds back what was not disputed. The log line has no value.
"""

import logging
import sys

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.logging_config import configure_logging
from app.models.identity import Profile, ProfileContact

logger = logging.getLogger(__name__)

_TYPES = ("EMAIL", "TELEGRAM", "LINKEDIN", "PHONE", "OTHER")


def run(db: Session, slug: str, contact_type: str) -> str:
    # The profile lock, as PATCH /profile takes it to replace the contacts.
    profile_id = db.execute(
        select(Profile.id).where(Profile.slug == slug.lower()).with_for_update()
    ).scalar_one_or_none()
    if profile_id is None:
        return f"{slug}: no such profile"
    removed = db.execute(
        delete(ProfileContact).where(
            ProfileContact.profile_id == profile_id, ProfileContact.type == contact_type
        )
    ).rowcount
    db.commit()
    if removed:
        # WARNING, as the deletion line of ADR-0028: the process logs nothing below it.
        logger.warning(
            "contact removed by operator profile_id=%s type=%s", profile_id, contact_type
        )
    return f"{slug}: {removed} {contact_type} contacts removed"


def main(argv: list[str]) -> int:
    from app.database import SessionLocal

    if len(argv) != 2 or argv[1] not in _TYPES:
        print(f"usage: python -m app.profile.remove_contact <profile_slug> <{'|'.join(_TYPES)}>")
        return 2
    configure_logging()
    with SessionLocal() as db:
        print(run(db, argv[0], argv[1]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
