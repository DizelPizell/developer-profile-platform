"""What the consent to distribution lets out (ADR-0030, п. 11): the one place
that decides it. Every field of a public DTO is listed here with the category it
needs, None for a field without personal data; a test holds the lists to the DTOs,
so a new field cannot go out unfiltered."""

from collections.abc import Iterable

# PublicProfileResponse. "contacts" is filtered per contact by CONTACT_CATEGORIES.
PROFILE_FIELDS: dict[str, str | None] = {
    "slug": None,
    "display_name": "DISPLAY_NAME",
    "headline": "HEADLINE",
    "github_login": "GITHUB_LOGIN",
    "avatar_url": "AVATAR",
    "bio": "BIO",
    "location": "LOCATION",
    "contacts": None,
    "featured": "PROJECTS",
    "other": "PROJECTS",
    "distribution": None,
}

# PublicProjectOwner on the project page; the page itself needs PROJECTS.
OWNER_FIELDS: dict[str, str | None] = {
    "slug": None,
    "display_name": "DISPLAY_NAME",
    "avatar_url": "AVATAR",
}

# CatalogCard; the card itself needs CATALOG and PROJECTS (ADR-0035).
CARD_FIELDS: dict[str, str | None] = {
    "slug": None,
    "display_name": "DISPLAY_NAME",
    "headline": "HEADLINE",
    "avatar_url": "AVATAR",
    "location": "LOCATION",
    "projects": "PROJECTS",
}

CONTACT_CATEGORIES = {
    "TELEGRAM": "LINKS",
    "LINKEDIN": "LINKS",
    "OTHER": "LINKS",
    "EMAIL": "EMAIL",
    "PHONE": "PHONE",
}


def allows(categories: Iterable[str] | None, category: str | None) -> bool:
    """None categories: no consent in force, nothing personal goes out."""
    return category is None or (categories is not None and category in categories)


def shown(categories: list[str] | None, fields: dict[str, str | None], values: dict) -> dict:
    """values with every field the consent does not cover emptied: [] for lists,
    None for the rest."""
    return {
        name: value
        if allows(categories, fields[name])
        else ([] if isinstance(value, list) else None)
        for name, value in values.items()
    }
