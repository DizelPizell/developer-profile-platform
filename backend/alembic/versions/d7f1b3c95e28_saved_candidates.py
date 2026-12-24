"""saved_candidates

Revision ID: d7f1b3c95e28
Revises: c9e4a6b2d817
Create Date: 2026-12-24 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d7f1b3c95e28"
down_revision: str | None = "c9e4a6b2d817"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ADR-0037: a link to a profile, nothing copied from it.
    op.create_table(
        "saved_candidates",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("profile_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["profile_id"], ["profiles.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "profile_id"),
    )
    op.create_index("ix_saved_candidates_profile_id", "saved_candidates", ["profile_id"])


def downgrade() -> None:
    op.drop_table("saved_candidates")
