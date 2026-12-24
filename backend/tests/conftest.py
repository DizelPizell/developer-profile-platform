import os
import time
from collections.abc import Callable, Generator
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlparse

import httpx
import pytest
from alembic import command as alembic_command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

# Set required env vars before any app module is imported during test collection.
# DATABASE_URL has no default in settings; this satisfies the validator without
# connecting to a real database (the health endpoint does not use the DB).
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://test:test@localhost:5432/developer_platform_test",
)
os.environ.setdefault("GITHUB_CLIENT_ID", "test_client_id")
os.environ.setdefault("GITHUB_CLIENT_SECRET", "test_client_secret")
os.environ.setdefault(
    "GITHUB_CALLBACK_URL",
    "http://localhost:8000/api/v1/auth/github/callback",
)
os.environ.setdefault("YANDEX_CLIENT_ID", "test_yandex_id")
os.environ.setdefault("YANDEX_CLIENT_SECRET", "test_yandex_secret")
os.environ.setdefault(
    "YANDEX_CALLBACK_URL",
    "http://localhost:8000/api/v1/auth/yandex/callback",
)
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from app.consent.service import CATEGORIES, DISTRIBUTION_VERSION, TERMS_VERSION  # noqa: E402

_BACKEND_DIR = Path(__file__).parent.parent


def _png(size: tuple[int, int]) -> bytes:
    from io import BytesIO

    from PIL import Image

    out = BytesIO()
    Image.new("RGB", size, "blue").save(out, "PNG")
    return out.getvalue()


# What the mocked GitHub serves as the avatar: larger than the stored 256 px.
AVATAR_PNG = _png((460, 460))

# Cookies are Secure outside development; the cookie jar sends them only over https.
HTTPS_BASE_URL = "https://testserver"


def _is_test_database_url(url: str) -> bool:
    """Returns True only if the database name in the URL contains 'test'."""
    if not url.startswith("postgresql"):
        return False
    try:
        db_name = urlparse(url).path.lstrip("/")
        return "test" in db_name
    except Exception:
        return False


def _postgres_available(url: str) -> bool:
    try:
        engine = create_engine(url, pool_pre_ping=True)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        engine.dispose()
        return True
    except Exception:
        return False


@pytest.fixture(scope="session")
def db_engine():
    """
    Session-scoped engine for database tests.

    Runs alembic upgrade head once per test session against the PostgreSQL
    instance named in DATABASE_URL. Skips if the URL does not point to a
    test database (name must contain 'test') or if PostgreSQL is not reachable,
    so tests that do not depend on this fixture (e.g. the health endpoint test)
    still pass.
    """
    url = os.environ.get("DATABASE_URL", "")

    if not _is_test_database_url(url):
        pytest.skip("refusing to run against a non-test database")

    if not _postgres_available(url):
        pytest.skip(
            "PostgreSQL not reachable — set DATABASE_URL to a running "
            "PostgreSQL instance to run database constraint tests"
        )

    alembic_cfg = Config(str(_BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", url)
    alembic_command.upgrade(alembic_cfg, "head")

    from app.database import CONNECT_ARGS

    # The same session settings as the application (UTC).
    engine = create_engine(url, connect_args=CONNECT_ARGS)
    yield engine
    engine.dispose()


def wait_until_blocked(db_engine, pid: int) -> None:
    """Waits until the backend with this pid is waiting on a lock (two-transaction tests).

    pg_stat_activity is a snapshot taken once per transaction, so each poll ends
    its transaction; otherwise the loop would keep seeing the first state.
    """
    with db_engine.connect() as conn:
        for _ in range(100):
            wait = conn.execute(
                text("SELECT wait_event_type FROM pg_stat_activity WHERE pid = :pid"),
                {"pid": pid},
            ).scalar()
            conn.rollback()
            if wait == "Lock":
                return
            time.sleep(0.05)
    pytest.fail("the second transaction never waited on a lock")


@pytest.fixture
def db_session(db_engine):
    """
    Function-scoped session providing per-test transaction isolation.

    Each test runs inside a transaction rolled back at teardown. The session
    uses join_transaction_mode="create_savepoint" so that the session's own
    begin/commit cycle operates via SAVEPOINTs — the outer transaction is
    never committed and is always rolled back cleanly, even after an
    IntegrityError that aborts the inner SAVEPOINT.
    """
    connection = db_engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


class _MockTransport(httpx.BaseTransport):
    """Minimal synchronous mock transport for httpx.Client."""

    def __init__(self, handler):
        self._handler = handler

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        return self._handler(request)


GitHubResponder = Callable[[httpx.Request], httpx.Response]


def make_github_transport(
    *,
    access_token: str = "gha_test_token",
    github_user_id: int = 10001,
    github_login: str = "testuser",
    email: str | None = "test@example.com",
    avatar_url: str | None = "https://avatars.githubusercontent.com/u/10001?v=4",
    code_error: str | None = None,
    token_response: GitHubResponder | None = None,
    user_response: GitHubResponder | None = None,
    avatar_response: GitHubResponder | None = None,
) -> _MockTransport:
    """
    Returns a synchronous mock transport that handles GitHub OAuth and user API calls.

    Pass code_error to simulate GitHub returning an error body on code exchange (e.g.
    'bad_verification_code'). token_response / user_response replace the default
    responses entirely; they may also raise httpx exceptions (e.g. ReadTimeout).
    avatar_url=None omits the field from the user response. The avatar itself is a
    small PNG unless avatar_response replaces it (ADR-0032).
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "login/oauth/access_token" in url:
            if token_response is not None:
                return token_response(request)
            if code_error:
                return httpx.Response(200, json={"error": code_error})
            return httpx.Response(200, json={"access_token": access_token})
        if url.startswith("https://avatars.githubusercontent.com/"):
            if avatar_response is not None:
                return avatar_response(request)
            return httpx.Response(200, content=AVATAR_PNG)
        if "api.github.com/user" in url:
            if user_response is not None:
                return user_response(request)
            user = {"id": github_user_id, "login": github_login, "email": email}
            if avatar_url is not None:
                user["avatar_url"] = avatar_url
            return httpx.Response(200, json=user)
        return httpx.Response(404, json={"message": "Not Found"})

    return _MockTransport(handler)


@pytest.fixture
def make_auth_client(db_session: Session) -> Generator[Callable[..., TestClient]]:
    """
    Factory for TestClients with get_db and get_github_client overridden.

    The GitHub override is global to the app, so the transport passed to the most
    recent call is used by every client created in the test.
    """
    from app.dependencies import get_db
    from app.identity.github_client import GitHubOAuthClient, get_github_client
    from app.main import app, frontend_origin

    clients: list[TestClient] = []

    def override_db() -> Generator[Session]:
        yield db_session

    def make(
        transport: _MockTransport | None = None,
        *,
        send_origin: bool = True,
        **client_kwargs,
    ) -> TestClient:
        # State-changing requests must carry the frontend Origin, as a browser would.
        if send_origin:
            client_kwargs.setdefault("headers", {"Origin": frontend_origin})
        mock_client = GitHubOAuthClient(
            httpx.Client(transport=transport or make_github_transport())
        )

        def override_github() -> Generator[GitHubOAuthClient]:
            yield mock_client

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[get_github_client] = override_github
        client = TestClient(app, base_url=HTTPS_BASE_URL, follow_redirects=False, **client_kwargs)
        clients.append(client)
        return client

    yield make

    for client in clients:
        client.close()
    app.dependency_overrides.clear()


# The body of POST /profile/publish: every category, no restrictions (ADR-0030).
CONSENT = {
    "version": DISTRIBUTION_VERSION,
    "categories": list(CATEGORIES),
    "restrictions": {"mode": "NONE"},
}


def login(client: TestClient, *, accept_terms: bool = True) -> str:
    """Run the OAuth flow against the mocked GitHub and accept the terms of use;
    returns the session token."""
    from app.settings import settings

    state = client.get("/api/v1/auth/github/login").cookies["oauth_state"]
    resp = client.get(f"/api/v1/auth/github/callback?code=c&state={state}")
    assert resp.status_code == 302, resp.text
    token = resp.cookies[settings.session_cookie_name]
    if accept_terms:
        # Every change in the cabinet needs the terms (ADR-0030).
        from app.main import frontend_origin

        # With the Origin a browser sends, also for clients built without it.
        terms = client.post(
            "/api/v1/auth/me/terms",
            json={"version": TERMS_VERSION},
            headers={"Origin": frontend_origin},
        )
        assert terms.status_code == 204, terms.text
    return token


@pytest.fixture
def auth_client(make_auth_client) -> TestClient:
    """TestClient with the default GitHub mock (user id=10001, login='testuser')."""
    return make_auth_client()


def make_yandex_transport(
    *,
    yandex_user_id: object = "1000034426",
    yandex_login: object = "hr.anna",
    token_response: GitHubResponder | None = None,
    user_response: GitHubResponder | None = None,
) -> _MockTransport:
    """Yandex ID's token and user info endpoints (ADR-0036)."""

    def handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "https://oauth.yandex.ru/token":
            if token_response is not None:
                return token_response(request)
            return httpx.Response(200, json={"access_token": "ya_test_token"})
        if str(request.url) == "https://login.yandex.ru/info?format=json":
            if user_response is not None:
                return user_response(request)
            return httpx.Response(200, json={"id": yandex_user_id, "login": yandex_login})
        return httpx.Response(404, json={})

    return _MockTransport(handler)


@pytest.fixture
def make_recruiter_client(make_auth_client) -> Callable[..., TestClient]:
    """make_auth_client with Yandex ID mocked too; the last transport is used by
    every client of the test, as there."""
    from app.identity.yandex_client import YandexOAuthClient, get_yandex_client
    from app.main import app

    def make(transport: _MockTransport | None = None) -> TestClient:
        client = make_auth_client()
        yandex = YandexOAuthClient(httpx.Client(transport=transport or make_yandex_transport()))
        app.dependency_overrides[get_yandex_client] = lambda: yandex
        return client

    return make


@pytest.fixture(autouse=True)
def _files_in_tmp(tmp_path, monkeypatch) -> None:
    """Every sign-in copies the avatar and every deletion is journaled: never
    into /srv. A test's own media_root fixture sets the same directory."""
    from app.settings import settings

    monkeypatch.setattr(settings, "media_root", tmp_path)
    monkeypatch.setattr(settings, "deletions_journal", tmp_path / "deletions.log")


@pytest.fixture(autouse=True)
def _reset_rate_limits(monkeypatch) -> Generator[None]:
    """The limiters are process-wide; every test starts with empty counters.

    Their windows are aligned to the clock, so a test's requests could straddle a
    minute and pass the limit: the limiters' clock stands 30 s into a minute and an hour.
    """
    from app import rate_limit
    from app.rate_limit import contacts_limiter, events_limiter, login_limiter

    monkeypatch.setattr(rate_limit, "time", SimpleNamespace(time=lambda: 1_800_000_030.0))
    contacts_limiter.reset()
    login_limiter.reset()
    events_limiter.reset()
    yield
