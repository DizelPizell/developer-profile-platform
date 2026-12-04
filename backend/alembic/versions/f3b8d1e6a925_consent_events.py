"""consent_events

Revision ID: f3b8d1e6a925
Revises: e7a1c5d93b62
Create Date: 2026-12-05 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f3b8d1e6a925"
down_revision: str | None = "e7a1c5d93b62"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ADR-0030: consent events, only inserted, kept after the account is deleted.
    op.create_table(
        "consent_events",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=True),
        sa.Column("github_user_id", sa.BigInteger(), nullable=False),
        sa.Column("github_login", sa.String(length=255), nullable=False),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("text_version", sa.String(length=20), nullable=True),
        sa.Column("categories", postgresql.ARRAY(sa.String(length=30)), nullable=True),
        sa.Column("restrictions", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "kind IN ('TERMS_ACCEPTED', 'DISTRIBUTION_GRANTED', 'DISTRIBUTION_REVOKED', "
            "'ACCOUNT_DELETED')",
            name="ck_consent_events_kind",
        ),
        sa.CheckConstraint(
            "(text_version IS NOT NULL) = (kind IN ('TERMS_ACCEPTED', 'DISTRIBUTION_GRANTED'))",
            name="ck_consent_events_text_version",
        ),
        sa.CheckConstraint(
            "(categories IS NOT NULL) = (kind = 'DISTRIBUTION_GRANTED') "
            "AND (restrictions IS NOT NULL) = (kind = 'DISTRIBUTION_GRANTED')",
            name="ck_consent_events_distribution",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_consent_events_user_kind", "consent_events", ["user_id", "kind", "created_at"]
    )
    op.create_index("ix_consent_events_github_user_id", "consent_events", ["github_user_id"])


def downgrade() -> None:
    op.drop_index("ix_consent_events_github_user_id", table_name="consent_events")
    op.drop_index("ix_consent_events_user_kind", table_name="consent_events")
    op.drop_table("consent_events")
