"""The developer catalog (ADR-0035): who is in it, the search and the projects of a card."""

import uuid

from sqlalchemy import Lateral, Row, Select, exists, func, or_, select, true
from sqlalchemy.orm import Session

from app.consent.service import distribution_of
from app.models.identity import GitHubAccount, Profile
from app.models.projects import Project, ProjectTechnology, Technology
from app.profile.service import PUBLISHED
from app.projects import service as projects_service

PER_PAGE = 20
PROJECTS_PER_CARD = 3
# Keeps the offset within a bigint; two million profiles.
MAX_PAGE = 100_000

CardProject = tuple[uuid.UUID, str, list[str]]


def cards(distribution: Lateral) -> Select:
    """The columns of a card for PUBLISHED profiles; the caller's condition on the
    distribution leaves out a withdrawn consent."""
    return (
        select(
            Profile.user_id,
            Profile.slug,
            Profile.display_name,
            Profile.headline,
            Profile.location,
            GitHubAccount.avatar_key,
            distribution.c.categories,
        )
        .select_from(Profile)
        .join(distribution, true())
        .outerjoin(GitHubAccount, GitHubAccount.user_id == Profile.user_id)
        .where(Profile.status == PUBLISHED)
    )


def fetch_page(
    db: Session, stmt: Select, page: int, technology_ids: list[uuid.UUID] = []
) -> tuple[list[tuple[Row, list[CardProject]]], bool]:
    """A page of an ordered cards() query, each row with its card's projects, and
    whether there is a next page."""
    rows = db.execute(stmt.offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1)).all()
    has_next, rows = len(rows) > PER_PAGE, rows[:PER_PAGE]
    projects = _card_projects(db, [row.user_id for row in rows], technology_ids)
    return [(row, projects[row.user_id]) for row in rows], has_next


def find(
    db: Session, technologies: list[str], q: str | None, page: int
) -> tuple[list[tuple[Row, list[CardProject]]], bool]:
    """A page of the catalog, each profile with its card's projects as (id, title,
    technologies), and whether there is a next page. The number of queries does not
    depend on the number of profiles."""
    # lower() of the database, as in the unique index: Python's differs for some letters.
    found = [
        db.execute(
            select(Technology.id).where(func.lower(Technology.name) == func.lower(name))
        ).scalar_one_or_none()
        for name in technologies
    ]
    if None in found:
        return [], False
    technology_ids = list(dict.fromkeys(found))

    distribution = distribution_of(Profile.user_id)
    public_project = (
        exists()
        .where(
            Project.owner_id == Profile.user_id,
            Project.status == projects_service.PUBLISHED,
            Project.visibility == projects_service.PUBLIC,
        )
        .correlate(Profile)
    )
    stmt = cards(distribution).where(
        distribution.c.categories.contains(["CATALOG", "PROJECTS"]),
        public_project,
        *(
            public_project.where(
                ProjectTechnology.project_id == Project.id,
                ProjectTechnology.technology_id == technology_id,
            )
            for technology_id in technology_ids
        ),
    )
    if q is not None:
        # Required categories only: a match on any other field would tell what the
        # person did not publish (ADR-0035, п. 6).
        stmt = stmt.where(
            or_(
                Profile.display_name.icontains(q, autoescape=True),
                Profile.headline.icontains(q, autoescape=True),
            )
        )
    stmt = stmt.order_by(Profile.created_at.desc(), Profile.id.desc())
    return fetch_page(db, stmt, page, technology_ids)


def _card_projects(
    db: Session, owner_ids: list[uuid.UUID], technology_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[CardProject]]:
    """Up to three projects per owner in the profile's order; with a filter, the first
    one of each technology, without repeats (ADR-0035, п. 8)."""
    own: dict[uuid.UUID, list[Row]] = {owner_id: [] for owner_id in owner_ids}
    for project in projects_service.public_projects(db, owner_ids):
        own[project.owner_id].append(project)

    if technology_ids:
        uses = {
            (project_id, technology_id)
            for project_id, technology_id in db.execute(
                select(ProjectTechnology.project_id, ProjectTechnology.technology_id).where(
                    ProjectTechnology.technology_id.in_(technology_ids),
                    ProjectTechnology.project_id.in_([p.id for ps in own.values() for p in ps]),
                )
            )
        }
        own = {
            owner_id: list(
                dict.fromkeys(
                    first
                    for technology_id in technology_ids
                    # None: hidden by its owner between the two queries.
                    if (first := next((p for p in ps if (p.id, technology_id) in uses), None))
                )
            )
            for owner_id, ps in own.items()
        }
    else:
        own = {owner_id: ps[:PROJECTS_PER_CARD] for owner_id, ps in own.items()}

    names = projects_service.technology_names(db, [p.id for ps in own.values() for p in ps])
    return {owner_id: [(p.id, p.title, names[p.id]) for p in ps] for owner_id, ps in own.items()}
