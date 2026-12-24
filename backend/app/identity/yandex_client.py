from collections.abc import Generator
from dataclasses import dataclass

import httpx

from app.errors import AppError

_TIMEOUT = httpx.Timeout(10.0)
# The column lengths of users.yandex_user_id and users.yandex_login.
_MAX_ID = 64
_MAX_LOGIN = 255


@dataclass(frozen=True)
class YandexUser:
    id: str
    login: str


def _unavailable(reason: str, yandex_status: int | None) -> AppError:
    # As in github_client: never the response body, URLs, code, state or tokens.
    return AppError(
        "YANDEX_UNAVAILABLE",
        "Yandex is unavailable",
        502,
        log_context={"reason": reason, "yandex_status": yandex_status},
    )


def _json_object(response: httpx.Response) -> dict:
    try:
        data = response.json()
    except ValueError as exc:
        raise _unavailable(type(exc).__name__, response.status_code) from None
    if not isinstance(data, dict):
        raise _unavailable("non_object_body", response.status_code)
    return data


class YandexOAuthClient:
    """Yandex ID, OAuth 2.0 with an authorization code (ADR-0036)."""

    def __init__(self, http_client: httpx.Client) -> None:
        self._client = http_client

    def _request(self, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return self._client.request(method, url, timeout=_TIMEOUT, **kwargs)
        except httpx.RequestError as exc:
            raise _unavailable(type(exc).__name__, None) from None

    def exchange_code(self, code: str, client_id: str, client_secret: str) -> str:
        response = self._request(
            "POST",
            "https://oauth.yandex.ru/token",
            data={
                "grant_type": "authorization_code",
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
            },
        )
        data = _json_object(response)
        # Read before the status: the error comes with a 4xx. The other codes
        # (invalid_client, …) are our setup, not the user's code.
        if data.get("error") in ("invalid_grant", "bad_verification_code"):
            raise AppError("OAUTH_CODE_INVALID", "Invalid or expired OAuth code", 400)
        access_token = data.get("access_token")
        if not response.is_success or not isinstance(access_token, str) or not access_token:
            raise _unavailable("missing_access_token", response.status_code)
        return access_token

    def get_user(self, access_token: str) -> YandexUser:
        """Only id and login, which Yandex gives with any permissions."""
        response = self._request(
            "GET",
            "https://login.yandex.ru/info",
            params={"format": "json"},
            headers={"Authorization": f"OAuth {access_token}"},
        )
        if not response.is_success:
            raise _unavailable("user_info_status", response.status_code)
        data = _json_object(response)
        user_id, login = data.get("id"), data.get("login")
        if not isinstance(user_id, str) or not 0 < len(user_id) <= _MAX_ID:
            raise _unavailable("invalid_user_id", response.status_code)
        if not isinstance(login, str) or not 0 < len(login) <= _MAX_LOGIN:
            raise _unavailable("invalid_login", response.status_code)
        return YandexUser(id=user_id, login=login)


def get_yandex_client() -> Generator[YandexOAuthClient]:
    with httpx.Client() as client:
        yield YandexOAuthClient(client)
