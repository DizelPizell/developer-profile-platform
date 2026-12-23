"""The developer catalog (ADR-0035): who is in it, what a search may reveal, the card,
the order and a query count that does not grow with profiles."""

from datetime import datetime, timedelta

import pytest
from sqlalchemy import event, update

from app.consent.public import CARD_FIELDS
from app.models.identity import Profile
from app.profile import catalog
from app.profile.schemas import CatalogCard, CatalogProject
from tests.conftest import CONSENT, login, make_github_transport
from tests.test_projects import _create, _error, _field_errors, _published, _url

CATALOG = "/api/v1/public/profiles"
PROFILE = "/api/v1/profile"
IN_CATALOG = ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "PROJECTS", "CATALOG"]


def _publish(client, categories) -> None:
    resp = client.post(f"{PROFILE}/publish", json={**CONSENT, "categories": categories})
    assert resp.status_code == 200, resp.text


@pytest.fixture
def visitor(make_auth_client):
    return make_auth_client(send_origin=False)


@pytest.fixture
def developer(make_auth_client, db_session):
    """Makes a published profile in the catalog; each next one has a newer account."""
    count = 0

    def make(slug: str, categories=IN_CATALOG, **profile):
        nonlocal count
        count += 1
        client = make_auth_client(
            make_github_transport(github_user_id=30000 + count, github_login=slug)
        )
        login(client)
        fields = {"display_name": slug.title(), "headline": "Developer", **profile}
        assert client.patch(PROFILE, json=fields).status_code == 200
        _publish(client, categories)
        # One transaction per test: now() gives every profile the same date.
        db_session.execute(
            update(Profile)
            .where(Profile.slug == slug)
            .values(created_at=datetime(2026, 1, 1) + timedelta(days=count))
        )
        return client

    return make


def _get(visitor, **params) -> dict:
    resp = visitor.get(CATALOG, params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _slugs(visitor, **params) -> list[str]:
    return [card["slug"] for card in _get(visitor, **params)["items"]]


class TestConsent:
    def test_catalog_requires_projects(self, auth_client):
        login(auth_client)
        auth_client.patch(PROFILE, json={"display_name": "Ann", "headline": "Dev"})
        body = {**CONSENT, "categories": [c for c in IN_CATALOG if c != "PROJECTS"]}
        error = _error(
            auth_client.post(f"{PROFILE}/publish", json=body), 422, "CONSENT_CATEGORIES_REQUIRED"
        )
        assert error["details"] == {"missing_categories": ["PROJECTS"]}
        assert auth_client.get(PROFILE).json()["status"] == "PRIVATE"

    def test_card_fields_are_filtered(self):
        assert set(CARD_FIELDS) == set(CatalogCard.model_fields)
        assert set(CatalogProject.model_fields) == {"id", "title", "technologies"}


class TestWhoIsIn:
    """Not in the catalog, with and without a filter: a match alone would be a leak."""

    def _absent(self, visitor) -> None:
        assert _slugs(visitor) == []
        assert _slugs(visitor, technology="Python") == []
        assert _slugs(visitor, q="ann") == []

    def test_in(self, developer, visitor):
        _published(developer("ann"), technologies=["Python"])
        assert _slugs(visitor) == ["ann"]
        assert _slugs(visitor, technology="Python", q="ann") == ["ann"]

    @pytest.mark.parametrize("dropped", [{"CATALOG"}, {"CATALOG", "PROJECTS"}])
    def test_without_the_category(self, developer, visitor, dropped):
        client = developer("ann", [c for c in IN_CATALOG if c not in dropped])
        _published(client, technologies=["Python"])
        self._absent(visitor)

    def test_category_taken_back(self, developer, visitor):
        client = developer("ann")
        _published(client, technologies=["Python"])
        _publish(client, [c for c in IN_CATALOG if c != "CATALOG"])
        self._absent(visitor)
        _publish(client, IN_CATALOG)
        assert _slugs(visitor) == ["ann"]

    def test_consent_withdrawn(self, developer, visitor):
        client = developer("ann")
        _published(client, technologies=["Python"])
        assert client.post(f"{PROFILE}/unpublish").status_code == 200
        self._absent(visitor)

    def test_withdrawn_but_still_published(self, developer, visitor, db_session):
        """The status alone is not enough: the consent in force decides."""
        client = developer("ann")
        _published(client, technologies=["Python"])
        client.post(f"{PROFILE}/unpublish")
        db_session.execute(update(Profile).values(status="PUBLISHED"))
        self._absent(visitor)

    def test_private_with_a_consent(self, developer, visitor, db_session):
        _published(developer("ann"), technologies=["Python"])
        db_session.execute(update(Profile).values(status="PRIVATE"))
        self._absent(visitor)

    @pytest.mark.parametrize("state", ["none", "draft", "hidden", "archived"])
    def test_no_public_project(self, developer, visitor, state):
        client = developer("ann")
        if state == "draft":
            _create(client, title="Draft", technologies=["Python"])
        elif state != "none":
            project = _published(client, technologies=["Python"])
            resp = (
                client.post(_url(project, "visibility"), json={"visibility": "PRIVATE"})
                if state == "hidden"
                else client.post(_url(project, "archive"))
            )
            assert resp.status_code == 200, resp.text
        self._absent(visitor)


class TestTechnology:
    def test_only_in_a_project_not_shown(self, developer, visitor):
        client = developer("ann")
        _published(client, technologies=["Python"])
        _create(client, title="Draft", technologies=["Rust"])
        hidden = _published(client, title="Hidden", technologies=["Go"])
        client.post(_url(hidden, "visibility"), json={"visibility": "PRIVATE"})
        assert _slugs(visitor, technology="Rust") == []
        assert _slugs(visitor, technology="Go") == []

    def test_whole_name_ignoring_case(self, developer, visitor):
        _published(developer("ann"), technologies=["PostgreSQL"])
        assert _slugs(visitor, technology=" postgresql ") == ["ann"]
        assert _slugs(visitor, technology="Postgre") == []
        assert _slugs(visitor, technology="Unknown") == []

    def test_every_technology_in_any_project(self, developer, visitor):
        both = developer("both")
        _published(both, technologies=["Python"])
        _published(both, technologies=["React"])
        _published(developer("one"), technologies=["Python"])
        assert _slugs(visitor, technology="Python") == ["one", "both"]
        assert _slugs(visitor, technology=["Python", "React"]) == ["both"]
        assert _slugs(visitor, technology=["Python", "Unknown"]) == []

    def test_three_different(self, visitor):
        assert _slugs(visitor, technology=["a", "A", "b", "c"]) == []
        [error] = _field_errors(visitor.get(CATALOG, params={"technology": ["a", "b", "c", "d"]}))
        assert (error["loc"], error["type"]) == (["query", "technology"], "too_long")


class TestSearch:
    def test_name_or_headline(self, developer, visitor):
        _published(developer("ann", display_name="Анна Ким", headline="Backend"))
        _published(developer("bob", headline="Анализ данных"))
        assert _slugs(visitor, q="АН") == ["bob", "ann"]
        assert _slugs(visitor, q=" ким ") == ["ann"]
        assert _slugs(visitor, q="back") == ["ann"]

    def test_only_the_required_categories(self, developer, visitor):
        """bio and location are not searched, published or not (ADR-0035, п. 6)."""
        _published(
            developer("ann", [*IN_CATALOG, "BIO", "LOCATION"], bio="Secret", location="Kazan")
        )
        assert _slugs(visitor, q="secret") == []
        assert _slugs(visitor, q="kazan") == []

    def test_wildcards_are_characters(self, developer, visitor):
        _published(developer("ann", headline="100% remote"))
        _published(developer("bob", headline="snake_case/fan"))
        assert _slugs(visitor, q="0%") == ["ann"]
        assert _slugs(visitor, q="%%") == []
        assert _slugs(visitor, q="e_c") == ["bob"]
        assert _slugs(visitor, q="__") == []
        assert _slugs(visitor, q="e/f") == ["bob"]

    @pytest.mark.parametrize(
        ("params", "field", "kind"),
        [
            ({"q": "a"}, ["q"], "string_too_short"),
            ({"q": "  "}, ["q"], "string_too_short"),
            ({"q": "x" * 101}, ["q"], "string_too_long"),
            ({"q": "a\x00b"}, ["q"], "control_characters"),
            ({"technology": " "}, ["technology", 0], "string_too_short"),
            ({"technology": "x" * 51}, ["technology", 0], "string_too_long"),
            ({"technology": "a\x00"}, ["technology", 0], "control_characters"),
            ({"page": 0}, ["page"], "greater_than_equal"),
            ({"page": catalog.MAX_PAGE + 1}, ["page"], "less_than_equal"),
            ({"page": "x"}, ["page"], "int_parsing"),
        ],
    )
    def test_invalid(self, visitor, params, field, kind):
        [error] = _field_errors(visitor.get(CATALOG, params=params))
        assert (error["loc"], error["type"]) == (["query", *field], kind)


class TestCard:
    def test_required_only(self, developer, visitor):
        client = developer(
            "ann",
            bio="Secret bio",
            location="Kazan",
            contacts=[{"type": "EMAIL", "value": "ann@example.com"}],
        )
        project = _published(client, title="Shop", technologies=["Python", "React"])
        resp = visitor.get(CATALOG)
        assert resp.json() == {
            "items": [
                {
                    "slug": "ann",
                    "display_name": "Ann",
                    "headline": "Developer",
                    "avatar_url": None,
                    "location": None,
                    "projects": [
                        {
                            "id": project["id"],
                            "title": "Shop",
                            "technologies": ["Python", "React"],
                        }
                    ],
                }
            ],
            "next_page": None,
        }

    def test_with_avatar_and_location(self, developer, visitor):
        _published(developer("ann", [*IN_CATALOG, "AVATAR", "LOCATION"], location="Kazan"))
        [card] = _get(visitor)["items"]
        assert card["location"] == "Kazan"
        assert card["avatar_url"].startswith("/media/avatars/")

    def test_projects(self, developer, visitor):
        client = developer("ann")
        a, b, c, d = (
            _published(client, title=title, technologies=technologies)
            for title, technologies in [
                ("A", ["Python"]),
                ("B", ["Python", "React"]),
                ("C", ["Go"]),
                ("D", ["React"]),
            ]
        )
        # The profile's order is the showcase, here the reverse of the titles.
        for project in (d, c, b):
            assert client.post(_url(project, "showcase")).status_code == 200

        def titles(**params) -> list[str]:
            [card] = _get(visitor, **params)["items"]
            return [project["title"] for project in card["projects"]]

        assert titles() == ["D", "C", "B"]
        # The first project of each technology, in the order asked, without repeats.
        assert titles(technology="Python") == ["B"]
        assert titles(technology=["Go", "React"]) == ["C", "D"]
        client.delete(_url(d, "showcase"))
        assert titles(technology=["Python", "React"]) == ["B"]


class TestOrderAndPages:
    def test_newest_accounts_first(self, developer, visitor):
        old = developer("old")
        _published(old)
        _published(developer("new"))
        assert _slugs(visitor) == ["new", "old"]
        # Neither an edit nor a new publication moves a profile up.
        old.patch(PROFILE, json={"headline": "Edited"})
        old.post(f"{PROFILE}/unpublish")
        _publish(old, IN_CATALOG)
        assert _slugs(visitor) == ["new", "old"]

    def test_pages(self, developer, visitor, monkeypatch):
        monkeypatch.setattr(catalog, "PER_PAGE", 2)
        for slug in ("one", "two", "three"):
            _published(developer(slug))
        first = _get(visitor)
        assert [card["slug"] for card in first["items"]] == ["three", "two"]
        assert first["next_page"] == 2
        second = _get(visitor, page=2)
        assert [card["slug"] for card in second["items"]] == ["one"]
        assert second["next_page"] is None
        assert _get(visitor, page=catalog.MAX_PAGE) == {"items": [], "next_page": None}

    def test_a_full_last_page_has_no_next(self, developer, visitor, monkeypatch):
        monkeypatch.setattr(catalog, "PER_PAGE", 1)
        _published(developer("ann"))
        assert _get(visitor)["next_page"] is None

    def test_query_count_does_not_grow(self, developer, visitor, db_session):
        def queries() -> int:
            count = 0

            def on_execute(*args) -> None:
                nonlocal count
                count += 1

            connection = db_session.connection()
            event.listen(connection, "before_cursor_execute", on_execute)
            try:
                _get(visitor, technology="Python")
            finally:
                event.remove(connection, "before_cursor_execute", on_execute)
            return count

        _published(developer("ann"), technologies=["Python"])
        one = queries()
        for slug in ("bob", "cat"):
            client = developer(slug)
            _published(client, technologies=["Python"])
            _published(client, technologies=["Python", "Go"])
        assert queries() == one == 5
