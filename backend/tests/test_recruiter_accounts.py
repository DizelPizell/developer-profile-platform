"""Recruiters (ADR-0036): the Yandex ID sign-in, the account kind, the routes of the
other kind, consent events without a GitHub pair."""

import re
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from sqlalchemy import insert, select
from sqlalchemy.exc import IntegrityError

from app.clock import utcnow
from app.consent.service import TERMS_VERSION, delete_expired
from app.main import app
from app.models.consent import ConsentEvent
from app.models.identity import AuthSession, GitHubAccount, Profile, User
from app.settings import settings
from tests.conftest import login, make_yandex_transport

LOGIN = "/api/v1/auth/yandex/login"
CALLBACK = "/api/v1/auth/yandex/callback"
ME = "/api/v1/auth/me"
TERMS = "/api/v1/auth/me/terms"
FRONTEND = str(settings.frontend_url).rstrip("/")
YANDEX_ID = "1000034426"


def _start(client) -> str:
    return client.get(LOGIN).cookies["oauth_state"]


def _callback(client) -> httpx.Response:
    return client.get(f"{CALLBACK}?code=c&state={_start(client)}")


def _login(client) -> None:
    resp = _callback(client)
    assert resp.headers["location"] == f"{FRONTEND}/recruiter"


@pytest.fixture
def recruiter(make_recruiter_client):
    client = make_recruiter_client()
    _login(client)
    return client


class TestSignIn:
    def test_login_redirects_to_yandex(self, make_recruiter_client):
        resp = make_recruiter_client().get(LOGIN)
        url = urlsplit(resp.headers["location"])
        assert resp.status_code == 302
        assert (url.scheme, url.netloc, url.path) == ("https", "oauth.yandex.ru", "/authorize")
        assert parse_qs(url.query) == {
            "response_type": ["code"],
            "client_id": [settings.yandex_client_id],
            "redirect_uri": [str(settings.yandex_callback_url)],
            "state": [resp.cookies["oauth_state"]],
        }
        cookie = resp.headers["set-cookie"]
        assert "Path=/api/v1/auth/yandex;" in cookie
        assert "HttpOnly" in cookie

    def test_creates_a_recruiter(self, recruiter, db_session):
        user = db_session.execute(select(User)).scalar_one()
        assert recruiter.get(ME).json() == {
            "id": str(user.id),
            "kind": "RECRUITER",
            "github_login": None,
            "yandex_login": "hr.anna",
            "email": None,
            "profile_slug": None,
            "terms_accepted": False,
        }
        # No profile and no GitHub account come with it.
        assert db_session.execute(select(Profile)).first() is None
        assert db_session.execute(select(GitHubAccount)).first() is None

    def test_repeat_sign_in_updates_the_login(self, recruiter, make_recruiter_client, db_session):
        _login(make_recruiter_client(make_yandex_transport(yandex_login="hr.new")))
        user = db_session.execute(select(User)).scalar_one()
        db_session.refresh(user)
        assert (user.yandex_user_id, user.yandex_login) == (YANDEX_ID, "hr.new")
        assert recruiter.get(ME).json()["yandex_login"] == "hr.new"

    def test_the_session_of_the_browser_is_replaced(self, make_recruiter_client, db_session):
        client = make_recruiter_client()
        login(client)
        _login(client)
        assert client.get(ME).json()["kind"] == "RECRUITER"
        assert len(db_session.execute(select(AuthSession)).all()) == 1
        # Two accounts: the kinds are never linked.
        assert len(db_session.execute(select(User)).all()) == 2

    def test_requests_carry_the_code_and_the_token(self, make_recruiter_client):
        seen = []

        def token(request):
            seen.append(parse_qs(request.content.decode()))
            return httpx.Response(200, json={"access_token": "ya_t"})

        def user(request):
            seen.append(request.headers["authorization"])
            return httpx.Response(200, json={"id": "1", "login": "a"})

        _login(
            make_recruiter_client(make_yandex_transport(token_response=token, user_response=user))
        )
        assert seen == [
            {
                "grant_type": ["authorization_code"],
                "code": ["c"],
                "client_id": [settings.yandex_client_id],
                "client_secret": [settings.yandex_client_secret.get_secret_value()],
            },
            "OAuth ya_t",
        ]


def _timeout(request):
    raise httpx.ReadTimeout("t", request=request)


def _answer(status, **kwargs):
    return lambda request: httpx.Response(status, **kwargs)


class TestCallbackErrors:
    @pytest.mark.parametrize(
        ("transport", "code"),
        [
            (
                {"token_response": _answer(400, json={"error": "invalid_grant"})},
                "OAUTH_CODE_INVALID",
            ),
            (
                {"token_response": _answer(400, json={"error": "bad_verification_code"})},
                "OAUTH_CODE_INVALID",
            ),
            # Our credentials are wrong: not the user's fault.
            (
                {"token_response": _answer(400, json={"error": "invalid_client"})},
                "YANDEX_UNAVAILABLE",
            ),
            ({"token_response": _timeout}, "YANDEX_UNAVAILABLE"),
            ({"token_response": _answer(503, text="<html>")}, "YANDEX_UNAVAILABLE"),
            ({"token_response": _answer(200, json=[])}, "YANDEX_UNAVAILABLE"),
            ({"token_response": _answer(200, json={})}, "YANDEX_UNAVAILABLE"),
            ({"user_response": _timeout}, "YANDEX_UNAVAILABLE"),
            ({"user_response": _answer(401, text="")}, "YANDEX_UNAVAILABLE"),
            ({"yandex_user_id": 1000034426}, "YANDEX_UNAVAILABLE"),
            ({"yandex_user_id": ""}, "YANDEX_UNAVAILABLE"),
            ({"yandex_user_id": "1" * 65}, "YANDEX_UNAVAILABLE"),
            ({"yandex_login": None}, "YANDEX_UNAVAILABLE"),
            ({"yandex_login": "a" * 256}, "YANDEX_UNAVAILABLE"),
        ],
    )
    def test_yandex_failures(self, make_recruiter_client, db_session, transport, code):
        resp = _callback(make_recruiter_client(make_yandex_transport(**transport)))
        assert resp.headers["location"] == f"{FRONTEND}/login?error={code}"
        assert settings.session_cookie_name not in resp.cookies
        # The state cookie goes on every exit.
        assert re.search(
            r"oauth_state=.*Max-Age=0; Path=/api/v1/auth/yandex;", resp.headers["set-cookie"]
        )
        assert db_session.execute(select(User)).first() is None

    @pytest.mark.parametrize(
        ("query", "code"),
        [
            ("error=access_denied", "ACCESS_DENIED"),
            ("code=c&state=forged", "INVALID_STATE"),
            ("code=c", "INVALID_STATE"),
        ],
    )
    def test_bad_requests(self, make_recruiter_client, query, code):
        client = make_recruiter_client()
        _start(client)
        resp = client.get(f"{CALLBACK}?{query}")
        assert resp.headers["location"] == f"{FRONTEND}/login?error={code}"

    def test_missing_code(self, make_recruiter_client):
        client = make_recruiter_client()
        resp = client.get(f"{CALLBACK}?state={_start(client)}")
        assert resp.headers["location"] == f"{FRONTEND}/login?error=MISSING_CODE"

    def test_a_github_state_is_not_accepted(self, make_recruiter_client):
        client = make_recruiter_client()
        state = client.get("/api/v1/auth/github/login").cookies["oauth_state"]
        resp = client.get(f"{CALLBACK}?code=c&state={state}")
        assert resp.headers["location"] == f"{FRONTEND}/login?error=INVALID_STATE"

    def test_the_limit_is_shared_with_github(self, make_recruiter_client):
        client = make_recruiter_client()
        for _ in range(20):
            client.get("/api/v1/auth/github/login")
        assert client.get(LOGIN).headers["location"] == f"{FRONTEND}/login?error=RATE_LIMITED"


def _refused(resp) -> bool:
    return resp.status_code == 403 and resp.json()["error"]["code"] == "ACCOUNT_KIND_NOT_ALLOWED"


class TestKinds:
    def test_every_session_route_names_its_kind(self, recruiter, make_auth_client):
        """ADR-0036, п. 12: a route outside /auth that needs a session refuses one of
        the kinds, reads included, before the terms and the body are looked at."""
        anonymous = make_auth_client()
        developer = make_auth_client()
        login(developer, accept_terms=False)
        for_developers = 0
        for path, operations in app.openapi()["paths"].items():
            if path.startswith("/api/v1/auth/"):
                continue
            url = re.sub(r"\{[^}]+\}", "x", path)
            for method in operations:
                if anonymous.request(method, url).status_code != 401:
                    continue
                if _refused(recruiter.request(method, url)):
                    for_developers += 1
                else:
                    assert _refused(developer.request(method, url)), f"{method} {path}"
        assert for_developers >= 25

    def test_the_public_part_is_open_to_a_recruiter(self, recruiter):
        assert recruiter.get("/api/v1/public/profiles").status_code == 200

    @pytest.mark.parametrize(
        "values",
        [
            {"kind": "RECRUITER", "github_user_id": 1, "github_login": "a"},
            {"kind": "DEVELOPER", "yandex_user_id": "1", "yandex_login": "a"},
            {"kind": "RECRUITER", "yandex_user_id": "1"},
            {"kind": "DEVELOPER", "github_user_id": 1},
            {"kind": "RECRUITER"},
            {"kind": "OTHER", "yandex_user_id": "1", "yandex_login": "a"},
            {
                "kind": "DEVELOPER",
                "github_user_id": 1,
                "github_login": "a",
                "yandex_user_id": "1",
                "yandex_login": "a",
            },
        ],
    )
    def test_the_pair_fits_the_kind(self, db_session, values):
        with pytest.raises(IntegrityError, match="ck_users_kind"):
            db_session.execute(insert(User).values(**values))


def _event(kind: str, created_at, **identity) -> dict:
    return {
        "github_user_id": None,
        "github_login": None,
        "yandex_user_id": None,
        "yandex_login": None,
        **identity,
        "kind": kind,
        "text_version": TERMS_VERSION if kind == "TERMS_ACCEPTED" else None,
        "created_at": created_at,
    }


class TestConsentEvents:
    def test_terms_and_deletion(self, recruiter, db_session):
        assert recruiter.post(TERMS, json={"version": TERMS_VERSION}).status_code == 204
        assert recruiter.get(ME).json()["terms_accepted"] is True
        user_id = db_session.execute(select(User.id)).scalar_one()

        assert recruiter.delete(ME).status_code == 204

        assert db_session.execute(select(User)).first() is None
        assert str(user_id) in settings.deletions_journal.read_text()
        events = db_session.execute(
            select(ConsentEvent).order_by(ConsentEvent.created_at)
        ).scalars()
        assert [
            (e.kind, e.user_id, e.github_user_id, e.yandex_user_id, e.yandex_login) for e in events
        ] == [
            ("TERMS_ACCEPTED", None, None, YANDEX_ID, "hr.anna"),
            ("ACCOUNT_DELETED", None, None, YANDEX_ID, "hr.anna"),
        ]
        assert recruiter.get(ME).status_code == 401

    def test_the_purge_goes_by_the_filled_pair(self, db_session):
        old = utcnow() - timedelta(days=3 * 365 + 1)
        recent = utcnow() - timedelta(days=1)
        # The same digits in both systems are two different people.
        yandex = {"yandex_user_id": "7", "yandex_login": "y"}
        github = {"github_user_id": 7, "github_login": "g"}
        other = {"yandex_user_id": "8", "yandex_login": "z"}
        db_session.execute(
            insert(ConsentEvent),
            [
                _event("TERMS_ACCEPTED", old - timedelta(days=9), **yandex),
                _event("ACCOUNT_DELETED", old, **yandex),
                # Signed up again and deleted recently.
                _event("TERMS_ACCEPTED", recent - timedelta(days=9), **yandex),
                _event("ACCOUNT_DELETED", recent, **yandex),
                _event("TERMS_ACCEPTED", old - timedelta(days=9), **github),
                _event("ACCOUNT_DELETED", recent, **github),
                _event("TERMS_ACCEPTED", old - timedelta(days=9), **other),
            ],
        )
        delete_expired(db_session)
        left = db_session.execute(
            select(ConsentEvent.yandex_user_id, ConsentEvent.github_user_id, ConsentEvent.kind)
        ).all()
        assert sorted(map(str, left)) == sorted(
            map(
                str,
                [
                    ("7", None, "TERMS_ACCEPTED"),
                    ("7", None, "ACCOUNT_DELETED"),
                    (None, 7, "TERMS_ACCEPTED"),
                    (None, 7, "ACCOUNT_DELETED"),
                    ("8", None, "TERMS_ACCEPTED"),
                ],
            )
        )

    @pytest.mark.parametrize(
        "identity",
        [
            {},
            {"yandex_user_id": "1"},
            {
                "github_user_id": 1,
                "github_login": "g",
                "yandex_user_id": "1",
                "yandex_login": "y",
            },
        ],
    )
    def test_exactly_one_pair(self, db_session, identity):
        with pytest.raises(IntegrityError, match="ck_consent_events_identity"):
            db_session.execute(
                insert(ConsentEvent), [_event("TERMS_ACCEPTED", utcnow(), **identity)]
            )
