# Схема базы данных V1

Документ синхронизируется с кодом в том же PR, что вносит миграцию.
Источник истины по решениям — ADR в `docs/release/v1/adr/`.

## Сущности

```text
-- Аккаунт
users
auth_sessions

-- Профиль
profiles
profile_contacts          (V1, шаг C.1–C.2)

-- Проекты
projects
technologies
project_technologies
featured_projects
project_screenshots       (ADR-0022)

-- GitHub
github_accounts
github_repositories
project_repositories
github_sync_jobs
github_sync_category_status
github_contributors       (отложено, не V1 — ADR-0010, ADR-0018)
github_commits            (отложено, не V1 — ADR-0010, ADR-0018)

-- Аналитика
analytics_daily_counts    (V1.1)

-- Согласия
consent_events            (V1, шаг 9.9b)

-- Рекрутеры
saved_candidates          (v2.1, шаг A.2)
```

Нет отдельной сущности `PROJECT_CONTRIBUTION`: поля `role` и `contribution` — обычные текстовые поля `projects` (ADR-0004).
Нет отдельной таблицы `project_demos`: демо — столбец `projects.demo_url` (Phase 4, шаг 4.1 — [ADR-0023](../release/v1/adr/0023-demo-link-without-iframe.md)). Файлы скриншотов лежат в томе `media`, в базе — только `storage_key` ([ADR-0022](../release/v1/adr/0022-media-on-host-volume.md)).
Нет `EXPERIENCE`, `EDUCATION`, `SKILL` — перенесено после V1.

V1 хранит только метаданные и языки репозиториев (ADR-0018). README, дерево файлов, контрибьюторы и коммиты отложены — не отклонены; когда вернутся, добавятся столбцы и таблицы без изменения архитектуры воркера.

## Связи

```text
users 1:0/1 profiles        (у рекрутера нет; ADR-0036)
users 1:N auth_sessions
users 1:0/1 github_accounts (у рекрутера нет)
users 1:N projects (owner)
users 0:N consent_events   (ON DELETE SET NULL: события переживают аккаунт)
users N:M profiles через saved_candidates (рекрутер сохраняет профиль; ADR-0037)

profiles 0:N profile_contacts
profiles 1:N featured_projects (0..3)
projects 1:0/1 featured_projects

projects 1:N project_technologies
technologies 1:N project_technologies
projects 1:N project_screenshots      (Phase 4, 0..6)
projects 0:1 project_repositories

github_repositories 1:N project_repositories  (разделяется между пользователями; ADR-0017)
github_repositories 1:N github_sync_jobs
github_repositories 1:N github_sync_category_status
github_repositories 1:N github_contributors    (отложено)
github_repositories 1:N github_commits         (отложено)
```

## Таблицы

### `users`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `kind` | VARCHAR(20) NOT NULL, по умолчанию `DEVELOPER` | `DEVELOPER` / `RECRUITER`; не меняется ([ADR-0036](../release/v2.1/adr/0036-recruiter-sign-in-yandex-id.md)) |
| `github_user_id` | BIGINT UNIQUE | Числовой ID GitHub — идентификатор разработчика |
| `github_login` | VARCHAR(255) | Login GitHub |
| `yandex_user_id` | VARCHAR(64) UNIQUE | `id` Яндекса строкой — идентификатор рекрутера (`uq_users_yandex_user_id`) |
| `yandex_login` | VARCHAR(255) | Логин Яндекса, обновляется при каждом входе |
| `email` | TEXT | Nullable, не уникальный |
| `created_at` | TIMESTAMPTZ NOT NULL | |

CHECK `ck_users_kind`: у `DEVELOPER` заполнена только пара GitHub, у `RECRUITER` — только пара Яндекса. У рекрутера нет строк в `profiles` и `github_accounts`.

Оба id стабильны, не меняются при переименовании. Подробнее: ADR-0012.

---

### `auth_sessions`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK → users | ON DELETE CASCADE |
| `token_hash` | TEXT UNIQUE NOT NULL | SHA-256 от сессионного токена |
| `created_at` | TIMESTAMPTZ NOT NULL | |
| `expires_at` | TIMESTAMPTZ NOT NULL | Контролируется приложением |

Cookie содержит случайный непрозрачный токен; в БД хранится только хэш. Выход — удаление строки. Просроченные строки всех пользователей удаляются при каждом входе ([ADR-0028](../release/v1/adr/0028-account-deletion-hard-and-immediate.md)). Подробнее: ADR-0012.

---

### `profiles`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID UNIQUE FK → users | ON DELETE CASCADE |
| `slug` | TEXT UNIQUE NOT NULL | Строчные буквы, цифры, дефисы; 3–39 символов; зарезервированные слова исключены |
| `status` | VARCHAR(20) NOT NULL | `PRIVATE` / `PUBLISHED` |
| `display_name` | TEXT | ≤ 100; nullable; trimmed, никогда пустой |
| `headline` | TEXT | ≤ 160; nullable |
| `bio` | TEXT | ≤ 2000; nullable |
| `location` | TEXT | ≤ 100; nullable |
| `created_at` | TIMESTAMPTZ NOT NULL | |
| `updated_at` | TIMESTAMPTZ NOT NULL | Обновляется приложением при каждом изменении |

CHECK `ck_profiles_published_complete`: публикация возможна только при наличии `display_name` и `headline`. Подробнее: ADR-0013, ADR-0005.

---

### `profile_contacts` (V1, шаг C.1)

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `profile_id` | UUID FK → profiles | ON DELETE CASCADE |
| `type` | VARCHAR(20) NOT NULL | `EMAIL` / `TELEGRAM` / `LINKEDIN` / `PHONE` / `OTHER` (`ck_profile_contacts_type`) |
| `value` | TEXT NOT NULL | Нормализованное значение: адрес, имя Telegram, slug LinkedIn, номер E.164 или URL для `OTHER` |
| `label` | TEXT | Название; обязательно для `OTHER`, `NULL` для остальных (`ck_profile_contacts_label_presence`); ≤ 40, не пустое (`ck_profile_contacts_label`) |
| `position` | SMALLINT NOT NULL | 1..7 (`ck_profile_contacts_position`), порядок в списке |
| `created_at` | TIMESTAMP NOT NULL | |

- `ck_profile_contacts_value`: не пустое и длина по типу — `EMAIL` ≤ 254, `TELEGRAM` 5–32, `LINKEDIN` 3–100, `PHONE` 9–16, `OTHER` ≤ 2048.
- UNIQUE `(profile_id, position)` (`uq_profile_contacts_position`) вместе с диапазоном позиций ограничивает профиль семью контактами.
- Частичный уникальный индекс `uq_profile_contacts_type` на `(profile_id, type) WHERE type <> 'OTHER'` — один стандартный контакт каждого типа. Лимит 3 `OTHER` — только в domain-слое.
- `updated_at` у контакта нет: список заменяется целиком (`DELETE`, затем `INSERT`), меняется `profiles.updated_at`.

Ссылку (`url`) строит сервер при чтении, в таблице её нет. `EMAIL` и `PHONE` в публичном профиле — без значения; значение — через `GET /api/v1/public/profiles/{slug}/contacts?type=EMAIL|PHONE`. Подробнее: [ADR-0020](../release/v1/adr/0020-contacts-separate-table.md).

---

### `github_accounts`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID UNIQUE FK → users | ON DELETE CASCADE |
| `avatar_url` | TEXT | ≤ 2048; обновляется при входе; только источник копии, наружу не отдаётся |
| `avatar_key` | TEXT NULL | Копия аватара в томе `media`, `avatars/<uuid>/<uuid>.webp`; заменяется при каждом входе, `NULL` — пиксельный аватар ([ADR-0032](../release/v1/adr/0032-avatar-on-own-server.md)) |
| `created_at` | TIMESTAMPTZ NOT NULL | |

Токен пользователя GitHub не хранится. Репозитории не принадлежат github_account. Подробнее: ADR-0016.

---

### `projects`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `owner_id` | UUID FK → users | ON DELETE CASCADE |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'DRAFT' | `DRAFT` / `PUBLISHED` / `ARCHIVED` |
| `visibility` | VARCHAR(20) NOT NULL DEFAULT 'PRIVATE' | `PUBLIC` / `PRIVATE` |
| `title` | TEXT | ≤ 100; nullable; trimmed |
| `summary` | TEXT | ≤ 300; nullable |
| `description` | TEXT | ≤ 5000; nullable |
| `problem` | TEXT | ≤ 2000; nullable |
| `results` | TEXT | ≤ 2000; nullable |
| `role` | TEXT | ≤ 100; nullable |
| `contribution` | TEXT | ≤ 2000; nullable |
| `demo_url` | TEXT | Nullable; ссылка на демо. CHECK `ck_projects_demo_url`: ≤ 2048 и начинается с `http://` или `https://`; полная проверка URL — в приложении (ADR-0023) |
| `created_at` | TIMESTAMPTZ NOT NULL | |
| `updated_at` | TIMESTAMPTZ NOT NULL | |

Допустимые комбинации `(status, visibility)`: `(DRAFT, PRIVATE)`, `(PUBLISHED, PUBLIC)`, `(PUBLISHED, PRIVATE)`, `(ARCHIVED, PRIVATE)`. Остальные — отклоняются в domain-слое. Подробнее: ADR-0005, ADR-0015.

UNIQUE `(id, owner_id)` (`uq_projects_id_owner`) — служит целью FK из `project_repositories`.

Лимит 50 проектов на пользователя — в domain-слое под блокировкой строки профиля.

---

### `technologies`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `name` | TEXT NOT NULL | ≤ 50; trimmed; схлопывание пробелов |
| `created_at` | TIMESTAMPTZ NOT NULL | |

Shared: не принадлежат пользователю. UNIQUE по `lower(name)`. В V1 не удаляются.

---

### `project_technologies`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | UUID FK → projects | ON DELETE CASCADE |
| `technology_id` | UUID FK → technologies | ON DELETE RESTRICT |
| `position` | SMALLINT NOT NULL | 1..20; порядок разработчика |

UNIQUE `(project_id, technology_id)`, UNIQUE `(project_id, position)`.

---

### `project_screenshots`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | UUID FK → projects | ON DELETE CASCADE |
| `position` | SMALLINT NOT NULL | 1..6 (`ck_project_screenshots_position`); без пропусков |
| `caption` | TEXT | Nullable; ≤ 200, не пустой (`ck_project_screenshots_caption`); это `alt` |
| `storage_key` | TEXT UNIQUE NOT NULL | Путь в томе `media`: `projects/{project_id}/{uuid}.webp` |
| `width`, `height` | SMALLINT NOT NULL | 1..2560 (`ck_project_screenshots_size`); размер после перекодирования |
| `created_at` | TIMESTAMPTZ NOT NULL | |

UNIQUE `(project_id, position)` `DEFERRABLE INITIALLY IMMEDIATE` (`uq_project_screenshots_position`) — вместе с диапазоном позиций держит лимит 6 на проект; отложенная проверка позволяет перестановку и сдвиг одним UPDATE. Файлы лежат в томе `media`: строка удаляется в транзакции, файл — после коммита (ADR-0022). Каскад при удалении проекта удаляет строки, а файлы удаляет код удаления проекта.

---

### `featured_projects`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | UUID UNIQUE FK → projects | ON DELETE CASCADE |
| `profile_id` | UUID FK → profiles | ON DELETE CASCADE |
| `position` | SMALLINT NOT NULL | 1..3 |
| `created_at` | TIMESTAMPTZ NOT NULL | |

UNIQUE `(profile_id, position)` — DEFERRABLE INITIALLY IMMEDIATE (для атомарной перестановки). Максимум 3 на профиль проверяется в domain-слое. Только `PUBLISHED + PUBLIC` проект может быть в витрине.

---

### `github_repositories`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `github_repo_id` | BIGINT UNIQUE NOT NULL | Числовой ID GitHub |
| `owner_github_id` | BIGINT NOT NULL | |
| `owner_login` | TEXT NOT NULL | |
| `name` | TEXT NOT NULL | |
| `full_name` | TEXT NOT NULL | `owner_login/name` |
| `html_url` | TEXT NOT NULL | Начинается с `https://github.com/` |
| `description` | TEXT | Nullable |
| `is_fork` | BOOLEAN NOT NULL | |
| `parent_full_name` | TEXT | Nullable |
| `is_archived` | BOOLEAN NOT NULL | |
| `pushed_at` | TIMESTAMPTZ | Nullable |
| `languages` | JSONB | `{"язык": байты}`; nullable до первой синхронизации |
| `readme_markdown` | TEXT | Nullable; README как Markdown, до 100 000 байт (v1.2, ADR-0034) |
| `readme_html_url` | TEXT | Nullable; страница README на GitHub, CHECK `https://github.com/`; без него нет и `readme_markdown` (CHECK) |
| `unavailable_since` | TIMESTAMPTZ | Nullable; дата первого 404; не перезаписывается |
| `created_at` | TIMESTAMPTZ NOT NULL | |
| `updated_at` | TIMESTAMPTZ NOT NULL | |

Shared: одна строка на GitHub-репозиторий, независимо от числа пользователей. Текст из GitHub без лимитов длины — платформа устанавливает только инварианты CHECKами. `unavailable_since` — факт о репозитории, не о джобе синхронизации. README: оба поля `NULL` — README нет, только `readme_html_url` — README больше лимита. Подробнее: ADR-0017, ADR-0018, ADR-0034.

---

### `project_repositories`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | UUID UNIQUE | UNIQUE; часть FK `(project_id, owner_id) → projects(id, owner_id)` ON DELETE CASCADE |
| `owner_id` | UUID FK → users | Владелец проекта |
| `github_repository_id` | UUID FK → github_repositories | ON DELETE RESTRICT |
| `relation` | VARCHAR(20) NOT NULL | `OWNER` / `CONTRIBUTOR` / `NONE` |
| `relation_checked_at` | TIMESTAMPTZ | Nullable |
| `created_at` | TIMESTAMPTZ NOT NULL | |

UNIQUE `(owner_id, github_repository_id)` — один репозиторий в не более чем одном проекте пользователя. Удаление проекта или его владельца удаляет привязку; строка репозитория остаётся.

---

### `github_sync_jobs`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `github_repository_id` | UUID FK → github_repositories | ON DELETE CASCADE |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'QUEUED' | `QUEUED` / `SYNCING` / `SYNCED` / `FAILED` |
| `attempt_count` | INTEGER NOT NULL DEFAULT 0 | ≥ 0 |
| `scheduled_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |
| `last_error` | TEXT | Nullable; метка `^[A-Z_]{1,64}$`; не текст от GitHub |
| `created_at` | TIMESTAMPTZ NOT NULL | |
| `updated_at` | TIMESTAMPTZ NOT NULL | Обновляется при каждой смене статуса |

Индексы:
- `uq_github_sync_jobs_active` UNIQUE на `github_repository_id` WHERE status IN ('QUEUED', 'SYNCING') — не более одной активной джобы.
- `ix_github_sync_jobs_claim` на `scheduled_at` WHERE status = 'QUEUED' — захват воркером через SKIP LOCKED.
- `ix_github_sync_jobs_repository_created` на `(github_repository_id, created_at)` — последняя джоба, пауза 10 мин, расписание 24ч.

Подробнее: ADR-0009, ADR-0018.

---

### `github_sync_category_status`

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `github_repository_id` | UUID FK → github_repositories | ON DELETE CASCADE |
| `category` | VARCHAR(20) NOT NULL | `metadata` / `languages` (V1) / `readme` (v1.2, ADR-0034; публичный `github` его не ждёт) |
| `last_success_at` | TIMESTAMPTZ | Nullable |
| `last_error` | TEXT | Nullable; та же маска `^[A-Z_]{1,64}$` |
| `last_error_at` | TIMESTAMPTZ | Nullable |

UNIQUE `(github_repository_id, category)`. `last_error` и `last_error_at` устанавливаются вместе. Строка появляется при первой попытке категории.

---

## Решения по схеме

| Решение | ADR |
|---|---|
| Роль и вклад — поля `projects`, нет отдельной сущности | [ADR-0004](../release/v1/adr/0004-contribution-as-fields.md) |
| Жизненный цикл и видимость — разные измерения | [ADR-0005](../release/v1/adr/0005-project-lifecycle-visibility.md) |
| Сессии серверные, `token_hash` без plaintext | [ADR-0012](../release/v1/adr/0012-github-oauth-only.md) |
| CHECK на публикацию профиля (`display_name` + `headline`) | [ADR-0013](../release/v1/adr/0013-profile-patch-origin-check.md) |
| Технологии нормализованы; витрина отдельная | [ADR-0015](../release/v1/adr/0015-project-entities.md) |
| Токен пользователя GitHub не хранится | [ADR-0016](../release/v1/adr/0016-github-public-only.md) |
| Репозиторий — разделяемый ресурс; `unique(owner_id, repo_id)` в привязке | [ADR-0017](../release/v1/adr/0017-repository-linking.md) |
| Одна активная джоба через partial unique index | [ADR-0009](../release/v1/adr/0009-sync-worker-skip-locked.md) |
| `unavailable_since` — факт репозитория, не статус джобы | [ADR-0018](../release/v1/adr/0018-github-sync-v1.md) |
| Контакты в отдельной таблице; один стандартный тип через partial unique index; email/phone отдаются по клику | [ADR-0020](../release/v1/adr/0020-contacts-separate-table.md) |
| Демо — столбец `projects.demo_url`, не таблица `project_demos`; CHECK в базе только грубый | [ADR-0023](../release/v1/adr/0023-demo-link-without-iframe.md) |
| Согласия — журнал `consent_events`, строки только добавляются и переживают аккаунт (`user_id` → NULL); текущее согласие — последнее событие | [ADR-0030](../release/v1/adr/0030-consent-to-distribution.md) |
| Скриншоты: в базе только `storage_key` и размер, файл — в томе `media`; лимит 6 держат CHECK и отложенный UNIQUE позиции | [ADR-0022](../release/v1/adr/0022-media-on-host-volume.md) |

## Статус миграций

| Миграция | Содержание | На проде |
|---|---|---|
| `0001_initial` | `users`, `auth_sessions`, `profiles` | нет |
| `0002_projects` | `projects`, `technologies`, `project_technologies`, `featured_projects` | нет |
| `0003_github` | `github_accounts`, `github_repositories`, `project_repositories` | нет |
| `0004_sync` | `github_sync_jobs`, `github_sync_category_status` | нет |
| `b7e2d4c81a3f_profile_contacts` | `profile_contacts` | нет |
| `c4d8a2f6e913_project_demo_url` | `projects.demo_url`, `ck_projects_demo_url` | нет |
| `d5e9b3a7f204_project_screenshots` | `project_screenshots` | нет |
| `e7a1c5d93b62_analytics_daily_counts` | `analytics_daily_counts` | нет |
| `f3b8d1e6a925_consent_events` | `consent_events` | нет |
| `a8c3e5f17d24_github_account_avatar_key` | `github_accounts.avatar_key` | нет |
| `b4d2f7a91c38_github_readme` | `github_repositories.readme_markdown`, `readme_html_url` и их CHECK; `readme` в CHECK `github_sync_category_status.category` | нет |
| `c9e4a6b2d817_recruiter_accounts` | `users.kind`, пара Яндекса в `users` и `consent_events`, их CHECK | нет |
| `d7f1b3c95e28_saved_candidates` | `saved_candidates` | нет |

## Аналитика

### `analytics_daily_counts` (V1.1, шаг 7.1)

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `profile_id` | UUID FK → profiles | ON DELETE CASCADE |
| `project_id` | UUID FK → projects | Nullable, ON DELETE CASCADE; индекс `ix_analytics_daily_counts_project_id` для каскада |
| `event_type` | VARCHAR(20) NOT NULL | `PROFILE_VIEW` / `PROJECT_VIEW` / `DEMO_CLICK` / `GITHUB_CLICK` / `CONTACT_CLICK` (`ck_analytics_event_type`) |
| `day` | DATE NOT NULL | День события в UTC |
| `count` | INTEGER NOT NULL | > 0 (`ck_analytics_count`) |

- `ck_analytics_project`: `PROJECT_VIEW` и `DEMO_CLICK` — с `project_id`, `PROFILE_VIEW` и `CONTACT_CLICK` — без; `GITHUB_CLICK` — с ним (репозиторий проекта) или без (GitHub профиля).
- UNIQUE `NULLS NOT DISTINCT (profile_id, project_id, event_type, day)` (`uq_analytics_daily_counts`) — одна строка на счётчик и день, в том числе без проекта. Запись — `INSERT … ON CONFLICT DO UPDATE SET count = count + 1`.
- Что проект принадлежит профилю, проверяет сервис, а не база.

Данных о посетителе нет, поэтому нет и срока хранения: строки живут, пока жив профиль или проект ([ADR-0029](../release/v1/adr/0029-analytics-anonymous-daily-counters.md)). Прежнее название `analytics_events` заменено: сырые события не хранятся.

## Согласия

### `consent_events` (V1, шаг 9.9b)

| Поле | Тип | Описание |
|---|---|---|
| `id` | UUID PK | |
| `user_id` | UUID FK → users | Nullable, ON DELETE SET NULL: после удаления аккаунта строки остаются без пользователя |
| `github_user_id`, `github_login` | BIGINT, VARCHAR(255) | Пара разработчика на момент события: связывает запись с человеком после удаления аккаунта |
| `yandex_user_id`, `yandex_login` | VARCHAR(64), VARCHAR(255) | То же для рекрутера; заполнена ровно одна пара (`ck_consent_events_identity`, ADR-0036) |
| `kind` | VARCHAR(30) NOT NULL | `TERMS_ACCEPTED` / `DISTRIBUTION_GRANTED` / `DISTRIBUTION_REVOKED` / `ACCOUNT_DELETED` (`ck_consent_events_kind`) |
| `text_version` | VARCHAR(20) | Только и обязательно у `TERMS_ACCEPTED` и `DISTRIBUTION_GRANTED` (`ck_consent_events_text_version`) |
| `categories` | VARCHAR(30)[] | Только и обязательно у `DISTRIBUTION_GRANTED`, в порядке категорий ADR-0030, последняя — `CATALOG` (ADR-0035) (`ck_consent_events_distribution`) |
| `restrictions` | JSONB | Только и обязательно у `DISTRIBUTION_GRANTED`: `{"mode": "NONE"}` или `{"mode": "SET", "no_transfer", "no_processing", "conditions"}` |
| `created_at` | TIMESTAMP NOT NULL | UTC без зоны, как остальные метки схемы; пишет приложение |

- Индексы: `ix_consent_events_user_kind (user_id, kind, created_at)` — текущее состояние, последнее событие вида; `ix_consent_events_github_user_id` и `ix_consent_events_yandex_user_id` — очистка по сроку.
- `UPDATE` и `DELETE` из приложения нет, кроме `SET NULL` каскада и очистки: при каждом входе удаляются строки без `user_id`, у которых есть `ACCOUNT_DELETED` того же `github_user_id` или `yandex_user_id` не раньше них и старше 3 лет.
- Состояние «опубликован без согласия» схема не запрещает; публичные ручки отвечают на него 404.

## Рекрутеры

### `saved_candidates` (v2.1, шаг A.2)

| Поле | Тип | Описание |
|---|---|---|
| `user_id` | UUID FK → users | ON DELETE CASCADE; рекрутер |
| `profile_id` | UUID FK → profiles | ON DELETE CASCADE; индекс `ix_saved_candidates_profile_id` для каскада |
| `created_at` | TIMESTAMP NOT NULL | Когда сохранён; по нему порядок списка |

- PRIMARY KEY `(user_id, profile_id)`: повторное сохранение — `INSERT … ON CONFLICT DO NOTHING`.
- Данных профиля в таблице нет: список каждый раз читается через действующее согласие ([ADR-0037](../release/v2.1/adr/0037-saved-candidates-as-links.md)). Запись о закрытом профиле остаётся, пока живы оба аккаунта.
- Что `user_id` — рекрутер, проверяет API, а не база.

## Приоритеты индексов

- `users.github_user_id` UNIQUE; `users.yandex_user_id` UNIQUE
- `auth_sessions.token_hash` UNIQUE
- `auth_sessions.user_id`
- `profiles.slug` UNIQUE
- `profiles.user_id` UNIQUE
- `profile_contacts.(profile_id, position)` UNIQUE; `profile_contacts.(profile_id, type) WHERE type <> 'OTHER'` UNIQUE
- `projects.owner_id`
- `technologies.lower(name)` UNIQUE
- `project_technologies.(project_id, position)` UNIQUE
- `featured_projects.project_id` UNIQUE
- `featured_projects.(profile_id, position)` UNIQUE DEFERRABLE
- `github_repositories.github_repo_id` UNIQUE
- `project_repositories.project_id` UNIQUE; `github_repository_id`
- `github_sync_jobs` — три индекса выше
- `saved_candidates.profile_id`
- `github_sync_category_status.(repository_id, category)` UNIQUE
