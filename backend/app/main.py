from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.access_log import install_access_log_filter
from app.analytics.router import router as analytics_router
from app.errors import UnhandledErrorMiddleware, register_error_handlers
from app.github.router import router as github_router
from app.identity.router import router as auth_router
from app.logging_config import configure_logging
from app.origin_check import OriginCheckMiddleware, origin_of
from app.profile.router import public_router as public_profile_router
from app.profile.router import router as profile_router
from app.profile.router import saved_router as saved_candidates_router
from app.profile.router import withdrawal_router as profile_withdrawal_router
from app.projects.router import featured_router as featured_projects_router
from app.projects.router import import_router as github_import_router
from app.projects.router import router as projects_router
from app.request_id import REQUEST_ID_HEADER, RequestIdMiddleware
from app.settings import settings  # validates config at startup

configure_logging()
install_access_log_filter()

frontend_origin = origin_of(settings.frontend_url)

app = FastAPI(title=settings.app_name)
register_error_handlers(app)

# Each add_middleware wraps the previous one, so this list runs innermost first.
# Request flow: RequestId -> CORS (answers preflight) -> Origin check -> 500 catcher -> routes.
app.add_middleware(UnhandledErrorMiddleware)
app.add_middleware(OriginCheckMiddleware, allowed_origin=frontend_origin)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_origin],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
    expose_headers=[REQUEST_ID_HEADER],
)
app.add_middleware(RequestIdMiddleware)

app.include_router(auth_router, prefix="/api/v1")
app.include_router(profile_router, prefix="/api/v1")
app.include_router(profile_withdrawal_router, prefix="/api/v1")
app.include_router(public_profile_router, prefix="/api/v1")
app.include_router(saved_candidates_router, prefix="/api/v1")
app.include_router(projects_router, prefix="/api/v1")
app.include_router(featured_projects_router, prefix="/api/v1")
app.include_router(github_router, prefix="/api/v1")
app.include_router(github_import_router, prefix="/api/v1")
app.include_router(analytics_router, prefix="/api/v1")


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


if settings.app_env == "development":
    # Nginx serves /media/ everywhere else (ADR-0022).
    app.mount("/media", StaticFiles(directory=settings.media_root, check_dir=False), name="media")
