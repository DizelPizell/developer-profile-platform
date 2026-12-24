import uuid
from typing import Literal

from pydantic import BaseModel


class MeResponse(BaseModel):
    id: uuid.UUID
    # DEVELOPER has github_login, RECRUITER has yandex_login (ADR-0036).
    kind: Literal["DEVELOPER", "RECRUITER"]
    github_login: str | None
    yandex_login: str | None
    email: str | None
    profile_slug: str | None
    # The current version of the terms of use (ADR-0030); false sends to the terms screen.
    terms_accepted: bool
