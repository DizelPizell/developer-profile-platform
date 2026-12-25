\# Developer Profile Platform



\## Project



Developer Professional Profile Platform.



Core principle:



> Не рассказывай, что ты умеешь. Покажи.



The platform allows developers to create professional profiles backed by real projects, GitHub evidence, live demos, architecture and technical information.



V1 is NOT a LinkedIn or HeadHunter clone.



V1 focuses on:

\- developer profiles

\- projects

\- featured projects

\- public profiles

\- GitHub integration

\- live demos

\- technical project workspace

\- analytics



Recruiter search, vacancies, matching and messaging are not part of V1. The v2 release is the public developer catalog only (docs/release/v2/scope/scope-v2.md); recruiter accounts are v2.1 (docs/release/v2.1/scope/scope-v2.1.md), vacancies v2.2, messaging and matching later.



\---



\## Product principle



We do not assign artificial developer scores or rankings.



Evidence is more important than scores.



Do not invent:

\- skill scores

\- developer ratings

\- contribution percentages

\- quality scores

\- arbitrary rankings



GitHub data and developer-provided context must remain distinguishable.



\---



\## Architecture



Architecture style:



Modular monolith.



Backend:

\- Python

\- FastAPI

\- SQLAlchemy 2

\- PostgreSQL

\- Alembic

\- pytest



Frontend:

\- Next.js

\- TypeScript

\- Tailwind CSS

\- shadcn/ui

\- Vitest

\- React Testing Library

\- Playwright



Infrastructure:

\- Docker

\- Docker Compose

\- GitHub Actions

\- Nginx



Storage:

\- a named Docker volume on the host (media), written by the backend and served by Nginx under /media/ — not S3 and not MinIO in V1 (MinIO CE is no longer shipped). See ADR-0022-media-on-host-volume.md; S3 returns with a second host, a full disk or a CDN



External integration:

\- GitHub API



Redis, Kafka and Kubernetes are NOT part of V1 unless a concrete requirement appears. Kafka and an Outbox pattern were evaluated for GitHub synchronization and explicitly rejected for V1 — see docs/release/v1/adr/0008-no-kafka-v1.md.



Do not introduce new infrastructure technologies without explaining the problem they solve.



\---



\## Backend architecture



Use a modular monolith.



Logical flow:



HTTP

↓

API / Controller

↓

Application / Use Case

↓

Domain

↓

Repository

↓

Infrastructure



Do not over-engineer Clean Architecture.



Avoid unnecessary abstractions and interfaces.



Do not create abstractions only for theoretical purity.



\---



\## Domain contexts



Main bounded contexts:



\- Identity

\- Profile

\- Projects

\- GitHub

\- Analytics

\- Files



Main aggregate roots:



\- User

\- Profile

\- Project

\- Analytics



\---



\## Important business rules



\### Profile



Each User has exactly one Profile.



Profile has a unique public slug.



Profile lifecycle:



PRIVATE

PUBLISHED

Unpublishing a profile returns it to PRIVATE. There is no separate UNPUBLISHED state in V1. See docs/release/v1/adr/0005-project-lifecycle-visibility.md.



\### Project



Project lifecycle:



DRAFT

PUBLISHED

ARCHIVED

Project visibility (a separate concept from lifecycle):



PUBLIC

PRIVATE

Lifecycle describes whether the project is being prepared, published or archived. Visibility describes whether a published project is publicly exposed. Invalid combinations must be rejected in the domain layer. See docs/release/v1/adr/0005-project-lifecycle-visibility.md.



A Project does not require GitHub.



A Project does not require a Demo.



Projects may represent:

\- commercial work

\- freelance work

\- educational projects

\- open-source projects

\- NDA work



\### Featured projects



A profile can have a maximum of 3 featured projects.



This is a backend business invariant, not only a frontend limitation.



\### GitHub



GitHub is the source of truth for technical repository data.



Developer is the source of truth for:

\- role

\- contribution

\- business context

\- problem

\- results

\- screenshots

\- demo URL



Never infer contribution percentages from commits.



Never calculate artificial skill scores from GitHub activity.



GitHub repository import is NOT the same thing as a Project.



Import creates an imported project which the developer can enrich with context.



GitHub sync must be idempotent.



GitHub synchronization is asynchronous but does not use Kafka, Outbox or Redis in V1. The worker is a separate process using PostgreSQL polling and SKIP LOCKED. See docs/release/v1/adr/0008-no-kafka-v1.md and docs/release/v1/adr/0009-sync-worker-skip-locked.md.



GitHub Evidence V1 scope (snapshot data vs history data, and reconciliation rules) is defined in docs/release/v1/adr/0010-github-evidence-model.md.

ADR-010 is narrowed for V1 by ADR-018: contributors, commits, README and the file tree are deferred (not fetched or stored in V1); only repository metadata and languages are synced.

GitHub V1 decisions: docs/release/v1/adr/0016-github-public-only.md (public data only, app credentials, no user token), docs/release/v1/adr/0017-repository-linking.md (shared repositories, linking, import, relation), docs/release/v1/adr/0018-github-sync-v1.md (sync scope and schedule), docs/release/v1/adr/0019-public-github-on-cards.md (what is shown publicly).



GitHub tokens must never be stored as plaintext.



\---



\## API



API prefix:



`/api/v1`



API style:



REST.



JSON request/response bodies.



Use explicit DTOs.



Never expose database entities directly through public endpoints.



Public DTOs must be whitelisted.



Never expose:

\- password hashes

\- session secrets

\- GitHub access tokens

\- private settings

\- internal database fields



Error format:



```json

{

&#x20; "error": {

&#x20;   "code": "VALIDATION\_ERROR",

&#x20;   "message": "Invalid request",

&#x20;   "details": {},

&#x20;   "request\_id": "uuid"

&#x20; }

}

API contract is defined in:



/docs/api/



OpenAPI is the source of truth for the API contract.



Do not silently change API behavior without updating the contract.



Database



PostgreSQL is the primary database.



Use SQLAlchemy 2.



Use Alembic migrations.



Do not modify production schema manually.



Every schema change must have a migration.



Security



Authentication:



HTTP-only cookies

Secure cookies in production

SameSite policy

CSRF protection

GitHub OAuth — the only login mechanism in V1 (ADR-012); recruiters sign in with Yandex ID from v2.1 (ADR-0036); sessions stored server-side in auth_sessions table with token_hash only



Authorization must be checked on the backend.



Never trust frontend authorization.



Every resource owned by a user must have an ownership check.



Never log secrets or access tokens.



Validate all external input.



Analytics



Analytics is a non-critical subsystem.



If analytics fails, the main user operation must continue.



Never block navigation because analytics failed.



Do not make analytics unnecessarily invasive.



Development workflow



Before implementing a non-trivial feature:



Understand the requirement.

Check existing architecture.

Check API contract.

Check database model.

Identify affected domains.

Propose implementation plan.

Explain important trade-offs.

Wait for approval when the decision is architectural or irreversible.

Implement.

Add tests.

Run validation.

Review the diff.

Update documentation if necessary.

How Claude should work



Do NOT immediately generate code for a large task.



First analyze.



For non-trivial tasks provide:



Understanding



What you understand from the requirement.



Impact



Which parts of the system are affected.



Plan



Concrete implementation steps.



Risks



Potential problems or trade-offs.



Decision



What approach you recommend and why.



Then implement after approval.



For small, obvious tasks implementation can proceed directly.



Challenge the developer



Do not blindly agree with the developer.



If a proposed solution is:



over-engineered

insecure

inconsistent with architecture

unnecessarily expensive

difficult to maintain

premature

solving a problem that does not exist



say so clearly.



Explain the alternative.



The goal is not to make the developer feel correct.



The goal is to build a maintainable production-oriented system.



Teaching mode



The developer is using this project to learn software engineering and Tech Lead practices.



When making important decisions, explain:



why the decision is needed

what alternatives exist

why one option is preferred

what trade-offs exist

what would change the decision later



Do not explain every trivial line of code.



Focus explanations on engineering decisions.



Git



Use Conventional Commits.



Examples:



feat(auth): add user registration



fix(profile): validate public slug



test(auth): add registration tests



docs(api): update profile contract



Do not create meaningless commits.



Keep commits focused and logically grouped.



Quality



Definition of Done:



implementation complete

validation implemented

tests added

error handling implemented

security considered

documentation updated when required

lint passes

tests pass

API contract remains consistent

migration exists for schema changes

code has been reviewed



"Works on my machine" is not Definition of Done.



Current development stage



The repository has completed Phase 3 (projects). Phase 5 (GitHub repositories) is done, ahead of Phase 4: steps 5.1–5.6. Phase 6 (GitHub sync) is done in the backend: steps 6.1–6.7, with F-GH1.5, F-GH1.6 and F-GH2 in the frontend. Contacts are done: the backend (C.1) and the frontend (C.2).

V1 was narrowed by the owner on 2026-11-04 (PRD "V1 scope", docs/release/v1/scope/scope-v1.md), and this wins over the "V1 focuses on" list above: analytics is V1.1, right after the launch; the technical project workspace and experience, skills and education are after V1; minimal contacts are in V1.



Completed:



backend Phase 0: Docker Compose with PostgreSQL 17, FastAPI skeleton, settings, Dockerfile, CI (ruff lint, ruff format check, pytest)

backend Phase 1: GitHub OAuth login, server-side sessions, logout, current user (ADR-012); profile editing and publication, Origin check and CORS (ADR-013)

backend Phase 2: public profile endpoint with a whitelisted DTO (ADR-013)

backend Phase 3: projects, technologies and featured projects — models and migration, cabinet API, public projects in the profile response (ADR-015)

frontend F1–F6: Next.js skeleton, sign-in, cabinet, public page /u/[slug], projects cabinet, project blocks on the public page (ADR-014, ADR-015; manual checks against the backend pending)

backend Phase 5 step 5.1: github_repositories and project_repositories models and migration; the database holds "one repository per project" and "a user links a repository to at most one of their projects" (ADR-017)

backend Phase 5 steps 5.2–5.4: the GitHub API client with app credentials and the per-user request budget (ADR-016, ADR-018); the repository list with its in-memory page cache; linking and unlinking a project with the relation check (ADR-017)

backend Phase 5 step 5.5: import of a repository as a DRAFT + PRIVATE project linked to it, in one transaction (ADR-017)

backend Phase 5 step 5.6: the linked repository (github: null or full_name and html_url) in the items of GET /projects, in one batched query (ADR-017)

frontend F-GH1.1: the API client and types for the GitHub endpoints, with whitelist readers for GitHub data and typed GitHub error codes

frontend F-GH1.2: the repository page /me/repositories (list, paging, import, the link dialog, the GitHub error states with the countdown) and «Проект создан» in the project form (manual check against the backend pending)

frontend F-GH1.3 (with the former F-GH1.4): the repository block in the project form (link by name, replace, unlink, the GitHub error states with the countdown), the GitHub label on «Мои проекты» and the login note

backend Phase 6 step 6.1: the sync tables github_sync_jobs and github_sync_category_status, schema and migration only; links made before it have no job and stay NOT_SYNCED (ADR-018)

backend Phase 6 step 6.2: a sync job queued with each link and import (their metadata read recorded as a metadata success), POST /integrations/github/repositories/{id}/sync with the 10-minute pause per repository and 7 requests charged to the user, and github.sync in ProjectResponse (ADR-018); jobs stay QUEUED until the worker (6.3)

backend Phase 6 step 6.3: the worker core — claim with SKIP LOCKED, the outcome fenced by the attempt, retries with backoff, the watchdog, rate limits without an attempt, the reserve of 500, the startup credential check, the loop with graceful stop; one worker process; no GitHub processor or entry point yet, so jobs still stay QUEUED (ADR-009, ADR-018)

backend Phase 6 step 6.4: the processor — metadata by id and languages, each in its own short transaction with its category status, the relation of every link recomputed from up to 5 contributor pages; python -m app.github.worker, run by hand until 6.6 (ADR-018)

frontend F-GH1.5: the sync status, the language chips with shares and the data date in the project form, «Обновить данные» with the pause, and polling every 5 seconds while a job is active (visible tab only, at most 2 minutes)

frontend F-GH1.6: one warning for an unavailable repository, without the failed sync message, announced from its own live region

backend Phase 6 step 6.5: periodic syncs queued in the worker's iteration (at most once a minute, 30 jobs at a time, repositories of PUBLISHED projects with no job in 24 hours, nothing during a hold), the two-404 rule with unavailable_since keeping its first date (ADR-018)

backend Phase 6 step 6.6: the github-worker service in Compose on the backend image, always on, updated only with the whole stack (docker compose up -d --build), and a CI workflow that checks it (ADR-018)

backend Phase 6 step 6.7: the nullable github object on public project cards with its ten-field whitelist, null without a link, without a success of every category, for an unavailable repository or a lost relation; one batched query, no GitHub call, no cache (ADR-019)

frontend F-GH2: the GitHub block on public project cards and rows, server rendered, with the date as a day in UTC; a wrong github object hides only the block, with one log line per project (ADR-019)

backend C.1: contacts of the profile — the profile_contacts table and migration; contacts in PATCH /profile, replaced whole under the profile lock, normalized per type with links built by the server; contacts in both profile responses, EMAIL and PHONE public without values; GET /public/profiles/{slug}/contacts?type=EMAIL|PHONE with Cache-Control: no-store, no rate limit until 8.3 (ADR-020)

frontend C.2: the «Контакты» section of the public page with the hero button, links rendered only after a check by type, email and phone requested on a click by one client component that gets the type and the slug; the contacts block in the profile form, the list sent whole and only when it changed, server errors placed by the index of the sent list (ADR-020)

deployment Phase 9 step 9.1: the production topology ADR — one origin behind Nginx (/api/v1/* → FastAPI, the rest → Next.js, SSR to the API on the internal network), TLS on Nginx with Let's Encrypt, X-Forwarded-For replaced by Nginx and trusted only from it, only Nginx on 80/443, one host with Compose; documents only, no code (ADR-0021)

deployment Phase 9 step 9.2: the frontend image (Next.js standalone, built for one address), the nginx image (one origin, 80 → https except the ACME challenge, HSTS, X-Forwarded-For replaced, other hosts dropped, a self-signed certificate until Let's Encrypt issues one, reload every 6 hours), the certbot service, docker-compose.prod.yml with a fixed Nginx address that uvicorn trusts through FORWARDED_ALLOW_IPS, DEPLOY.md and CI checks of both images (ADR-0021)

deployment Phase 9 step 9.3: the production Compose — no published ports but Nginx's, rotated json-file logs on every service, COMPOSE_FILE in the server .env, secrets in .env (mode 600, not Compose secrets; env_file only on backend, migrate and github-worker), Settings with APP_ENV=production requiring an https FRONTEND_URL and GITHUB_CALLBACK_URL on the same origin, check_compose.py --production in CI, DEPLOY.md with the server, secret rotation, updates and rollback (ADR-0021)

Phase 4 step 4.0: the media and demo ADRs — screenshots in a host volume served by Nginx, uploaded through the backend and re-encoded to WebP with Pillow, at most 6 per project, files removed after commit with a manual sweep command (ADR-0022); the demo as a link with a preview, no iframe and no backend request to the demo URL, demo_url as a column of projects (ADR-0023)

Phase 4 step 4.1: demo_url on projects — a nullable column with a coarse CHECK, set and cleared through POST and PATCH /projects, returned in ProjectResponse only (not on public cards); the URL rule shared with OTHER contacts in app/urls.py (ADR-0023)

Phase 4 step 4.2a: screenshots in the backend — app/media (the volume writer and the Pillow re-encoding to WebP, at most 5 MB and 40 Mpx, EXIF dropped, orientation applied), python-multipart, project_screenshots (at most 6, deferrable unique position), upload, caption, delete and POST reorder returning the list, screenshots in ProjectResponse, files deleted after the commit with the screenshot or the project, /media from FastAPI only in development, the volume directory in the backend image and the media volume in the dev Compose (ADR-0022)

Phase 4 step 4.2b: media in production — the media volume read-only in Nginx, location /media/ serving only keys shaped projects/<uuid>/<uuid>.webp with immutable caching, nosniff and HSTS repeated, 6 MB only on the upload path, python -m app.media.sweep [--dry-run] for files without a row older than a day, check_compose.py checks of the volume and check_nginx.sh in CI answering real requests with curl (ADR-0022)

Phase 4 step 4.3: the public project page in the backend — GET /public/profiles/{slug}/projects/{id} with a whitelisted PublicProjectPage (the project fields, technologies, demo_url, screenshots without ids, the same github object as the cards, the owner for the link back), one 404 for a private profile, another user's project, a project not PUBLISHED + PUBLIC or a malformed id, five queries, no GitHub call; the ADR-019 field list corrected (ADR-019, ADR-0022, ADR-0023)


Phase 4 step 4.4: the mockups project-page.png (the public project page: demo with and without screenshots, screenshots only, neither, 375 px, the 404, links from the profile) and project-media.png (the «Демо и скриншоты» form block in its states and the error texts), drawn as HTML in docs/frontend/mockups/src and rendered to PNG; the screens in DESIGN.md and steps 4.5 and 4.6 in FRONTEND_PLAN.md; documents only, no code



Phase 4 step 4.5: the demo link and screenshots in the project form — demo_url as a form field, the screenshot block (upload with size and type checked first, captions, ▲▼ order, delete behind a dialog, every answer replacing the list only), thumbnails only through mediaUrl, apiFetch with FormData, the link to the public page in the top panel



Phase 4 step 4.6: the public project page /u/{slug}/projects/{id} — getPublicProject with a whitelist reader (a demo link that is not http or https, a screenshot outside /media/ or with a wrong size and a wrong github object left out with one log line each), the address checked before the API is asked with a 308 to lowercase, one API call per request through perRequest, the demo first with the first screenshot as its preview, the gallery as links to the files, the four texts, the GitHub card block, its own 404 without links and the error screen; the project titles on the profile link to it

Step 8.3: rate limits per IP in the backend process (app/rate_limit.py) — revealing a contact 10 a minute and 50 an hour with 429 RATE_LIMITED and Retry-After; login and callback 20 a minute together, a redirect to /login?error=RATE_LIMITED with its text on the login screen; counters reset on restart, one uvicorn process assumed (ADR-0024)

Step 8.4: security review — Nginx adds X-Frame-Options DENY, CSP frame-ancestors 'none', nosniff and Referrer-Policy to every answer on 443, repeated for /media/ and checked by check_nginx.sh (ADR-0021); at most 2 screenshots re-encoded at once (ADR-0022); next 16.4.6; the rest of the review needed no changes (scope-v1.md)



Step 9.4: CI/CD — every check runs on every pull request (no paths filter on pull_request, older runs cancelled), the backend image built in CI; ./deploy.sh run by hand on the server: origin/main or a commit, stops on a migration without --with-migrations, waits for /api/v1/health and / through Nginx, --rollback to the commit before the last deploy; shellcheck and check_deploy.sh in CI; main protected with required checks in the GitHub settings (ADR-0025)



Step 9.5: backups — a backup service in the production Compose (postgres:17-alpine with restic): pg_dump and the media volume to a restic repository off the host at start and once a day, 7 daily, 4 weekly, 6 monthly kept, restic check on Mondays; the restore service only by hand (profile restore), the database dropped and created from the dump; deploy.sh backs up before an update with a migration, no --with-migrations; check_backup.sh in CI backs up and restores a throwaway database and volume (ADR-0026)



Step 9.6: monitoring — an external prober of /api/v1/health, / and the certificate set up by the owner; dead-man's switches at an external service: the worker pings WORKER_HEARTBEAT_URL after a good iteration at most every 5 minutes (required with APP_ENV=production), backup/daily.sh pings BACKUP_HEARTBEAT_URL after the backup and DISK_HEARTBEAT_URL with /fail at 80% disk used; check_backup.sh checks the pings in CI (ADR-0027)



Step 9.7a: account deletion in the backend — DELETE /auth/me deletes the user with the database's cascades (profile, contacts, projects, screenshots, links, sessions), the files after the commit, clears the cookie; shared github_repositories stay; a WARNING line account deleted user_id=… and python -m app.identity.delete_user to delete accounts again after a restore (DEPLOY.md); expired sessions of every user deleted at each sign-in (ADR-0028)



Step 9.7b: account deletion and the data policy in the frontend — «Удаление аккаунта» under the profile form (an AlertDialog that asks for the GitHub login, DELETE /auth/me once, then /login, a link to revoke the app in GitHub), /privacy as a static draft of the data policy from the system's facts with the operator and the address as placeholders, a footer link on every page and links from the login note and the deletion section



Step 9.8a: the launch checklist «Запуск V1» in DEPLOY.md — the conditions (the lawyer, /privacy filled, main protected, the OAuth App, a real restore, an alert received), the order, a walk through the product on production with a test account deleted at the end, the tag v1.0.0, what to do after; connect_timeout of 5 seconds on database connections; 8.1, 8.2, 8.5, the repository README and the project goals left out of the launch (scope-v1.md)



Phase 7 step 7.0: the analytics ADR — anonymous daily counters per profile, project and event type in analytics_daily_counts, no IP, User-Agent, referrer, cookie or visitor id, so no consent and no retention; events only from the browser by fetch with keepalive to POST /analytics/events (202 counted or dropped, 60 a minute per IP, the owner's own views dropped), no views counted in SSR; the funnel as totals per stage; /privacy changed with 7.3; documents only, no code (ADR-0029)



Phase 7 step 7.1: event ingestion in the backend — app/analytics, the analytics_daily_counts table and migration (CHECK of project_id by type, UNIQUE NULLS NOT DISTINCT, cascade from profiles and projects), POST /analytics/events with an upsert of today's UTC counter, the same 202 for counted and dropped events (profile not PUBLISHED, project not PUBLISHED + PUBLIC on it, project_id not fitting the type, the owner's session), events_limiter 60 a minute per IP (ADR-0029, ADR-0024)



Phase 7 step 7.2: analytics reading in the backend — GET /analytics/profile (totals of the five counters and every own project in the order of GET /projects, zeros included) and GET /analytics/projects/{id} (every UTC day of the period with zeros, any lifecycle state, 404 for another user's project), owner only, days=7|30|90 with 30 by default, one grouped query each; the funnel is the stages of totals, no separate field (ADR-0029)



Phase 7 step 7.3: events sent from the public pages — trackEvent (apiFetch with keepalive, never awaited, errors swallowed) and one AnalyticsTracker client component per page: PROFILE_VIEW or PROJECT_VIEW after the mount, guarded against the Strict Mode double effect; one document listener for click and middle-button auxclick counting a link or button inside data-analytics="<type>", the project from the nearest data-analytics-project or the page; the demo button, the header GitHub button, the repository link of the GitHub block, contact links and the reveal buttons marked; /privacy describes the daily counters; checked in Chromium, Firefox not yet (ADR-0029)



Phase 7 step 7.4a: the mockup analytics.png (the screen /me/analytics as the third cabinet tab: the period 7, 30 or 90 days, the funnel as four numbers without percentages, every own project in the API order, one project opened by day with a bar chart of views on bg and «Таблица по дням», 375 px, 90 days, no events, loading and errors), drawn as HTML in docs/frontend/mockups/src and rendered to PNG; the screen in DESIGN.md and step 7.4 in FRONTEND_PLAN.md; documents only, no code



Phase 7 step 7.4b: the analytics screen /me/analytics — the third cabinet tab «Аналитика»; getProfileAnalytics and getProjectAnalytics with a shape check; the period 7, 30 or 90 days kept on screen until the answer, buttons disabled meanwhile, an answer read after an abort dropped; the funnel as four sums without percentages; every own project in the API order with the badge of «Мои проекты»; «По дням» opens one project at a time with a chart of views from div bars (hover tooltip, hidden from screen readers) and «Таблица по дням»; UTC days split as text, never through Date; the table becomes rows under 1024 px and the funnel 2×2 under 768 px; the backend title of the profile analytics nullable for a draft without a title (it answered 500)



Step 9.9a: the legal part in documents, from the lawyer's answers of 2026-12-03 — publication by a consent to distribution with categories (display name, headline and GitHub login required) and restrictions (NONE or SET), the terms accepted after the first sign-in, consent_events append-only and kept 3 years after the account is deleted (ADR-0030); the host and backups in Russia, restic snapshots for 30 days (--keep-within 30d), access logs without IP, a deletion journal outside the database replayed after restore (ADR-0031); the avatar copied into media at sign-in (ADR-0032); ADR-0020, 0021, 0026 and 0028 partially replaced; documents only, no code



Step 9.9b: consents in the backend — consent_events (only inserted, user_id SET NULL on account deletion, kept 3 years after ACCOUNT_DELETED and purged at each sign-in by github_user_id); POST /auth/me/terms and terms_accepted in GET /auth/me; require_terms on the profile, projects and GitHub routers answering 403 TERMS_NOT_ACCEPTED to any change before the current terms; POST /profile/publish with {version, categories, restrictions} (409 CONSENT_VERSION_OUTDATED, 422 CONSENT_CATEGORIES_REQUIRED), unpublish as the withdrawal; every public answer filtered by the categories in app/consent/public.py with a test holding the field lists to the DTOs, a PUBLISHED profile without a consent answering 404; distribution in both profile responses; python -m app.profile.remove_contact and the complaint procedure in DEPLOY.md (ADR-0030)



Step 9.9c: the avatar, backups, the deletions journal and logs — the avatar copied at each sign-in after the session commit (only avatars.githubusercontent.com, 5 seconds, 1 MB, WebP at most 256 px) to avatars/<uuid>/<uuid>.webp in github_accounts.avatar_key (migration), avatar_url in the API is /media/… or null, never GitHub's address, a failed copy keeps the old one; Nginx serves avatars/ like screenshots; the file deleted with the account and swept by app.media.sweep; restic forget --keep-within 30d; deletions.log in the deletions volume (flock), written after each deletion, backed up, never rolled back by restore and taken from the latest snapshot only when empty; delete_user --from-journal run by migrate at every up after the migrations; Nginx access log without IP and query string, uvicorn --no-access-log; the frontend loads the avatar through mediaUrl; checks in check_nginx.sh, check_backup.sh and check_compose.py (ADR-0031, ADR-0032)



Step 9.9d: the mockups terms.png (the terms of use as a layer of the cabinet over every /me/* until terms_accepted, a new version with the withdrawal for a published profile, 375 px, 409 and errors) and consent.png (the publish dialog with ten categories, the three required ones locked and the optional ones unticked, the conditions with no default and at least one item, the cabinet block «Согласие на распространение» with change and withdrawal, «Скрыть» moved out of the form, «Не публикуется» on fields and contacts, the note in «Мои проекты», «Условия распространения» on the public profile as a required field), drawn as HTML in docs/frontend/mockups/src; the screens in DESIGN.md and step 9.9 in FRONTEND_PLAN.md, written in Russian; documents only, no code. Found: POST /profile/unpublish is under require_terms, so a withdrawal needs the new terms; to fix in the backend before 9.9e



Step 9.9e-1: the terms of use in the frontend — the drafts src/legal/terms-v1.md and distribution-v1.md with placeholders for the operator, rendered by LegalText (headings, lists and paragraphs only, anything else throws), versions held to the backend constants by a test; the static pages /terms and /consent/[version], links in the footer and the login note; TermsGate in app/me/layout.tsx over every /me/*: the page is not mounted until GET /auth/me says terms_accepted, 403 TERMS_NOT_ACCEPTED of any request is caught once in apiFetch and asks /auth/me again; sign-out, account deletion and the withdrawal of the consent work from the screen without accepting (ADR-0030)



Step 9.9e-2: the consent in the cabinet — ConsentDialog for «Публикация профиля» and «Изменить согласие» (the required categories locked, nothing optional ticked, no conditions by default, the version shown is sent), publishProfile(grant); ConsentBlock under the profile form with the categories, the conditions, the date and the withdrawal, /me#consent scrolls to it; «Скрыть» gone from the form; «Не публикуется» on fields and contacts outside the consent, the note in «Мои проекты» and in the project form without PROJECTS; «Отображаемое имя»; distribution.granted_at sent with the UTC offset by the backend (ADR-0030)



Step 9.9e-3: the public part — «Условия распространения» as the last section of /u/{slug} from distribution.restrictions; the field is required, a missing or wrong one (SET with nothing set included) gives the error screen, never a page without conditions; /privacy rewritten by ADR-0031: the data, basis, place and term of each purpose, what stays after the account is deleted (backups 30 days, consent records 3 years); the same in the deletion dialog; the mark of SectionHeading wraps under a title that leaves it no room (ADR-0030, ADR-0031)



Step 8.2: e2e on Playwright — python -m app.identity.e2e_session (refused with APP_ENV=production) gives a session to the tests, no test route and no GitHub; frontend/e2e with terms, profile and consent, project with demo and screenshot, the featured limit, real 404 and 308, analytics views, account deletion; Chromium and Firefox; the e2e job in frontend.yml (ADR-0033); it passes in CI, so the keepalive events of 7.3 are checked in Firefox too



Step 8.5 (logs, types and performance): app/logging_config.py with one format, time LEVEL logger: message, from INFO, in the API, the worker and the commands (the API process wrote bare lines and lost INFO); httpx at WARNING; the logger calls checked for tokens, IPs and contacts; GET /health in openapi.yaml and a test that the app's routes and the document's match; reading the logs in DEPLOY.md; performance measured on 2026-12-23 (5000 profiles, 25 thousand projects, up to 4.6 million sync jobs): 3–8 queries per page, p50 up to 15 ms, no N+1, no new indexes; the periodic sync enqueue no longer reads the whole job history; parallel load and a slow disk not checked



v1.2 step R.0: the v1.2 scope and the README ADR — the README as a sync category, stored as Markdown up to 100 000 bytes, rendered by React without HTML and without loading images; documents only (ADR-0034)



v1.2 step R.1: the README in the backend — migration b4d2f7a91c38 (readme_markdown, readme_html_url, readme in the category CHECK); GitHubApiClient.get_readme (404 is no README, over the limit only the link, bad content GITHUB_UNAVAILABLE); the readme category after languages, its 404 outside the rule of two; REQUIRED_SYNC_CATEGORIES (metadata, languages) for the public github object and the cabinet date; MANUAL_SYNC_COST and the minimum of GITHUB_USER_REQUESTS_PER_HOUR 7 → 8; readme on PublicProjectPage only, null beside a null github (ADR-0034)



v1.2 step R.2: the mockup project-readme.png (the README section last on the project page, after «Данные GitHub»: images and badges as links, relative links to GitHub, javascript: as text, code and tables scrolled inside, over the limit only the link, no section without a README, 375 px), drawn as HTML in docs/frontend/mockups/src; the README section in DESIGN.md and step R.3 in FRONTEND_PLAN.md; documents only, no code



v1.2 step R.3: the README section in the frontend — react-markdown and remark-gfm in a server component (next build passes); readPublicReadme (a wrong object hides only the section, one log line); ReadmeSection last on /u/{slug}/projects/{id}: the author's HTML skipped, headings shifted under the section, images replaced before React by links (a badge becomes its link's text), every URL through readmeUrl (http and https, relative ones on GitHub from html_url, anchors and other schemes as text), over the limit only the link; checked in the browser against a mock API and by hand against the real backend and GitHub (ADR-0034)

v1.2 step R.3a: fixes from the manual check of R.3 — an empty README (zero bytes or only whitespace) is no README; GitHub answers with resets at most a minute apart are one rate-limit window, as /readme has its own core counter with a reset a second later and the reserve of 500 watched only it (ADR-0034)



v2 step K.0: V1 and v1.2 closed in the documents without a launch (the owner's decision of 2026-12-22: no lawyer to consult), the v2 scope and the catalog ADR; documents only, no code (ADR-0035)



v2 step K.1: the catalog in the backend — the consent category CATALOG (needs PROJECTS, else 422 CONSENT_CATEGORIES_REQUIRED), version 2 of the consent text (distribution-v2.md, the versions raised on both sides); GET /public/profiles in app/profile/catalog.py: PUBLISHED profiles whose consent in force has CATALOG and PROJECTS, with a PUBLISHED + PUBLIC project, newest accounts first, 20 per page; technology (up to 3 different, all of them), q (display_name or headline only), page; blank q or technology is 422, so the frontend leaves them out; CatalogCard filtered by CARD_FIELDS, without contacts; a constant number of queries; no migration: EXPLAIN on 5000 test profiles needed no index (ADR-0035)



v2 step K.2: the mockup catalog.png (/developers: a GET form with name or headline and a free-text technology, the technologies of the cards as links that add a filter, no list endpoint; up to 6 chips per project with the selected ones always shown; empty states and errors; 375 px; the category «Каталог» on its own row of the consent dialog, disabled without «Проекты» and never ticked by «Отметить все заполненные»; the «Каталог» row of the consent block; the link in the footer), drawn as HTML in docs/frontend/mockups/src; the screens in DESIGN.md and step K.3 in FRONTEND_PLAN.md; documents only, no code (ADR-0035)



v2 step K.3: the catalog in the frontend — /developers rendered on the server from the address (q, technology, page), a plain GET form that works without JavaScript, technology chips as links, up to 6 per project with the selected ones always shown, the empty states, 422 as a message under the form and error.tsx for the rest; getCatalog with a whitelist reader; CATALOG on its own row of the consent dialog (needs PROJECTS, never ticked by «Отметить все заполненные») and of the consent block; the footer link and /privacy (ADR-0035)




v2 step K.4: e2e of the catalog (frontend/e2e/catalog.spec.ts: not found without CATALOG, found by name and technology after «Изменить согласие», gone after the withdrawal); UC-E6 in usecases.md, ADR-0035 accepted, the v2 scope closed without a launch (ADR-0035)



v2.1 step A.0: the v2.1 scope and two ADRs — recruiters sign in with Yandex ID, only its id and login kept, users.kind DEVELOPER or RECRUITER in the same table, 403 ACCOUNT_KIND_NOT_ALLOWED on the other kind's routes, terms version 2 (ADR-0036); a saved candidate is a link to an open profile without a copy, notes or scores, never a profile with no_processing (ADR-0037); whether developers may sign in with GitHub at all (149-ФЗ, ст. 8 ч. 10) added to the launch conditions in DEPLOY.md; documents only, no code



v2.1 step A.1: the recruiter's sign-in in the backend — users.kind DEVELOPER or RECRUITER with the Yandex pair in users and consent_events (migration c9e4a6b2d817, CHECKs of exactly one pair); GET /auth/yandex/login and /callback on the same helpers as GitHub, only id and login read, YANDEX_UNAVAILABLE, then {FRONTEND_URL}/recruiter (no page until A.4); kind and yandex_login in GET /auth/me; require_developer on the profile, projects and GitHub routers and the analytics reads, require_recruiter for A.2, a test that walks every route; YANDEX_* required in Settings; terms version 2 (terms-v2.md); not checked against the real Yandex: the owner registers the app (ADR-0036)



v2.1 step A.2: saved candidates in the backend — saved_candidates (migration d7f1b3c95e28, the pair as the key, cascades from both sides, no profile data); GET /saved-candidates and GET, PUT, DELETE /saved-candidates/{slug} for recruiters only, changes after the terms; any open profile, one 404 for a closed, missing or no_processing one, DELETE 204 for any slug; the list with the catalog's cards read through the consent in force (cards and fetch_page in app/profile/catalog.py), the last saved first; PUT allowed in CORS (ADR-0037)



v2.1 step A.3: the mockup recruiter.png (the login with two equal labelled options, «Я разработчик» with GitHub and «Я рекрутер» with Yandex ID, neutral error texts; the terms screen naming the account kind at the first sign-in, so a wrong account is deleted there; /recruiter with the catalog's cards and «Убрать», hidden profiles gone without a trace, empty states and errors, the account deletion; «Сохранить» on the profile shown only after a 200, with its states; «Войти» in the public header; 375 px), drawn as HTML in docs/frontend/mockups/src; the screens in DESIGN.md and step A.4 in FRONTEND_PLAN.md; documents only, no code (ADR-0036, ADR-0037)



v2.1 step A.4: the recruiter's screens in the frontend — two equal ways of signing in on /login, the session sent home by kind (HOME in lib/api/auth.ts); TermsGate takes the kind of its pages, sends the other kind to its own screen without a request of this one and gives the account to them through useMe; /recruiter with the catalog's cards (DeveloperCard without a query shows technologies as text, developers/parts.tsx shared), «Убрать», pages, the account deletion with its own texts; SaveCandidate on /u/{slug}, shown only after a 200 and not asked with no_processing; «Войти» in the public header; /privacy with the recruiter's data; checked in the browser against a mock API, the sign-in with the real Yandex not checked (ADR-0036, ADR-0037)



v2.1 step A.5: e2e of the recruiter (frontend/e2e/recruiter.spec.ts: /me leads to /recruiter, the terms, an open profile outside the catalog saved, gone from the list after the withdrawal); python -m app.identity.e2e_session --recruiter; ADR-0036 and ADR-0037 accepted, the v2.1 scope closed without a launch; the sign-in with the real Yandex still not checked (ADR-0036, ADR-0037)



Not to be done unless the owner decides again:



the public launch of V1 (9.8b): the checklist in DEPLOY.md and the owner's tasks in scope-v1.md stay the conditions of any public launch, the lawyer's check of the texts included



Current next goal:



to be chosen by the owner: v2.2 (vacancies and responses) needs its own scope and ADRs first; the sandbox is a separate track (docs/release/sandbox/scope/scope-sandbox.md).

Do not start a step before the previous one is merged.



Documentation



Important documentation:



/docs/product/

/docs/architecture/

/docs/api/

/docs/adr/



Read relevant documentation before making architectural changes.



If documentation conflicts with the code, identify the conflict instead of silently choosing one.



Important rule



Do not turn V1 into a distributed system.



Prefer:



simple

explicit

testable

maintainable



over:



complex

abstract

distributed

prematurely scalable

