"""Deletes accounts by hand or again after a restore (ADR-0028, ADR-0031).

    python -m app.identity.delete_user <user_id> [<user_id> ...]
    python -m app.identity.delete_user --from-journal

Each account is deleted as by DELETE /api/v1/auth/me, files included; an id with
no account is reported and skipped. By id, the deletion is journaled like one
through the API. --from-journal deletes the accounts of the deletions journal
that a restore brought back and drops its lines older than deletions.KEEP; the
migrate service runs it at every start, so it follows each restore by itself.
"""

import sys
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clock import utcnow
from app.identity import deletions
from app.identity.service import delete_account
from app.logging_config import configure_logging
from app.media import storage
from app.models.identity import User

USAGE = (
    "usage: python -m app.identity.delete_user <user_id> [<user_id> ...]\n"
    "       python -m app.identity.delete_user --from-journal"
)


def run(db: Session, user_ids: list[uuid.UUID], *, journal: bool = True) -> list[str]:
    lines = []
    for user_id in user_ids:
        keys = delete_account(db, user_id)
        db.commit()
        if keys is None:
            lines.append(f"{user_id}: no such account")
            continue
        # The journal first, as in DELETE /auth/me.
        if journal:
            deletions.record(user_id)
        storage.delete(keys)
        lines.append(f"{user_id}: deleted, {len(keys)} files")
    return lines


def from_journal(db: Session) -> list[str]:
    ids = deletions.prune(utcnow())
    # Only those a restore brought back: the rest have nothing to report.
    present = set(db.execute(select(User.id).where(User.id.in_(ids))).scalars()) if ids else set()
    # Their lines are already in the journal, with the first deletion's time.
    lines = run(db, [i for i in ids if i in present], journal=False)
    summary = (
        f"journal: {len(ids)} deletion(s) within {deletions.KEEP.days} days, "
        f"{len(lines)} deleted again"
    )
    return [*lines, summary]


def main(argv: list[str]) -> int:
    from app.database import SessionLocal

    configure_logging()
    if argv == ["--from-journal"]:
        with SessionLocal() as db:
            for line in from_journal(db):
                print(line)
        return 0
    try:
        user_ids = [uuid.UUID(arg) for arg in argv]
    except ValueError:
        user_ids = []
    if not user_ids:
        print(USAGE)
        return 2
    with SessionLocal() as db:
        for line in run(db, user_ids):
            print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
