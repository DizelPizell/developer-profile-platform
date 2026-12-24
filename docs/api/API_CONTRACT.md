# Контракт API V1

Базовый путь: `/api/v1`

## Аутентификация

```http
GET  /auth/github/login
GET  /auth/github/callback
GET  /auth/yandex/login
GET  /auth/yandex/callback
POST /auth/logout
GET  /auth/me
POST /auth/me/terms
DELETE /auth/me
```

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /auth/github/login` | 302 на GitHub, ставит cookie `oauth_state` | 500 `INTERNAL_ERROR` |
| `GET /auth/github/callback` | 302 на фронтенд, ставит cookie сессии | 302 на `{FRONTEND_URL}/login?error=<CODE>`, без JSON-тела (см. ниже) |
| `GET /auth/yandex/login` | 302 на Яндекс ID — вход рекрутера (ADR-0036); cookie `oauth_state` с путём `/api/v1/auth/yandex` | 500 `INTERNAL_ERROR` |
| `GET /auth/yandex/callback` | 302 на `{FRONTEND_URL}/recruiter`, ставит cookie сессии | как у callback GitHub |
| `POST /auth/logout` | 204, удаляет сессию и очищает cookie | 403 `CSRF_ORIGIN_INVALID`; 500 `INTERNAL_ERROR` |
| `GET /auth/me` | 200 `MeResponse` | 401 `UNAUTHORIZED`; 500 `INTERNAL_ERROR` |
| `POST /auth/me/terms` | 204, принимает пользовательское соглашение из `{"version": "2"}`; повтор с уже принятой версией ничего не записывает (ADR-0030) | 401 `UNAUTHORIZED`; 403 `CSRF_ORIGIN_INVALID`; 409 `CONSENT_VERSION_OUTDATED`; 422 `VALIDATION_ERROR`; 500 `INTERNAL_ERROR` |
| `DELETE /auth/me` | 204, удаляет аккаунт и всё, чем он владеет (общие репозитории GitHub остаются), и очищает cookie (ADR-0028); события согласия остаются, к ним добавляется `ACCOUNT_DELETED` (ADR-0030) | 401 `UNAUTHORIZED`; 403 `CSRF_ORIGIN_INVALID`; 500 `INTERNAL_ERROR` |

Сессия — HttpOnly cookie, которую ставит callback (ADR-012). Её имя берётся из `SESSION_COOKIE_NAME`: `developer_session` в `.env.example`, `session`, когда переменная не задана. OpenAPI описывает её как схему безопасности `cookieAuth`. Login, callback, logout, `GET /public/profiles`, `GET /public/profiles/{slug}`, `GET /public/profiles/{slug}/projects/{id}` и `GET /public/profiles/{slug}/contacts` не требуют сессии (logout очищает её, если она есть); все остальные реализованные ручки требуют её и без неё отвечают 401 `UNAUTHORIZED`.

Callback удаляет cookie `oauth_state` в каждом ответе, включая ошибки.

Ошибки callback — перенаправления, а не JSON (ADR-012), потому что пользователь приходит переходом в браузере. `<CODE>` — один из:

| Код | Причина |
|---|---|
| `ACCESS_DENIED` | GitHub или Яндекс вернул `error` (пользователь отказался) |
| `INVALID_STATE` | `state` нет или он не равен cookie `oauth_state` |
| `MISSING_CODE` | В callback нет `code` |
| `OAUTH_CODE_INVALID` | GitHub или Яндекс отклонил код (истёк или уже использован) |
| `GITHUB_UNAVAILABLE` | GitHub не ответил вовремя, вернул статус ошибки или неожиданный ответ |
| `YANDEX_UNAVAILABLE` | То же для Яндекса, включая отказ принять `client_id` или секрет приложения |
| `RATE_LIMITED` | Больше 20 запросов login и callback GitHub и Яндекса вместе в минуту с одного IP (ADR-024), проверяется до `state` |
| `INTERNAL_ERROR` | Любой другой сбой |

Ничего из запроса, из GitHub или из Яндекса не копируется в адрес перенаправления. Cookie сессии не ставится. Ответ несёт `X-Request-ID`. Два callback — единственные ручки, ошибки которых не JSON.

`MeResponse`:

```json
{
  "id": "uuid",
  "kind": "DEVELOPER | RECRUITER",
  "github_login": "string | null",
  "yandex_login": "string | null",
  "email": "string | null",
  "profile_slug": "string | null",
  "terms_accepted": false
}
```

`kind` задаёт способ входа и никогда не меняется (ADR-0036): у `DEVELOPER` заполнен `github_login`, у `RECRUITER` — `yandex_login`; второй логин — `null`. У рекрутера `email` и `profile_slug` всегда `null`.

Ручки разработчика — `/profile*` (вместе с `POST /profile/unpublish`), `/projects*`, `/integrations/github/*`, `GET /analytics/*` — отвечают рекрутеру 403 `ACCOUNT_KIND_NOT_ALLOWED`, чтение тоже; проверка идёт до соглашения и до разбора тела. Ручки рекрутера — `/saved-candidates*` — так же отвечают разработчику. `/auth/*` и публичные ручки доступны обоим.

`terms_accepted` истинно, когда принята текущая версия пользовательского соглашения (ADR-0030). До этого каждый `POST`, `PUT`, `PATCH` и `DELETE` под `/profile`, `/projects`, `/integrations/github` и `/saved-candidates` отвечает 403 `TERMS_NOT_ACCEPTED`; чтение, `POST /auth/logout`, `DELETE /auth/me` и `POST /profile/unpublish` работают без соглашения: согласие на распространение отзывается в любой момент, без принятия новой версии (152-ФЗ, ст. 10.1). Новая версия соглашения снова делает его ложным.

## Профиль

```http
GET   /profile
PATCH /profile
POST  /profile/publish
POST  /profile/unpublish
```

Все четыре требуют сессии и действуют на профиль текущего пользователя; id в пути нет. См. docs/release/v1/adr/0013-profile-patch-origin-check.md.

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /profile` | 200 `OwnProfileResponse` | 401 `UNAUTHORIZED` |
| `PATCH /profile` | 200 `OwnProfileResponse` | 401; 403 `CSRF_ORIGIN_INVALID`; 422 `VALIDATION_ERROR`; 422 `PROFILE_INCOMPLETE` (очистка `display_name`/`headline` опубликованного профиля) |
| `POST /profile/publish` | 200 `OwnProfileResponse`; тело `DistributionGrant` | 401; 403 `CSRF_ORIGIN_INVALID`; 403 `TERMS_NOT_ACCEPTED`; 409 `CONSENT_VERSION_OUTDATED`; 422 `VALIDATION_ERROR`; 422 `CONSENT_CATEGORIES_REQUIRED`; 422 `PROFILE_INCOMPLETE` |
| `POST /profile/unpublish` | 200 `OwnProfileResponse` (идемпотентно); отзывает согласие; работает без соглашения | 401; 403 `CSRF_ORIGIN_INVALID` |

Любая ручка может также вернуть 500 `INTERNAL_ERROR`.

`ProfileUpdate` (тело запроса `PATCH /profile`): любое подмножество полей ниже. Присутствующее поле меняется; `null` очищает его; неизвестные поля (включая `slug`, `status`, `avatar_url`) дают 422 `extra_forbidden`. Значения обрезаются по краям, пустое становится `null`, управляющие символы отклоняются (`bio` допускает переносы строк); однострочные поля отклоняют ещё и разделители строк и абзацев U+2028 и U+2029 (`control_characters`).

```json
{
  "display_name": "string (≤ 100) | null",
  "headline": "string (≤ 160) | null",
  "bio": "string (≤ 2000, plain text) | null",
  "location": "string (≤ 100) | null",
  "contacts": [{"type": "EMAIL | TELEGRAM | LINKEDIN | PHONE | OTHER", "value": "string", "label": "string (≤ 40) | null"}]
}
```

`contacts` (ADR-020) следует правилам `technologies`: отсутствие сохраняет список, список заменяет его целиком в данном порядке (`position` 1..7), `[]` очищает, `null` даёт 422 `list_type`. `profiles.updated_at` меняется, только когда нормализованный список отличается от сохранённого. Элемент принимает только `type`, `value` и `label` (`url` и всё остальное дают `extra_forbidden`). Сервер хранит нормализованное значение и сам строит `url`:

| `type` | Принимаемое `value` | Хранится | `url` | Тип ошибки |
|---|---|---|---|---|
| `EMAIL` | ASCII-адрес `^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$`, ≤ 254 | домен в нижнем регистре | `mailto:{value}` | `invalid_email` |
| `TELEGRAM` | `name`, `@name`, `t.me/name`, `https://t.me/name`, необязательный `/` в конце; имя — 5–32 символа из `A-Za-z0-9_`, не зарезервированный путь (`joinchat`, `addstickers`, `proxy`, … — список в ADR-020) | `name` как введено | `https://t.me/{name}` | `invalid_telegram` |
| `LINKEDIN` | `[https://][www.\|xx.]linkedin.com/in/{slug}[/]`, slug `^[A-Za-z0-9-]{3,100}$`; хост сравнивается точно | `slug` | `https://www.linkedin.com/in/{slug}` | `invalid_linkedin` |
| `PHONE` | `+` и цифры; пробелы, `-`, `(`, `)` убираются; `^\+[1-9]\d{7,14}$` | E.164 | `tel:{value}` | `invalid_phone` |
| `OTHER` | URL `http`/`https`, хост с точкой, без логина, пробелов, обратной косой черты и управляющих символов, ≤ 2048; `label` обязателен | URL, схема в нижнем регистре | сохранённый URL | `invalid_url`; `label`: `missing` |

Пустое `value` даёт `string_too_short`; `label` у стандартного типа даёт `label_not_allowed`; `label` — простой текст (обрезается, ≤ 40, без управляющих символов). У ошибок списка `loc` — `["body", "contacts"]`: больше 7 элементов (`too_long`), повтор стандартного типа (`duplicate_contact_type`), больше 3 `OTHER` (`too_many_other_contacts`). У ошибок элемента `loc` — `["body", "contacts", <index>, "value" | "label" | "type"]`. Введённые значения никогда не возвращаются в ответе.

`OwnProfileResponse` (он же ответ publish и unpublish):

`avatar_url` здесь, в `PublicProfileResponse` и в `owner` публичной страницы проекта — наша копия на origin сайта, `/media/avatars/<uuid>/<uuid>.webp`, сделанная при каждом входе, или `null`, пока её нет (ADR-0032). Адрес GitHub никогда не возвращается.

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

`distribution` — действующее согласие, `null` у закрытого профиля (ADR-0030); `granted_at` — UTC с `Z`. Кабинет помечает данные вне `categories` как не публикуемые.

`DistributionGrant` (тело `POST /profile/publish`, ADR-0030) — публикация и есть согласие на распространение:

```json
{
  "version": "2",
  "categories": ["DISPLAY_NAME", "HEADLINE", "GITHUB_LOGIN", "AVATAR", "BIO", "LOCATION", "LINKS", "EMAIL", "PHONE", "PROJECTS", "CATALOG"],
  "restrictions": {"mode": "NONE"}
}
```

`Restrictions` — это `{"mode": "NONE"}` или `{"mode": "SET", "no_transfer": bool, "no_processing": bool, "conditions": "string (≤ 500, plain text, newlines allowed) | null"}`; при `SET` нужен хотя бы один из них (`restrictions_empty`). Категории уникальны (`duplicate_category`); неизвестная категория, режим или поле дают 422 `VALIDATION_ERROR`. Проверки идут по порядку: 409 `CONSENT_VERSION_OUTDATED` (`version` — не текущий текст), 422 `CONSENT_CATEGORIES_REQUIRED` (`details.missing_categories` из `DISPLAY_NAME`, `HEADLINE`, `GITHUB_LOGIN`, а с `CATALOG` — ещё `PROJECTS`; ADR-0035), 422 `PROFILE_INCOMPLETE`. Согласие записывается вместе с `PUBLISHED` в одной транзакции под блокировкой профиля; те же версия, категории и ограничения, что у действующего согласия, ничего не записывают, всё остальное записывает новое согласие. Категории хранятся в порядке выше. `POST /profile/unpublish` опубликованного профиля записывает отзыв и возвращает профиль в `PRIVATE`.

Подробности `PROFILE_INCOMPLETE`: `{"missing_fields": ["display_name", "headline"]}` (только незаполненные).

## Публичные ручки

```http
GET /public/profiles?technology=&q=&page=
GET /public/profiles/{slug}
GET /public/profiles/{slug}/contacts?type=EMAIL|PHONE
GET /public/profiles/{slug}/projects/{id}
```

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /public/profiles` | 200 `CatalogResponse` | 422 `VALIDATION_ERROR`; 500 `INTERNAL_ERROR` |
| `GET /public/profiles/{slug}` | 200 `PublicProfileResponse` | 404 `NOT_FOUND`; 500 `INTERNAL_ERROR` |
| `GET /public/profiles/{slug}/projects/{id}` | 200 `PublicProjectPage` | 404 `NOT_FOUND`; 500 `INTERNAL_ERROR` |
| `GET /public/profiles/{slug}/contacts` | 200 `{type, value, url}`, `Cache-Control: no-store` | 404 `NOT_FOUND`; 422 `VALIDATION_ERROR` (`type` нет или он не `EMAIL`/`PHONE`, `loc` `["query", "type"]`); 429 `RATE_LIMITED` с `Retry-After`; 500 `INTERNAL_ERROR` |

Сессия не нужна. Только профили `PUBLISHED` с действующим согласием на распространение (ADR-0030); slug не зависит от регистра. Закрытый профиль, отсутствующий профиль и неверный slug возвращают то же тело 404, что и неизвестный URL (отличается только `request_id`). Ручка контактов возвращает тот же 404, когда у профиля нет контакта запрошенного типа или в согласии нет его категории (`EMAIL`, `PHONE`). Она допускает 10 запросов в минуту и 50 в час с одного IP, включая 404; сверх этого отвечает 429 `RATE_LIMITED` с `Retry-After` в секундах (ADR-024). Счётчики живут в процессе бэкенда и сбрасываются при его перезапуске.

```json
{"type": "EMAIL | PHONE", "value": "string", "url": "mailto:… | tel:…"}
```

`GET /public/profiles` — каталог разработчиков (ADR-0035). В нём профили `PUBLISHED`, у которых в действующем согласии есть `CATALOG` и `PROJECTS` и есть хотя бы один проект `PUBLISHED` + `PUBLIC`. Порядок один для любого фильтра: сначала новые аккаунты (`profiles.created_at`), без оценок и релевантности.

- `technology` — повторяемый, до 3 разных (`too_long`): имя целиком, без учёта регистра. Несколько — «и»: каждая есть хотя бы в одном публичном проекте профиля. Неизвестная технология — пустой список.
- `q` — от 2 до 100 символов после обрезки пробелов по краям: подстрока `display_name` или `headline` без учёта регистра; `%` и `_` — обычные символы. По `bio` и `location` не ищет: совпадение раскрыло бы скрытое поле.
- `page` — от 1 до 100 000, по 20 профилей; `next_page` равен `null` на последней странице.

Пустой `q` или `technology` — `422` (`string_too_short`), а не «без фильтра».

```json
{
  "items": [
    {
      "slug": "string",
      "display_name": "string",
      "headline": "string",
      "avatar_url": "string | null",
      "location": "string | null",
      "projects": [{"id": "uuid", "title": "string", "technologies": ["string"]}]
    }
  ],
  "next_page": "integer | null"
}
```

`CatalogCard` — белый список через тот же фильтр согласия: `avatar_url` и `location` — `null` без `AVATAR` и `LOCATION`; контактов нет, даже признака их наличия. `projects` — до 3: с фильтром — первый подходящий проект каждой технологии в порядке профиля, без повторов; без фильтра — первые три (витрина, затем новые). Число запросов к базе не зависит от числа карточек.

`PublicProfileResponse` (белый список — никогда `users.email`, внутренние id пользователя и профиля или статус). Каждое поле проходит фильтр согласия (ADR-0030, `app/consent/public.py`): `avatar_url`, `bio` и `location` — `null` без `AVATAR`, `BIO`, `LOCATION`; контакт опускается без своей категории (`LINKS` для `TELEGRAM`, `LINKEDIN`, `OTHER`; `EMAIL`; `PHONE`); `featured` и `other` пусты без `PROJECTS`. `display_name`, `headline` и `github_login` — обязательные категории. `distribution.restrictions` — опубликованные условия распространения. `contacts` — те, что ввёл разработчик (ADR-020), в его порядке; `EMAIL` и `PHONE` приходят с `value`, `label` и `url`, равными `null`, так что страница знает, что они есть, и запрашивает значение по клику. Ответ делает один запрос к базе на любое число контактов.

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

`PublicGitHub` (белый список, ADR-019 — данные GitHub о привязанном репозитории проекта; больше ничего не возвращается):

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

`github` равен `null`, когда у проекта нет привязанного репозитория, репозиторий ещё ни разу не синхронизирован успешно, репозиторий недоступен (два 404 подряд) или разработчик больше не его владелец и не контрибьютор (ADR-017, ADR-018). `languages` упорядочены по байтам по убыванию и могут быть пусты. Дата-время — ISO 8601 в UTC (`2026-10-30T12:00:00Z`). Никогда не возвращаются: внутренние id и id GitHub, ETag, состояния и ошибки синхронизации, дерево файлов, README.

`featured` и `other` содержат только проекты `PUBLISHED` + `PUBLIC` (ADR-015). `featured` упорядочен по `position` (1..3); `other` содержит остальные публичные проекты, сначала новые. Если проектов нет, оба — пустые массивы. Проект несёт только показанные поля; никогда `status`, `visibility`, `description`, `contribution` или временные метки. `technologies` — названия в порядке разработчика. Остальные поля проекта возвращает страница проекта ниже.

### Публичная страница проекта

`GET /public/profiles/{slug}/projects/{id}` (шаг 4.3) — страница `/u/{slug}/projects/{id}` на фронтенде. Без сессии, без `Cache-Control`, без обращения к GitHub. Тот же 404 `NOT_FOUND`, что и для неизвестного URL, когда профиль не опубликован или его нет, проект принадлежит другому пользователю, проект не `PUBLISHED` + `PUBLIC` (черновик, архивный или скрытый), `id` — не канонический UUID или в согласии нет `PROJECTS`. `owner.avatar_url` — `null` без `AVATAR`. Шесть запросов к базе на любое число скриншотов и технологий.

`PublicProjectPage` (белый список — никогда `status`, `visibility`, `featured_position`, id владельца, ключи хранилища, id скриншотов или временные метки):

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
  "readme": {"markdown": "string | null", "html_url": "https://github.com/..."},
  "owner": {"slug": "string", "display_name": "string", "avatar_url": "string | null"}
}
```

`screenshots` — в порядке разработчика, не больше 6. `github` — тот же объект с теми же правилами `null`, что и на карточках (ADR-019). `readme` — README репозитория как Markdown, как он лежит в GitHub (ADR-0034): `null`, если `github` равен `null`, если README ещё ни разу не синхронизировался, его в репозитории нет или он пуст; `markdown: null` — README больше 100 000 байт, есть только ссылка. Рендерит фронтенд: без HTML и без загрузки картинок, относительные ссылки — от `html_url`. `owner` — для ссылки назад на профиль.

## Проекты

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

Все требуют сессии и действуют только на проекты текущего пользователя. Отсутствующий проект, проект другого пользователя и неверный id возвращают тот же 404 `NOT_FOUND`, что и неизвестный URL (отличается только `request_id`). Id проекта принимается только в каноническом виде `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` (hex, любой регистр); всё остальное, включая вид без дефисов, в фигурных скобках или с префиксом `urn:uuid:`, — неверный id. См. docs/release/v1/adr/0015-project-entities.md.

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /projects` | 200 `ProjectListResponse` | 401 |
| `POST /projects` | 201 `ProjectResponse` | 401; 403 `CSRF_ORIGIN_INVALID`; 409 `PROJECT_LIMIT_REACHED`; 422 `VALIDATION_ERROR` |
| `GET /projects/{id}` | 200 `ProjectResponse` | 401; 404 `NOT_FOUND` |
| `PATCH /projects/{id}` | 200 `ProjectResponse` | 401; 403; 404; 422 `VALIDATION_ERROR`; 422 `PROJECT_INCOMPLETE` (очистка обязательного поля опубликованного проекта) |
| `DELETE /projects/{id}` | 204 (файлы его скриншотов удаляются после коммита) | 401; 403; 404 |
| `POST /projects/{id}/publish` | 200 `ProjectResponse` (идемпотентно) | 401; 403; 404; 422 `PROJECT_INCOMPLETE` |
| `POST /projects/{id}/archive` | 200 `ProjectResponse` (идемпотентно) | 401; 403; 404; 409 `PROJECT_TRANSITION_INVALID` (из `DRAFT`) |
| `POST /projects/{id}/visibility` | 200 `ProjectResponse` (идемпотентно) | 401; 403; 404; 409 `PROJECT_TRANSITION_INVALID` (не `PUBLISHED`); 422 `VALIDATION_ERROR` |

Любая ручка может также вернуть 500 `INTERNAL_ERROR`.

Состояния (ADR-015): новый проект — `DRAFT` + `PRIVATE`. Допустимые пары: `DRAFT`+`PRIVATE`, `PUBLISHED`+`PUBLIC`, `PUBLISHED`+`PRIVATE`, `ARCHIVED`+`PRIVATE`.

- publish: `DRAFT` или `ARCHIVED` → `PUBLISHED` + `PUBLIC`; уже `PUBLISHED` → без изменений (скрытый проект остаётся скрытым).
- archive: `PUBLISHED` → `ARCHIVED` + `PRIVATE`; уже `ARCHIVED` → без изменений; `DRAFT` → 409.
- visibility: только пока `PUBLISHED`; то же значение → без изменений.
- Архивация, скрытие и удаление убирают проект из главных.

`ProjectWrite` (тело запроса `POST /projects` и `PATCH /projects/{id}`): любое подмножество полей ниже; `POST` может отправить `{}`. В `PATCH` присутствующее поле меняется, `null` очищает его. Неизвестные поля (включая `status`, `visibility`, `id`) дают 422 `extra_forbidden`. Текстовые значения обрезаются по краям, пустое становится `null`, управляющие символы отклоняются; `description`, `problem`, `results` и `contribution` допускают переносы строк (`\r\n` → `\n`); `title`, `summary` и `role` отклоняют ещё и U+2028 и U+2029 (`control_characters`). В названиях технологий любая последовательность пробельных символов, включая переносы строк, схлопывается в один пробел.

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

`demo_url` — ссылка на живое демо (ADR-0023), проверяется по правилам контакта `OTHER`: обрезается по краям, только `http` или `https` (схема хранится в нижнем регистре), хост с точкой, без логина, пробелов, обратной косой черты и управляющих символов, ≤ 2048. В отличие от текстовых полей, пустое значение — ошибка, а не очистка: отправляйте `null`. Ошибки: `invalid_url`, `string_too_short`, `string_too_long`. Сервер никогда не запрашивает этот URL. Для публикации он не обязателен и в публичные карточки проектов не входит.

`technologies` заменяет весь список в данном порядке (не больше 20). Не может быть `null`; `[]` очищает. Названия обрезаются по краям, внутренние пробелы схлопываются; два названия, равные без учёта регистра, дают 422 `VALIDATION_ERROR`. Название, которое уже существует без учёта регистра, связывается с существующей технологией и показывается в её сохранённом написании.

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

`github` — привязанный репозиторий проекта или `null`, если его нет; см. «GitHub» ниже. `screenshots` — скриншоты проекта в их порядке (не больше 6, `[]`, если их нет); см. «Скриншоты» ниже.

`ProjectListResponse`: `{"items": [ProjectSummary]}`, сначала новые по времени создания, не больше 50 элементов (лимит проектов), без пагинации. `ProjectSummary`:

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

`github` — привязанный репозиторий проекта или `null`, если его нет. `ProjectSummaryGitHub`: `{"full_name": "string", "html_url": "string"}`, сохранённые значения, те же, что `full_name` и `html_url` в `ProjectGitHub`. Он не несёт связи, языков и состояния синхронизации; кабинет читает их из `GET /projects/{id}`. Он не скрывается для недоступного репозитория или связи `NONE`: он говорит только, какой репозиторий привязан. Список читается фиксированным числом запросов к базе при любом числе проектов.

`ProjectVisibilityUpdate` (тело `POST /projects/{id}/visibility`): `{"visibility": "PUBLIC | PRIVATE"}`.

Подробности `PROJECT_INCOMPLETE`: `{"missing_fields": ["title", "summary", "role", "contribution", "technologies"]}` (только незаполненные).

## Скриншоты

```http
POST   /projects/{id}/screenshots
PATCH  /projects/{id}/screenshots/{screenshot_id}
DELETE /projects/{id}/screenshots/{screenshot_id}
POST   /projects/{id}/screenshots/reorder
```

Не больше 6 скриншотов на проект, в любом состоянии проекта (ADR-0022). Правила id проекта действуют и для `screenshot_id`; скриншот другого проекта — 404 `NOT_FOUND`. Каждая ручка отвечает `ScreenshotListResponse`: `{"items": [Screenshot]}`, скриншоты проекта в их порядке.

| Ручка | Успех | Ошибки |
|---|---|---|
| `POST /projects/{id}/screenshots` | 201 `ScreenshotListResponse` | 401; 403; 404; 409 `SCREENSHOT_LIMIT_REACHED` (`{"limit": 6}`); 422 `VALIDATION_ERROR` |
| `PATCH /projects/{id}/screenshots/{screenshot_id}` | 200 `ScreenshotListResponse` | 401; 403; 404; 422 `VALIDATION_ERROR` |
| `DELETE /projects/{id}/screenshots/{screenshot_id}` | 200 `ScreenshotListResponse` | 401; 403; 404 |
| `POST /projects/{id}/screenshots/reorder` | 200 `ScreenshotListResponse` | 401; 403; 404; 409 `SCREENSHOT_ORDER_MISMATCH`; 422 `VALIDATION_ERROR` |

Загрузка: `multipart/form-data` с `file` (обязателен) и `caption` (необязателен). Файл — JPEG, PNG или WebP до 5 МБ, определяется по содержимому, а не по имени или `Content-Type`, с не больше чем 40 миллионами пикселей, что проверяется по заголовку до декодирования. Он перекодируется в WebP с длинной стороной, уменьшенной до 2560 px: ориентация из EXIF применяется, EXIF и XMP (включая GPS) удаляются, у анимации остаётся первый кадр. Ошибки поля `file`: `missing`, `invalid_image`, `image_too_large`, `too_many_pixels`. В продакшне Nginx останавливает тело больше 6 МБ на этом пути своей страницей 413, а не форматом ошибки JSON; фронтенд проверяет размер до отправки.

`caption` (при загрузке и в `ScreenshotCaptionUpdate` `{"caption": "string | null"}`) — альтернативный текст: простой однострочный текст, обрезается по краям, ≤ 200; пустое или `null` значит, что подписи нет.

`ScreenshotReorderRequest`: `{"screenshot_ids": ["uuid"]}`, весь текущий набор в новом порядке; другой набор — 409 `SCREENSHOT_ORDER_MISMATCH`, повторённый id — 422 `duplicate_screenshot`.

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

`url` — путь на собственном origin сайта; файл за ним никогда не меняется (новая загрузка получает новое имя). Кто знает URL, тот может его открыть, в том числе у черновика или закрытого проекта; удаление скриншота или проекта удаляет файл после коммита. Публичные ответы получают скриншоты в шаге 4.3, только у видимых проектов.

## Витрина (главные проекты)

```http
POST   /projects/{id}/showcase
DELETE /projects/{id}/showcase
POST   /profile/featured-projects/reorder
```

Главный проект — запись витрины с позицией 1..3 без пропусков; не больше трёх на профиль (ADR-015). Профиль может быть закрытым. `PATCH /projects/{id}/showcase` не входит в контракт, пока у витрины нет своих полей (описание, основные моменты).

| Ручка | Успех | Ошибки |
|---|---|---|
| `POST /projects/{id}/showcase` | 200 `FeaturedProjectsResponse`; добавляет проект последним; уже главный → без изменений | 401; 403; 404; 409 `PROJECT_NOT_FEATURABLE`; 409 `FEATURED_LIMIT_REACHED` |
| `DELETE /projects/{id}/showcase` | 200 `FeaturedProjectsResponse`; остальные сдвигаются вверх; не главный → без изменений | 401; 403; 404 |
| `POST /profile/featured-projects/reorder` | 200 `FeaturedProjectsResponse` | 401; 403; 409 `FEATURED_ORDER_MISMATCH`; 422 `VALIDATION_ERROR` |

`FeaturedProjectsResponse`:

```json
{
  "items": [
    {"project_id": "uuid", "position": 1}
  ]
}
```

`FeaturedReorderRequest`: `{"project_ids": ["uuid"]}`, весь текущий набор главных в новом порядке (0–3 уникальных UUID в каноническом виде; всё остальное даёт 422 `VALIDATION_ERROR`). Список, который не совпадает с текущим набором, даёт 409 `FEATURED_ORDER_MISMATCH`; клиенту следует перезагрузить данные.

## GitHub

```http
GET    /integrations/github/repositories
POST   /integrations/github/repositories/{id}/import
POST   /integrations/github/repositories/{id}/sync
POST   /projects/{id}/repository
DELETE /projects/{id}/repository
```

V1 читает только публичные данные GitHub учётными данными приложения платформы; пользователь не выдаёт доступа к репозиториям, поэтому ручек connect, callback и disconnect нет (ADR-016). Все ручки требуют сессии; `POST` и `DELETE` требуют `Origin` фронтенда (ADR-013). `{id}` под `/integrations/github/repositories/` — числовой id репозитория в GitHub (`github_repo_id`) как положительное десятичное целое без знака и ведущих нулей, не больше 9223372036854775807; всё остальное — 404 `NOT_FOUND`. `{id}` под `/projects/` — id проекта, как во всех ручках проектов. Правила привязки, импорта и синхронизации: ADR-017 и ADR-018.

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /integrations/github/repositories?page=N` | 200 `GitHubRepositoryListResponse` | 401; 409 `GITHUB_LOGIN_OUTDATED`; 422 `VALIDATION_ERROR` (`page` — не целое 1..100); 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `POST /integrations/github/repositories/{id}/import` | 201 `ProjectResponse`: новый проект `DRAFT` + `PRIVATE` с названием репозитория, привязанный к нему | 401; 403; 404 `NOT_FOUND` (неверный id или репозиторий не найден или не публичный); 409 `PROJECT_LIMIT_REACHED`; 409 `GITHUB_REPOSITORY_ALREADY_LINKED`; 422 `GITHUB_RELATION_NOT_FOUND`; 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `POST /integrations/github/repositories/{id}/sync` | 202 `GitHubSync`; активное задание переиспользуется | 401; 403; 404 `NOT_FOUND` (неверный id или ни один проект пользователя не привязывает этот репозиторий); 429 `GITHUB_SYNC_TOO_SOON`; 429 `GITHUB_USER_LIMIT_REACHED` |
| `POST /projects/{id}/repository` | 200 `ProjectResponse`; заменяет прежнюю привязку проекта; тот же репозиторий повторно перепроверяет связь | 401; 403; 404 `NOT_FOUND` (проект); 409 `GITHUB_REPOSITORY_ALREADY_LINKED`; 422 `VALIDATION_ERROR`; 422 `GITHUB_REPOSITORY_NOT_FOUND`; 422 `GITHUB_RELATION_NOT_FOUND`; 429 `GITHUB_USER_LIMIT_REACHED`; 502 `GITHUB_UNAVAILABLE`; 503 `GITHUB_RATE_LIMITED` |
| `DELETE /projects/{id}/repository` | 200 `ProjectResponse` с `github: null`; не привязан → без изменений | 401; 403; 404 `NOT_FOUND` |

Любая ручка может также вернуть 500 `INTERNAL_ERROR`.

При любой ошибке привязки и импорта ничего не сохраняется, а существующая привязка остаётся как была. Привязка или импорт ставит задание синхронизации в очередь; привязка читает GitHub в запросе (репозиторий, ещё раз по id, когда имя старое и GitHub его перенаправляет, и не больше 5 страниц его контрибьюторов), поэтому может занять несколько секунд. Привязка по старому имени привязывает репозиторий под его текущим именем (ADR-017). Импорт проверяет лимит проектов и то, не привязывает ли уже один из проектов пользователя этот репозиторий, до обращения к GitHub, так что эти ошибки не стоят запросов к GitHub; пишущая транзакция проверяет оба условия ещё раз. Имя репозитория, которое GitHub не допустил бы (шаблон `RepositoryLinkRequest`), — неверный ответ: 502 `GITHUB_UNAVAILABLE`.

Список репозиториев в базе не хранится; страница, которую вернул GitHub, держится в памяти бэкенда 5 минут, а `linked_project_id` читается при каждом вызове (ADR-017).

`RepositoryLinkRequest` (тело `POST /projects/{id}/repository`): `{"full_name": "owner/name"}`. `owner` соответствует `^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$`; `name` соответствует `^[A-Za-z0-9._-]{1,100}$` и не равен `.` или `..`. Всё остальное и неизвестные поля дают 422 `VALIDATION_ERROR` до обращения к GitHub.

`GitHubRepositoryListResponse`: собственные публичные репозитории текущего пользователя, прочитанные из GitHub в запросе, по 100 на страницу, сначала с самым свежим push; ничего не сохраняется. `next_page` равен `null` на последней странице. Список читается по логину, сохранённому при входе; элементы, принадлежащие другому аккаунту GitHub, не возвращаются (ADR-017).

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

`linked_project_id` — собственный проект пользователя, который привязывает репозиторий, если такой есть. Репозитории, которыми пользователь не владеет, но в которые вносил вклад, привязываются по имени через `POST /projects/{id}/repository`.

`ProjectGitHub` (объект `github` в `ProjectResponse`, только кабинет):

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

- `relation`: `NONE` значит, что синхронизация не нашла разработчика ни владельцем, ни в списке контрибьюторов; публично блок GitHub скрыт, пока следующая синхронизация не найдёт связь снова.
- `unavailable`: GitHub дважды подряд ответил 404 (удалён или стал приватным); публично блок GitHub скрыт.
- `synced_at`: более раннее из времён последнего успешного чтения метаданных и языков; `null` до первой успешной синхронизации. До неё `languages` равен `[]`.

`GitHubSync` (он же тело ответа 202 на `POST .../sync`):

```json
{
  "status": "NOT_SYNCED | QUEUED | SYNCING | SYNCED | FAILED",
  "last_success_at": "date-time | null",
  "next_manual_sync_at": "date-time | null"
}
```

`status` — состояние последнего задания синхронизации, `NOT_SYNCED`, если заданий нет. `next_manual_sync_at` — когда `POST .../sync` снова может поставить новое задание (через 10 минут после создания последнего задания репозитория, `GITHUB_MANUAL_SYNC_COOLDOWN_SECONDS`), `null`, когда это время прошло; показывается и пока задание активно. После привязки или импорта статус — `QUEUED`. Ручная синхронизация не обращается к GitHub. Она возвращает активное задание до проверки паузы, бесплатно; новое задание засчитывает 8 запросов в бюджет пользователя. Ошибки задания не возвращаются. Клиент опрашивает `GET /projects/{id}`, пока статус `QUEUED` или `SYNCING`; отдельной ручки статуса нет (ADR-018).

## Аналитика

V1.1 (фаза 7), [ADR-0029](../release/v1/adr/0029-analytics-anonymous-daily-counters.md).

```http
POST /analytics/events            (step 7.1, done)
GET  /analytics/profile           (step 7.2, done)
GET  /analytics/projects/{id}     (step 7.2, done)
```

- `POST /analytics/events` — публичная, сессия не нужна, нужен Origin фронтенда. Тело `{"type", "slug", "project_id"}`, `type` — один из `PROFILE_VIEW`, `PROJECT_VIEW`, `DEMO_CLICK`, `GITHUB_CLICK`, `CONTACT_CLICK`. `202` без тела и когда событие засчитано, и когда молча отброшено (профиль не PUBLISHED или без действующего согласия на распространение, проект не PUBLISHED + PUBLIC в этом профиле, `project_id` передан, а в согласии нет `PROJECTS`, неверный `project_id`, `project_id` нет для `PROJECT_VIEW`/`DEMO_CLICK` или он есть для `PROFILE_VIEW`/`CONTACT_CLICK`, собственная сессия владельца); `422 VALIDATION_ERROR` для тела неверной формы; `429 RATE_LIMITED` с `Retry-After` сверх 60 событий в минуту с одного IP. Схема: `openapi.yaml`.
- `GET /analytics/profile?days=7|30|90` (по умолчанию 30) — только владелец. `period` (`days`, `start`, `end`: дни по UTC, сегодня включительно), `totals` (`profile_views`, `project_views`, `demo_clicks`, `github_clicks`, `contact_clicks`) и `projects`: каждый собственный проект в порядке `GET /projects` с `id`, `title` (`null` у черновика без названия), `status`, `visibility` и `counts` (`project_views`, `demo_clicks`, `github_clicks`), нули включены. Воронка — это этапы `totals`; отдельного поля нет.
- `GET /analytics/projects/{id}?days=7|30|90` — только владелец, любое состояние жизненного цикла. `period`, `totals` и `daily`: каждый день периода, от старых к новым, с теми же `counts`, нули включены. Проект другого пользователя, отсутствующий и неверный id → `404 NOT_FOUND`.
- Обе: `401 UNAUTHORIZED` без сессии, `422 VALIDATION_ERROR` для другого `days`. Суммы событий, без данных о посетителях и без уникальных посетителей.

## Сохранённые кандидаты

v2.1 (шаг A.2), [ADR-0037](../release/v2.1/adr/0037-saved-candidates-as-links.md). Только для `RECRUITER`.

```http
GET    /saved-candidates?page=
GET    /saved-candidates/{slug}
PUT    /saved-candidates/{slug}
DELETE /saved-candidates/{slug}
```

| Ручка | Успех | Ошибки |
|---|---|---|
| `GET /saved-candidates` | 200 `CatalogResponse` | 401; 403 `ACCOUNT_KIND_NOT_ALLOWED`; 422 `VALIDATION_ERROR` (`page`) |
| `GET /saved-candidates/{slug}` | 200 `{"saved": bool}` | 401; 403 `ACCOUNT_KIND_NOT_ALLOWED`; 404 `NOT_FOUND` |
| `PUT /saved-candidates/{slug}` | 204, повторно тоже 204: место в списке не меняется | 401; 403 `CSRF_ORIGIN_INVALID`, `ACCOUNT_KIND_NOT_ALLOWED`, `TERMS_NOT_ACCEPTED`; 404 `NOT_FOUND` |
| `DELETE /saved-candidates/{slug}` | 204 для любого slug, даже если записи или профиля нет | 401; 403, как у `PUT` |

- Сохранить можно любой открытый профиль, не только из каталога: `PUBLISHED` с действующим согласием. Закрытый, несуществующий, неверный slug и профиль с `no_processing` дают одинаковый 404, даже если профиль был сохранён раньше. Регистр slug не важен.
- Хранится только ссылка. Карточка — `CatalogCard` каталога через тот же фильтр согласия, на момент чтения; без категории `PROJECTS` список `projects` пуст.
- Профиль, который закрыли или которому поставили `no_processing`, пропадает из списка без следа и возвращается, когда снова открыт.
- Сначала недавно сохранённые, по 20; `page` от 1 до 100 000, `next_page` — `null` на последней странице.

## Принципы

- Явные схемы запросов и ответов.
- Никогда не отдавать сущности ORM и домена напрямую.
- Проверки владения на сервере.
- Публичные ручки отдают только публичную информацию.
- Чувствительные значения никогда не возвращаются.
- Каждый `POST`, `PUT`, `PATCH` и `DELETE` должен нести заголовок `Origin`, равный origin фронтенда (из `FRONTEND_URL`); иначе 403 `CSRF_ORIGIN_INVALID`. `GET`, `HEAD` и `OPTIONS` не проверяются. См. ADR-013.
- CORS разрешает только origin фронтенда, с учётными данными; методы `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` (`DELETE` добавлен ADR-015, `PUT` — шагом A.2); заголовок запроса `Content-Type`; фронтенду открыт `X-Request-ID`.

## Формат ошибки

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

Каждый ответ с ошибкой, включая ошибки фреймворка, использует этот формат:

- `request_id` равен заголовку ответа `X-Request-ID`. Этот заголовок есть в каждом ответе. Входящий `X-Request-ID` переиспользуется, только если это канонический UUID; иначе генерируется новый.
- 422 `VALIDATION_ERROR`: `details.fields` — список `{"loc": [...], "type": "..."}`. Введённые значения никогда не возвращаются в ответе.
- 404 / 405 и другие HTTP-ошибки: `code` — имя HTTP-статуса (`NOT_FOUND`, `METHOD_NOT_ALLOWED`).
- 403 `CSRF_ORIGIN_INVALID`: нет `Origin` или он чужой у изменяющего запроса. У ответа есть `Vary: Origin` и `X-Request-ID`, но нет `Access-Control-Allow-Origin`.
- 422 `PROFILE_INCOMPLETE`: `details.missing_fields` перечисляет пустые поля, обязательные для публикации.
- 403 `ACCOUNT_KIND_NOT_ALLOWED`: ручка не для этого вида аккаунта (ADR-0036).
- 403 `TERMS_NOT_ACCEPTED`: изменение в кабинете до принятия текущего пользовательского соглашения (ADR-0030).
- 409 `CONSENT_VERSION_OUTDATED`: версия соглашения или текста согласия — не текущая; клиент показывает новый текст.
- 422 `CONSENT_CATEGORIES_REQUIRED`: в согласии нет обязательных категорий; `details.missing_categories`.
- 422 `PROJECT_INCOMPLETE`: `details.missing_fields` перечисляет пустые поля проекта, обязательные для публикации (ADR-015).
- 409 `PROJECT_LIMIT_REACHED`: у пользователя уже максимальное число проектов; `details.limit` (50).
- 409 `PROJECT_TRANSITION_INVALID`: действие недопустимо в текущем состоянии проекта; `details.status`.
- 409 `PROJECT_NOT_FEATURABLE`: главным можно сделать только проект `PUBLISHED` + `PUBLIC`; `details.status`, `details.visibility`.
- 409 `FEATURED_LIMIT_REACHED`: три проекта уже главные; `details.limit` (3).
- 409 `FEATURED_ORDER_MISMATCH`: список для смены порядка — не текущий набор главных.
- 502 `GITHUB_UNAVAILABLE`: GitHub во время запроса не ответил вовремя, ответил статусом ошибки или неожиданным телом. Ответ GitHub в ошибку не копируется.
- 503 `GITHUB_RATE_LIMITED`: бюджет запросов платформы к GitHub исчерпан; заголовок `Retry-After` и `details.retry_after_seconds` (ADR-018).
- 422 `GITHUB_REPOSITORY_NOT_FOUND`: названный репозиторий не существует или не публичный (GitHub эти случаи не различает).
- 422 `GITHUB_RELATION_NOT_FOUND`: по данным GitHub разработчик не владелец репозитория и не в списке его контрибьюторов (ADR-017).
- 409 `GITHUB_REPOSITORY_ALREADY_LINKED`: другой проект пользователя уже привязывает этот репозиторий; `details.project_id`.
- 409 `GITHUB_LOGIN_OUTDATED`: у GitHub нет пользователя с логином, сохранённым при входе, или этот логин теперь принадлежит другому аккаунту GitHub; пользователь переименовал аккаунт GitHub после входа, и повторный вход обновляет логин (ADR-017).
- 429 `GITHUB_SYNC_TOO_SOON`: ручная синхронизация этого репозитория запрошена меньше чем через 10 минут после его последнего задания; заголовок `Retry-After` и `details.retry_after_seconds`.
- 429 `GITHUB_USER_LIMIT_REACHED`: бюджет запросов пользователя к GitHub за последние 60 минут (по умолчанию 60 запросов) не покрывает операцию (страница списка — 1, привязка — до 7, импорт — до 6, новое задание ручной синхронизации — 7); к GitHub не обращаются; заголовок `Retry-After` и `details.retry_after_seconds` (ADR-018).
- Ресурс, принадлежащий другому пользователю, возвращает тот же 404 `NOT_FOUND`, что и отсутствующий; неверный id в пути проекта — тоже `NOT_FOUND`, а не `VALIDATION_ERROR`.
- 500 `INTERNAL_ERROR`: общее сообщение, пустые `details`; исключение пишется в лог на сервере с `request_id`.

## Коды статуса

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
- 502 Bad Gateway (сбой GitHub на стороне вызова)
- 503 Service Unavailable (исчерпан лимит запросов платформы к GitHub)

Это предварительный контракт. Точные схемы уточняются при реализации и отражаются в сгенерированном OpenAPI.
