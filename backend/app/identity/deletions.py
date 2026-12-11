"""The journal of deleted accounts, outside the database (ADR-0031, п. 5).

One line per deletion, `<ISO time> <user_id>`. A restore brings back the
accounts deleted after its snapshot; `python -m app.identity.delete_user
--from-journal` deletes them again. Lines older than the oldest snapshot can
be dropped: no restore can bring their accounts back.
"""

import fcntl
import logging
import uuid
from datetime import datetime, timedelta

from app.clock import utcnow
from app.settings import settings

logger = logging.getLogger(__name__)

# restic forget --keep-within 30d counts from the latest snapshot, not from today
# (ADR-0031, п. 2): after backups stop, older snapshots stay. 90 days cover a
# 60-day stop, which the dead-man's switch reports from its first day (ADR-0027).
KEEP = timedelta(days=90)


def append(user_id: uuid.UUID, now: datetime) -> None:
    path = settings.deletions_journal
    with path.open("a", encoding="ascii") as journal:
        # The lock keeps a line from landing between prune()'s read and its write.
        fcntl.flock(journal, fcntl.LOCK_EX)
        journal.write(f"{now.isoformat()} {user_id}\n")


def record(user_id: uuid.UUID) -> None:
    """append() after a committed deletion: never raises, the account is gone."""
    try:
        append(user_id, utcnow())
    except OSError as exc:
        # Without the line a restore would bring the account back: an alert, not a warning.
        logger.error("deletion not journaled user_id=%s (%s)", user_id, type(exc).__name__)


def prune(now: datetime) -> list[uuid.UUID]:
    """Drops the lines older than KEEP and returns the ids of the rest. A line
    that does not parse is kept and skipped: the file is never lost to a typo."""
    path = settings.deletions_journal
    if not path.exists():
        return []
    with path.open("r+", encoding="ascii") as journal:
        fcntl.flock(journal, fcntl.LOCK_EX)
        kept, ids = [], []
        for line in journal.read().splitlines():
            try:
                at, user_id = line.split(" ")
                at, user_id = datetime.fromisoformat(at), uuid.UUID(user_id)
            except ValueError:
                kept.append(line)
                continue
            if now - at <= KEEP:
                kept.append(line)
                ids.append(user_id)
        journal.seek(0)
        journal.truncate()
        journal.write("".join(f"{line}\n" for line in kept))
    return ids
