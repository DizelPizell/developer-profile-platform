import uuid

from pydantic import BaseModel


class MeResponse(BaseModel):
    id: uuid.UUID
    github_login: str
    email: str | None
    profile_slug: str | None
    # The current version of the terms of use (ADR-0030); false sends to the terms screen.
    terms_accepted: bool
