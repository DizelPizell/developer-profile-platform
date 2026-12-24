from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.dependencies import get_current_user, get_db, require_developer, require_terms
from app.github import service
from app.github.budget import UserRequestBudget
from app.github.client import GitHubApiClient
from app.github.constants import MAX_LIST_PAGE
from app.github.dependencies import (
    get_github_api_client,
    get_now,
    get_repository_page_cache,
    get_user_request_budget,
)
from app.github.page_cache import RepositoryPageCache
from app.github.schemas import GitHubRepositoryListResponse, GitHubSync
from app.models.identity import User

router = APIRouter(
    prefix="/integrations/github",
    tags=["github"],
    dependencies=[Depends(require_developer), Depends(require_terms)],
)


@router.get("/repositories")
def list_repositories(
    page: int = Query(1, ge=1, le=MAX_LIST_PAGE),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    client: GitHubApiClient = Depends(get_github_api_client),
    budget: UserRequestBudget = Depends(get_user_request_budget),
    cache: RepositoryPageCache = Depends(get_repository_page_cache),
    now: datetime = Depends(get_now),
) -> GitHubRepositoryListResponse:
    user_id, github_login, github_user_id = user.id, user.github_login, user.github_user_id
    # Ends the session check's read transaction: no transaction stays open while
    # GitHub answers (ADR-010).
    db.rollback()
    return service.list_repositories(
        db,
        user_id,
        github_login,
        github_user_id,
        page,
        client=client,
        budget=budget,
        cache=cache,
        now=now,
    )


@router.post("/repositories/{repository_id}/sync", status_code=202)
def sync_repository(
    repository_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    budget: UserRequestBudget = Depends(get_user_request_budget),
    now: datetime = Depends(get_now),
) -> GitHubSync:
    """Queues a sync job of a linked repository, or returns the active one
    (ADR-018). GitHub is not called: the worker reads it."""
    github_repo_id = service.parse_github_repo_id(repository_id)
    repository = service.request_sync(db, user.id, github_repo_id, budget=budget, now=now)
    db.commit()
    return service.repository_sync(db, repository, now)
