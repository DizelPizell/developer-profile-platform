import pytest
from pydantic import ValidationError

from app.settings import Settings

_VALID = {
    "app_env": "test",
    "database_url": "postgresql+psycopg://u:p@localhost:5432/developer_platform_test",
    "github_client_id": "id",
    "github_client_secret": "secret",
    "github_callback_url": "http://localhost:8000/api/v1/auth/github/callback",
    "yandex_client_id": "id",
    "yandex_client_secret": "secret",
    "yandex_callback_url": "http://localhost:8000/api/v1/auth/yandex/callback",
    "frontend_url": "http://localhost:3000",
}


def _settings(**overrides) -> Settings:
    return Settings(_env_file=None, **{**_VALID, **overrides})


def test_valid_settings_load():
    s = _settings()
    assert s.app_env == "test"


def test_app_env_is_required(monkeypatch):
    monkeypatch.delenv("APP_ENV", raising=False)
    values = {k: v for k, v in _VALID.items() if k != "app_env"}
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **values)


def test_app_env_rejects_unknown_value():
    with pytest.raises(ValidationError):
        _settings(app_env="staging")


@pytest.mark.parametrize(
    "field",
    ["github_client_id", "github_client_secret", "yandex_client_id", "yandex_client_secret"],
)
def test_empty_oauth_credentials_rejected(field):
    with pytest.raises(ValidationError):
        _settings(**{field: ""})


@pytest.mark.parametrize("field", ["github_callback_url", "yandex_callback_url", "frontend_url"])
def test_invalid_url_rejected(field):
    with pytest.raises(ValidationError):
        _settings(**{field: "not-a-url"})


@pytest.mark.parametrize("ttl", [0, -1])
def test_session_ttl_must_be_positive(ttl):
    with pytest.raises(ValidationError):
        _settings(session_ttl_days=ttl)


def test_client_secret_hidden_in_repr():
    s = _settings(github_client_secret="super-secret-value")
    assert "super-secret-value" not in repr(s)
    assert s.github_client_secret.get_secret_value() == "super-secret-value"


@pytest.mark.parametrize(
    ("app_env", "expected"),
    [("development", False), ("test", True), ("production", True)],
)
def test_secure_cookies_off_only_in_development(app_env, expected):
    urls = _PRODUCTION if app_env == "production" else {}
    assert _settings(**{**urls, "app_env": app_env}).secure_cookies is expected


def test_repository_list_cache_seconds_default_and_minimum(monkeypatch):
    monkeypatch.delenv("GITHUB_REPOSITORY_LIST_CACHE_SECONDS", raising=False)

    assert _settings().github_repository_list_cache_seconds == 300
    assert (
        _settings(github_repository_list_cache_seconds=1).github_repository_list_cache_seconds == 1
    )
    with pytest.raises(ValidationError):
        _settings(github_repository_list_cache_seconds=0)


def test_manual_sync_cooldown_default_and_minimum(monkeypatch):
    monkeypatch.delenv("GITHUB_MANUAL_SYNC_COOLDOWN_SECONDS", raising=False)

    assert _settings().github_manual_sync_cooldown_seconds == 600
    assert _settings(github_manual_sync_cooldown_seconds=1).github_manual_sync_cooldown_seconds == 1
    with pytest.raises(ValidationError):
        _settings(github_manual_sync_cooldown_seconds=0)


_WORKER_ENV = (
    "GITHUB_WORKER_POLL_SECONDS",
    "GITHUB_WORKER_MAX_ATTEMPTS",
    "GITHUB_WORKER_RETRY_BASE_SECONDS",
    "GITHUB_WORKER_RETRY_MAX_SECONDS",
    "GITHUB_WORKER_STALE_SECONDS",
    "GITHUB_WORKER_RESERVE",
    "GITHUB_PERIODIC_SYNC_SECONDS",
    "GITHUB_PERIODIC_SYNC_BATCH",
)


def test_worker_defaults(monkeypatch):
    """ADR-009's starting values and ADR-018's reserve and periodic syncs."""
    for name in _WORKER_ENV:
        monkeypatch.delenv(name, raising=False)

    s = _settings()

    assert (
        s.github_worker_poll_seconds,
        s.github_worker_max_attempts,
        s.github_worker_retry_base_seconds,
        s.github_worker_retry_max_seconds,
        s.github_worker_stale_seconds,
        s.github_worker_reserve,
        s.github_periodic_sync_seconds,
        s.github_periodic_sync_batch,
    ) == (5, 5, 30, 1800, 600, 500, 86_400, 30)


@pytest.mark.parametrize(
    "overrides",
    [
        {"github_worker_poll_seconds": 0},
        {"github_worker_max_attempts": 0},
        {"github_worker_retry_base_seconds": 0},
        {"github_worker_stale_seconds": 0},
        {"github_worker_reserve": -1},
        {"github_worker_retry_base_seconds": 60, "github_worker_retry_max_seconds": 59},
        {"github_periodic_sync_seconds": 0},
        {"github_periodic_sync_batch": 0},
    ],
)
def test_worker_settings_rejected(overrides):
    with pytest.raises(ValidationError):
        _settings(**overrides)


def test_worker_settings_minimums():
    s = _settings(
        github_worker_poll_seconds=0.1,
        github_worker_max_attempts=1,
        github_worker_retry_base_seconds=60,
        github_worker_retry_max_seconds=60,
        github_worker_stale_seconds=1,
        github_worker_reserve=0,
    )

    assert (s.github_worker_max_attempts, s.github_worker_retry_max_seconds) == (1, 60)
    assert s.github_worker_reserve == 0


_PRODUCTION = {
    "app_env": "production",
    "frontend_url": "https://example.com",
    "github_callback_url": "https://example.com/api/v1/auth/github/callback",
    "yandex_callback_url": "https://example.com/api/v1/auth/yandex/callback",
    "worker_heartbeat_url": "https://hc.example/ping-id",
}


def test_production_accepts_one_https_origin():
    s = _settings(**_PRODUCTION)

    assert s.secure_cookies is True


@pytest.mark.parametrize(
    "overrides",
    [
        # ADR-0021: one https origin for the frontend and the API.
        {"frontend_url": "http://example.com"},
        {"github_callback_url": "http://example.com/api/v1/auth/github/callback"},
        {"github_callback_url": "https://api.example.com/api/v1/auth/github/callback"},
        {"github_callback_url": "https://example.com:8443/api/v1/auth/github/callback"},
        {"github_callback_url": "https://example.com/auth/github/callback"},
        {"yandex_callback_url": "https://api.example.com/api/v1/auth/yandex/callback"},
        {"yandex_callback_url": "https://example.com/api/v1/auth/github/callback"},
    ],
)
def test_production_rejects_another_origin_or_path(overrides):
    with pytest.raises(ValidationError):
        _settings(**{**_PRODUCTION, **overrides})


def test_only_production_requires_one_https_origin():
    # The local setup: two ports over http (the defaults of _VALID).
    assert _settings(app_env="development").frontend_url.scheme == "http"


def test_production_requires_the_worker_heartbeat():
    # ADR-0027: a dead worker would otherwise go unnoticed.
    with pytest.raises(ValidationError):
        _settings(**{**_PRODUCTION, "worker_heartbeat_url": ""})


def test_an_empty_worker_heartbeat_is_off_outside_production():
    assert _settings(worker_heartbeat_url="").worker_heartbeat_url is None
