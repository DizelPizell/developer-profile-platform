from datetime import UTC
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import Row
from sqlalchemy.orm import Session

from app.consent import service as consent_service
from app.consent.public import (
    CARD_FIELDS,
    CONTACT_CATEGORIES,
    OWNER_FIELDS,
    PROFILE_FIELDS,
    allows,
    shown,
)
from app.consent.schemas import DistributionGrant, OwnDistribution, PublicDistribution
from app.dependencies import (
    get_current_user,
    get_db,
    require_developer,
    require_recruiter,
    require_terms,
)
from app.errors import AppError
from app.github import service as github_service
from app.media import storage
from app.models.consent import ConsentEvent
from app.models.identity import GitHubAccount, Profile, User
from app.profile import catalog, saved, service
from app.profile.contacts import contact_url
from app.profile.schemas import (
    CatalogCard,
    CatalogProject,
    CatalogResponse,
    CatalogSearch,
    CatalogTechnologies,
    Contact,
    OwnProfileResponse,
    ProfileUpdate,
    PublicContact,
    PublicContactValue,
    PublicProfileResponse,
    SavedState,
)
from app.projects import screenshots
from app.projects import service as projects_service
from app.projects.schemas import (
    PublicFeaturedProject,
    PublicProject,
    PublicProjectOwner,
    PublicProjectPage,
    PublicScreenshot,
)
from app.rate_limit import limit_contacts

router = APIRouter(
    prefix="/profile",
    tags=["profile"],
    dependencies=[Depends(require_developer), Depends(require_terms)],
)
# The withdrawal of the consent works at any moment, without the current terms,
# like sign-out and account deletion (152-ФЗ, ст. 10.1; ADR-0030, п. 9).
withdrawal_router = APIRouter(
    prefix="/profile", tags=["profile"], dependencies=[Depends(require_developer)]
)
public_router = APIRouter(prefix="/public/profiles", tags=["public"])
saved_router = APIRouter(
    prefix="/saved-candidates",
    tags=["saved candidates"],
    dependencies=[Depends(require_recruiter), Depends(require_terms)],
)

# Shown publicly only on request, through GET /public/profiles/{slug}/contacts (ADR-020).
_ON_REQUEST = ("EMAIL", "PHONE")


def _not_found() -> AppError:
    # Private, missing and malformed slugs are indistinguishable from any unknown URL.
    return AppError("NOT_FOUND", "Not Found", 404)


def _avatar(account: GitHubAccount | None) -> str | None:
    # Our copy only; GitHub's address is never given out (ADR-0032).
    return storage.url(account.avatar_key) if account and account.avatar_key else None


def _public(db: Session, slug: str) -> tuple[Profile, User, GitHubAccount | None, ConsentEvent]:
    """A PUBLISHED profile and the consent in force; 404 for anything else. A
    profile published without a consent is not distributed (ADR-0030, ч. 5)."""
    found = service.get_public_profile(db, slug)
    consent = found and consent_service.current_distribution(db, found[1].id)
    if not consent:
        raise _not_found()
    return (*found, consent)


def _own_profile_response(db: Session, profile: Profile, user: User) -> OwnProfileResponse:
    consent = consent_service.current_distribution(db, user.id)
    return OwnProfileResponse(
        distribution=consent
        and OwnDistribution(
            version=consent.text_version,
            categories=consent.categories,
            restrictions=consent.restrictions,
            # Stored as naive UTC; without the offset a browser reads it as local time.
            granted_at=consent.created_at.replace(tzinfo=UTC),
        ),
        contacts=[
            Contact(type=t, value=v, label=label, url=contact_url(t, v))
            for t, v, label in service.contacts(db, profile.id)
        ],
        slug=profile.slug,
        status=profile.status,
        display_name=profile.display_name,
        headline=profile.headline,
        bio=profile.bio,
        location=profile.location,
        avatar_url=_avatar(user.github_account),
        github_login=user.github_login,
    )


def _cards_response(
    rows: list[tuple[Row, list[catalog.CardProject]]], has_next: bool, page: int
) -> CatalogResponse:
    return CatalogResponse(
        items=[
            CatalogCard(
                **shown(
                    row.categories,
                    CARD_FIELDS,
                    {
                        "slug": row.slug,
                        "display_name": row.display_name,
                        "headline": row.headline,
                        "avatar_url": storage.url(row.avatar_key) if row.avatar_key else None,
                        "location": row.location,
                        "projects": [
                            CatalogProject(id=id_, title=title, technologies=names)
                            for id_, title, names in projects
                        ],
                    },
                )
            )
            for row, projects in rows
        ],
        next_page=page + 1 if has_next else None,
    )


@router.get("")
def get_profile(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> OwnProfileResponse:
    return _own_profile_response(db, service.get_own_profile(db, user), user)


@router.patch("")
def update_profile(
    payload: ProfileUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> OwnProfileResponse:
    profile = service.get_own_profile(db, user, for_update=True)
    # Only fields present in the request body; an explicit null is a change too.
    changes = payload.model_dump(include=payload.model_fields_set)
    service.update_profile(db, profile, changes, changes.pop("contacts", None))
    db.commit()
    return _own_profile_response(db, profile, user)


@router.post("/publish")
def publish_profile(
    payload: DistributionGrant,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> OwnProfileResponse:
    """Publication is the consent to distribution (ADR-0030, п. 15): recorded with
    the PUBLISHED status under the profile lock; the same consent again records
    nothing."""
    profile = service.get_own_profile(db, user, for_update=True)
    consent_service.check_grant(payload)
    service.publish(db, profile)
    consent_service.grant_distribution(db, user, payload)
    db.commit()
    return _own_profile_response(db, profile, user)


@withdrawal_router.post("/unpublish")
def unpublish_profile(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> OwnProfileResponse:
    profile = service.get_own_profile(db, user, for_update=True)
    # The withdrawal of the consent as a whole (ADR-0030, п. 16).
    consent_service.revoke_distribution(db, user)
    service.unpublish(db, profile)
    db.commit()
    return _own_profile_response(db, profile, user)


@public_router.get("")
def list_public_profiles(
    technology: Annotated[CatalogTechnologies, Query()] = [],
    q: Annotated[CatalogSearch, Query()] = None,
    page: Annotated[int, Query(ge=1, le=catalog.MAX_PAGE)] = 1,
    db: Session = Depends(get_db),
) -> CatalogResponse:
    """The developer catalog (ADR-0035): only profiles whose consent in force has
    CATALOG, newest accounts first."""
    return _cards_response(*catalog.find(db, technology, q, page), page)


@public_router.get("/{slug}")
def get_public_profile(slug: str, db: Session = Depends(get_db)) -> PublicProfileResponse:
    profile, user, github_account, consent = _public(db, slug)
    categories = consent.categories

    # One query for any number of contacts; email and phone only say they exist.
    public_contacts = [
        PublicContact(type=t, value=None, label=None, url=None)
        if t in _ON_REQUEST
        else PublicContact(type=t, value=v, label=label, url=contact_url(t, v))
        for t, v, label in service.contacts(db, profile.id)
        if allows(categories, CONTACT_CATEGORIES[t])
    ]

    # Three queries for any number of projects, technologies and repositories.
    rows = projects_service.public_projects(db, [user.id]) if allows(categories, "PROJECTS") else []
    project_ids = [row.id for row in rows]
    names = projects_service.technology_names(db, project_ids)
    github = github_service.public_github(db, project_ids)
    featured: list[PublicFeaturedProject] = []
    other: list[PublicProject] = []
    for row in rows:
        card = {
            "id": row.id,
            "title": row.title,
            "summary": row.summary,
            "role": row.role,
            "technologies": names[row.id],
            "github": github.get(row.id),
        }
        if row.position is None:
            other.append(PublicProject(**card))
        else:
            featured.append(PublicFeaturedProject(**card, position=row.position))

    return PublicProfileResponse(
        **shown(
            categories,
            PROFILE_FIELDS,
            {
                "slug": profile.slug,
                "display_name": profile.display_name,
                "headline": profile.headline,
                "bio": profile.bio,
                "location": profile.location,
                "avatar_url": _avatar(github_account),
                "github_login": user.github_login,
                "contacts": public_contacts,
                "featured": featured,
                "other": other,
                "distribution": PublicDistribution(restrictions=consent.restrictions),
            },
        )
    )


@public_router.get("/{slug}/contacts", dependencies=[Depends(limit_contacts)])
def get_public_contact(
    slug: str,
    contact_type: Annotated[Literal["EMAIL", "PHONE"], Query(alias="type")],
    response: Response,
    db: Session = Depends(get_db),
) -> PublicContactValue:
    """The value of the profile's email or phone, asked for by a click (ADR-020),
    limited per IP (ADR-024)."""
    profile, _, _, consent = _public(db, slug)
    value = allows(consent.categories, CONTACT_CATEGORIES[contact_type]) and service.contact_value(
        db, profile.id, contact_type
    )
    if not value:
        raise _not_found()
    response.headers["Cache-Control"] = "no-store"
    return PublicContactValue(type=contact_type, value=value, url=contact_url(contact_type, value))


@public_router.get("/{slug}/projects/{project_id}")
def get_public_project(
    slug: str, project_id: str, db: Session = Depends(get_db)
) -> PublicProjectPage:
    """The public project page (step 4.3): one 404 for an unknown or private profile,
    another owner's project and a project that is not PUBLISHED + PUBLIC."""
    profile, user, github_account, consent = _public(db, slug)
    # Without PROJECTS the page is one more unknown address (ADR-0030, п. 11).
    project = allows(consent.categories, "PROJECTS") and projects_service.get_public_project(
        db, user.id, project_id
    )
    if not project:
        raise _not_found()

    github = github_service.public_github(db, [project.id]).get(project.id)
    # Seven queries in all, whatever the number of screenshots and technologies.
    return PublicProjectPage(
        id=project.id,
        title=project.title,
        summary=project.summary,
        description=project.description,
        problem=project.problem,
        results=project.results,
        role=project.role,
        contribution=project.contribution,
        technologies=projects_service.technology_names(db, [project.id])[project.id],
        demo_url=project.demo_url,
        screenshots=[
            PublicScreenshot(
                url=storage.url(s.storage_key), caption=s.caption, width=s.width, height=s.height
            )
            for s in screenshots.list_screenshots(db, project.id)
        ],
        github=github,
        readme=github_service.public_readme(db, project.id) if github else None,
        owner=PublicProjectOwner(
            **shown(
                consent.categories,
                OWNER_FIELDS,
                {
                    "slug": profile.slug,
                    "display_name": profile.display_name,
                    "avatar_url": _avatar(github_account),
                },
            )
        ),
    )


def _saveable(db: Session, slug: str) -> Profile:
    """An open profile that did not forbid processing; one 404 for anything else
    (ADR-0037, п. 3–4)."""
    profile, _, _, consent = _public(db, slug)
    if consent.restrictions.get("no_processing"):
        raise _not_found()
    return profile


@saved_router.get("")
def list_saved_candidates(
    page: Annotated[int, Query(ge=1, le=catalog.MAX_PAGE)] = 1,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CatalogResponse:
    return _cards_response(*saved.find(db, user.id, page), page)


@saved_router.get("/{slug}")
def get_saved_candidate(
    slug: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> SavedState:
    return SavedState(saved=saved.is_saved(db, user.id, _saveable(db, slug).id))


@saved_router.put("/{slug}", status_code=204)
def save_candidate(
    slug: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    saved.save(db, user.id, _saveable(db, slug).id)
    db.commit()


@saved_router.delete("/{slug}", status_code=204)
def remove_saved_candidate(
    slug: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    """204 whatever the slug: the answer tells nothing about the profile."""
    saved.remove(db, user.id, slug)
    db.commit()
