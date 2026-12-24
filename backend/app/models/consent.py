import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ConsentEvent(Base):
    """One consent event, only ever inserted (ADR-0030). The rows outlive the
    account: user_id becomes NULL, the GitHub or the Yandex pair (ADR-0036) ties
    them to the person for 3 years after ACCOUNT_DELETED."""

    __tablename__ = "consent_events"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('TERMS_ACCEPTED', 'DISTRIBUTION_GRANTED', 'DISTRIBUTION_REVOKED', "
            "'ACCOUNT_DELETED')",
            name="ck_consent_events_kind",
        ),
        CheckConstraint(
            "(text_version IS NOT NULL) = (kind IN ('TERMS_ACCEPTED', 'DISTRIBUTION_GRANTED'))",
            name="ck_consent_events_text_version",
        ),
        CheckConstraint(
            "(categories IS NOT NULL) = (kind = 'DISTRIBUTION_GRANTED') "
            "AND (restrictions IS NOT NULL) = (kind = 'DISTRIBUTION_GRANTED')",
            name="ck_consent_events_distribution",
        ),
        CheckConstraint(
            "(num_nonnulls(github_user_id, github_login) = 2 "
            "AND num_nonnulls(yandex_user_id, yandex_login) = 0) "
            "OR (num_nonnulls(github_user_id, github_login) = 0 "
            "AND num_nonnulls(yandex_user_id, yandex_login) = 2)",
            name="ck_consent_events_identity",
        ),
        # The current state: the latest event of a kind for a user.
        Index("ix_consent_events_user_kind", "user_id", "kind", "created_at"),
        # The 3-year purge groups a deleted account's rows by the GitHub or Yandex id.
        Index("ix_consent_events_github_user_id", "github_user_id"),
        Index("ix_consent_events_yandex_user_id", "yandex_user_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    github_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    github_login: Mapped[str | None] = mapped_column(String(255), nullable=True)
    yandex_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    yandex_login: Mapped[str | None] = mapped_column(String(255), nullable=True)
    kind: Mapped[str] = mapped_column(String(30), nullable=False)
    text_version: Mapped[str | None] = mapped_column(String(20), nullable=True)
    categories: Mapped[list[str] | None] = mapped_column(ARRAY(String(30)), nullable=True)
    restrictions: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    # Naive UTC from app.clock.utcnow, as every other timestamp of the schema.
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
