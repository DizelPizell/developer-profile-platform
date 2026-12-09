# API Contract V1

Base path: `/api/v1`

## Auth

```http
GET  /auth/github/login
GET  /auth/github/callback
POST /auth/logout
GET  /auth/me
POST /auth/me/terms
DELETE /auth/me
```

| Endpoint | Success | Errors |
|---|---|---|
| `GET /auth/github/login` | 302 to GitHub, sets `oauth_state` cookie | 500 `INTERNAL_ERROR` |
| `GET /auth/github/callback` | 302 to the frontend, sets the session cookie | 302 to `{FRONTEND_URL}/login?error=<CODE>`, no JSON body (see below) |
| `POST /auth/logout` | 204, deletes the session and clears the cookie | 403 `CSRF_ORIGIN_INVALID`; 500 `INTERNAL_ERROR` |
| `GET /auth/me` | 200 `MeResponse` | 401 `UNAUTHORIZED`; 500 `INTERNAL_ERROR` |
| `POST /auth/me/terms` | 204, accepts the terms of use in `{"version": "1"}`; again with the accepted version records nothing (ADR-0030) | 401 `UNAUTHORIZED`; 403 `CSRF_ORIGIN_INVALID`; 409 `CONSENT_VERSION_OUTDATED`; 422 `VALIDATION_ERROR`; 500 `INTERNAL_ERROR` |
| `DELETE /auth/me` | 204, deletes the account and everything it owns (shared GitHub repositories stay) and clears the cookie (ADR-0028); the consent events stay, with `ACCOUNT_DELETED` added (ADR-0030) | 401 `UNAUTHORIZED`; 403 `CSRF_ORIGIN_INVALID`; 500 `INTERNAL_ERROR` |

The session is an HttpOnly cookie set by the callback (ADR-012). Its name comes from `SESSION_COOKIE_NAME`: `developer_session` in `.env.example`, `session` when the variable is unset. OpenAPI declares it as the `cookieAuth` security scheme. Login, callback, logout, `GET /public/profiles/{slug}`, `GET /public/profiles/{slug}/projects/{id}` and `GET /public/profiles/{slug}/contacts` need no session (logout clears one if present); every other implemented endpoint requires it and answers 401 `UNAUTHORIZED` without it.

The callback deletes the `oauth_state` cookie on every response, including errors.

Callback errors are redirects, not JSON (ADR-012), because the user arrives by browser navigation. `<CODE>` is one of:

| Code | Cause |
|---|---|
| `ACCESS_DENIED` | GitHub returned `error` (the user declined) |
| `INVALID_STATE` | `state` missing, or not equal to the `oauth_state` cookie |
| `MISSING_CODE` | No `code` in the callback |
| `OAUTH_CODE_INVALID` | GitHub rejected the code (expired or already used) |
| `GITHUB_UNAVAILABLE` | GitHub timed out, returned an error status, or an unexpected response |
| `RATE_LIMITED` | More than 20 login and callback requests a minute from one IP (ADR-024), checked before `state` |
| `INTERNAL_ERROR` | Any other failure |

Nothing from the request or from GitHub is copied into the redirect URL. No session cookie is set. The response carries `X-Request-ID`. This is the only endpoint whose errors are not JSON.

`MeResponse`:

```json
{
  "id": "uuid",
  "github_login": "string",
  "email": "string | null",
  "profile_slug": "string | null",
  "terms_accepted": false
}
```

`terms_accepted` is true when the current version of the terms of use is accepted (ADR-0030). Until then every `POST`, `PATCH` and `DELETE` under `/profile`, `/projects` and `/integrations/github` answers 403 `TERMS_NOT_ACCEPTED`; reads, `POST /auth/logout`, `DELETE /auth/me` and `POST /profile/unpublish` work without the terms: the consent to distribution is withdrawn at any moment, without accepting a new version (152-ФЗ, ст. 10.1). A new version of the terms makes it false again.

## Profile

```http
GET   /profile
PATCH /profile
POST  /profile/publish
POST  /profile/unpublish
```

All four require a session and act on the current user's profile; there is no id in the path. See docs/release/v1/adr/0013-profile-patch-origin-check.md.

| Endpoint | Success | Errors |
|---|---|---|
| `GET /profile` | 200 `OwnProfileResponse` | 401 `UNAUTHORIZED` |
| `PATCH /profile` | 200 `OwnProfileResponse` | 401; 403 `CSRF_ORIGIN_INVALID`; 422 `VALIDATION_ERROR`; 422 `PROFILE_INCOMPLETE` (clearing `display_name`/`headline` of a published profile) |
| `POST /profile/publish` | 200 `OwnProfileResponse`; body `DistributionGrant` | 401; 403 `CSRF_ORIGIN_INVALID`; 403 `TERMS_NOT_ACCEPTED`; 409 `CONSENT_VERSION_OUTDATED`; 422 `VALIDATION_ERROR`; 422 `CONSENT_CATEGORIES_REQUIRED`; 422 `PROFILE_INCOMPLETE` |
| `POST /profile/unpublish` | 200 `OwnProfileResponse` (idempotent); revokes the consent; works without the terms | 401; 403 `CSRF_ORIGIN_INVALID` |

Every endpoint may also return 500 `INTERNAL_ERROR`.

`ProfileUpdate` (request body of `PATCH /profile`): any subset of the fields below. A field that is present changes; `null` clears it; unknown fields (including `slug`, `status`, `avatar_url`) give 422 `extra_forbidden`. Values are trimmed, blank becomes `null`, control characters are rejected (`bio` allows newlines); the single-line fields also reject the line and paragraph separators U+2028 and U+2029 (`control_characters`).

```json
{
  "display_name": "string (≤ 100) | null",
  "headline": "string (≤ 160) | null",
  "bio": "string (≤ 2000, plain text) | null",
  "location": "string (≤ 100) | null",
  "contacts": [{"type": "EMAIL | TELEGRAM | LINKEDIN | PHONE | OTHER", "value": "string", "label": "string (≤ 40) | null"}]
}
```

`contacts` (ADR-020) follows the rules of `technologies`: absent keeps the list, a list replaces it whole in the given order (`position` 1..7), `[]` clears it, `null` gives 422 `list_type`. `profiles.updated_at` changes only when the normalized list differs from the stored one. An item accepts only `type`, `value` and `label` (`url` and anything else give `extra_forbidden`). The server stores the normalized value and builds `url` itself:

| `type` | Accepted `value` | Stored | `url` | Error type |
|---|---|---|---|---|
| `EMAIL` | ASCII address `^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$`, ≤ 254 | domain in lower case | `mailto:{value}` | `invalid_email` |
| `TELEGRAM` | `name`, `@name`, `t.me/name`, `https://t.me/name`, optional trailing `/`; name 5–32 of `A-Za-z0-9_`, not a reserved path (`joinchat`, `addstickers`, `proxy`, … — the list is in ADR-020) | `name` as entered | `https://t.me/{name}` | `invalid_telegram` |
| `LINKEDIN` | `[https://][www.\|xx.]linkedin.com/in/{slug}[/]`, slug `^[A-Za-z0-9-]{3,100}$`; the host is compared exactly | `slug` | `https://www.linkedin.com/in/{slug}` | `invalid_linkedin` |
| `PHONE` | `+` and digits; spaces, `-`, `(`, `)` removed; `^\+[1-9]\d{7,14}$` | E.164 | `tel:{value}` | `invalid_phone` |
| `OTHER` | `http`/`https` URL, host with a dot, no login, whitespace, backslash or control characters, ≤ 2048; `label` required | URL, scheme in lower case | the stored URL | `invalid_url`; `label`: `missing` |

A blank `value` gives `string_too_short`; a `label` on a standard type gives `label_not_allowed`; `label` is plain text (trimmed, ≤ 40, no control characters). List errors have `loc` `["body", "contacts"]`: more than 7 items (`too_long`), a repeated standard type (`duplicate_contact_type`), more than 3 `OTHER` (`too_many_other_contacts`). Item errors have `loc` `["body", "contacts", <index>, "value" | "label" | "type"]`. Input values are never echoed.

`OwnProfileResponse` (also the response of publish and unpublish):

`avatar_url` here, in `PublicProfileResponse` and in `owner` of the public project page is our copy on the site's origin, `/media/avatars/<uuid>/<uuid>.webp`, made at each sign-in, or `null` while there is none (ADR-0032). GitHub's address is never returned.

```json
{
  "slug": "string",
  "status": "PRIVATE | PUBLISHED",
  "display_name": "string | null",
  "headline": "string | null",
  "bio": "string | null",
  "location": "string | null",
  "avatar_url": "string | null",
  "github_login": "string",
  "contacts": [{"type": "string", "value": "string", "label": "string | null", "url": "string"}],
  "distribution": {
    "version": "string",
    "categories": ["DISPLAY_NAME"],
    "restrictions": "Restrictions",
    "granted_at": "date-time"
  }
}
```

`distribution` is the consent in force, `null` for a private profile (ADR-0030). The cabinet marks data outside `categories` as not published.

`DistributionGrant` (body of `POST /profile/publish`, ADR-0030) — publication is the consent to distribution:

```json
{
  "version": "1",
  "categories": ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "AVATAR", "BIO", "LOCATION", "LINKS", "EMAIL", "PHONE", "PROJECTS"],
  "restrictions": {"mode": "NONE"}
}
```

`Restrictions` is `{"mode": "NONE"}` or `{"mode": "SET", "no_transfer": bool, "no_processing": bool, "conditions": "string (≤ 500, plain text, newlines allowed) | null"}`; with `SET` at least one of them is required (`restrictions_empty`). Categories are unique (`duplicate_category`); an unknown category, mode or field gives 422 `VALIDATION_ERROR`. The checks run in order: 409 `CONSENT_VERSION_OUTDATED` (`version` is not the current text), 422 `CONSENT_CATEGORIES_REQUIRED` (`details.missing_categories` of `DISPLAY_NAME`, `HEADLINE`, `GITHUB_LOGIN`), 422 `PROFILE_INCOMPLETE`. The consent is recorded with `PUBLISHED` in one transaction under the profile lock; the same version, categories and restrictions as the consent in force record nothing, anything else records a new consent. Categories are stored in the order above. `POST /profile/unpublish` of a published profile records the withdrawal and returns it to `PRIVATE`.

`PROFILE_INCOMPLETE` details: `{"missing_fields": ["display_name", "headline"]}` (only the missing ones).

## Public

```http
GET /public/profiles/{slug}
GET /public/profiles/{slug}/contacts?type=EMAIL|PHONE
GET /public/profiles/{slug}/projects/{id}
```

| Endpoint | Success | Errors |
|---|---|---|
| `GET /public/profiles/{slug}` | 200 `PublicProfileResponse` | 404 `NOT_FOUND`; 500 `INTERNAL_ERROR` |
| `GET /public/profiles/{slug}/projects/{id}` | 200 `PublicProjectPage` | 404 `NOT_FOUND`; 500 `INTERNAL_ERROR` |
| `GET /public/profiles/{slug}/contacts` | 200 `{type, value, url}`, `Cache-Control: no-store` | 404 `NOT_FOUND`; 422 `VALIDATION_ERROR` (`type` missing or not `EMAIL`/`PHONE`, `loc` `["query", "type"]`); 429 `RATE_LIMITED` with `Retry-After`; 500 `INTERNAL_ERROR` |

No session needed. Only `PUBLISHED` profiles with a consent to distribution in force (ADR-0030); the slug is case-insensitive. A private profile, a missing profile and a malformed slug return the same 404 body as an unknown URL (only `request_id` differs). The contacts endpoint returns that same 404 when the profile has no contact of the requested type or the consent lacks its category (`EMAIL`, `PHONE`). It allows 10 requests a minute and 50 an hour from one IP, 404s included; past that it answers 429 `RATE_LIMITED` with `Retry-After` in seconds (ADR-024). The counters live in the backend process and reset on its restart.

```json
{"type": "EMAIL | PHONE", "value": "string", "url": "mailto:… | tel:…"}
```

`PublicProfileResponse` (whitelist — never `users.email`, internal user/profile ids or status). Every field passes the filter of the consent (ADR-0030, `app/consent/public.py`): `avatar_url`, `bio` and `location` are `null` without `AVATAR`, `BIO`, `LOCATION`; a contact is left out without its category (`LINKS` for `TELEGRAM`, `LINKEDIN`, `OTHER`; `EMAIL`; `PHONE`); `featured` and `other` are empty without `PROJECTS`. `display_name`, `headline` and `github_login` are required categories. `distribution.restrictions` are the published conditions of distribution. `contacts` are the ones the developer entered (ADR-020), in their order; `EMAIL` and `PHONE` appear with `value`, `label` and `url` equal to `null`, so the page knows they exist and requests the value on a click. The response takes one query for any number of contacts.

```json
{
  "slug": "string",
  "display_name": "string | null",
  "headline": "string | null",
  "bio": "string | null",
  "location": "string | null",
  "avatar_url": "string | null",
  "github_login": "string",
  "contacts": [{"type": "string", "value": "string | null", "label": "string | null", "url": "string | null"}],
  "featured": [
    {
      "id": "uuid",
      "title": "string",
      "summary": "string",
      "role": "string",
      "technologies": ["string"],
      "position": 1,
      "github": "PublicGitHub | null"
    }
  ],
  "other": [
    {
      "id": "uuid",
      "title": "string",
      "summary": "string",
      "role": "string",
      "technologies": ["string"],
      "github": "PublicGitHub | null"
    }
  ],
  "distribution": {"restrictions": "Restrictions"}
}
```

`PublicGitHub` (whitelist, ADR-019 — GitHub data about the project's linked repository; nothing else is returned):

```json
{
  "full_name": "string",
  "html_url": "string (https://github.com/...)",
  "description": "string | null",
  "languages": [{"name": "string", "bytes": 0}],
  "pushed_at": "date-time | null",
  "is_fork": false,
  "parent_full_name": "string | null",
  "is_archived": false,
  "relation": "OWNER | CONTRIBUTOR",
  "synced_at": "date-time"
}
```

`github` is `null` when the project has no linked repository, the repository has not been synced successfully yet, the repository is unavailable (two 404s in a row), or the developer is no longer its owner or a contributor (ADR-017, ADR-018). `languages` is ordered by bytes, descending, and may be empty. Date-times are ISO 8601 in UTC (`2026-10-30T12:00:00Z`). Never returned: internal or GitHub ids, ETags, sync states or errors, the file tree, README.

`featured` and `other` contain only projects that are `PUBLISHED` + `PUBLIC` (ADR-015). `featured` is ordered by `position` (1..3); `other` holds the remaining public projects, newest first. Both are empty arrays when there are none. A project carries only the fields shown; never `status`, `visibility`, `description`, `contribution` or timestamps. `technologies` are names in the developer's order. The project page below returns the rest of the project.

### Public project page

`GET /public/profiles/{slug}/projects/{id}` (step 4.3) — the page `/u/{slug}/projects/{id}` on the frontend. No session, no `Cache-Control`, no GitHub call. The same 404 `NOT_FOUND` as an unknown URL when the profile is not published or missing, the project belongs to another user, the project is not `PUBLISHED` + `PUBLIC` (a draft, an archived or a hidden one), or `id` is not a canonical UUID, or the consent lacks `PROJECTS`. `owner.avatar_url` is `null` without `AVATAR`. Six queries for any number of screenshots and technologies.

`PublicProjectPage` (whitelist — never `status`, `visibility`, `featured_position`, the owner's id, storage keys, screenshot ids or timestamps):

```json
{
  "id": "uuid",
  "title": "string",
  "summary": "string",
  "description": "string | null",
  "problem": "string | null",
  "results": "string | null",
  "role": "string",
  "contribution": "string",
  "technologies": ["string"],
  "demo_url": "string | null",
  "screenshots": [{"url": "/media/projects/{project_id}/{uuid}.webp", "caption": "string | null", "width": 1280, "height": 800}],
  "github": "PublicGitHub | null",
  "owner": {"slug": "string", "display_name": "string", "avatar_url": "string | null"}
}
```

`screenshots` are in the developer's order, at most 6. `github` is the same object with the same null rules as on the cards (ADR-019). `owner` is for the link back to the profile.

## Projects

```http
GET    /projects
POST   /projects
GET    /projects/{id}
PATCH  /projects/{id}
DELETE /projects/{id}
POST   /projects/{id}/publish
POST   /projects/{id}/archive
POST   /projects/{id}/visibility
```

All require a session and act only on the current user's projects. A missing project, another user's project and a malformed id all return the same 404 `NOT_FOUND` as an unknown URL (only `request_id` differs). A project id is accepted only in the canonical form `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` (hex, either case); anything else, including forms without hyphens, in braces or with a `urn:uuid:` prefix, is malformed. See docs/release/v1/adr/0015-project-entities.md.

| Endpoint | Success | Errors |
|---|---|---|
| `GET /projects` | 200 `ProjectListResponse` | 401 |
| `POST /projects` | 201 `ProjectResponse` | 401; 403 `CSRF_ORIGIN_INVALID`; 409 `PROJECT_LIMIT_REACHED`; 422 `VALIDATION_ERROR` |
| `GET /projects/{id}` | 200 `ProjectResponse` | 401; 404 `NOT_FOUND` |
| `PATCH /projects/{id}` | 200 `ProjectResponse` | 401; 403; 404; 422 `VALIDATION_ERROR`; 422 `PROJECT_INCOMPLETE` (emptying a required field of a published project) |
| `DELETE /projects/{id}` | 204 (its screenshot files are deleted after the commit) | 401; 403; 404 |
| `POST /projects/{id}/publish` | 200 `ProjectResponse` (idempotent) | 401; 403; 404; 422 `PROJECT_INCOMPLETE` |
| `POST /projects/{id}/archive` | 200 `ProjectResponse` (idempotent) | 401; 403; 404; 409 `PROJECT_TRANSITION_INVALID` (from `DRAFT`) |
| `POST /projects/{id}/visibility` | 200 `ProjectResponse` (idempotent) | 401; 403; 404; 409 `PROJECT_TRANSITION_INVALID` (not `PUBLISHED`); 422 `VALIDATION_ERROR` |

Every endpoint may also return 500 `INTERNAL_ERROR`.

States (ADR-015): a new project is `DRAFT` + `PRIVATE`. Allowed pairs: `DRAFT`+`PRIVATE`, `PUBLISHED`+`PUBLIC`, `PUBLISHED`+`PRIVATE`, `ARCHIVED`+`PRIVATE`.

- publish: `DRAFT` or `ARCHIVED` → `PUBLISHED` + `PUBLIC`; already `PUBLISHED` → no change (a hidden project stays hidden).
- archive: `PUBLISHED` → `ARCHIVED` + `PRIVATE`; already `ARCHIVED` → no change; `DRAFT` → 409.
- visibility: only while `PUBLISHED`; the same value → no change.
- Archiving, hiding and deleting remove the project from featured projects.

`ProjectWrite` (request body of `POST /projects` and `PATCH /projects/{id}`): any subset of the fields below; `POST` may send `{}`. On `PATCH` a field that is present changes, `null` clears it. Unknown fields (including `status`, `visibility`, `id`) give 422 `extra_forbidden`. Text values are trimmed, blank becomes `null`, control characters are rejected; `description`, `problem`, `results` and `contribution` allow newlines (`\r\n` → `\n`); `title`, `summary` and `role` also reject U+2028 and U+2029 (`control_characters`). Technology names collapse any whitespace run, line breaks included, to one space.

```json
{
  "title": "string (≤ 100) | null",
  "summary": "string (≤ 300) | null",
  "description": "string (≤ 5000, plain text) | null",
  "problem": "string (≤ 2000, plain text) | null",
  "results": "string (≤ 2000, plain text) | null",
  "role": "string (≤ 100) | null",
  "contribution": "string (≤ 2000, plain text) | null",
  "demo_url": "string (≤ 2048, http/https URL) | null",
  "technologies": ["string (1–50)"]
}
```

`demo_url` is the live demo link (ADR-0023), checked by the rules of an `OTHER` contact: trimmed, `http` or `https` only (the scheme is stored in lower case), a host with a dot, no login, whitespace, backslash or control characters, ≤ 2048. Unlike the text fields, a blank value is an error, not a clear: send `null`. Errors: `invalid_url`, `string_too_short`, `string_too_long`. The server never requests this URL. It is not required for publication and is not part of the public project cards.

`technologies` replaces the whole list in the given order (at most 20). It cannot be `null`; `[]` clears it. Names are trimmed and inner whitespace is collapsed; two names equal ignoring case give 422 `VALIDATION_ERROR`. A name that already exists ignoring case is linked to the existing technology and shown in its stored spelling.

`ProjectResponse`:

```json
{
  "id": "uuid",
  "status": "DRAFT | PUBLISHED | ARCHIVED",
  "visibility": "PUBLIC | PRIVATE",
  "title": "string | null",
  "summary": "string | null",
  "description": "string | null",
  "problem": "string | null",
  "results": "string | null",
  "role": "string | null",
  "contribution": "string | null",
  "demo_url": "string | null",
  "technologies": ["string"],
  "featured_position": "1 | 2 | 3 | null",
  "github": "ProjectGitHub | null",
  "screenshots": ["Screenshot"]
}
```

`github` is the project's linked repository, or `null` when there is none; see "GitHub" below. `screenshots` are the project's screenshots in their order (at most 6, `[]` when none); see "Screenshots" below.

`ProjectListResponse`: `{"items": [ProjectSummary]}`, newest first by creation time, at most 50 items (the project limit), no pagination. `ProjectSummary`:

```json
{
  "id": "uuid",
  "status": "DRAFT | PUBLISHED | ARCHIVED",
  "visibility": "PUBLIC | PRIVATE",
  "title": "string | null",
  "summary": "string | null",
  "technologies": ["string"],
  "featured_position": "1 | 2 | 3 | null",
  "github": "ProjectSummaryGitHub | null"
}
```

`github` is the project's linked repository, or `null` when there is none. `ProjectSummaryGitHub`: `{"full_name": "string", "html_url": "string"}`, the stored values, the same as `full_name` and `html_url` of `ProjectGitHub`. It carries no relation, languages or sync state; the cabinet reads those from `GET /projects/{id}`. It is not hidden for an unavailable repository or a `NONE` relation: it says only which repository is linked. The list is read with a fixed number of database queries, whatever the number of projects.

`ProjectVisibilityUpdate` (body of `POST /projects/{id}/visibility`): `{"visibility": "PUBLIC | PRIVATE"}`.

`PROJECT_INCOMPLETE` details: `{"missing_fields": ["title", "summary", "role", "contribution", "technologies"]}` (only the missing ones).

## Screenshots

```http
POST   /projects/{id}/screenshots
PATCH  /projects/{id}/screenshots/{screenshot_id}
DELETE /projects/{id}/screenshots/{screenshot_id}
POST   /projects/{id}/screenshots/reorder
```

At most 6 screenshots per project, in any project state (ADR-0022). The rules of project ids apply to `screenshot_id`; a screenshot of another project is 404 `NOT_FOUND`. Every endpoint answers with `ScreenshotListResponse`: `{"items": [Screenshot]}`, the project's screenshots in their order.

| Endpoint | Success | Errors |
|---|---|---|
| `POST /projects/{id}/screenshots` | 201 `ScreenshotListResponse` | 401; 403; 404; 409 `SCREENSHOT_LIMIT_REACHED` (`{"limit": 6}`); 422 `VALIDATION_ERROR` |
| `PATCH /projects/{id}/screenshots/{screenshot_id}` | 200 `ScreenshotListResponse` | 401; 403; 404; 422 `VALIDATION_ERROR` |
| `DELETE /projects/{id}/screenshots/{screenshot_id}` | 200 `ScreenshotListResponse` | 401; 403; 404 |
| `POST /projects/{id}/screenshots/reorder` | 200 `ScreenshotListResponse` | 401; 403; 404; 409 `SCREENSHOT_ORDER_MISMATCH`; 422 `VALIDATION_ERROR` |

Upload: `multipart/form-data` with `file` (required) and `caption` (optional). The file is a JPEG, PNG or WebP up to 5 MB, told by its content, not by its name or `Content-Type`, with at most 40 million pixels, checked from the header before decoding. It is re-encoded to WebP with the long side reduced to 2560 px: the EXIF orientation is applied, EXIF and XMP (GPS included) are dropped, an animation keeps its first frame. Errors of the `file` field: `missing`, `invalid_image`, `image_too_large`, `too_many_pixels`. In production Nginx stops a body over 6 MB on this path with its own 413 page, not the JSON error format; the frontend checks the size before sending.

`caption` (upload and `ScreenshotCaptionUpdate` `{"caption": "string | null"}`) is the alt text: plain single-line text, trimmed, ≤ 200; blank or `null` means none.

`ScreenshotReorderRequest`: `{"screenshot_ids": ["uuid"]}`, the complete current set in the new order; another set is 409 `SCREENSHOT_ORDER_MISMATCH`, a repeated id is 422 `duplicate_screenshot`.

`Screenshot`:

```json
{
  "id": "uuid",
  "url": "/media/projects/{project_id}/{uuid}.webp",
  "caption": "string | null",
  "width": "integer (1–2560)",
  "height": "integer (1–2560)"
}
```

`url` is a path on the site's own origin; the file behind it never changes (a new upload gets a new name). Whoever knows the URL can open it, also for a draft or private project; deleting the screenshot or the project deletes the file after the commit. Public responses get screenshots in step 4.3, only for visible projects.

## Showcase (featured projects)

```http
POST   /projects/{id}/showcase
DELETE /projects/{id}/showcase
POST   /profile/featured-projects/reorder
```

A featured project is a showcase record with a position 1..3 without gaps; at most three per profile (ADR-015). The profile may be private. `PATCH /projects/{id}/showcase` is not part of the contract until the showcase has its own fields (description, highlights).

| Endpoint | Success | Errors |
|---|---|---|
| `POST /projects/{id}/showcase` | 200 `FeaturedProjectsResponse`; adds the project last; already featured → no change | 401; 403; 404; 409 `PROJECT_NOT_FEATURABLE`; 409 `FEATURED_LIMIT_REACHED` |
| `DELETE /projects/{id}/showcase` | 200 `FeaturedProjectsResponse`; the rest move up; not featured → no change | 401; 403; 404 |
| `POST /profile/featured-projects/reorder` | 200 `FeaturedProjectsResponse` | 401; 403; 409 `FEATURED_ORDER_MISMATCH`; 422 `VALIDATION_ERROR` |

`FeaturedProjectsResponse`:

```json
{
  "items": [
    {"project_id": "uuid", "position": 1}
  ]
}
```

`FeaturedReorderRequest`: `{"project_ids": ["uuid"]}`, the complete current featured set in the new order (0–3 unique UUIDs in the canonical form; anything else gives 422 `VALIDATION_ERROR`). A list that is not the current set gives 409 `FEATURED_ORDER_MISMATCH`; the client should reload.

## GitHub

```http
GET    /integrations/github/repositories
POST   /integrations/github/repositories/{id}/import
POST   /integrations/github/repositories/{id}/sync
POST   /projects/{id}/repository
DELETE /projects/{id}/repository
```

V1 reads only public GitHub data, with the platform's app credentials; the user grants no repository access, so there is no connect, callback or disconnect endpoint (ADR-016). All endpoints require a session; `POST` and `DELETE` require the frontend `Origin` (ADR-013). `{id}` under `/integrations/github/repositories/` is GitHub's numeric repository id (`github_repo_id`) as a positive decimal integer without a sign or leading zeros, at most 9223372036854775807; anything else is 404 `NOT_FOUND`. `{id}` under `/projects/` is the project id, as for every project endpoint. Linking, import and sync rules: ADR-017 and ADR-018.

| Endpoint | Success | Errors |
|---|---|---|
| `GET /integrations/github/repositories?page=N` | 200 `GitHubRepositoryListResponse` | 401; 409 `GITHUB_LOGIN_OUTDATED`; 422 `VALIDATION_ERROR` (`page` not an integer 1..100); 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `POST /integrations/github/repositories/{id}/import` | 201 `ProjectResponse`: a new `DRAFT` + `PRIVATE` project titled after the repository, linked to it | 401; 403; 404 `NOT_FOUND` (malformed id, or the repository is not found or not public); 409 `PROJECT_LIMIT_REACHED`; 409 `GITHUB_REPOSITORY_ALREADY_LINKED`; 422 `GITHUB_RELATION_NOT_FOUND`; 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `POST /integrations/github/repositories/{id}/sync` | 202 `GitHubSync`; an active job is reused | 401; 403; 404 `NOT_FOUND` (malformed id, or none of the user's projects links this repository); 429 `GITHUB_SYNC_TOO_SOON`; 429 `GITHUB_USER_LIMIT_REACHED` |
| `POST /projects/{id}/repository` | 200 `ProjectResponse`; replaces the project's previous link; the same repository again re-checks the relation | 401; 403; 404 `NOT_FOUND` (project); 409 `GITHUB_REPOSITORY_ALREADY_LINKED`; 422 `VALIDATION_ERROR`; 422 `GITHUB_REPOSITORY_NOT_FOUND`; 422 `GITHUB_RELATION_NOT_FOUND`; 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `DELETE /projects/{id}/repository` | 200 `ProjectResponse` with `github: null`; not linked → no change | 401; 403; 404 `NOT_FOUND` |

Every endpoint may also return 500 `INTERNAL_ERROR`.

On every error of link and import nothing is stored, and an existing link stays as it was. A link or import queues a sync job; a link reads GitHub in the request (the repository, once more by id when the name is an old one that GitHub redirects, and at most 5 pages of its contributors), so it may take a few seconds. A link by an old name links the repository under its current name (ADR-017). An import checks the project limit and whether one of the user's projects already links the repository before calling GitHub, so these errors cost no GitHub requests; the write transaction checks both again. A repository name that GitHub would not allow (the pattern of `RepositoryLinkRequest`) is a malformed answer: 502 `GITHUB_UNAVAILABLE`.

The repository list is not stored in the database; a page GitHub returned is kept in the backend's memory for 5 minutes, and `linked_project_id` is read on every call (ADR-017).

`RepositoryLinkRequest` (body of `POST /projects/{id}/repository`): `{"full_name": "owner/name"}`. `owner` matches `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$`; `name` matches `^[A-Za-z0-9._-]{1,100}$` and is not `.` or `..`. Anything else, and unknown fields, give 422 `VALIDATION_ERROR` before GitHub is called.

`GitHubRepositoryListResponse`: the current user's own public repositories, read from GitHub in the request, 100 per page, most recently pushed first; nothing is stored. `next_page` is `null` on the last page. The list is read by the login stored at sign-in; items owned by another GitHub account are not returned (ADR-017).

```json
{
  "items": [
    {
      "github_repo_id": 0,
      "full_name": "string",
      "html_url": "string",
      "description": "string | null",
      "is_fork": false,
      "is_archived": false,
      "pushed_at": "date-time | null",
      "linked_project_id": "uuid | null"
    }
  ],
  "next_page": "integer | null"
}
```

`linked_project_id` is the user's own project that links the repository, if any. Repositories the user does not own but contributed to are linked by name through `POST /projects/{id}/repository`.

`ProjectGitHub` (the `github` object of `ProjectResponse`, cabinet only):

```json
{
  "github_repo_id": 0,
  "full_name": "string",
  "html_url": "string",
  "description": "string | null",
  "languages": [{"name": "string", "bytes": 0}],
  "pushed_at": "date-time | null",
  "is_fork": false,
  "parent_full_name": "string | null",
  "is_archived": false,
  "relation": "OWNER | CONTRIBUTOR | NONE",
  "unavailable": false,
  "synced_at": "date-time | null",
  "sync": "GitHubSync"
}
```

- `relation`: `NONE` means a sync found the developer neither the owner nor in the contributor list; the GitHub block is hidden publicly until a later sync finds the relation again.
- `unavailable`: GitHub answered 404 twice in a row (deleted or made private); the GitHub block is hidden publicly.
- `synced_at`: the older of the times metadata and languages were last read successfully; `null` before the first successful sync. `languages` is `[]` until then.

`GitHubSync` (also the body of the 202 answer of `POST .../sync`):

```json
{
  "status": "NOT_SYNCED | QUEUED | SYNCING | SYNCED | FAILED",
  "last_success_at": "date-time | null",
  "next_manual_sync_at": "date-time | null"
}
```

`status` is the latest sync job's state, `NOT_SYNCED` when there is none. `next_manual_sync_at` is when `POST .../sync` may queue a new job again (10 minutes after the repository's latest job was created, `GITHUB_MANUAL_SYNC_COOLDOWN_SECONDS`), `null` once that time has passed; it is shown while a job is active too. After a link or an import the status is `QUEUED`. A manual sync does not call GitHub. It returns an active job before the pause is checked, at no cost; a new job counts 7 requests against the user's budget. Job errors are not returned. The client polls `GET /projects/{id}` while the status is `QUEUED` or `SYNCING`; there is no separate status endpoint (ADR-018).

## Analytics

V1.1 (Phase 7), [ADR-0029](../release/v1/adr/0029-analytics-anonymous-daily-counters.md).

```http
POST /analytics/events            (step 7.1, done)
GET  /analytics/profile           (step 7.2, done)
GET  /analytics/projects/{id}     (step 7.2, done)
```

- `POST /analytics/events` — public, no session needed, the frontend Origin required. Body `{"type", "slug", "project_id"}`, `type` one of `PROFILE_VIEW`, `PROJECT_VIEW`, `DEMO_CLICK`, `GITHUB_CLICK`, `CONTACT_CLICK`. `202` with no body when counted and when silently dropped (profile not PUBLISHED, project not PUBLISHED + PUBLIC on that profile, a malformed `project_id`, `project_id` missing for `PROJECT_VIEW`/`DEMO_CLICK` or present for `PROFILE_VIEW`/`CONTACT_CLICK`, the owner's own session); `422 VALIDATION_ERROR` for a body of the wrong shape; `429 RATE_LIMITED` with `Retry-After` past 60 events a minute from one IP. Schema: `openapi.yaml`.
- `GET /analytics/profile?days=7|30|90` (default 30) — owner only. `period` (`days`, `start`, `end`: UTC days, today included), `totals` (`profile_views`, `project_views`, `demo_clicks`, `github_clicks`, `contact_clicks`) and `projects`: every own project in the order of `GET /projects` with `id`, `title` (`null` for a draft without one), `status`, `visibility` and `counts` (`project_views`, `demo_clicks`, `github_clicks`), zeros included. The funnel is the stages of `totals`; there is no separate field.
- `GET /analytics/projects/{id}?days=7|30|90` — owner only, any lifecycle state. `period`, `totals` and `daily`: every day of the period, oldest first, with the same `counts`, zeros included. Another user's project, a missing one and a malformed id → `404 NOT_FOUND`.
- Both: `401 UNAUTHORIZED` without a session, `422 VALIDATION_ERROR` for another `days`. Sums of events, no visitor data, no unique visitors.

## Principles

- Explicit request/response schemas.
- Never expose ORM/domain entities directly.
- Server-side ownership checks.
- Public endpoints expose only public information.
- Sensitive values are never returned.
- Every `POST`, `PUT`, `PATCH` and `DELETE` must carry an `Origin` header equal to the frontend origin (from `FRONTEND_URL`); otherwise 403 `CSRF_ORIGIN_INVALID`. `GET`, `HEAD` and `OPTIONS` are not checked. See ADR-013.
- CORS allows only the frontend origin, with credentials; methods `GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS` (`DELETE` added by ADR-015); request header `Content-Type`; `X-Request-ID` is exposed to the frontend.

## Error shape

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Not found",
    "details": {},
    "request_id": "uuid"
  }
}
```

Every error response, including framework errors, uses this shape:

- `request_id` equals the `X-Request-ID` response header. Every response carries this header. An incoming `X-Request-ID` is reused only if it is a canonical UUID; otherwise a new one is generated.
- 422 `VALIDATION_ERROR`: `details.fields` is a list of `{"loc": [...], "type": "..."}`. Input values are never echoed.
- 404 / 405 and other HTTP errors: `code` is the HTTP status name (`NOT_FOUND`, `METHOD_NOT_ALLOWED`).
- 403 `CSRF_ORIGIN_INVALID`: missing or foreign `Origin` on a state-changing request. The response has `Vary: Origin` and `X-Request-ID` but no `Access-Control-Allow-Origin`.
- 422 `PROFILE_INCOMPLETE`: `details.missing_fields` lists the fields required for publication that are empty.
- 403 `TERMS_NOT_ACCEPTED`: a change in the cabinet before the current terms of use are accepted (ADR-0030).
- 409 `CONSENT_VERSION_OUTDATED`: the version of the terms or of the consent text is not the current one; the client shows the new text.
- 422 `CONSENT_CATEGORIES_REQUIRED`: the consent lacks required categories; `details.missing_categories`.
- 422 `PROJECT_INCOMPLETE`: `details.missing_fields` lists the project fields required for publication that are empty (ADR-015).
- 409 `PROJECT_LIMIT_REACHED`: the user already has the maximum number of projects; `details.limit` (50).
- 409 `PROJECT_TRANSITION_INVALID`: the action is not allowed in the project's current state; `details.status`.
- 409 `PROJECT_NOT_FEATURABLE`: only a `PUBLISHED` + `PUBLIC` project can be featured; `details.status`, `details.visibility`.
- 409 `FEATURED_LIMIT_REACHED`: three projects are already featured; `details.limit` (3).
- 409 `FEATURED_ORDER_MISMATCH`: the reorder list is not the current featured set.
- 502 `GITHUB_UNAVAILABLE`: GitHub timed out, answered with an error status or an unexpected body during the request. GitHub's response is not copied into the error.
- 503 `GITHUB_RATE_LIMITED`: the platform's GitHub request budget is exhausted; `Retry-After` header and `details.retry_after_seconds` (ADR-018).
- 422 `GITHUB_REPOSITORY_NOT_FOUND`: the named repository does not exist or is not public (GitHub does not tell the two apart).
- 422 `GITHUB_RELATION_NOT_FOUND`: the developer is neither the repository's owner nor in its contributor list according to GitHub (ADR-017).
- 409 `GITHUB_REPOSITORY_ALREADY_LINKED`: another of the user's projects already links this repository; `details.project_id`.
- 409 `GITHUB_LOGIN_OUTDATED`: GitHub has no user with the login stored at sign-in, or that login now belongs to another GitHub account; the user renamed their GitHub account since signing in, and signing in again refreshes the login (ADR-017).
- 429 `GITHUB_SYNC_TOO_SOON`: a manual sync of this repository was requested less than 10 minutes after its latest job; `Retry-After` header and `details.retry_after_seconds`.
- 429 `GITHUB_USER_LIMIT_REACHED`: the user's GitHub request budget for the last 60 minutes (60 requests by default) does not cover the operation (a list page 1, a link up to 7, an import up to 6, a new manual sync job 7); GitHub is not called; `Retry-After` header and `details.retry_after_seconds` (ADR-018).
- A resource owned by another user returns the same 404 `NOT_FOUND` as a missing one; a malformed id in a project path is also `NOT_FOUND`, not `VALIDATION_ERROR`.
- 500 `INTERNAL_ERROR`: generic message, empty `details`; the exception is logged server-side with the `request_id`.

## Status codes

- 200 OK
- 201 Created
- 202 Accepted
- 204 No Content
- 400 Bad Request
- 401 Unauthorized
- 403 Forbidden
- 404 Not Found
- 409 Conflict
- 422 Validation Error
- 429 Too Many Requests
- 500 Internal Server Error
- 502 Bad Gateway (upstream GitHub failure)
- 503 Service Unavailable (the platform's GitHub rate limit is exhausted)

This is the preliminary contract. Exact schemas should be finalized during implementation and reflected in generated OpenAPI.
