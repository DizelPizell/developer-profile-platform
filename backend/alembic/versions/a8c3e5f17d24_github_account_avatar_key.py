"""github_account_avatar_key

Revision ID: a8c3e5f17d24
Revises: f3b8d1e6a925
Create Date: 2026-12-05 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a8c3e5f17d24"
down_revision: str | None = "f3b8d1e6a925"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ADR-0032: the avatar copied into the media volume at sign-in.
    op.add_column("github_accounts", sa.Column("avatar_key", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("github_accounts", "avatar_key")
