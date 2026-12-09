# Frontend Plan

Stages of the V1 frontend. Stack and rendering: ADR-014-frontend-stack.md. Screens and visual rules: `DESIGN.md`. Every stage also satisfies `docs/development/DEFINITION_OF_DONE.md`.

## Order relative to the backend

- F1–F4 use only what the backend already has: GitHub login, `/auth/me`, logout, profile editing and publication, and the public profile (DEVELOPMENT_PLAN Phase 1 and the Phase 2 API).
- F5 and F6 are steps 3.4 and 3.5 of backend Phase 3 (DEVELOPMENT_PLAN). The Phase 3 contract is fixed (ADR-015, `docs/api/API_CONTRACT.md`). F5 starts when the cabinet API (step 3.2) is implemented, F6 when the public API (step 3.3) is.
- F7 and later start only when the matching backend phase has an API contract (Phases 4–6, contacts).
- The order of the remaining work, and what is V1, V1.1 and after V1: DEVELOPMENT_PLAN, "V1 and the remaining work" (decided on 2026-11-04).

## F0 — Mockups [done]

**Goal**: agree on the visual direction before writing code.

**Done when**:
- `DESIGN.md` describes tokens, typography, states and the four screens.
- The mockups `public-profile.png`, `cabinet.png`, `login.png`, `not-found.png` are in `docs/frontend/mockups/` (added manually).

**Tests**: none.

## F1 — Next.js skeleton, tokens, API client, CI [done]

**Goal**: an empty but working application that later stages build on.

**Done when**:
- Next.js (App Router, TypeScript), Tailwind and shadcn/ui are set up; `npm run dev` starts the app on `http://localhost:3000`.
- The tokens from `DESIGN.md` are CSS variables mapped into the Tailwind theme; both fonts load with the Cyrillic subset.
- The API client:
  - takes its base URL from `NEXT_PUBLIC_API_URL` in the browser and `API_INTERNAL_URL` on the server;
  - sends `credentials: "include"` and JSON bodies with `Content-Type: application/json`;
  - turns the shared error format into a typed error with `code`, `message`, `details` and `request_id`;
  - reports a network failure (including an unreadable CORS response) as a separate error kind;
  - handles 204 without a body.
- Both API variables are documented in `frontend/.env.example` and checked at server start and during the build.
- Lint, typecheck, tests and build run in CI (`.github/workflows/frontend.yml`, ADR-014) and pass.

**Tests** (Vitest):
- API client: success JSON, error format parsing, 204, network failure, `credentials: "include"`.
- Address selection: `NEXT_PUBLIC_API_URL` in the browser, `API_INTERNAL_URL` on the server; missing and invalid values.
- Smoke test of the start page; the font configuration keeps the cyrillic subset.

Done in F1: Node 24 LTS, the shadcn/ui components Button, Input, Textarea and Label restyled with the tokens, and a stub start page.

## F2 — Sign-in via GitHub, current user, logout [done; manual check with GitHub pending]

**Goal**: a developer can sign in, the app knows who they are, and they can sign out.

**Done when**:
- `/login` matches `DESIGN.md`: it checks the session, and the button navigates to `/api/v1/auth/github/login`.
- `/login?error=<CODE>` shows the text for that code from `DESIGN.md`; the button stays active.
- `/` redirects to `/me`; `/me` calls `/auth/me` and shows `github_login` (the full cabinet is F3).
- A 401 redirects to `/login`.
- «Выйти» calls `POST /auth/logout` and redirects to `/login`; after that `/auth/me` returns 401.
- The full flow works against the local backend with `FRONTEND_URL=http://localhost:3000` (checked manually, noted in the PR).

**Tests**:
- `/login` with `/auth/me` returning 200 redirects to `/me`; with 401 it shows the button with the right address.
- `/login?error=<CODE>` renders the text for each of the six codes and never the raw value.
- `/me` with 401 redirects to `/login`.
- Logout sends `POST` with credentials and redirects on 204; a network error keeps the user on the page.

Done in F2: `/login` per `login.png` (without the example-profile link), the neutral text for an unknown `error` value, a temporary `/me` page (replaced by the F3 cabinet), `getMe` / `logout` / `githubLoginUrl` in the API client, and the restyled shadcn Alert. The full flow against GitHub is checked manually (`frontend/README.md`).

## F3 — Cabinet [done; manual check pending]

**Goal**: the developer edits their profile and controls its publication.

**Done when**:
- The cabinet matches `DESIGN.md`: header, status, a form with four fields (`display_name`, `headline`, `bio`, `location`), counters with the API limits.
- «Сохранить» sends only the changed fields; the form shows the normalized values from the response.
- Publish and unpublish work and update the status from the response; publish is disabled while the form has unsaved changes, unpublish is available only for a published profile.
- API errors are shown as in `DESIGN.md`: `VALIDATION_ERROR` per field, `PROFILE_INCOMPLETE` with the missing fields highlighted, network error (including the unreadable `CSRF_ORIGIN_INVALID`) with entered data kept, 5xx with `request_id`, 401 → `/login`.

**Tests**:
- `PATCH` body contains only the changed fields.
- Each error state from the `DESIGN.md` table renders as described.
- Publish is disabled while the form is dirty; the status changes from the response.

Done in F3: the cabinet per `cabinet.png` with the decisions recorded in `DESIGN.md` (labels, badges, three buttons, no status legend), `getProfile` / `updateProfile` / `publishProfile` / `unpublishProfile` in the API client, the `FormField` component, and a yellow `label` button variant. The temporary F2 session page is gone. Unpublish keeps unsaved edits; a second click during a request sends nothing. The manual check against the backend is in `frontend/README.md`.

## F4 — Public page `/u/[slug]` [done; manual check with the backend pending]

**Goal**: a published profile is visible to anyone at its address.

**Done when**:
- The page renders on the server from `GET /public/profiles/{slug}` via `API_INTERNAL_URL`, without a session cookie, and is not cached.
- An API 404 gives the 404 screen with HTTP status 404; other failures give the error screen, not a 404.
- Only the whitelisted public fields are used; GitHub data carries the source mark; empty optional fields are hidden; pending blocks are not rendered.
- `bio` is shown as plain text with line breaks.

**Tests**:
- Data loading: 200 → profile, 404 → not found, 500 or network failure → error.
- Hero renders with `avatar_url = null` and `location = null`.
- `bio` containing HTML-like text is shown as text.
- End-to-end checks with Playwright are an open question in ADR-014.

Done in F4: `getPublicProfile` (5 s timeout, `cache: "no-store"`, whitelist, 404 → `null`), the page per `public-profile.png` with only the API blocks and «От автора» on «О себе», a malformed slug as 404 without an API call, a 308 redirect for uppercase slugs, the profile 404 and a separate 404 for unknown routes, the error page with «Повторить» (HTTP 500), and `generateMetadata`. Status codes, one API call per request (also on errors), no cookie forwarding and the escaped HTML were checked against a built server and a mock API; the check against the real backend is in `frontend/README.md`.

## F5 — Projects in the cabinet [done; manual check with the backend pending]

**Goal**: the developer creates, edits, publishes, hides, archives and deletes projects and chooses up to three featured projects in their order.

**Before starting**: mockups `my-projects.png` and `project-form.png`; backend step 3.2 implemented.

**Done when**:
- The «Мои проекты» list, the create/edit screen and the featured controls match `DESIGN.md` and the mockup.
- The list shows every own project from `GET /projects` (newest first) with its state badge and featured position.
- Creating sends `POST /projects`; saving sends `PATCH /projects/{id}` with only the changed fields (an emptied field as `null`, `technologies` as the whole list in the entered order). The form then shows the normalized values from the response.
- Field limits mirror the API (`maxLength`, at most 20 technologies of up to 50 characters); the API stays the source of truth.
- Publish, archive, hide and show call their actions. Each control is available only in the states where the action is allowed (ADR-015). The state and featured position update from the response.
- Add to and remove from featured projects, and reorder them. After any change, positions come from `FeaturedProjectsResponse`. A reorder sends the complete featured set in the new order.
- Delete asks for confirmation first and removes the project from the list on 204.
- Errors are shown as in `DESIGN.md`:
  - `VALIDATION_ERROR` per field (including technologies);
  - `PROJECT_INCOMPLETE` with the missing fields highlighted;
  - `PROJECT_LIMIT_REACHED`, `PROJECT_TRANSITION_INVALID`, `PROJECT_NOT_FEATURABLE`, `FEATURED_LIMIT_REACHED`;
  - `FEATURED_ORDER_MISMATCH`, which reloads the list;
  - 404 as «Проект не найден»;
  - network and 5xx errors as in the profile form;
  - 401 → `/login`.
- The project text fields are plain text: shown as text, never as HTML.

**Tests**:
- `PATCH` body contains only the changed fields; `technologies` keeps the entered order.
- Each action button is enabled exactly in its allowed states (all four state pairs).
- Each error code renders as described; `FEATURED_ORDER_MISMATCH` reloads.
- Featured positions after add, remove and reorder come from the response; a reorder sends the full list.
- Delete sends nothing without confirmation.
- A second click during a request sends nothing.

Done in F5: the cabinet tabs «Профиль» and «Проекты»; the project API calls with error parsing (`missing_fields`, per-field errors including technology items); the list per `my-projects.png` with featured rows, ▲▼ reorder, the free slot, state badges, per-state actions and the delete dialog; the form per `project-form.png` with technology chips, counters, create-then-redirect, `PATCH` of changed fields only, publish and archive. Decisions taken with the developer: «Удалить» only for drafts and archived projects; the draft hint comes from a failed publish; «Сделать главным» only on published and visible projects. Checked with Vitest and RTL (API mocked) and visually against the mockups at 1280 and 375 px with a mock API; the check against the real backend is in `frontend/README.md`.

## F6 — Projects on the public page [done; manual check with the backend pending]

**Goal**: visitors see the developer's featured and other public projects on `/u/[slug]`.

**Before starting**: backend step 3.3 implemented; the open points under "Projects on the public page" in `DESIGN.md` decided (source mark, technologies on cards, long values).

**Done when**:
- «Главные проекты» renders `featured` in `position` order as cards per `public-profile.png`; «Другие проекты» renders `other` as rows.
- An empty array hides its block. With no public projects neither block nor the hero «Проекты» button is rendered.
- Only the whitelisted project fields are read (`id`, `title`, `summary`, `role`, `technologies`, `position`); anything else in the response is dropped.
- Elements that depend on Phase 4 are not rendered: the image area and «Открыть проект».
- The page still makes one API call per request (the profile response carries the projects).

**Tests**:
- Featured cards follow `position`, not the array order; the other rows keep the API order.
- Empty `featured` or `other` hides the block; an unexpected field is not rendered.
- Markup in `title`, `summary`, `role` and technology names is shown as text.
- A row shows the first technology; a project without one never reaches the page (the API publishes only projects with technologies), but the row still renders without a badge.
- The response without `featured`/`other` arrays is treated as an unexpected body (error screen), like any other invalid response.

Done in F6: `getPublicProfile` reads `featured` and `other` (both required, whitelisted, featured sorted by `position`); «Главные проекты» cards with «Главный N», a four-line summary, up to three technology chips and «Моя роль»; «Другие проекты» rows with a one-line summary and the first technology; «От автора» on both headings; the hero «Проекты» link to `#projects`; empty sections and the whole area hidden when empty. The decisions on the open points are in `DESIGN.md`. Also in this stage: the cabinet texts «Из главных убран», «Главных: N из 3» and the shorter delete confirmation. Checked with Vitest and RTL (fetch mocked), the server HTML without JavaScript, and the layout at 1280 and 375 px against a mock API; the check against the real backend is in `frontend/README.md`.

## F-GH1 — GitHub in the cabinet

**Goal**: the developer sees their public repositories, imports one as a draft project, links a repository to a project by name or from the list, and unlinks it. All error states of the GitHub endpoints are understandable and say what to do.

**Before starting**: backend steps 5.3–5.5 merged (done) and step 5.6 (`github` in `ProjectSummary`) merged. F-GH1.5 waits for backend step 6.4 (done): its manual check runs the worker by hand (backend README) until the Compose service of 6.6.

Screens, texts and the code → message table: "GitHub in the cabinet" in `DESIGN.md`. Each substep is its own PR in this order. Facts every substep relies on:

- The backend keeps a page of the repository list for 5 minutes. A repository created on GitHub appears only after that.
- Link and unlink act at once and do not depend on «Сохранить».
- Import creates a `DRAFT` + `PRIVATE` project and leads to its form.
- Since backend step 6.2 a link or import queues a sync job (`QUEUED`); since 6.4 the worker, run by hand until 6.6, takes it to `SYNCED` or `FAILED` and fills `languages` and `synced_at`. Links made before 6.2 stay `NOT_SYNCED` until a manual sync.
- The public «Данные GitHub» data on project cards is F-GH2, not F-GH1.

### F-GH1.1 — API client and types (S) [done]

**What**:
- Types for `GitHubRepositoryListResponse`, `ProjectGitHub`, `GitHubSync` and `ProjectSummaryGitHub`; `github` in the project type and in the project list item.
- The calls `listRepositories(page)`, `importRepository(githubRepoId)`, `linkRepository(projectId, fullName)` and `unlinkRepository(projectId)`.
- The `owner/name` check that mirrors the contract's pattern.
- Error helpers:
  - `retry_after_seconds` from `details`;
  - `project_id` from `GITHUB_REPOSITORY_ALREADY_LINKED`;
  - `limit` from `PROJECT_LIMIT_REACHED`.
- The response is read with the existing whitelist approach: unknown fields are dropped, and a wrong shape is an unexpected body.
- `github_repo_id` is a number in JSON. GitHub's ids fit `Number.MAX_SAFE_INTEGER` today (about 10⁹). The client builds the import path from it without arithmetic.

**Tests** (Vitest):
- Each call:
  - its method and path; `page` in the query;
  - `credentials: "include"`;
  - the JSON body `{"full_name"}` for a link;
  - unlink reads its 200 `ProjectResponse` with `github: null`.
- The parsing:
  - a `github: null` and a full `ProjectGitHub`;
  - a list item with `github: null` and with `{full_name, html_url}`; an extra field in it is dropped;
  - an unknown field dropped;
  - an unexpected `relation` or `sync.status` value as an unexpected body.
- The error helpers: present, missing and invalid `retry_after_seconds` (negative, string); the `owner/name` check on the contract's edge cases (39-character owner, `.`, `..`, a leading hyphen).

**Manual check**: none (no screen).

**Risks**:
- The ids are numbers. If GitHub ids ever pass 2⁵³, they would lose precision; this is far off, but noted in the type.
- An unexpected `relation` value is treated as an unexpected body. That is strict, but safer than showing a guess.

Done in F-GH1.1:
- `src/lib/api/github.ts`: the types, the whitelist readers, `listRepositories(page)` (pages 1..100 checked before a request), `isRepositoryFullName`, and the error helpers. `githubErrorCode` returns one of the typed codes, or `OTHER` for an unknown code or an unreadable error body; `retryAfterSeconds`, `linkedProjectId` and `projectLimit` read `details` only.
- `linkRepository`, `unlinkRepository` and `importRepository` live in `projects.ts`, because they answer with a project. `importRepository` refuses an id that is not a positive safe integer without a request.
- Decided with the developer: only the GitHub parts are read through the whitelist: the repository list, `github` in every project response and in `GET /projects` items. The other project fields stay typed as before. A missing `github` is an unexpected body, so the existing screen mocks gained `github: null`.
- Checked with Vitest (fetch mocked) and a lint, typecheck, test and build run in a clean clone. No screen, so no manual check.

### F-GH1.2 — The repository page with import and the link dialog (M) [done]

**What**:
- `/me/repositories` per `DESIGN.md`:
  - the top panel, cards, the «Привязан» badge with the project title;
  - pagination with the page in the address;
  - the empty state;
  - «‹ Назад к проектам».
- «Импорт из GitHub» on «Мои проекты».
- Import: the 50-project check from `GET /projects`, then a move to the form with the «Проект создан» panel.
- The «Привязать к проекту…» dialog with the radio list and «Уже привязан к {full_name}. Новая привязка заменит старую.» under a project that has a repository (from `github` in `GET /projects`), then the local update of the cards and of the project list.
- The `ALREADY_LINKED`, `RELATION_NOT_FOUND`, import 404 and `PROJECT_LIMIT_REACHED` messages. The waiting states were planned for F-GH1.4; the F-GH1.2 task brought them here for the list page and the dialog (see "Done in F-GH1.2"), and F-GH1.4 is folded into F-GH1.3.

**Tests** (Vitest + RTL, API mocked):
- Cards:
  - linked and unlinked cards have the right buttons;
  - fork and archived labels;
  - the empty description text; `pushed_at = null` hides the date;
  - `full_name` is a link only for `https://github.com/` URLs;
  - markup in the description is shown as text.
- Pagination: «Назад» is disabled on page 1, «Вперёд» when `next_page` is `null`, and the page number is taken from the address.
- Import:
  - the request goes to the right id; the route moves to the form with the panel;
  - at 50 projects the button is disabled and no request is sent;
  - a second click during the request sends nothing.
- Link dialog:
  - «Привязать» is disabled until a project is chosen;
  - a project with `github` shows «Уже привязан к {full_name}», one without shows nothing;
  - the body is `{"full_name"}`;
  - on 200 the badge moves, and another card linked to the same project loses it;
  - errors stay inside the dialog;
  - Escape and «Отмена» send nothing.
- The import 404 text does not ask the user to check the spelling.

**Manual check** (real GitHub, local backend; needs the developer's own GitHub account with at least one public repository, ideally a fork, an archived repository and more than 100 repositories for paging, or a test account set up that way):
1. Sign in and open «Мои проекты» → «Импорт из GitHub». The list matches the public repositories on github.com, most recently pushed first, with fork and archive labels.
2. Import a repository. The browser moves to the form with «Проект создан»; the project is a draft titled after the repository; the list now shows the repository as «Привязан».
3. Import the same repository again from a second tab with the old list. The message is «Репозиторий уже привязан», and «Открыть проект» leads to it.
4. Link a repository to an existing project through the dialog. The badge moves; the project's status and texts are unchanged. Open the dialog for another repository: that project now shows «Уже привязан к {full_name}».
5. Create a new public repository on GitHub. It is not in the list at once, and appears within 5 minutes after a reload.
6. With 50 projects (a test database), the import buttons are disabled.
7. Narrow screen (375 px): cards and the dialog fit without horizontal scroll.

**Risks**:
- The page needs three requests (profile, projects, repositories), and the list call may wait on GitHub for seconds. The cards show «Загрузка…» until the list arrives. The projects call does not block the header.
- The 5-minute cache confuses users who just created a repository. The page text says so; there is no way to bypass it in V1.
- Each uncached list page costs one request of the user's 60 per hour. Paging back and forth is served from the backend cache.

Done in F-GH1.2:
- `src/app/me/repositories/`: the page (`page.tsx`, `?page=` read on the server by `page-param.ts`), the screen and the link dialog. `src/app/me/github-error.tsx`: the shared message component with the `DESIGN.md` table and the countdown hook; `src/app/me/github-texts.tsx`: the name link rule, the date, the labels. `src/components/ui/dialog.tsx`: Radix `Dialog`, restyled like `AlertDialog`. «Импорт из GitHub» on «Мои проекты»; «Проект создан» in the project form.
- Decided with the developer:
  - the project picker is a modal dialog, as `DESIGN.md` says: focus starts on the first project, Escape closes it, and both wait while a link is in flight;
  - after a link only `GET /projects` is read again (titles and «Уже привязан к …»); the repository cards change locally from the link answer, and the list is not reloaded. `DESIGN.md` is updated.
- Other decisions:
  - The page number comes from the server page's `searchParams`, so the route is dynamic; a page change is a `router.push` that reloads only the list. An invalid `?page=` is page 1 and the address is left as it is.
  - Import marker: the move to the form is `/me/projects/{id}?imported=1`. The form keeps the panel text in its state from the first render and removes the marker at once with `window.history.replaceState`, which does not navigate, so the panel survives, and a reload or a later visit shows none. The panel closes on the next successful save and needs `github` in the project (no repository, no panel).
  - The waiting states were part of the F-GH1.2 task, so they are built here for the list and the dialog: `GITHUB_LOGIN_OUTDATED` with «Войти через GitHub», the 429/503 countdown and `GITHUB_UNAVAILABLE` «Повторить», in one component that F-GH1.3 reuses for the form block. The message text keeps the minutes from `details.retry_after_seconds`; the disabled button counts them down. When the countdown ends, «Повторить» reloads a failed list and closes the message of a failed action, as `DESIGN.md` says. The timer reads the clock on every tick and is cleared on unmount.
  - An import countdown disables import and link on every card, since the limit is the user's or the platform's, not one repository's. The dialog has its own countdown; closing it drops the wait, and a too-early link just gets the message again.
  - `GITHUB_REPOSITORY_ALREADY_LINKED` from import or from the dialog marks the card «Привязан» locally, and moves the badge off the card that project linked before.
  - A failed `GET /projects` replaces the cards with the load error and «Повторить»: titles, the dialog and the limit all need it. Pagination is shown only with a loaded list.
- Additions to `DESIGN.md` made in this step: «На этой странице репозиториев нет.» for an empty later page, «Репозиторий: {full_name}» in the dialog, «Проверяем на GitHub…» on the dialog's button, and the focus moving to the confirmation after a link.
- Checked with Vitest + RTL (fetch mocked, fake timers for the countdown; 443 tests), 18 mutations (all fail tests), and lint, typecheck, test and build in a clean clone. The manual check is the README's "Manual repositories check"; it has not been run yet.

### F-GH1.3 — The repository block in the project form, waiting states and the login note (M) [done]

**What**:
- The «Репозиторий GitHub» block per `DESIGN.md`:
  - not linked: the `owner/name` input with the client check;
  - linked: the panel with the relation, fork and archived labels and the languages placeholder;
  - «Заменить репозиторий»;
  - «Отвязать» with its confirmation;
  - the `unavailable` and `relation: "NONE"` warnings;
  - the hint on `/me/projects/new`.
- The GitHub label on «Мои проекты»: the «GitHub» chip and `full_name` on cards of linked projects, from `github` in `GET /projects`.
- The form takes only `github` from link and unlink responses, so unsaved edits are kept.
- Errors of a link from the form go through the shared `GitHubErrorAlert` (`request="link"`), the waiting states of the former F-GH1.4 included:
  - 429 `GITHUB_USER_LIMIT_REACHED` and 503 `GITHUB_RATE_LIMITED`: the countdown from `details.retry_after_seconds`; «Привязать» stays disabled while it runs, and «Повторить» then closes the message;
  - 502 `GITHUB_UNAVAILABLE`: «Повторить» sends the same `full_name` again, once per click;
  - 500 and network errors as in the cabinet. Unlink does not read GitHub, so it has only the cabinet errors and the project 404.
- The line under the form becomes «Демо и скриншоты добавим в следующих версиях.»
- The login screen note switches to the `DESIGN.md` text that names the public repositories (planned since F2).

**Tests** (Vitest + RTL):
- The relation texts:
  - exactly «Владелец репозитория» and «В списке контрибьюторов (по данным GitHub)»;
  - no label for `NONE`;
  - the word «подтверждено» never appears in the rendered block.
- «Форк {parent}» and «Форк» when `parent_full_name` is `null`.
- The placeholder is shown while `synced_at` is `null`.
- Link from the form:
  - the client check sends nothing for an invalid name;
  - a valid name is trimmed and sent;
  - an unsaved title edit survives a successful link and an unlink.
- Unlink sends nothing without confirmation, and on 200 the block returns to the input.
- The `GITHUB_REPOSITORY_NOT_FOUND`, `RELATION_NOT_FOUND`, `ALREADY_LINKED` and project 404 messages render in the block.
- Waiting states in the block (fake timers):
  - a 429 keeps «Привязать» disabled until the countdown ends, and «Повторить» then closes the message without a request;
  - a missing or invalid `retry_after_seconds` gives «Попробуйте позже.» with «Привязать» active;
  - 502 «Повторить» sends the same name again; no request goes out without a click;
  - 500 shows «Код запроса»;
  - the countdown timer is cleared when the form unmounts.
- The label on «Мои проекты»: shown with `full_name` for a linked project, absent for `github: null`; `full_name` links only to a `https://github.com/` URL; markup in it is shown as text.
- The login note test is updated to the new text.

**Manual check** (real GitHub, local backend):
1. Link your own repository by name. The block shows «Владелец репозитория», the description and the date; languages show the placeholder.
2. Link a public repository of another account where you are a contributor. The block shows «В списке контрибьюторов (по данным GitHub)».
3. Link a famous repository you are not related to (for example `torvalds/linux`). The message is «Связь с репозиторием не найдена», and nothing changes.
4. Type a missing name (`your-login/does-not-exist-123`). The message is «Репозиторий не найден», with the spelling hint.
5. Type `not a name`. The format hint appears without a request (check the network panel).
6. Edit the title without saving, then link and unlink. The edit is still in the field.
7. «Заменить репозиторий» with another repository. The block shows the new one; the repository page shows the old one as unlinked.
8. Link a repository that another project already uses. The message is «Репозиторий уже привязан» with a link to that project.
9. «Мои проекты» shows the GitHub label on the linked projects and none on the others; after an unlink the label is gone.
10. The login screen shows the new note.
11. Waiting: with `GITHUB_USER_REQUESTS_PER_HOUR=7` in the root `.env` (the minimum; `docker compose up -d backend`), link by name until «Слишком много обращений к GitHub» appears → «Привязать» is disabled and the minutes count down. Put the value back and restart (the budget lives in the backend's memory).
12. 502: disconnect the computer from the internet (the browser still reaches `localhost`) and link → «GitHub сейчас недоступен»; reconnect and press «Повторить» → the same name is sent again.

The `unavailable` and `NONE` warnings cannot be produced before Phase 6. They are checked in tests only; F-GH1.5 keeps them so (`unavailable` needs the two-404 rule of backend step 6.5). 503 `GITHUB_RATE_LIMITED` and the end of a long countdown are checked in tests only.

**Risks**:
- Mixing an immediate action (link) into a form with a separate «Сохранить» can surprise users. The note under the block and the confirmation text are the mitigation, and taking only `github` from the response keeps edits safe.
- A link waits on GitHub for up to several seconds (up to 7 requests). The button text shows the wait, and every button is disabled meanwhile.
- The countdown is a client timer. It reads the clock on every tick, so it stays right after a laptop sleeps; the API stays the source of truth, and a too-early retry just shows the message again.

Done in F-GH1.3:
- `src/app/me/projects/repository-block.tsx`: the block in the form (`project-editor.tsx` passes the stored project and takes back only `github`). `src/app/me/github-texts.tsx` gained the relation labels, the warnings, the placeholder and «Форк {parent}». The label on «Мои проекты» lives in `projects-screen.tsx`. The login note uses the `DESIGN.md` text.
- Decided with the developer:
  - the login note is part of this step, in its own commit;
  - `GITHUB_REPOSITORY_ALREADY_LINKED` in the form reads `GET /projects` once, only on that error, to name the other project; if that read fails, the text says «к другому вашему проекту».
- Other decisions:
  - The block keeps its own request state and tells the form through `onPendingChange`, so a link or unlink disables the form's buttons and fields, and a save disables the block. The form keeps one `saved` project; a link or unlink replaces only its `github`, so `changedFields` and «Сохранить» stay as they were.
  - The block sits inside the `<form>`: its buttons are `type="button"`, and Enter in the input is cancelled and links.
  - A 422 `VALIDATION_ERROR` from the API shows the same format hint as the client check, not an alert. The project's 404 on link or unlink uses the form's «Проект не найден», as other form actions do.
  - The countdown and «Повторить» come from the F-GH1.2 component. «Повторить» after a 502 sends the name that failed, not the input's current text; after a countdown it closes the message.
  - Unlink errors use the cabinet alert (`RequestErrorAlert`): unlink does not read GitHub.
  - Focus: after a link it moves to the linked panel, after an unlink to the input, after «Заменить репозиторий» to the input; the unlink confirmation is an `AlertDialog` with the focus on «Отмена», like project deletion.
  - With `synced_at` set the placeholder is hidden and nothing replaces it until F-GH1.5.
- Checked with Vitest + RTL (fetch mocked, fake timers; 481 tests), 16 mutations (all fail tests; the Enter mutation first survived because jsdom does not submit a form on Enter, so the test now checks that the key is cancelled), and lint, typecheck, test and build in a clean clone. The manual check is the README's "Manual project repository check".

### F-GH1.4 — Waiting and failure states [folded]

Folded on 2026-10-31 (the owner): the list page and the link dialog got these states in F-GH1.2, and the form block gets them in F-GH1.3 with the same component (`src/app/me/github-error.tsx`). Its tests and manual steps moved there.

### F-GH1.5 — Sync status, languages and «Обновить данные» (M; after backend 6.4) [done]

Screens, texts and rules: "Sync status, languages and «Обновить данные»" in `DESIGN.md`; mockup `repository-sync.png`. One PR, one commit per item below.

**What**:
1. API client (`github.ts`):
   - `syncRepository(githubRepoId): Promise<GitHubSync>` for `POST /integrations/github/repositories/{id}/sync`. It refuses an id that is not a positive safe integer without a request, as `importRepository` does, and reads the 202 body with the existing `GitHubSync` whitelist (a wrong shape is `INVALID_RESPONSE`). It lives in `github.ts`, because it answers with a sync state, not a project.
   - `GITHUB_SYNC_TOO_SOON` in `GITHUB_ERROR_CODES`; `retryAfterSeconds` reads it too.
2. Languages: `src/lib/github-languages.ts` turns `languages` into at most 6 chips and «Другие» with whole-percent shares, «<1 %», and no shares for a sum of 0 bytes. The panel shows the chips with their caption once `synced_at` is set, the empty-list text, and the data date «Данные GitHub от {date, time}».
3. The sync message and «Обновить данные»:
   - the message by status (one message for `QUEUED` and `SYNCING`) in a live region;
   - the button with «Ставим в очередь…», disabled while a job is active or a request runs, the pause «Обновить через N мин» from `next_manual_sync_at` with its hint;
   - 202 replaces `github.sync`; `TOO_SOON` and `USER_LIMIT` with the countdown; a sync 404 reads the project once.
   - `useRetryCountdown` gains a start from a moment (`next_manual_sync_at`); the start from an error stays and uses it. `GitHubErrorAlert` learns the `sync` request.
   - The block's sync request uses `onPendingChange` like a link, so the form's buttons are disabled meanwhile.
4. Polling, in its own file next to the block (`repository-sync.tsx`, as `repository-block.tsx` already has 446 lines):
   - `GET /projects/{id}` every 5 seconds while `QUEUED` or `SYNCING`, only `github` taken;
   - only while the tab is visible, with one read when it is shown again;
   - at most 24 reads in a row; three failed reads in a row stop it; «Проверить снова»;
   - cancelled by any form or block request, and a late answer is dropped unless its `github_repo_id` matches and no request started since it was sent;
   - 401 → `/login`, 404 → «Проект не найден»; cleared on unmount.
5. Docs: the README's "Manual project sync check" and this step marked done.

Not changed: «Мои проекты» and `/me/repositories` (no sync state in their contract data).

**Tests** (Vitest + RTL, fetch mocked, fake timers; about 55 new, about 535 in all):
- Client: method, path, `credentials: "include"`, the 202 body read and an extra field dropped, an unknown status as `INVALID_RESPONSE`, a bad id without a request; `retryAfterSeconds` for `TOO_SOON`.
- Shares: rounding, «<1 %» under 0.5 %, a sum of 0, exactly 6 and 7 languages, «Другие» summed, an empty list.
- Panel: every row of the message table, with and without `synced_at`; the date shown with `FAILED`; the placeholder only while `synced_at` is `null`; the warnings together with a message; GitHub text as text.
- Button:
  - disabled while `QUEUED` or `SYNCING`, during a request and during a countdown;
  - the pause text and hint, and the button active when it ends, without a request;
  - 202 starts polling and moves the focus to the panel;
  - a double click sends one request;
  - `TOO_SOON` and `USER_LIMIT` with the countdown, with and without a valid `retry_after_seconds`;
  - a sync 404 reads the project once;
  - 401; 500 with «Код запроса»; a network error.
- Polling:
  - starts on mount with an active status, after a link and after a 202;
  - the 5-second interval; stops at `SYNCED`, `FAILED` and `NOT_SYNCED`;
  - 24 reads, then the message; «Проверить снова» sends one read and a new series;
  - a hidden tab sends nothing, and a shown tab sends one read at once;
  - three failed reads in a row;
  - 401; 404;
  - cleared on unmount.
- Edits and races: unsaved edits stay after a polling answer; a link or unlink cancels a read in flight; a late answer after an unlink is dropped; a save keeps the `github` of its own answer.
- Mutations, about 15, among them:
  - pause: the comparison with `next_manual_sync_at` (`<` ↔ `<=`);
  - polling: no stop at `FAILED`, polling a hidden tab, no cancel on a link, an answer taken without the `github_repo_id` check;
  - button: active while `SYNCING`;
  - shares: `Math.round` → `Math.floor`, no «Другие», no «<1 %»;
  - errors: `TOO_SOON` without a countdown.

**Manual check** (real GitHub, local backend, the worker run by hand per the backend README; it goes to the README as "Manual project sync check"):
1. With the worker stopped, link a repository → «Получаем данные с GitHub…», «Обновить данные» disabled, a `GET /projects/<id>` every 5 seconds in Network.
2. After 2 minutes polling stops with «Синхронизация идёт дольше обычного…».
3. Start the worker, press «Проверить снова» → within 5–10 seconds «Данные GitHub от <date, time>», the language chips with shares, «Обновить через N мин» and the pause hint.
4. Change the title without saving and wait for the end of a sync → the edit is still in the field, «Сохранить» is active.
5. The pause: `GITHUB_MANUAL_SYNC_COOLDOWN_SECONDS=60` in the root `.env`, `docker compose up -d backend` → the button becomes active after a minute without a request; pressing it → «Ставим в очередь…», then «Получаем…», then the new date. Put the value back.
6. `TOO_SOON`: with the pause of step 5, press «Обновить данные» in a second tab of the same project, then in the first before it reloads → «Данные недавно обновлялись» with the countdown.
7. `FAILED`: run the worker with `-e GITHUB_WORKER_MAX_ATTEMPTS=1`, disconnect the computer from the internet after it has started, press «Обновить данные» → «Не удалось обновить данные с GitHub. Показаны данные от …». Reconnect and run the worker as usual.
8. Your request limit: `GITHUB_USER_REQUESTS_PER_HOUR=7` and the pause of step 5; a link, then «Обновить данные» after the pause → «Слишком много обращений к GitHub». Put the values back.
9. Hide the tab during `QUEUED` → no reads; show it → one read at once.
10. Link your own empty public repository → «GitHub не нашёл в репозитории кода на известных ему языках.»
11. Narrow screen (375 px): the chips wrap, no horizontal scroll.

Checked by tests only: the `unavailable` warning (two 404s in a row, backend step 6.5), `NONE` from a sync, three failed reads in a row, a late polling answer after an unlink, and a sync 404.

**Risks**:
- The pause is counted by the browser's clock; the `Date` header is not readable through CORS. A fast clock enables the button early and gets `TOO_SOON` with the server's wait; a slow one waits longer by the difference.
- Until the Compose service of backend step 6.6, a job stays `QUEUED` while nobody runs the worker; the limit of 24 reads keeps the form from polling forever.
- The pause and the status belong to the repository: another user's link to the same repository starts a pause here. The texts avoid «вы».
- A polling answer races with link, unlink and save; the cancel and the `github_repo_id` check are the mitigation, and tests cover the late answer.
- «10 минут» in the hint is the backend's default (`GITHUB_MANUAL_SYNC_COOLDOWN_SECONDS`); changing the setting needs the text changed too.

Decided with the owner (2026-11-01):
- Languages as chips with whole-percent shares of bytes: the first 6, then «Другие — N %», «<1 %» under 0.5 %; computed in `src/lib/github-languages.ts`.
- One message for `QUEUED` and `SYNCING`.
- Polling every 5 seconds, only while the tab is visible, at most 2 minutes (24 reads).
- The data date with the time.
- The button is «Обновить данные»; during a pause it is disabled with a countdown and a hint.
- The mockup `repository-sync.png` (11 states and a rules card) was drawn before the code. The mockup decides the layout; `DESIGN.md` and the contract win where it differs.

Done in F-GH1.5:
- `src/lib/api/github.ts`: `syncRepository` and `GITHUB_SYNC_TOO_SOON`. `src/lib/github-languages.ts`: the shares. `src/app/me/github-texts.tsx`: the chips, the empty-list text and the data date. `src/app/me/github-error.tsx`: the `sync` request, the `TOO_SOON` card and a countdown started from a moment. `src/app/me/projects/repository-sync.tsx`: the message and the polling hook; `repository-block.tsx` holds the button and the pause.
- Decisions made while building:
  - The form's `onGitHub` takes an updater (`current github → new github`), not a value: a 202 or a polling answer is applied only while the form still shows the repository it was sent for, checked against the state at the moment it lands, not against the props of an older render.
  - The polling effect reads its callbacks through `useEffectEvent` (React 19), so a new `onGitHub` on every render of the form does not restart the series and its 24-read count.
  - A late answer is dropped in two ways: a form or block request cancels the read in flight (abort plus a flag checked after `await`), and the updater compares `github_repo_id`. The second is defence in depth: the mutation that removes it survives, since every path that changes the repository runs a request and cancels the read first.
  - The pause from `next_manual_sync_at` and an error's countdown are separate: the button text shows the pause only while no error countdown runs, so the error card and the button never show two different numbers.
  - The `TOO_SOON` card is not in `github-states.png`; its text and tone follow `DESIGN.md` (a label like the other waits).
- Checked with Vitest + RTL (fetch mocked, fake timers; 548 tests), 28 mutations (27 fail tests; the unmount mutation first survived, so a test now checks that a tab shown after the form is closed reads nothing; the `github_repo_id` check survives as described above), and lint, typecheck, test and build in a clean clone. The manual check is the README's "Manual project sync check".

### F-GH1.6 — The sync message of an unavailable repository (S; after backend 6.5) [done]

After backend step 6.5 an unavailable repository's job ends `FAILED`, so the panel would show «Не удалось обновить данные с GitHub…» next to «Репозиторий недоступен…», and «Показаны данные от …» next to a warning that says the repository is gone. Decided with the owner on 2026-11-04: with `unavailable: true` a `FAILED` job shows no sync message (`DESIGN.md`, the message table). The stopped-polling messages and `QUEUED` stay. Tests: `FAILED` with and without `unavailable`, with and without `synced_at`.

- Done: the condition sits in the `FAILED` branch of `syncMessage`, after the stop and active checks. The warning got a live region of its own, `aria-live="polite"`, mounted while empty, so it is still announced now that the message is gone (decided with the owner on 2026-11-05). The placeholder, the actions, polling and the pauses are unchanged, and no backend or mockup changed.
- Checked with Vitest + RTL (554 tests), 10 mutations (9 fail tests; the one that moves `FAILED && unavailable` above the stop checks survives, as a stopped poll needs an active status, so the two never meet in the form), and lint, typecheck, test and build in a clean clone. The manual check is step 12 of the README's "Manual project sync check".

### Decided

- **F-GH1.4 folded into F-GH1.3** (2026-10-31, the owner). F-GH1.2 built the waiting states and their shared component for the list page and the link dialog, so only the form block was left; F-GH1.3 builds it with the same component, and its tests and manual steps are listed there. Rejected: keeping F-GH1.4 as a separate small PR that would only repeat the form block's error tests.

- **The repository of a project in `GET /projects`** (2026-10-31, the owner). `ProjectSummary` gets a nullable `github: {full_name, html_url}`: no relation, languages or sync state. Backend step 5.6 implements it before the F-GH1 code. The «GitHub» label on «Мои проекты» and the line «Уже привязан к …» in the link dialog rely on it. Rejected: loading each project with `GET /projects/{id}` (up to 50 requests) and dropping both elements from the mockups.

### Open questions

- **Opening the repository page for a specific project.** The form's «выберите из своего списка» opens `/me/repositories` without preselecting the project in the link dialog. A preselect (`?project={id}`) would save a step; it is left out of F-GH1 unless the owner asks for it.

## F-GH2 — GitHub on public cards (M; after backend 6.7) [done]

**Goal**: a visitor sees on a project's public card what GitHub says about its repository, with the source marked and kept apart from the developer's text (ADR-019).

Screens, texts and rules: "GitHub on public cards" in `DESIGN.md`, mockup `public-cards.png`. The block on the public project page comes with that page in Phase 4.

- Done: the shared texts moved from `app/me/github-texts.tsx` to `src/components/github-texts.tsx` (the source label, the relation labels, the languages caption, `isGitHubUrl`, `RepositoryName`), so the public page imports nothing from the cabinet. `RELATION_LABEL` holds the two public values, and the repository block checks `NONE` itself.
- `readPublicGitHub` reads `github` through a whitelist without `pushed_at`. A wrong shape is `github: null` plus one line in the server log per project per request (project id and field name, no values); a missing field is `null` without a log. This differs from the cabinet readers, where a wrong shape is an unexpected body: on the public page the block must not take the profile down.
- `languageShares(languages, shown = 6)` takes the number of chips, 3 on a card.
- `project-github.tsx` holds `CardGitHub` and `RowGitHub`, Server Components. The date is the day in UTC, so there is no hydration mismatch and no client JS. A row became a column: the former row, then the block.
- Decided with the owner: the mockup wins over the cabinet's badge style, so chips use `CHIP`; an empty language list hides the languages and their caption; a row follows the mockup (one wrapping line, the date wraps after the rest).
- Checked with Vitest + RTL (633 tests, 0 skipped), 30 mutations, all failing tests, lint, typecheck and build. The date tests set `process.env.TZ` to `Asia/Tokyo` in `vi.hoisted`, before the formatter is built, with a test that the zone took effect: CI runs in UTC, where a formatter without `timeZone` would pass. Looked at in a browser against a stand-in API at 1200 and 375 px. The manual check is the README's "Manual public GitHub check".

## C.2 — Contacts in the cabinet and on the public page (M; after backend C.1) [done]

**Goal**: a developer enters contacts in the profile form, and a visitor reaches them from the public page; the email and the phone are requested only on a click (ADR-0020).

Screens, texts and rules: "Contacts on the public page" and "Contacts in the profile form" in `DESIGN.md`, mockup `profile-contacts.png`. The backend, OpenAPI and migrations did not change.

- Done, API layer: `Contact`, `ContactWrite` and `contacts` in `OwnProfileResponse` and `ProfileUpdate`; `profileContactErrors` for `loc` `["body", "contacts", <index>, <field>]` and `["body", "contacts"]`, next to `profileFieldErrors`, whose behavior did not change. `readContacts` in the public reader (a wrong shape is `[]` and one log line; `EMAIL` and `PHONE` always lose their values). `revealContact` checks the answer: the requested type and `url` equal to `mailto:` or `tel:` plus the value.
- Done, public page: `profile-contacts.tsx` (Server Component: the section and the link checks) and `contact-reveal.tsx` (client: props `type` and `slug`, four states, a live region, the focus moves to the link). The hero button «Контакты».
- Done, cabinet: `app/me/profile-contacts.tsx` with the block and the pure functions `contactsForm`, `buildContacts` and `contactErrorTexts`; `ProfileEditor` adds `contacts` to the PATCH only when the built list changed. `FormField` got the optional `counter` flag.
- Decided with the owner (2026-11-16): the place of the section, the order, the phone as E.164, no counter on contact fields, the fields show the response and keep «Сохранено как: …» (`DESIGN.md`). List errors have no texts of their own: the form cannot produce them, so they fall to the generic error.
- Checked with Vitest + RTL (686 tests), lint, typecheck and build.
- Checked by hand on 2026-11-16 against the local stack, all steps of the README's "Manual contacts check": errors under their fields, normalized values with «Сохранено как», no `contacts` in a PATCH without contact changes, a second save with LinkedIn, the limit of 3, no email or phone in the page HTML or the profile JSON, the reveal with the focus on the link, the error and «Повторить» with the backend stopped, a private profile (404), clearing to `[]`, and the layout at 800 and 1280 px.

## 4.5 — Demo and screenshots in the cabinet (M; after backend 4.1–4.2) [done]

**Goal**: a developer adds a demo link and up to 6 screenshots to a project in the project form (ADR-0022, ADR-0023).

Screens, texts and rules: "«Демо и скриншоты» in the project form" in `DESIGN.md`, mockup `project-media.png` (states A–H and the error table). API: `demo_url` in `ProjectWrite` / `ProjectResponse` and the "Screenshots" section of `docs/api/API_CONTRACT.md`. The backend, OpenAPI and migrations do not change.

One PR, one commit per item:

1. API layer: `demo_url` and `screenshots` in the project types; `uploadScreenshot` (`multipart/form-data` with `file` only; no `Content-Type` set by hand), `updateScreenshotCaption`, `deleteScreenshot`, `reorderScreenshots`, each returning the list; the error codes `SCREENSHOT_LIMIT_REACHED`, `SCREENSHOT_ORDER_MISMATCH`; a 413 read by its status, since Nginx answers with HTML.
2. `demo_url` as a form field: in the dirty check and the PATCH of changed fields, an emptied field as `null`, the errors under the field.
3. The screenshots block (`app/me/projects/screenshots-block.tsx`): the note, the counter, upload with the two checks before sending, rows with the caption, ▲▼ and the delete dialog, the live region, the focus rules; the 404 rule (reload the project, then decide).
4. The top panel: the link to the public page or the note (slug and status from `GET /profile`); the line «Демо и скриншоты добавим в следующих версиях.» removed with its test.

Done when:

- the block matches `project-media.png` at 1280 and 375 px;
- Vitest + RTL cover: the pre-send checks, every error row of the table, the 6 of 6 state, the reorder body (the whole set), unsaved field edits kept after each screenshot call, the focus after upload, delete and move, the 404 rule;
- lint, typecheck, build and the tests pass;
- a manual check against the local stack is written in `frontend/README.md` and done: upload of JPEG, PNG, WebP and a broken file, a file over 5 MB, the 7th upload, caption, reorder, delete, the demo link with `javascript:`, the file opening at its `/media/` URL.

Done (2026-11-19), four commits as planned:

- `apiFetch` takes `form?: FormData` and sets no `Content-Type` for it. `mediaUrl` puts a `/media/` path on the `NEXT_PUBLIC_API_URL` origin (FastAPI in development, Nginx in production) and returns `null` for anything else, so a foreign URL never reaches an `img`.
- `demo_url` joined `PROJECT_TEXT_FIELDS`, so the existing dirty check, PATCH of changed fields and per-field errors cover it; only the `invalid_url` text is new.
- `ScreenshotsBlock` follows `RepositoryBlock`: the form passes `busy`, takes only `screenshots` from each answer, and both blocks' requests disable the form's buttons. Unsaved captions are kept by screenshot id, so they move with a reorder. A file with an empty `type` goes to the server.
- `Account` carries `slug` and `status` from `GET /profile`; the link appears once the profile is loaded. It leads to a 404 until step 4.6.
- Found while testing: the caption label's hidden part was glued to «Подпись» in the accessible name («Подписьк скриншоту 1»); fixed with a space outside the hidden span.
- Checked with Vitest + RTL (740 tests), lint and typecheck. Not checked here: `next build` (Google Fonts unreachable from this machine; CI builds it).
- Checked by hand on 2026-11-19 against the local stack (backend image rebuilt with migrations up to 4.2a), all steps of the README's "Manual demo and screenshots check": JPEG, PNG and WebP uploaded and shown from `/media/`, the upload sent without a preflight, the focus in the new caption; a broken file, a file over 5 MB and a GIF refused, the last two without a request; 6 of 6 with the button off; a caption saved with Enter and cleared to `null`; a reorder keeping an unsaved title; delete behind the dialog, Escape sending nothing, the old file answering 404; `javascript:` refused, `HTTPS://Example.com` saved as `https://Example.com` with «Превью демо» on row 1, then cleared to `null`; the public page link for a published project in a published profile and the note once it was hidden; a hidden project's file opening without cookies (as ADR-0022 allows); 375 px with no horizontal scroll. Found: the caption counter wrapped to two lines at 375 px; it no longer wraps.

## 4.6 — The public project page (M; after 4.5 and backend 4.3) [done]

**Goal**: a visitor opens a project from the profile and sees the demo first, then the screenshots, the developer's texts and the GitHub data (PRD «Demo-first project page», ADR-0023).

Screens, texts and rules: "Public project page" in `DESIGN.md`, mockup `project-page.png` (states A–F and the rules card). API: `GET /public/profiles/{slug}/projects/{id}` (`PublicProjectPage`, step 4.3).

One PR, one commit per item:

1. `getPublicProject` (5 s timeout, `cache: "no-store"`, 404 → `null`) and `readPublicProjectPage`: the whitelist, `github` through `readPublicGitHub`, the demo link check and the screenshot check, each with one server log line without values.
2. The route `app/u/[slug]/projects/[id]/`: the address checks (slug, canonical UUID, 308 to lowercase), one API call per request shared through `headers()` like the profile, the project 404 and the error page with «Повторить», `generateMetadata`.
3. The page: title, demo block, screenshots, the four text blocks, the GitHub section (the F-GH2 component), the back link; Server Components only, no client JavaScript.
4. The links from the profile: the title of a featured card and of an «Другие проекты» row.

Done when:

- the page matches `project-page.png` at 1280 and 375 px in the four states, and the 404;
- tests cover: the whitelist, a wrong `github` hiding only its section, a `demo_url` with another scheme hiding the demo block, a screenshot with a foreign `url` dropped, the preview not repeated in the gallery, the hidden empty blocks, the route's calls of `notFound()`, `permanentRedirect()` and the thrown error against a mocked fetch (the real codes 200, 404, 308 by hand: there is no Playwright yet), the escaped text;
- lint, typecheck, build and the tests pass;
- a manual check against the local stack is written in `frontend/README.md` and done: a published project with and without a demo and screenshots, a draft, a hidden and an archived project (404), a private profile (404), the link from a card and a row.

Done (2026-11-19), in five commits instead of four: the route and the page went together, as the route has nothing to render without the page, and a layout fix came from the browser check.

- `perRequest(key, load)` in `src/lib/per-request.ts` holds the one-call-per-request rule of the profile (the `WeakMap` keyed by `headers()`); the profile uses it too. The slug pattern, the UUID pattern and the site title moved to `app/u/[slug]/address.ts`, since a page file may not export them.
- `getPublicProject` and its reader sit next to `getPublicProfile` in `public-profile.ts` and share its helpers. The owner's `avatar_url` is not read: the page does not show it. `isMediaPath` is the check `mediaUrl` already made, now also used by the reader.
- The header and «От автора» moved out of `ProfileView` into `public-parts.tsx`; `CardGitHub` takes `divided={false}` for its own section; `MessageScreen` may have no buttons, for the project 404.
- The view is tested with RTL in jsdom (`project-view.test.tsx`), the route in node against a mocked fetch (`page.test.tsx`): `jsdom` has no types here, so the route tests read the HTML as a string.
- Found in the browser: «От автора» stretched to the full width in the column of the title block; it now sits in a row of its own.
- Checked with Vitest + RTL (819 tests), lint and typecheck. Not checked here: `next build` (Google Fonts unreachable from this machine; CI builds it).
- Checked by hand on 2026-11-19 against the local stack, on a test project and the existing ones: the demo with the preview and the gallery from the second screenshot, the lazy images with their sizes, the links and their `rel`, the tab title, the page without a demo (all screenshots, numbered from 1) and without both (texts only), the titles on the profile linking to the pages; with `curl` 200, 308 to the lowercase address, 404 for a malformed id and a random UUID; a hidden project 404 and back to 200; 375 px with no horizontal scroll and the demo button across the width. Not checked by hand: the host in place of the preview (a demo without screenshots), the GitHub section, a draft, an archived project and a hidden profile, the error screen; the tests cover them, and the backend tests of 4.3 cover the 404 cases.

## 9.7b — Account deletion and the data policy page (S; after backend 9.7a) [done]

**Goal**: a developer deletes the account from the cabinet, and anyone reads what is stored and for how long (ADR-0028).

Screens and texts: «Удаление аккаунта» under "Cabinet" and «Политика данных» in `DESIGN.md`. API: `DELETE /auth/me` (step 9.7a).

Done (2026-11-20):

- `deleteAccount()` in `lib/api/auth.ts`; `AccountDeletion` in `app/me/account-deletion.tsx`, under the profile form in `CabinetScreen`.
- `/privacy` in `app/privacy/page.tsx`; the footer link in the root layout, the link in the login note and in the deletion section.
- Checked with Vitest + RTL (828 tests), lint, typecheck and `next build`. In the browser against the local stack: the section, the dialog (focus on «Отмена», «Удалить навсегда» disabled for a partial login, «Отмена» closes it), `/privacy` and the footer, without console errors. Not checked by hand: a real deletion (the tests and the backend tests of 9.7a cover it); see "Manual account deletion check" in `frontend/README.md`.

## 7.4 — The analytics screen (M; after backend 7.2 and 7.3)

**Goal**: the developer sees the counters of the profile and of each project for 7, 30 or 90 days, without the numbers reading as people or as a ranking (ADR-0029).

Screen and texts: "Analytics" in `DESIGN.md`, mockup `analytics.png`. API: `GET /analytics/profile` and `GET /analytics/projects/{id}` (step 7.2).

- **7.4a** [done]: the mockup `analytics.png` drawn as HTML in `docs/frontend/mockups/src/analytics.html`, the screen in `DESIGN.md`; documents only, no code.
- **7.4b** [done]:
  - `getProfileAnalytics(days, init)` and `getProjectAnalytics(id, days, init)` in `lib/api/analytics.ts` with the response types;
  - `app/me/analytics/page.tsx` and `analytics-screen.tsx` on `CabinetPage` and `useAccount`; the tab «Аналитика» in `CabinetTabs`;
  - the funnel, the project table, the day panel with the chart and «Таблица по дням», every state of the table in `DESIGN.md`.

Done (2026-11-21): the client in `lib/api/analytics.ts` with a shape check (`INVALID_RESPONSE` otherwise); `app/me/analytics/` — `analytics-screen.tsx`, `project-days.tsx` (the chart from `div` bars, no chart library), `dates.ts` (UTC days split as text, never through `Date`). Vitest + RTL: 867 tests, lint and typecheck pass; `next build` not run locally (the sandbox cannot reach Google Fonts), CI runs it. Checked in the browser against the local stack with a temporary session and seeded counters: 7, 30 and 90 days, an opened project and its tooltip, 375, 700 and 1024 px without horizontal scroll. Found on the way: the table did not fit under 1024 px and the funnel under 768 px, so those are the breakpoints (DESIGN.md); the backend answered 500 for a draft without a title, so `title` is nullable in the profile analytics response (a backend test added, the contract updated).

Done when: Vitest + RTL cover the client (paths, `days`, credentials), the funnel numbers without percentages, the API order of projects, the period change aborting the older request, one opened project at a time and its reload for a new period, and every state; lint, typecheck and `next build` pass; the screen is checked in the browser at 1280 and 375 px with counters seeded in the local database.

## 9.9 — Соглашение и согласие на распространение (M; после бэкенда 9.9b и 9.9c)

**Цель**: человек принимает пользовательское соглашение до первого изменения в кабинете и публикует профиль только с согласием на распространение — по категориям и с условиями, которые видны на его странице (ADR-0030).

Экраны и тексты: «Пользовательское соглашение — слой кабинета» и «Согласие на распространение» в `DESIGN.md`, макеты `terms.png` и `consent.png`. API: `GET /auth/me` (`terms_accepted`), `POST /auth/me/terms`, `POST /profile/publish` с `DistributionGrant`, `POST /profile/unpublish`, `distribution` в обоих ответах профиля (шаг 9.9b).

- **9.9d** [done]: макеты `terms.png` и `consent.png`, нарисованные HTML в `docs/frontend/mockups/src/terms.html` и `consent.html`; экраны в `DESIGN.md`; только документы, без кода.
- **До 9.9e, бэкенд** [done]: `POST /profile/unpublish` без `require_terms` — отзыв согласия не должен требовать нового соглашения; тест, что отзыв проходит при непринятой версии.
- **9.9e**:
  - тексты `frontend/src/legal/terms-v1.md` и `distribution-v1.md` (черновики до проверки юристом), версии из имени файла;
  - `useAccount` читает `GET /auth/me` вместе с `GET /profile`; слой соглашения в `CabinetPage` для всех `/me/*`; `acceptTerms(version)` в `lib/api/auth.ts`; 403 `TERMS_NOT_ACCEPTED` от любого изменения перечитывает `/auth/me`;
  - диалог «Публикация профиля» и «Изменить согласие» (одна компонента), `publishProfile(grant)` с `DistributionGrant`; блок «Согласие на распространение» с отзывом через `AlertDialog`; «Скрыть» уходит из формы;
  - метки «Не публикуется» в форме профиля и контактов, примечание в «Мои проекты», «Открыть на странице» скрыта без `PROJECTS`;
  - «Отображаемое имя» с подсказкой о псевдониме и в текстах `PROFILE_INCOMPLETE`;
  - `readDistribution` на публичном профиле (обязательное поле, неверная форма — экран ошибки) и раздел «Условия распространения»;
  - страница `/terms`, ссылка в подвале и в примечании экрана входа;
  - `/privacy` по ADR-0031 (основания, места и сроки по целям, 3 года для согласий, 30 дней для копий) и текст диалога удаления аккаунта о записи согласий.

Готово, когда: Vitest + RTL покрывают слой соглашения (первый вход, новая версия, 409, 403 из кабинета, выход и удаление без соглашения), диалог (обязательные категории заблокированы, необязательные не отмечены, «Отметить все заполненные», нет выбора условий по умолчанию, «хотя бы один пункт», ошибки по `loc`, версия в запросе), блок согласия, отзыв, метки «Не публикуется» и обязательный `distribution` на публичной странице; lint, typecheck и `next build` проходят; экраны проверены в браузере на 1280 и 375 px против локального стека.

## F7+ — Demos, GitHub data, contacts

**Goal**: add project pages and technical evidence as the backend provides them.

- The public project page `/u/{slug}/projects/{id}`, demos and screenshots — steps 4.5 and 4.6, done above.
- GitHub: the cabinet (repository list, import, link, sync status) and the GitHub block on project cards — steps F-GH1 and F-GH2 in DEVELOPMENT_PLAN, after backend Phases 5–6 (ADR-016–ADR-019). F-GH1 and F-GH2 are planned above. There is no profile-level «Данные GitHub» block in V1.
- Contacts on the cabinet and the public page — step C.2, done above.
- Analytics — V1.1: step 7.3 is done (`AnalyticsTracker` on both public pages: the view after the mount, clicks on links marked with `data-analytics`, the project from `data-analytics-project`; `trackEvent` in `lib/api/analytics.ts`); step 7.4 (the analytics screen) is done above (7.4a the mockup, 7.4b the code).
- Read-only IDE view — after V1 (decided by the owner on 2026-11-04): the file tree is deferred (ADR-018), and file content is still an open question (ADR-011).

Each of these gets its own goal, done criteria and tests when its backend contract exists.
