"""recruiter_accounts

Revision ID: c9e4a6b2d817
Revises: b4d2f7a91c38
Create Date: 2026-12-23 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c9e4a6b2d817"
down_revision: str | None = "b4d2f7a91c38"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ADR-0036: recruiters sign in with Yandex ID; every existing user is a developer.
    op.add_column(
        "users",
        sa.Column("kind", sa.String(length=20), server_default="DEVELOPER", nullable=False),
    )
    for table in ("users", "consent_events"):
        op.add_column(table, sa.Column("yandex_user_id", sa.String(length=64), nullable=True))
        op.add_column(table, sa.Column("yandex_login", sa.String(length=255), nullable=True))
        op.alter_column(table, "github_user_id", nullable=True)
        op.alter_column(table, "github_login", nullable=True)
    op.create_unique_constraint("uq_users_yandex_user_id", "users", ["yandex_user_id"])
    op.create_check_constraint(
        "ck_users_kind",
        "users",
        "(kind = 'DEVELOPER' AND num_nonnulls(github_user_id, github_login) = 2 "
        "AND num_nonnulls(yandex_user_id, yandex_login) = 0) "
        "OR (kind = 'RECRUITER' AND num_nonnulls(github_user_id, github_login) = 0 "
        "AND num_nonnulls(yandex_user_id, yandex_login) = 2)",
    )
    op.create_check_constraint(
        "ck_consent_events_identity",
        "consent_events",
        "(num_nonnulls(github_user_id, github_login) = 2 "
        "AND num_nonnulls(yandex_user_id, yandex_login) = 0) "
        "OR (num_nonnulls(github_user_id, github_login) = 0 "
        "AND num_nonnulls(yandex_user_id, yandex_login) = 2)",
    )
    op.create_index("ix_consent_events_yandex_user_id", "consent_events", ["yandex_user_id"])


def downgrade() -> None:
    # The old schema has no place for recruiters: their accounts and events go.
    op.execute("DELETE FROM users WHERE kind = 'RECRUITER'")
    op.execute("DELETE FROM consent_events WHERE yandex_user_id IS NOT NULL")
    op.drop_index("ix_consent_events_yandex_user_id", table_name="consent_events")
    op.drop_constraint("ck_consent_events_identity", "consent_events", type_="check")
    op.drop_constraint("ck_users_kind", "users", type_="check")
    op.drop_constraint("uq_users_yandex_user_id", "users", type_="unique")
    for table in ("users", "consent_events"):
        op.alter_column(table, "github_login", nullable=False)
        op.alter_column(table, "github_user_id", nullable=False)
        op.drop_column(table, "yandex_login")
        op.drop_column(table, "yandex_user_id")
    op.drop_column("users", "kind")
