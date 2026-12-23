from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator
from pydantic_core import PydanticCustomError

from app.plain_text import plain_text

# ADR-0030, «Категории»; CATALOG is ADR-0035. The order is the order of the consent text.
Category = Literal[
    "DISPLAY_NAME",
    "HEADLINE",
    "GITHUB_LOGIN",
    "AVATAR",
    "BIO",
    "LOCATION",
    "LINKS",
    "EMAIL",
    "PHONE",
    "PROJECTS",
    "CATALOG",
]
CONDITIONS_MAX_LENGTH = 500


class NoRestrictions(BaseModel):
    """«Не устанавливаю ограничений»: said explicitly, never assumed (ч. 5 ст. 10.1)."""

    model_config = ConfigDict(extra="forbid")

    mode: Literal["NONE"]


class SetRestrictions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["SET"]
    no_transfer: bool = False
    no_processing: bool = False
    conditions: Annotated[str | None, plain_text(CONDITIONS_MAX_LENGTH, allow_newline=True)] = None

    @model_validator(mode="after")
    def _something_set(self) -> "SetRestrictions":
        if not (self.no_transfer or self.no_processing or self.conditions):
            raise PydanticCustomError("restrictions_empty", "Choose at least one restriction")
        return self


Restrictions = Annotated[NoRestrictions | SetRestrictions, Field(discriminator="mode")]


def _unique(categories: list[str]) -> list[str]:
    if len(set(categories)) != len(categories):
        raise PydanticCustomError("duplicate_category", "Categories must be unique")
    return categories


class TermsAcceptance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: str


class DistributionGrant(BaseModel):
    """The body of POST /profile/publish: the consent the client has shown."""

    model_config = ConfigDict(extra="forbid")

    version: str
    categories: Annotated[list[Category], AfterValidator(_unique)]
    restrictions: Restrictions


class OwnDistribution(BaseModel):
    """The owner's current consent, for the cabinet."""

    version: str
    categories: list[str]
    restrictions: Restrictions
    granted_at: datetime


class PublicDistribution(BaseModel):
    """The published conditions of distribution (ч. 10 ст. 10.1)."""

    restrictions: Restrictions
