"""github_readme

Revision ID: b4d2f7a91c38
Revises: a8c3e5f17d24
Create Date: 2026-12-17 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b4d2f7a91c38"
down_revision: str | None = "a8c3e5f17d24"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # ADR-0034: the README synchronized as a third category and stored as Markdown.
    op.add_column("github_repositories", sa.Column("readme_markdown", sa.Text(), nullable=True))
    op.add_column("github_repositories", sa.Column("readme_html_url", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_github_repositories_readme_html_url",
        "github_repositories",
        "readme_html_url IS NULL OR starts_with(readme_html_url, 'https://github.com/')",
    )
    op.create_check_constraint(
        "ck_github_repositories_readme",
        "github_repositories",
        "readme_markdown IS NULL OR readme_html_url IS NOT NULL",
    )
    op.drop_constraint(
        "ck_github_sync_category_status_category", "github_sync_category_status", type_="check"
    )
    op.create_check_constraint(
        "ck_github_sync_category_status_category",
        "github_sync_category_status",
        "category IN ('metadata', 'languages', 'readme')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM github_sync_category_status WHERE category = 'readme'")
    op.drop_constraint(
        "ck_github_sync_category_status_category", "github_sync_category_status", type_="check"
    )
    op.create_check_constraint(
        "ck_github_sync_category_status_category",
        "github_sync_category_status",
        "category IN ('metadata', 'languages')",
    )
    op.drop_constraint("ck_github_repositories_readme", "github_repositories", type_="check")
    op.drop_constraint(
        "ck_github_repositories_readme_html_url", "github_repositories", type_="check"
    )
    op.drop_column("github_repositories", "readme_html_url")
    op.drop_column("github_repositories", "readme_markdown")
