"""Creates a user and a session for the e2e tests (step 8.2, ADR-0033).

    python -m app.identity.e2e_session <github_user_id> <github_login>

Prints {"token", "slug"} as JSON; the tests set the token as the session cookie.
The user is made as a first sign-in would make them, without the avatar copy.
Refused with APP_ENV=production: no HTTP route exists for this.
"""

import json
import sys

from sqlalchemy.orm import Session

from app.identity.service import create_session, get_or_create_user
from app.settings import settings


def run(db: Session, github_user_id: int, github_login: str) -> dict[str, str]:
    user, _ = get_or_create_user(db, github_user_id, github_login, None)
    token = create_session(db, user.id)
    slug = user.profile.slug
    db.commit()
    return {"token": token, "slug": slug}


def main(argv: list[str]) -> int:
    if settings.app_env == "production":
        print("e2e_session is refused with APP_ENV=production", file=sys.stderr)
        return 1
    if len(argv) != 2 or not argv[0].isdigit():
        print("usage: python -m app.identity.e2e_session <github_user_id> <github_login>")
        return 2
    from app.database import SessionLocal

    with SessionLocal() as db:
        print(json.dumps(run(db, int(argv[0]), argv[1])))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
