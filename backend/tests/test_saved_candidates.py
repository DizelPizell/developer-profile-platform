"""Saved candidates (ADR-0037): who may save whom, and that the list shows only what
the consent in force allows now."""

from datetime import datetime, timedelta

import pytest
from sqlalchemy import event, func, select, update

from app.consent.service import TERMS_VERSION
from app.main import frontend_origin
from app.models.identity import Profile
from app.models.saved import SavedCandidate
from app.profile import catalog
from tests.conftest import (
    CONSENT,
    HTTPS_BASE_URL,
    login,
    make_github_transport,
    make_yandex_transport,
)
from tests.test_projects import _error, _published, _url

SAVED = "/api/v1/saved-candidates"
PROFILE = "/api/v1/profile"
REQUIRED = ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN"]
FORBIDDEN = {"mode": "SET", "no_transfer": False, "no_processing": True, "conditions": None}


def _publish(client, categories=CONSENT["categories"], restrictions=CONSENT["restrictions"]):
    body = {**CONSENT, "categories": categories, "restrictions": restrictions}
    resp = client.post(f"{PROFILE}/publish", json=body)
    assert resp.status_code == 200, resp.text


@pytest.fixture
def make_recruiter(make_recruiter_client):
    def make(yandex_id: str = "1", *, accept_terms: bool = True):
        client = make_recruiter_client(make_yandex_transport(yandex_user_id=yandex_id))
        state = client.get("/api/v1/auth/yandex/login").cookies["oauth_state"]
        assert client.get(f"/api/v1/auth/yandex/callback?code=c&state={state}").status_code == 302
        if accept_terms:
            resp = client.post("/api/v1/auth/me/terms", json={"version": TERMS_VERSION})
            assert resp.status_code == 204
        return client

    return make


@pytest.fixture
def recruiter(make_recruiter):
    return make_recruiter()


@pytest.fixture
def developer(make_auth_client):
    """Makes a published profile with every category."""
    count = 0

    def make(slug: str):
        nonlocal count
        count += 1
        client = make_auth_client(
            make_github_transport(github_user_id=40000 + count, github_login=slug)
        )
        login(client)
        fields = {"display_name": slug.title(), "headline": "Developer", "location": "Kazan"}
        assert client.patch(PROFILE, json=fields).status_code == 200
        _publish(client)
        return client

    return make


def _save(recruiter, slug: str) -> None:
    resp = recruiter.put(f"{SAVED}/{slug}")
    assert (resp.status_code, resp.content) == (204, b"")


def _get(recruiter, **params) -> dict:
    resp = recruiter.get(SAVED, params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _slugs(recruiter, **params) -> list[str]:
    return [card["slug"] for card in _get(recruiter, **params)["items"]]


def _rows(db_session) -> int:
    return db_session.execute(select(func.count()).select_from(SavedCandidate)).scalar_one()


def _saved_at(db_session, slug: str, at: datetime) -> None:
    # One transaction per test: now() gives every row the same date.
    profile_id = select(Profile.id).where(Profile.slug == slug).scalar_subquery()
    db_session.execute(
        update(SavedCandidate).where(SavedCandidate.profile_id == profile_id).values(created_at=at)
    )


class TestSave:
    def test_save_and_remove(self, recruiter, developer, db_session):
        project = _published(developer("ann"), title="Shop", technologies=["Python"])
        assert recruiter.get(f"{SAVED}/ann").json() == {"saved": False}

        _save(recruiter, "ann")
        _save(recruiter, "ANN")
        assert _rows(db_session) == 1
        assert recruiter.get(f"{SAVED}/Ann").json() == {"saved": True}
        [card] = _get(recruiter)["items"]
        assert card.pop("avatar_url").startswith("/media/avatars/")
        assert card == {
            "slug": "ann",
            "display_name": "Ann",
            "headline": "Developer",
            "location": "Kazan",
            "projects": [{"id": project["id"], "title": "Shop", "technologies": ["Python"]}],
        }

        for _ in range(2):
            assert recruiter.delete(f"{SAVED}/Ann").status_code == 204
        assert recruiter.get(f"{SAVED}/ann").json() == {"saved": False}
        assert _get(recruiter) == {"items": [], "next_page": None}

    def test_outside_the_catalog_and_without_projects(self, recruiter, developer):
        """Any open profile: the developer may have sent the link (ADR-0037, п. 2)."""
        _publish(developer("ann"), REQUIRED)
        _save(recruiter, "ann")
        assert _slugs(recruiter) == ["ann"]

    def test_lists_are_separate(self, make_recruiter, developer):
        developer("ann")
        first, second = make_recruiter("1"), make_recruiter("2")
        _save(first, "ann")
        assert _slugs(second) == []
        assert second.get(f"{SAVED}/ann").json() == {"saved": False}
        second.delete(f"{SAVED}/ann")
        assert _slugs(first) == ["ann"]


class TestLeaks:
    """The list and the 404 after the developer changed their mind (ADR-0037, «Риски»)."""

    def _hidden(self, recruiter) -> None:
        assert _get(recruiter) == {"items": [], "next_page": None}
        for method in ("get", "put"):
            _error(getattr(recruiter, method)(f"{SAVED}/ann"), 404, "NOT_FOUND")

    def test_consent_withdrawn_and_given_again(self, recruiter, developer):
        client = developer("ann")
        _save(recruiter, "ann")
        assert client.post(f"{PROFILE}/unpublish").status_code == 200
        self._hidden(recruiter)
        _publish(client)
        assert _slugs(recruiter) == ["ann"]

    @pytest.mark.parametrize("status", ["PUBLISHED", "PRIVATE"])
    def test_status_and_consent_are_both_needed(self, recruiter, developer, db_session, status):
        client = developer("ann")
        _save(recruiter, "ann")
        if status == "PUBLISHED":  # with a withdrawn consent
            client.post(f"{PROFILE}/unpublish")
        db_session.execute(update(Profile).values(status=status))
        self._hidden(recruiter)

    def test_processing_forbidden_after_saving(self, recruiter, developer):
        client = developer("ann")
        _save(recruiter, "ann")
        _publish(client, restrictions=FORBIDDEN)
        self._hidden(recruiter)
        # The other restrictions are for the recruiter to read, not for the code.
        _publish(client, restrictions={**FORBIDDEN, "no_transfer": True, "no_processing": False})
        assert _slugs(recruiter) == ["ann"]

    def test_categories_taken_back(self, recruiter, developer):
        client = developer("ann")
        _published(client, title="Secret")
        _save(recruiter, "ann")
        _publish(client, REQUIRED)
        assert _get(recruiter)["items"] == [
            {
                "slug": "ann",
                "display_name": "Ann",
                "headline": "Developer",
                "avatar_url": None,
                "location": None,
                "projects": [],
            }
        ]

    def test_private_project_is_not_on_the_card(self, recruiter, developer):
        client = developer("ann")
        project = _published(client)
        _save(recruiter, "ann")
        hidden = client.post(_url(project, "visibility"), json={"visibility": "PRIVATE"})
        assert hidden.status_code == 200
        assert _get(recruiter)["items"][0]["projects"] == []

    def test_accounts_deleted(self, make_recruiter, developer, db_session):
        first, second = make_recruiter("1"), make_recruiter("2")
        ann, _ = developer("ann"), developer("bob")
        for slug in ("ann", "bob"):
            _save(first, slug)
            _save(second, slug)
        assert ann.delete("/api/v1/auth/me").status_code == 204
        assert _slugs(first) == ["bob"]
        assert _rows(db_session) == 2
        assert first.delete("/api/v1/auth/me").status_code == 204
        assert _rows(db_session) == 1

    def test_one_404(self, recruiter, developer, db_session):
        developer("hidden").post(f"{PROFILE}/unpublish")
        _publish(developer("forbidden"), restrictions=FORBIDDEN)
        bodies = []
        for method in ("get", "put"):
            for slug in ("hidden", "forbidden", "missing", "bad_slug", "%00"):
                resp = getattr(recruiter, method)(f"{SAVED}/{slug}")
                assert resp.status_code == 404
                bodies.append({**resp.json()["error"], "request_id": None})
        assert all(body == bodies[0] for body in bodies)
        assert _rows(db_session) == 0

    @pytest.mark.parametrize("slug", ["missing", "bad_slug", "%00"])
    def test_removing_tells_nothing(self, recruiter, slug):
        assert recruiter.delete(f"{SAVED}/{slug}").status_code == 204


class TestAccess:
    def test_anonymous_and_developer(self, make_auth_client, developer):
        anonymous, ann = make_auth_client(), developer("ann")
        for method, url in [
            ("GET", SAVED),
            ("GET", f"{SAVED}/ann"),
            ("PUT", f"{SAVED}/ann"),
            ("DELETE", f"{SAVED}/ann"),
        ]:
            _error(anonymous.request(method, url), 401, "UNAUTHORIZED")
            _error(ann.request(method, url), 403, "ACCOUNT_KIND_NOT_ALLOWED")

    def test_changes_need_the_terms(self, make_recruiter, developer):
        developer("ann")
        recruiter = make_recruiter(accept_terms=False)
        assert _get(recruiter)["items"] == []
        for method in ("put", "delete"):
            _error(getattr(recruiter, method)(f"{SAVED}/ann"), 403, "TERMS_NOT_ACCEPTED")

    def test_origin(self, recruiter):
        resp = recruiter.put(f"{SAVED}/ann", headers={"Origin": "https://evil.example"})
        _error(resp, 403, "CSRF_ORIGIN_INVALID")

    def test_preflight_allows_put(self, make_auth_client):
        resp = make_auth_client().options(
            f"{HTTPS_BASE_URL}{SAVED}/ann",
            headers={"Origin": frontend_origin, "Access-Control-Request-Method": "PUT"},
        )
        assert resp.status_code == 200
        assert "PUT" in resp.headers["access-control-allow-methods"]


class TestOrderAndPages:
    def test_last_saved_first_by_pages(self, recruiter, developer, db_session, monkeypatch):
        monkeypatch.setattr(catalog, "PER_PAGE", 2)
        for day, slug in enumerate(("one", "two", "three")):
            developer(slug)
            _save(recruiter, slug)
            _saved_at(db_session, slug, datetime(2026, 1, 1) + timedelta(days=day))
        _save(recruiter, "one")  # again: keeps its place
        first = _get(recruiter)
        assert [card["slug"] for card in first["items"]] == ["three", "two"]
        assert first["next_page"] == 2
        second = _get(recruiter, page=2)
        assert [card["slug"] for card in second["items"]] == ["one"]
        assert second["next_page"] is None

    @pytest.mark.parametrize("page", [0, catalog.MAX_PAGE + 1, "x"])
    def test_bad_page(self, recruiter, page):
        _error(recruiter.get(SAVED, params={"page": page}), 422, "VALIDATION_ERROR")

    def test_query_count_does_not_grow(self, recruiter, developer, db_session):
        def queries() -> int:
            count = 0

            def on_execute(*args) -> None:
                nonlocal count
                count += 1

            connection = db_session.connection()
            event.listen(connection, "before_cursor_execute", on_execute)
            try:
                _get(recruiter)
            finally:
                event.remove(connection, "before_cursor_execute", on_execute)
            return count

        for slug in ("ann", "bob", "cat"):
            _published(developer(slug), technologies=["Python"])
            _save(recruiter, slug)
            if slug == "ann":
                one = queries()
        assert queries() == one
