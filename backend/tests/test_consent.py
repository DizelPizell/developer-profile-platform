"""Consents (ADR-0030): the terms of use, publication as the consent to
distribution, the filter of public answers by category, the events kept after
the account and the operator's command."""

import logging
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import get_args

import pytest
from sqlalchemy import insert, select, update

from app.clock import utcnow
from app.consent.public import CONTACT_CATEGORIES, OWNER_FIELDS, PROFILE_FIELDS
from app.consent.service import TERMS_VERSION
from app.main import app
from app.models.consent import ConsentEvent
from app.models.identity import Profile, User
from app.profile import remove_contact
from app.profile.schemas import ContactType, PublicProfileResponse
from app.projects.schemas import PublicProjectOwner
from tests.conftest import CONSENT, login
from tests.test_projects import _published

PROFILE = "/api/v1/profile"
PUBLISH = "/api/v1/profile/publish"
UNPUBLISH = "/api/v1/profile/unpublish"
TERMS = "/api/v1/auth/me/terms"
PUBLIC = "/api/v1/public/profiles"
REQUIRED = ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN"]
CONTACTS = [
    {"type": "EMAIL", "value": "ann@example.com"},
    {"type": "PHONE", "value": "+79123456789"},
    {"type": "TELEGRAM", "value": "ann_dev"},
    {"type": "OTHER", "value": "https://blog.example.com/", "label": "Blog"},
]


def _consent(categories=None, restrictions=None) -> dict:
    return {
        **CONSENT,
        "categories": categories if categories is not None else CONSENT["categories"],
        "restrictions": restrictions or {"mode": "NONE"},
    }


def _error(resp, status: int, code: str) -> dict:
    assert resp.status_code == status, resp.text
    error = resp.json()["error"]
    assert error["code"] == code
    return error


def _events(db, kind: str | None = None) -> list[ConsentEvent]:
    stmt = select(ConsentEvent).order_by(ConsentEvent.created_at)
    if kind:
        stmt = stmt.where(ConsentEvent.kind == kind)
    return list(db.execute(stmt).scalars())


@pytest.fixture
def client(auth_client):
    login(auth_client)
    auth_client.patch(
        PROFILE,
        json={
            "display_name": "Ann",
            "headline": "Dev",
            "bio": "About",
            "location": "Kazan",
            "contacts": CONTACTS,
        },
    )
    return auth_client


@pytest.fixture
def visitor(client, make_auth_client):
    return make_auth_client(send_origin=False)


def _publish(client, categories=None, restrictions=None) -> str:
    resp = client.post(PUBLISH, json=_consent(categories, restrictions))
    assert resp.status_code == 200, resp.text
    return resp.json()["slug"]


# ---------------------------------------------------------------------------
# Terms of use
# ---------------------------------------------------------------------------


class TestTerms:
    def test_not_accepted_after_sign_in(self, auth_client, db_session):
        login(auth_client, accept_terms=False)
        assert auth_client.get("/api/v1/auth/me").json()["terms_accepted"] is False
        # Reads pass, changes do not.
        assert auth_client.get(PROFILE).status_code == 200
        resp = auth_client.patch(PROFILE, json={"display_name": "Ann"})
        _error(resp, 403, "TERMS_NOT_ACCEPTED")
        assert _events(db_session) == []

    def test_accept_once(self, auth_client, db_session):
        login(auth_client, accept_terms=False)
        for _ in range(2):
            assert auth_client.post(TERMS, json={"version": TERMS_VERSION}).status_code == 204
        assert auth_client.get("/api/v1/auth/me").json()["terms_accepted"] is True
        [event] = _events(db_session)
        assert (event.kind, event.text_version, event.github_login) == (
            "TERMS_ACCEPTED",
            TERMS_VERSION,
            "testuser",
        )
        assert auth_client.patch(PROFILE, json={"display_name": "Ann"}).status_code == 200

    def test_outdated_version(self, auth_client, db_session):
        login(auth_client, accept_terms=False)
        _error(auth_client.post(TERMS, json={"version": "0"}), 409, "CONSENT_VERSION_OUTDATED")
        assert _events(db_session) == []

    def test_new_version_asks_again(self, client, monkeypatch):
        monkeypatch.setattr("app.consent.service.TERMS_VERSION", "3")
        assert client.get("/api/v1/auth/me").json()["terms_accepted"] is False
        _error(client.patch(PROFILE, json={"bio": "x"}), 403, "TERMS_NOT_ACCEPTED")

    def test_unauthenticated(self, auth_client):
        _error(auth_client.post(TERMS, json={"version": TERMS_VERSION}), 401, "UNAUTHORIZED")

    def test_leaving_without_terms(self, auth_client):
        login(auth_client, accept_terms=False)
        assert auth_client.delete("/api/v1/auth/me").status_code == 204

    def test_withdrawal_without_terms(self, client, db_session, monkeypatch):
        """The consent is withdrawn at any moment, without the new terms
        (152-ФЗ, ст. 10.1; ADR-0030, п. 9); other changes still wait for them."""
        _publish(client)
        monkeypatch.setattr("app.consent.service.TERMS_VERSION", "3")
        _error(client.patch(PROFILE, json={"bio": "x"}), 403, "TERMS_NOT_ACCEPTED")
        _error(client.post(PUBLISH, json=_consent()), 403, "TERMS_NOT_ACCEPTED")
        resp = client.post(UNPUBLISH)
        assert resp.status_code == 200, resp.text
        assert (resp.json()["status"], resp.json()["distribution"]) == ("PRIVATE", None)
        assert [e.kind for e in _events(db_session)][-1] == "DISTRIBUTION_REVOKED"
        profile = db_session.execute(select(Profile)).scalar_one()
        db_session.refresh(profile)
        assert profile.status == "PRIVATE"

    def test_every_change_in_the_cabinet_is_guarded(self, auth_client):
        """Every route that changes the cabinet, new ones included (ADR-0030, п. 9)."""
        login(auth_client, accept_terms=False)
        guarded = [
            (method.upper(), path)
            for path, operations in app.openapi()["paths"].items()
            if path.startswith(("/api/v1/profile", "/api/v1/projects", "/api/v1/integrations/"))
            for method in operations
            if method != "get" and path != UNPUBLISH
        ]
        # Every POST, PATCH and DELETE of the cabinet in the contract today but the withdrawal.
        assert len(guarded) >= 19
        for method, path in guarded:
            url = re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)
            resp = auth_client.request(method, url)
            assert resp.status_code == 403, (method, path, resp.text)
            assert resp.json()["error"]["code"] == "TERMS_NOT_ACCEPTED"


# ---------------------------------------------------------------------------
# Publication as the consent
# ---------------------------------------------------------------------------


class TestPublish:
    def test_body_required(self, client):
        _error(client.post(PUBLISH), 422, "VALIDATION_ERROR")

    def test_outdated_version(self, client, db_session):
        resp = client.post(PUBLISH, json={**CONSENT, "version": "0"})
        _error(resp, 409, "CONSENT_VERSION_OUTDATED")
        assert client.get(PROFILE).json()["status"] == "PRIVATE"
        assert _events(db_session, "DISTRIBUTION_GRANTED") == []

    @pytest.mark.parametrize("dropped", REQUIRED)
    def test_required_categories(self, client, dropped):
        categories = [c for c in CONSENT["categories"] if c != dropped]
        error = _error(
            client.post(PUBLISH, json=_consent(categories)), 422, "CONSENT_CATEGORIES_REQUIRED"
        )
        assert error["details"] == {"missing_categories": [dropped]}
        assert client.get(PROFILE).json()["status"] == "PRIVATE"

    @pytest.mark.parametrize(
        "body",
        [
            _consent(REQUIRED + ["SALARY"]),
            _consent(REQUIRED + ["BIO", "BIO"]),
            _consent(restrictions={"mode": "SET"}),
            _consent(restrictions={"mode": "SET", "no_transfer": False, "conditions": "  "}),
            _consent(restrictions={"mode": "SOME"}),
            _consent(restrictions={"mode": "NONE", "no_transfer": True}),
            _consent(restrictions={"mode": "SET", "conditions": "x" * 501}),
            {"version": "1", "categories": REQUIRED},
        ],
    )
    def test_invalid_consent(self, client, body):
        _error(client.post(PUBLISH, json=body), 422, "VALIDATION_ERROR")

    def test_incomplete_profile(self, client, db_session):
        client.patch(PROFILE, json={"headline": None})
        _error(client.post(PUBLISH, json=CONSENT), 422, "PROFILE_INCOMPLETE")
        assert _events(db_session, "DISTRIBUTION_GRANTED") == []

    def test_granted(self, client, db_session):
        restrictions = {
            "mode": "SET",
            "no_transfer": True,
            "no_processing": False,
            "conditions": " Только для найма ",
        }
        resp = client.post(PUBLISH, json=_consent(["BIO", *reversed(REQUIRED)], restrictions))
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["status"] == "PUBLISHED"
        distribution = body["distribution"]
        # Stored in the order of the categories, the text trimmed.
        assert distribution["categories"] == [*REQUIRED, "BIO"]
        assert distribution["restrictions"] == {**restrictions, "conditions": "Только для найма"}
        assert distribution["version"] == CONSENT["version"]
        assert client.get(PROFILE).json()["distribution"] == distribution
        [event] = _events(db_session, "DISTRIBUTION_GRANTED")
        assert event.categories == [*REQUIRED, "BIO"]
        # With the offset: the cabinet shows the day in the person's time zone.
        assert datetime.fromisoformat(distribution["granted_at"]) == event.created_at.replace(
            tzinfo=UTC
        )

    def test_same_consent_records_nothing(self, client, db_session):
        _publish(client)
        _publish(client)
        assert len(_events(db_session, "DISTRIBUTION_GRANTED")) == 1

    def test_changed_consent_records_again(self, client, db_session):
        _publish(client)
        _publish(client, REQUIRED)
        _publish(client, REQUIRED, {"mode": "SET", "no_processing": True})
        granted = _events(db_session, "DISTRIBUTION_GRANTED")
        assert len(granted) == 3
        assert client.get(PROFILE).json()["distribution"]["restrictions"]["no_processing"]

    def test_unpublish_revokes(self, client, visitor, db_session):
        slug = _publish(client)
        body = client.post(UNPUBLISH).json()
        assert (body["status"], body["distribution"]) == ("PRIVATE", None)
        assert [e.kind for e in _events(db_session)][-1] == "DISTRIBUTION_REVOKED"
        # Unpublishing a private profile has nothing to revoke.
        client.post(UNPUBLISH)
        assert len(_events(db_session, "DISTRIBUTION_REVOKED")) == 1
        assert visitor.get(f"{PUBLIC}/{slug}").status_code == 404
        # A new publication is a new consent.
        _publish(client)
        assert len(_events(db_session, "DISTRIBUTION_GRANTED")) == 2

    def test_private_profile_has_no_distribution(self, client):
        assert client.get(PROFILE).json()["distribution"] is None


# ---------------------------------------------------------------------------
# The filter of public answers
# ---------------------------------------------------------------------------


class TestFilterCoversEveryField:
    """A field of a public DTO missing from the filter is a leak (ADR-0030)."""

    def test_profile(self):
        assert set(PROFILE_FIELDS) == set(PublicProfileResponse.model_fields)

    def test_owner_on_the_project_page(self):
        assert set(OWNER_FIELDS) == set(PublicProjectOwner.model_fields)

    def test_contacts(self):
        assert set(CONTACT_CATEGORIES) == set(get_args(ContactType))


class TestPublicFilter:
    def test_everything(self, client, visitor):
        project = _published(client)
        slug = _publish(client)
        body = visitor.get(f"{PUBLIC}/{slug}").json()
        assert (body["bio"], body["location"]) == ("About", "Kazan")
        assert body["avatar_url"]
        assert [c["type"] for c in body["contacts"]] == ["EMAIL", "PHONE", "TELEGRAM", "OTHER"]
        assert len(body["featured"] + body["other"]) == 1
        assert body["distribution"] == {"restrictions": {"mode": "NONE"}}
        page = visitor.get(f"{PUBLIC}/{slug}/projects/{project['id']}").json()
        assert page["owner"]["avatar_url"]
        for contact_type in ("EMAIL", "PHONE"):
            resp = visitor.get(f"{PUBLIC}/{slug}/contacts", params={"type": contact_type})
            assert resp.status_code == 200

    def test_required_only(self, client, visitor):
        project = _published(client)
        slug = _publish(client, REQUIRED, {"mode": "SET", "no_transfer": True})
        body = visitor.get(f"{PUBLIC}/{slug}").json()
        assert (body["display_name"], body["headline"], body["github_login"]) == (
            "Ann",
            "Dev",
            "testuser",
        )
        for field in ("bio", "location", "avatar_url"):
            assert body[field] is None, field
        assert (body["contacts"], body["featured"], body["other"]) == ([], [], [])
        assert body["distribution"]["restrictions"] == {
            "mode": "SET",
            "no_transfer": True,
            "no_processing": False,
            "conditions": None,
        }
        # Without PROJECTS the project page is an unknown address.
        assert visitor.get(f"{PUBLIC}/{slug}/projects/{project['id']}").status_code == 404
        for contact_type in ("EMAIL", "PHONE"):
            resp = visitor.get(f"{PUBLIC}/{slug}/contacts", params={"type": contact_type})
            assert resp.status_code == 404

    def test_owner_without_avatar(self, client, visitor):
        project = _published(client)
        slug = _publish(client, [*REQUIRED, "PROJECTS"])
        owner = visitor.get(f"{PUBLIC}/{slug}/projects/{project['id']}").json()["owner"]
        assert owner == {"slug": slug, "display_name": "Ann", "avatar_url": None}

    def test_contacts_by_category(self, client, visitor):
        slug = _publish(client, [*REQUIRED, "LINKS", "EMAIL"])
        types = [c["type"] for c in visitor.get(f"{PUBLIC}/{slug}").json()["contacts"]]
        assert types == ["EMAIL", "TELEGRAM", "OTHER"]
        reveal = f"{PUBLIC}/{slug}/contacts"
        assert visitor.get(reveal, params={"type": "EMAIL"}).status_code == 200
        assert visitor.get(reveal, params={"type": "PHONE"}).status_code == 404

    def test_new_data_follows_the_consent(self, client, visitor):
        """A phone added after a consent without PHONE is kept, not published."""
        client.patch(PROFILE, json={"contacts": []})
        slug = _publish(client, [*REQUIRED, "EMAIL"])
        client.patch(PROFILE, json={"contacts": CONTACTS})
        types = [c["type"] for c in visitor.get(f"{PUBLIC}/{slug}").json()["contacts"]]
        assert types == ["EMAIL"]

    def test_published_without_consent_is_not_shown(self, client, visitor, db_session):
        slug = client.get(PROFILE).json()["slug"]
        db_session.execute(update(Profile).where(Profile.slug == slug).values(status="PUBLISHED"))
        db_session.flush()
        assert visitor.get(f"{PUBLIC}/{slug}").status_code == 404
        resp = visitor.get(f"{PUBLIC}/{slug}/contacts", params={"type": "EMAIL"})
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Events after the account
# ---------------------------------------------------------------------------


def _deleted_account(db, github_user_id: int, deleted_at, kinds=("TERMS_ACCEPTED",)):
    """Events of a deleted account: user_id NULL, ACCOUNT_DELETED last."""
    rows = [
        {
            "user_id": None,
            "github_user_id": github_user_id,
            "github_login": "gone",
            "kind": kind,
            "text_version": "1",
            "created_at": deleted_at - timedelta(days=10),
        }
        for kind in kinds
    ]
    rows.append(
        {
            "user_id": None,
            "github_user_id": github_user_id,
            "github_login": "gone",
            "kind": "ACCOUNT_DELETED",
            "text_version": None,
            "created_at": deleted_at,
        }
    )
    db.execute(insert(ConsentEvent), rows)
    db.flush()


class TestAfterTheAccount:
    def test_deletion_keeps_the_events(self, client, db_session):
        _publish(client)
        assert client.delete("/api/v1/auth/me").status_code == 204
        events = _events(db_session)
        assert [e.kind for e in events] == [
            "TERMS_ACCEPTED",
            "DISTRIBUTION_GRANTED",
            "ACCOUNT_DELETED",
        ]
        assert {(e.user_id, e.github_user_id, e.github_login) for e in events} == {
            (None, 10001, "testuser")
        }
        assert db_session.execute(select(User)).first() is None

    def test_expired_events_deleted_at_sign_in(self, auth_client, db_session):
        now = utcnow()
        old = now - timedelta(days=3 * 365 + 1)
        _deleted_account(db_session, 1, old)
        _deleted_account(db_session, 2, now - timedelta(days=30))
        # The same person: an old deletion, then an account deleted recently.
        _deleted_account(db_session, 3, old)
        _deleted_account(db_session, 3, now - timedelta(days=1))
        login(auth_client)
        left = {
            (e.github_user_id, e.kind, e.created_at < old + timedelta(seconds=1))
            for e in _events(db_session)
            if e.user_id is None
        }
        assert left == {
            (2, "TERMS_ACCEPTED", False),
            (2, "ACCOUNT_DELETED", False),
            (3, "TERMS_ACCEPTED", False),
            (3, "ACCOUNT_DELETED", False),
        }
        # The live account's events stay.
        assert [e.kind for e in _events(db_session) if e.user_id is not None] == ["TERMS_ACCEPTED"]


# ---------------------------------------------------------------------------
# The operator's command
# ---------------------------------------------------------------------------


class TestRemoveContact:
    def test_removes_every_contact_of_the_type(self, client, db_session, caplog, monkeypatch):
        # alembic's fileConfig (db_engine fixture) disables loggers that existed before it ran.
        monkeypatch.setattr(remove_contact.logger, "disabled", False)
        client.patch(
            PROFILE,
            json={
                "contacts": [
                    *CONTACTS,
                    {"type": "OTHER", "value": "https://b.example.com/", "label": "B"},
                ]
            },
        )
        slug = client.get(PROFILE).json()["slug"]
        with caplog.at_level(logging.WARNING, logger=remove_contact.logger.name):
            line = remove_contact.run(db_session, slug.upper(), "OTHER")
        assert line == f"{slug.upper()}: 2 OTHER contacts removed"
        types = [c["type"] for c in client.get(PROFILE).json()["contacts"]]
        assert types == ["EMAIL", "PHONE", "TELEGRAM"]
        assert "contact removed by operator" in caplog.text
        assert "example.com" not in caplog.text

    def test_unknown_profile(self, db_session):
        assert (
            remove_contact.run(db_session, "nobody-here", "EMAIL") == "nobody-here: no such profile"
        )

    def test_usage(self, capsys):
        assert remove_contact.main(["slug", "FAX"]) == 2
