"""The deletions journal outside the database and its replay after a restore
(ADR-0031, п. 5; step 9.9c)."""

import logging
import uuid
from datetime import timedelta

from sqlalchemy import select

from app.clock import utcnow
from app.identity import delete_user, deletions
from app.models.identity import User
from app.settings import settings
from tests.conftest import login


def _user_id(db, github_user_id: int = 10001) -> uuid.UUID | None:
    return db.execute(
        select(User.id).where(User.github_user_id == github_user_id)
    ).scalar_one_or_none()


def test_prune_drops_lines_older_than_90_days_and_keeps_bad_ones():
    now = utcnow()
    old, recent = uuid.uuid4(), uuid.uuid4()
    deletions.append(old, now - timedelta(days=91))
    deletions.append(recent, now - timedelta(days=89))
    with settings.deletions_journal.open("a") as journal:
        journal.write("garbage\n")

    assert deletions.prune(now) == [recent]

    lines = settings.deletions_journal.read_text().splitlines()
    assert lines == [f"{(now - timedelta(days=89)).isoformat()} {recent}", "garbage"]


def test_prune_without_a_journal_is_empty():
    assert not settings.deletions_journal.exists()
    assert deletions.prune(utcnow()) == []


def test_from_journal_deletes_again_what_a_restore_brought_back(auth_client, db_session, tmp_path):
    login(auth_client)
    restored = _user_id(db_session)
    avatars = list((tmp_path / "avatars").glob("*/*"))
    assert avatars
    # Deleted before the restore: the account and its journal line.
    deletions.append(restored, utcnow() - timedelta(hours=1))
    already_gone = uuid.uuid4()
    deletions.append(already_gone, utcnow() - timedelta(hours=2))
    before = settings.deletions_journal.read_text()

    lines = delete_user.from_journal(db_session)

    assert lines == [
        f"{restored}: deleted, 1 files",
        "journal: 2 deletion(s) within 90 days, 1 deleted again",
    ]
    assert _user_id(db_session) is None
    assert not any(path.exists() for path in avatars)
    # Replayed lines are not written again: their time is the first deletion's.
    assert settings.deletions_journal.read_text() == before


def test_deletion_by_id_is_journaled(auth_client, db_session):
    login(auth_client)
    user_id = _user_id(db_session)

    delete_user.run(db_session, [user_id])

    assert settings.deletions_journal.read_text().endswith(f" {user_id}\n")


def test_a_journal_that_cannot_be_written_does_not_fail_the_deletion(
    auth_client, db_session, tmp_path, monkeypatch, caplog
):
    login(auth_client)
    monkeypatch.setattr(settings, "deletions_journal", tmp_path / "missing" / "deletions.log")
    # alembic's fileConfig (db_engine fixture) disables loggers that existed before it ran.
    monkeypatch.setattr(deletions.logger, "disabled", False)
    caplog.set_level(logging.ERROR, logger=deletions.logger.name)

    assert auth_client.delete("/api/v1/auth/me").status_code == 204

    assert _user_id(db_session) is None
    assert "deletion not journaled" in caplog.text


def test_the_command_takes_from_journal_alone(capsys):
    assert delete_user.main(["--from-journal", str(uuid.uuid4())]) == 2
    assert "--from-journal" in capsys.readouterr().out
