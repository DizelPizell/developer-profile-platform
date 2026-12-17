import logging
import math
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import AppError
from app.github.budget import (
    IMPORT_COST,
    LINK_COST,
    LIST_PAGE_COST,
    MANUAL_SYNC_COST,
    GitHubUserLimitReached,
    UserRequestBudget,
)
from app.github.client import (
    GitHubApiClient,
    GitHubCredentialsRejected,
    GitHubError,
    GitHubMoved,
    GitHubNotFound,
    GitHubRateLimited,
    GitHubRepositoryData,
    GitHubUnavailable,
    RepositoryPage,
)
from app.github.constants import MAX_BIGINT, is_valid_name
from app.github.page_cache import RepositoryPageCache
from app.github.schemas import (
    GitHubLanguage,
    GitHubRepositoryListItem,
    GitHubRepositoryListResponse,
    GitHubSync,
    ProjectGitHub,
    ProjectSummaryGitHub,
    PublicGitHub,
    PublicReadme,
)
from app.models.github import (
    ACTIVE_SYNC_JOB_STATUSES,
    REQUIRED_SYNC_CATEGORIES,
    GitHubRepository,
    GitHubSyncCategoryStatus,
    GitHubSyncJob,
    ProjectRepository,
)
from app.models.projects import Project
from app.settings import settings

OWNER = "OWNER"
CONTRIBUTOR = "CONTRIBUTOR"
NONE = "NONE"

logger = logging.getLogger(__name__)


def _retry_after(seconds: int) -> dict[str, str]:
    return {"Retry-After": str(seconds)}


def _user_limit_reached(exc: GitHubUserLimitReached) -> AppError:
    return AppError(
        "GITHUB_USER_LIMIT_REACHED",
        "GitHub request limit reached, try again later",
        429,
        {"retry_after_seconds": exc.retry_after_seconds},
        headers=_retry_after(exc.retry_after_seconds),
    )


def _rate_limited(exc: GitHubRateLimited, now: datetime) -> AppError:
    seconds = max(1, math.ceil((exc.retry_at - now).total_seconds()))
    return AppError(
        "GITHUB_RATE_LIMITED",
        "GitHub rate limit reached, try again later",
        503,
        {"retry_after_seconds": seconds},
        headers=_retry_after(seconds),
    )


def _unavailable(reason: str, status: int | None) -> AppError:
    return AppError(
        "GITHUB_UNAVAILABLE",
        "GitHub is unavailable",
        502,
        log_context={"reason": reason, "github_status": status},
    )


def _login_outdated() -> AppError:
    return AppError(
        "GITHUB_LOGIN_OUTDATED",
        "Your GitHub login has changed, sign in again",
        409,
        log_context={"reason": "login_outdated"},
    )


def _repository_not_found() -> AppError:
    return AppError("GITHUB_REPOSITORY_NOT_FOUND", "GitHub repository not found or not public", 422)


def _path_repository_not_found() -> AppError:
    # The repository is the resource named in the path of import and sync (ADR-017).
    return AppError("NOT_FOUND", "Not Found", 404)


def _sync_too_soon(seconds: int) -> AppError:
    return AppError(
        "GITHUB_SYNC_TOO_SOON",
        "This repository was synced moments ago, try again later",
        429,
        {"retry_after_seconds": seconds},
        headers=_retry_after(seconds),
    )


def _relation_not_found() -> AppError:
    return AppError(
        "GITHUB_RELATION_NOT_FOUND",
        "According to GitHub, you are neither the owner of this repository "
        "nor in its contributor list",
        422,
    )


def already_linked(project_id: uuid.UUID | None) -> AppError:
    return AppError(
        "GITHUB_REPOSITORY_ALREADY_LINKED",
        "Another of your projects already links this repository",
        409,
        {"project_id": str(project_id) if project_id else None},
    )


def _github_error(exc: GitHubError, now: datetime) -> AppError:
    if isinstance(exc, GitHubRateLimited):
        return _rate_limited(exc, now)
    if isinstance(exc, GitHubCredentialsRejected):
        # The platform's configuration, not the user's request (ADR-016).
        logger.error(
            "GitHub rejected the app credentials; check GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET"
        )
        return AppError(
            "INTERNAL_ERROR",
            "Internal server error",
            500,
            log_context={"reason": "github_credentials_rejected"},
        )
    if isinstance(exc, GitHubUnavailable):
        return _unavailable(exc.reason, exc.status)
    # Unexpected status or a redirect: GitHub answered something the list does not use.
    return _unavailable(type(exc).__name__, getattr(exc, "status", None))


def _own_page(result: RepositoryPage, github_user_id: int) -> RepositoryPage:
    """Only repositories owned by the user's GitHub account.

    A stored login that was renamed may now belong to someone else; their
    repositories are never shown as the user's. A page of only such items means
    the login is outdated.
    """
    own = tuple(item for item in result.items if item.owner_github_id == github_user_id)
    if len(own) < len(result.items):
        logger.warning(
            "GitHub user_repositories: %s items of another owner skipped",
            len(result.items) - len(own),
        )
        if not own:
            raise _login_outdated()
    return RepositoryPage(items=own, has_next=result.has_next)


def _linked_projects(
    db: Session, owner_id: uuid.UUID, github_repo_ids: list[int]
) -> dict[int, uuid.UUID]:
    """The user's own project linking each repository; one query per page."""
    if not github_repo_ids:
        return {}
    rows = db.execute(
        select(GitHubRepository.github_repo_id, ProjectRepository.project_id)
        .join(GitHubRepository, GitHubRepository.id == ProjectRepository.github_repository_id)
        .where(
            ProjectRepository.owner_id == owner_id,
            GitHubRepository.github_repo_id.in_(github_repo_ids),
        )
    )
    return {github_repo_id: project_id for github_repo_id, project_id in rows}


def list_repositories(
    db: Session,
    user_id: uuid.UUID,
    github_login: str,
    github_user_id: int,
    page: int,
    *,
    client: GitHubApiClient,
    budget: UserRequestBudget,
    cache: RepositoryPageCache,
    now: datetime,
) -> GitHubRepositoryListResponse:
    """One page of the user's public repositories (ADR-017).

    Order of checks (ADR-018): the cache, which costs nothing; the user's budget
    (429); the platform pause (503, in the client); GitHub. The caller ends its
    read transaction first; the linked projects are read after GitHub answers.
    """
    result = cache.get(user_id, page, now)
    if result is None:
        try:
            with budget.spend(user_id, LIST_PAGE_COST, now, client):
                fetched = client.list_user_repositories(github_login, page)
        except GitHubUserLimitReached as exc:
            raise _user_limit_reached(exc) from None
        except GitHubNotFound:
            # GitHub has no user with the stored login: it was renamed since sign-in.
            raise _login_outdated() from None
        except GitHubError as exc:
            raise _github_error(exc, now) from None
        result = _own_page(fetched, github_user_id)
        cache.put(user_id, page, result, now)

    linked = _linked_projects(db, user_id, [item.github_repo_id for item in result.items])
    return GitHubRepositoryListResponse(
        items=[
            GitHubRepositoryListItem(
                github_repo_id=item.github_repo_id,
                full_name=item.full_name,
                html_url=item.html_url,
                description=item.description,
                is_fork=item.is_fork,
                is_archived=item.is_archived,
                pushed_at=item.pushed_at.replace(tzinfo=UTC) if item.pushed_at else None,
                linked_project_id=linked.get(item.github_repo_id),
            )
            for item in result.items
        ],
        next_page=page + 1 if result.has_next else None,
    )


# Linking (ADR-017).


@dataclass(frozen=True)
class CheckedRepository:
    data: GitHubRepositoryData
    relation: str


def _read_repository(client: GitHubApiClient, owner: str, name: str) -> GitHubRepositoryData:
    try:
        return client.get_repository(owner, name)
    except GitHubMoved as moved:
        # An old name of a renamed or transferred repository: GitHub points to its id
        # (ADR-017), so it is read by that id with one more request.
        return client.get_repository_by_id(moved.repository_id)


def _check(
    read: Callable[[], GitHubRepositoryData],
    cost: int,
    not_found: Callable[[], AppError],
    user_id: uuid.UUID,
    github_user_id: int,
    *,
    client: GitHubApiClient,
    budget: UserRequestBudget,
    now: datetime,
) -> CheckedRepository:
    """The repository and the developer's relation to it, read from GitHub.

    Touches no database: the caller ends its read transaction first, so no
    transaction stays open while GitHub answers (ADR-010). The contributor list
    is read only to find the developer's id in it and is not kept (ADR-017).
    """
    try:
        with budget.spend(user_id, cost, now, client):
            data = read()
            if data.owner_github_id == github_user_id:
                return CheckedRepository(data, OWNER)
            if client.is_contributor(data.owner_login, data.name, github_user_id):
                return CheckedRepository(data, CONTRIBUTOR)
    except GitHubUserLimitReached as exc:
        raise _user_limit_reached(exc) from None
    except GitHubNotFound:
        raise not_found() from None
    except GitHubError as exc:
        raise _github_error(exc, now) from None
    raise _relation_not_found()


def check_repository(
    full_name: str,
    user_id: uuid.UUID,
    github_user_id: int,
    *,
    client: GitHubApiClient,
    budget: UserRequestBudget,
    now: datetime,
) -> CheckedRepository:
    """A link's check, by owner/name (ADR-017)."""
    owner, _, name = full_name.partition("/")
    return _check(
        lambda: _read_repository(client, owner, name),
        LINK_COST,
        _repository_not_found,
        user_id,
        github_user_id,
        client=client,
        budget=budget,
        now=now,
    )


def parse_github_repo_id(value: str) -> int:
    """The id in the path of import and sync: a positive decimal integer in canonical form (no sign,
    no leading zeros) that fits a bigint; anything else is 404."""
    if not (value.isascii() and value.isdigit()) or value[0] == "0" or len(value) > 19:
        raise _path_repository_not_found()
    github_repo_id = int(value)
    if github_repo_id > MAX_BIGINT:
        raise _path_repository_not_found()
    return github_repo_id


def check_import(
    github_repo_id: int,
    user_id: uuid.UUID,
    github_user_id: int,
    *,
    client: GitHubApiClient,
    budget: UserRequestBudget,
    now: datetime,
) -> CheckedRepository:
    """An import's check, by GitHub's repository id: no redirect, at most 6 requests
    (ADR-017). The repository's name becomes the project's title, so a name GitHub
    would not allow is a malformed answer."""
    checked = _check(
        lambda: client.get_repository_by_id(github_repo_id),
        IMPORT_COST,
        _path_repository_not_found,
        user_id,
        github_user_id,
        client=client,
        budget=budget,
        now=now,
    )
    if not is_valid_name(checked.data.name):
        raise _unavailable("invalid_repository_name", None)
    return checked


def linked_project_id(db: Session, owner_id: uuid.UUID, github_repo_id: int) -> uuid.UUID | None:
    """The user's own project linking the repository, if any."""
    return _linked_projects(db, owner_id, [github_repo_id]).get(github_repo_id)


def repository_metadata(data: GitHubRepositoryData) -> dict:
    """The github_repositories columns a metadata read sets (ADR-017); languages
    and unavailable_since are written separately."""
    return {
        "owner_github_id": data.owner_github_id,
        "owner_login": data.owner_login,
        "name": data.name,
        "full_name": data.full_name,
        "html_url": data.html_url,
        "description": data.description,
        "is_fork": data.is_fork,
        "parent_full_name": data.parent_full_name,
        "is_archived": data.is_archived,
        "pushed_at": data.pushed_at,
    }


def store_link(db: Session, project: Project, checked: CheckedRepository, now: datetime) -> None:
    """Upserts the shared repository row and replaces the project's link.

    Runs in the caller's write transaction, with the project row locked, so links
    of one project are serialized; the database's unique constraints decide races
    between projects. The upsert keeps the repository row locked until the commit,
    which serializes it with a manual sync. Records the metadata read and queues
    a sync job (ADR-018). Nothing is committed here.
    """
    data = checked.data
    metadata = repository_metadata(data)
    # Languages are left to the sync (ADR-018); a successful read of the metadata
    # clears unavailable_since.
    repository_id = db.execute(
        pg_insert(GitHubRepository)
        .values(github_repo_id=data.github_repo_id, **metadata)
        .on_conflict_do_update(
            index_elements=[GitHubRepository.github_repo_id],
            set_={**metadata, "unavailable_since": None, "updated_at": now},
        )
        .returning(GitHubRepository.id)
    ).scalar_one()

    db.execute(delete(ProjectRepository).where(ProjectRepository.project_id == project.id))
    try:
        with db.begin_nested():
            db.execute(
                insert(ProjectRepository).values(
                    project_id=project.id,
                    owner_id=project.owner_id,
                    github_repository_id=repository_id,
                    relation=checked.relation,
                    relation_checked_at=now,
                )
            )
    except IntegrityError as exc:
        if (
            getattr(exc.orig.diag, "constraint_name", None)
            != "uq_project_repositories_owner_repository"
        ):
            raise
        linked = db.scalar(
            select(ProjectRepository.project_id).where(
                ProjectRepository.owner_id == project.owner_id,
                ProjectRepository.github_repository_id == repository_id,
            )
        )
        raise already_linked(linked) from None

    # The link has just read the metadata: a success like a sync's, so a 404
    # before it and one after it are not two in a row (ADR-018).
    record_category_success(db, repository_id, "metadata", now)
    enqueue_sync(db, repository_id, now)


def record_category_success(
    db: Session, repository_id: uuid.UUID, category: str, now: datetime
) -> None:
    """A category was read and stored: its time is set and its error cleared
    (ADR-011, ADR-018). Nothing is committed here."""
    db.execute(
        pg_insert(GitHubSyncCategoryStatus)
        .values(github_repository_id=repository_id, category=category, last_success_at=now)
        .on_conflict_do_update(
            constraint="uq_github_sync_category_status_repository_category",
            set_={"last_success_at": now, "last_error": None, "last_error_at": None},
        )
    )


def record_category_error(
    db: Session, repository_id: uuid.UUID, category: str, error: str, now: datetime
) -> None:
    """A category could not be read: its label and time are set, its last success
    and its stored data stay (ADR-010, ADR-011). Nothing is committed here."""
    db.execute(
        pg_insert(GitHubSyncCategoryStatus)
        .values(
            github_repository_id=repository_id,
            category=category,
            last_error=error,
            last_error_at=now,
        )
        .on_conflict_do_update(
            constraint="uq_github_sync_category_status_repository_category",
            set_={"last_error": error, "last_error_at": now},
        )
    )


def enqueue_sync(db: Session, repository_id: uuid.UUID, now: datetime) -> tuple[uuid.UUID, bool]:
    """Queues a sync job of the repository, or finds its active one (ADR-018).

    Returns the job's id and whether it was created. The partial unique index on
    active jobs makes this idempotent. Times come from the application, as the
    manual pause compares them with its `now`. Nothing is committed here.
    """
    for _ in range(2):
        created = db.scalar(
            pg_insert(GitHubSyncJob)
            .values(
                github_repository_id=repository_id,
                status="QUEUED",
                scheduled_at=now,
                created_at=now,
                updated_at=now,
            )
            .on_conflict_do_nothing(
                index_elements=[GitHubSyncJob.github_repository_id],
                index_where=GitHubSyncJob.status.in_(ACTIVE_SYNC_JOB_STATUSES),
            )
            .returning(GitHubSyncJob.id)
        )
        if created is not None:
            return created, True
        active = db.scalar(
            select(GitHubSyncJob.id).where(
                GitHubSyncJob.github_repository_id == repository_id,
                GitHubSyncJob.status.in_(ACTIVE_SYNC_JOB_STATUSES),
            )
        )
        # None only when the worker finished that job in between: insert again.
        if active is not None:
            return active, False
    raise RuntimeError("No active sync job after a conflict on the active job index")


def request_sync(
    db: Session,
    owner_id: uuid.UUID,
    github_repo_id: int,
    *,
    budget: UserRequestBudget,
    now: datetime,
) -> uuid.UUID:
    """A manual sync of a repository one of the user's projects links (ADR-018).

    Returns the repository's id. The repository row is locked first, so manual
    syncs of it and links to it are serialized: the pause cannot be checked by
    two requests at once. An active job is returned as it is and costs nothing;
    otherwise a job created less than the pause ago is 429 GITHUB_SYNC_TOO_SOON.
    A new job counts its maximum against the user's budget, because the worker
    makes the requests later; over the budget the caller's rollback removes the
    job. Nothing is committed here.
    """
    repository_id = db.scalar(
        select(GitHubRepository.id)
        .join(ProjectRepository, ProjectRepository.github_repository_id == GitHubRepository.id)
        .where(
            ProjectRepository.owner_id == owner_id,
            GitHubRepository.github_repo_id == github_repo_id,
        )
        .with_for_update(of=GitHubRepository)
    )
    if repository_id is None:
        raise _path_repository_not_found()

    latest = _latest_job(db, repository_id)
    if latest is not None:
        status, created_at = latest
        if status in ACTIVE_SYNC_JOB_STATUSES:
            return repository_id
        allowed_at = created_at + manual_sync_cooldown()
        if allowed_at > now:
            raise _sync_too_soon(max(1, math.ceil((allowed_at - now).total_seconds())))

    _, created = enqueue_sync(db, repository_id, now)
    if created:
        try:
            budget.charge(owner_id, MANUAL_SYNC_COST, now)
        except GitHubUserLimitReached as exc:
            raise _user_limit_reached(exc) from None
    return repository_id


def unlink(db: Session, project: Project) -> None:
    """Removes the project's link; the shared repository row stays (ADR-017)."""
    db.execute(delete(ProjectRepository).where(ProjectRepository.project_id == project.id))


def _utc(value: datetime | None) -> datetime | None:
    return value.replace(tzinfo=UTC) if value else None


def _languages(value: dict | None) -> list[GitHubLanguage]:
    # Ordered when read: bytes descending, then name (ADR-017).
    items = sorted((value or {}).items(), key=lambda item: (-item[1], item[0]))
    return [GitHubLanguage(name=name, bytes=size) for name, size in items]


def linked_repositories(
    db: Session, owner_id: uuid.UUID, project_ids: list[uuid.UUID]
) -> dict[uuid.UUID, ProjectSummaryGitHub]:
    """The repository each of the user's projects links, from the stored rows; one
    query for the whole project list."""
    if not project_ids:
        return {}
    rows = db.execute(
        select(ProjectRepository.project_id, GitHubRepository.full_name, GitHubRepository.html_url)
        .join(GitHubRepository, GitHubRepository.id == ProjectRepository.github_repository_id)
        .where(
            ProjectRepository.owner_id == owner_id,
            ProjectRepository.project_id.in_(project_ids),
        )
    )
    return {
        project_id: ProjectSummaryGitHub(full_name=full_name, html_url=html_url)
        for project_id, full_name, html_url in rows
    }


def public_github(db: Session, project_ids: list[uuid.UUID]) -> dict[uuid.UUID, PublicGitHub]:
    """The public `github` object of the given projects, in one query (ADR-019). A
    project is absent when it has no link, its repository has not had every category
    synced, the repository is unavailable or the relation is lost. The caller passes
    only projects that are public; job states play no part."""
    rows = db.execute(
        select(
            ProjectRepository.project_id,
            ProjectRepository.relation,
            GitHubRepository.full_name,
            GitHubRepository.html_url,
            GitHubRepository.description,
            GitHubRepository.languages,
            GitHubRepository.pushed_at,
            GitHubRepository.is_fork,
            GitHubRepository.parent_full_name,
            GitHubRepository.is_archived,
            func.min(GitHubSyncCategoryStatus.last_success_at).label("synced_at"),
        )
        .join(GitHubRepository, GitHubRepository.id == ProjectRepository.github_repository_id)
        .join(
            GitHubSyncCategoryStatus,
            (GitHubSyncCategoryStatus.github_repository_id == GitHubRepository.id)
            # The README is optional and not waited for (ADR-0034).
            & GitHubSyncCategoryStatus.category.in_(REQUIRED_SYNC_CATEGORIES),
        )
        .where(
            ProjectRepository.project_id.in_(project_ids),
            ProjectRepository.relation != NONE,
            GitHubRepository.unavailable_since.is_(None),
        )
        .group_by(ProjectRepository.project_id, ProjectRepository.relation, GitHubRepository.id)
        # As in repository_sync: the data is as old as its oldest category, and there
        # is none until every category has succeeded. A row with only an error has no
        # success, so it is not counted.
        .having(
            func.count(GitHubSyncCategoryStatus.last_success_at) == len(REQUIRED_SYNC_CATEGORIES)
        )
    )
    return {
        row.project_id: PublicGitHub(
            full_name=row.full_name,
            html_url=row.html_url,
            description=row.description,
            languages=_languages(row.languages),
            pushed_at=_utc(row.pushed_at),
            is_fork=row.is_fork,
            parent_full_name=row.parent_full_name,
            is_archived=row.is_archived,
            relation=row.relation,
            synced_at=_utc(row.synced_at),
        )
        for row in rows
    }


def public_readme(db: Session, project_id: uuid.UUID) -> PublicReadme | None:
    """The README of a project whose public `github` object the caller already has
    (ADR-0034): None until the readme category has succeeded once, or with no README."""
    row = db.execute(
        select(GitHubRepository.readme_markdown, GitHubRepository.readme_html_url)
        .join(ProjectRepository, ProjectRepository.github_repository_id == GitHubRepository.id)
        .join(
            GitHubSyncCategoryStatus,
            (GitHubSyncCategoryStatus.github_repository_id == GitHubRepository.id)
            & (GitHubSyncCategoryStatus.category == "readme"),
        )
        .where(
            ProjectRepository.project_id == project_id,
            GitHubSyncCategoryStatus.last_success_at.is_not(None),
        )
    ).first()
    if row is None or row.readme_html_url is None:
        return None
    return PublicReadme(markdown=row.readme_markdown, html_url=row.readme_html_url)


def manual_sync_cooldown() -> timedelta:
    return timedelta(seconds=settings.github_manual_sync_cooldown_seconds)


def _latest_job(db: Session, repository_id: uuid.UUID) -> tuple[str, datetime] | None:
    """The status and creation time of the repository's latest sync job."""
    row = db.execute(
        select(GitHubSyncJob.status, GitHubSyncJob.created_at)
        .where(GitHubSyncJob.github_repository_id == repository_id)
        .order_by(GitHubSyncJob.created_at.desc(), GitHubSyncJob.id.desc())
        .limit(1)
    ).first()
    return (row.status, row.created_at) if row else None


def repository_sync(db: Session, repository_id: uuid.UUID, now: datetime) -> GitHubSync:
    """The repository's sync state for the cabinet (ADR-018): two queries, whatever
    the number of jobs."""
    latest = _latest_job(db, repository_id)
    successes = dict(
        db.execute(
            select(
                GitHubSyncCategoryStatus.category, GitHubSyncCategoryStatus.last_success_at
            ).where(GitHubSyncCategoryStatus.github_repository_id == repository_id)
        ).all()
    )
    # The data is as old as its oldest category; null until every category has
    # succeeded once.
    times = [successes.get(category) for category in REQUIRED_SYNC_CATEGORIES]
    last_success_at = None if None in times else min(times)
    next_manual_sync_at = None
    if latest is not None and latest[1] + manual_sync_cooldown() > now:
        next_manual_sync_at = latest[1] + manual_sync_cooldown()
    return GitHubSync(
        status=latest[0] if latest else "NOT_SYNCED",
        last_success_at=_utc(last_success_at),
        next_manual_sync_at=_utc(next_manual_sync_at),
    )


def project_github(db: Session, project_id: uuid.UUID, now: datetime) -> ProjectGitHub | None:
    """The cabinet's `github` object of a project, or None when it has no link."""
    row = db.execute(
        select(GitHubRepository, ProjectRepository.relation)
        .join(ProjectRepository, ProjectRepository.github_repository_id == GitHubRepository.id)
        .where(ProjectRepository.project_id == project_id)
    ).first()
    if row is None:
        return None
    repository, relation = row
    sync = repository_sync(db, repository.id, now)
    return ProjectGitHub(
        github_repo_id=repository.github_repo_id,
        full_name=repository.full_name,
        html_url=repository.html_url,
        description=repository.description,
        languages=_languages(repository.languages),
        pushed_at=_utc(repository.pushed_at),
        is_fork=repository.is_fork,
        parent_full_name=repository.parent_full_name,
        is_archived=repository.is_archived,
        relation=relation,
        unavailable=repository.unavailable_since is not None,
        synced_at=sync.last_success_at,
        sync=sync,
    )
