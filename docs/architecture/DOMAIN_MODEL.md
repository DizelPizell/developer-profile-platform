# Модель предметной области и сценарии

## Ограниченные контексты

### Identity
Вход через GitHub OAuth (регистрация и вход объединены), выход, сессии, текущий пользователь.

### Profile
Профессиональный профиль, slug, состояние публикации, контакты, главные проекты. Опыт, образование и навыки — после V1.

### Projects
Жизненный цикл проекта, контекст, технологии, скриншоты, демо, связь с репозиторием, витрина.

### GitHub
Список публичных репозиториев, привязка, импорт, синхронизация, нормализованные технические данные. Только публичные данные, читаются учётными данными приложения; токена пользователя нет (ADR-016).

### Analytics
Сбор событий, метрики профиля, метрики проектов и метрики воронки. V1.1, сразу после запуска V1.

### Files
Загрузка скриншотов: проверка, перекодирование в WebP, файлы в томе media, очистка при удалении проекта или скриншота (docs/release/v1/adr/0022-media-on-host-volume.md).

## Основной сценарий

```text
GitHub OAuth login -> Profile -> Public repository list
-> Import repository, or link an existing project -> Enrich project -> Showcase
-> Featured project -> Publish profile
```

## Сценарии использования

Identity:
- LoginWithGitHub
- LogoutUser
- GetCurrentUser

Profile:
- GetOwnProfile
- UpdateProfile
- PublishProfile
- UnpublishProfile
- ReorderFeaturedProjects
- GetPublicProfile

Projects:
- ListOwnProjects
- GetOwnProject
- CreateProject
- UpdateProject
- DeleteProject
- PublishProject
- ArchiveProject
- ChangeProjectVisibility
- FeatureProject
- UnfeatureProject

GitHub:
- ListPublicRepositories
- LinkRepository
- UnlinkRepository
- ImportRepository
- RequestRepositorySync
- SynchronizeRepository (воркер)

ConnectGitHub и DisconnectGitHub в V1 не входят: пользователь не выдаёт доступа к репозиториям (ADR-016).

Analytics (V1.1):
- TrackEvent
- GetProfileAnalytics
- GetProjectAnalytics

## Пользователь и сессия

`kind` пользователя — `DEVELOPER` (входит через GitHub, есть профиль и пара GitHub) или `RECRUITER` (входит через Яндекс ID, есть только `yandex_user_id` и `yandex_login`; профиля и GitHub Account нет). Вид не меняется, аккаунты не связываются (ADR-0036).

Поля разработчика: `id`, `github_user_id` (уникальный, стабильный числовой id GitHub), `github_login` (для удобства, не стабилен), `email` (может быть пустым, не уникален), `created_at`.

У одного разработчика ровно один GitHub Account (1:1). В V1 он не хранит токена: данные репозиториев публичные и читаются учётными данными приложения (ADR-016-github-access-v1.md). Если токен когда-нибудь будет храниться, действует ADR-003-github-token-storage.md.

Сессии хранятся на сервере в `auth_sessions`: `id`, `user_id`, `token_hash` (уникален), `created_at`, `expires_at`. Cookie сессии содержит случайный непрозрачный токен; хранится только его хеш. См. ADR-012-github-oauth-only-authentication.md.

## Синхронизация GitHub

```text
NOT_SYNCED -> QUEUED -> SYNCING -> SYNCED
                            \-> FAILED (attempts exhausted, terminal)
                                       ^
                            retryable failure -> QUEUED (with scheduled_at backoff)
```

Синхронизация асинхронна и должна быть идемпотентной. В V1 она не использует Kafka, Outbox и Redis — см. ADR-008-no-kafka-outbox-v1.md. Воркер — отдельный процесс, который забирает задания опросом PostgreSQL и `SELECT ... FOR UPDATE SKIP LOCKED` — см. ADR-009-github-sync-worker-execution-model.md. В этом жизненном цикле `FAILED` — только конечное состояние (попытки исчерпаны); повторяемый сбой переводит ту же строку сразу обратно в `QUEUED` с будущим `scheduled_at` и никогда не оставляет её в `FAILED`, пока попытки остаются.

Хранится в `github_sync_jobs` — единственном источнике истины для статуса задания, который никогда не дублируется в `github_repositories`: `status`, `attempt_count`, `scheduled_at`, `last_error`, временные метки.

Свежесть по категориям отслеживается отдельно в `github_sync_category_status` — строка на `(github_repository_id, category)`: `last_success_at`, `last_error`, `last_error_at`. См. ADR-011-partial-sync-success.md.

Задания создаются при привязке и импорте, ручной синхронизацией (не чаще раза в 10 минут на репозиторий) и каждые 24 часа воркером для репозиториев, привязанных к проекту `PUBLISHED`. Ответ об ограничении запросов — не сбой: задание ждёт сброса лимита, не тратя попытку, а воркер до этого ничего не забирает. Два 404 подряд помечают репозиторий недоступным (`github_repositories.unavailable_since` — факт о репозитории, а не статус синхронизации). Ответ проекта в кабинете несёт `github.sync`; отдельной ручки статуса нет. См. ADR-018-github-sync-v1.md.

Внешние идентификаторы GitHub уникальны.

## Привязка репозитория

Проект привязывает не больше одного репозитория; репозиторий общий, и его могут привязать проекты нескольких пользователей. Привязка записывает связь разработчика с репозиторием по данным GitHub: `OWNER` (id владельца репозитория — это `github_user_id` пользователя), `CONTRIBUTOR` (пользователь в списке контрибьюторов) или `NONE` (найдено более поздней синхронизацией). Привязка отклоняется, если связь не `OWNER` и не `CONTRIBUTOR`. При `NONE` или недоступном репозитории привязка остаётся, а данные GitHub скрываются публично. См. ADR-017-repository-linking-and-import.md и ADR-019-public-github-data.md.

## Категории GitHub Evidence

V1 синхронизирует только метаданные репозитория и языки программирования (ADR-018-github-sync-v1.md). Остальные категории отложены, а не отклонены; таблица даёт классификацию, которую они сохранят, когда вернутся (ADR-011).

| Категория | В V1 | Классификация | Поведение при сбое |
|---|---|---|---|
| Метаданные репозитория | Да | Обязательная | Повтор задания → FAILED |
| Языки программирования | Да | Обязательная | Повтор задания → FAILED |
| README | Отложено | Обязательная | Повтор задания → FAILED |
| Метаданные дерева файлов | Отложено | Обязательная | Повтор задания → FAILED |
| Контрибьюторы | Отложено (список читается только для связи, не хранится) | Необязательная | Допускается; существующие данные сохраняются; задание всё равно может дойти до SYNCED |
| Коммиты | Отложено | Необязательная (история, не снимок) | Допускается; существующие коммиты сохраняются (только добавление, ADR-010); задание всё равно может дойти до SYNCED |

Каждая успешно полученная категория (снимок или история) фиксируется в своей короткой транзакции. Ни одна транзакция не покрывает всё задание. См. ADR-011-partial-sync-success.md.

## Форма хранения GitHub Evidence

- **Метаданные репозитория**: столбцы `github_repositories` (список полей: ADR-017).
- **README** (отложено): столбец TEXT в `github_repositories`, заменяется целиком (ADR-011).
- **Языки**: столбец JSONB в `github_repositories`, заменяется целиком.
- **Дерево файлов** (отложено): столбец JSONB в `github_repositories`, заменяется целиком при каждом успешном получении. Лимит записей настраивается; усечение — окончательный результат, а не повод для повтора — см. ADR-011-partial-sync-success.md.
- **Контрибьюторы** (отложено): отдельная таблица `github_contributors` (снимок, upsert + удаление отсутствующих при каждом успешном получении).
- **Коммиты** (отложено): отдельная таблица `github_commits` (история, только добавление, `ON CONFLICT DO NOTHING`).

Полный объём доказательств, из которого V1 оставляет метаданные и языки (ADR-018): метаданные репозитория, README, языки, метаданные дерева файлов (`path`, `type`, `sha`, `size`, без содержимого), контрибьюторы, коммиты (до 100 последних за запуск синхронизации). Зависимости, Pull Request, релизы и CI/CD не входят в обязательный объём V1; содержимое файлов в V1 не хранится. См. ADR-010-github-evidence-data-model-v1.md и ADR-011-partial-sync-success.md.

## Импорт проекта

Импорт репозитория создаёт Imported Project: проект `DRAFT` + `PRIVATE` с названием репозитория, все остальные поля пусты, привязан к репозиторию. Разработчик дополняет его ролью, вкладом, описанием и другим контекстом. Собственные данные GitHub остаются в блоке GitHub и не копируются в поля проекта (ADR-017).

Роль и вклад — простые поля Project (`projects.role`, `projects.contribution`), а не отдельная сущность — см. ADR-004-project-contribution.md.

## Владение проектом

Project принадлежит одному User (`projects.owner_id`). У пользователя не больше 50 проектов (`PROJECT_LIMIT_REACHED`). Проект другого пользователя неотличим от отсутствующего (тот же 404). См. ADR-015-project-model.md.

## Жизненный цикл и видимость проекта

Жизненный цикл проекта:

```text
DRAFT -> PUBLISHED -> ARCHIVED
            ^             |
            +-- publish --+
```

Видимость проекта (отдельное понятие от жизненного цикла):

```text
PUBLIC
PRIVATE
```

Жизненный цикл описывает состояние подготовки и публикации. Видимость описывает, открыт ли опубликованный проект публично. См. ADR-005-project-lifecycle-and-visibility.md.

Допустимые сочетания (ADR-015-project-model.md); любое другое отклоняется в доменном слое и CHECK в базе:

| Жизненный цикл | Видимость |
|---|---|
| DRAFT | PRIVATE |
| PUBLISHED | PUBLIC |
| PUBLISHED | PRIVATE |
| ARCHIVED | PRIVATE |

Переходы (идемпотентны):

- **PublishProject**: DRAFT или ARCHIVED → PUBLISHED + PUBLIC, после проверки заполненности. Уже PUBLISHED: без изменений.
- **ArchiveProject**: PUBLISHED → ARCHIVED + PRIVATE. Уже ARCHIVED: без изменений. DRAFT: `PROJECT_TRANSITION_INVALID`.
- **ChangeProjectVisibility**: только пока PUBLISHED; иначе `PROJECT_TRANSITION_INVALID`.

Перехода обратно в DRAFT в фазе 3 нет.

Проект публичен, только когда он PUBLISHED + PUBLIC и профиль его владельца PUBLISHED. Снятие профиля с публикации скрывает его проекты, не меняя их состояний и позиций в главных.

## Поля проекта и технологии

Поля фазы 3 (простой текст, все необязательны, пока DRAFT): `title`, `summary` (краткое описание), `description` (полное описание), `problem`, `results`, `role`, `contribution`. Технологии — общий каталог; у проекта их 0–20 в порядке разработчика, названия сравниваются без учёта регистра. См. ADR-015-project-model.md.

## Главные проекты

Главный проект — запись Project Showcase: проект, профиль его владельца и позиция 1..3 без пропусков. Не больше трёх на профиль, это обеспечивает база. Главным можно сделать только проект PUBLISHED + PUBLIC (`PROJECT_NOT_FEATURABLE`); четвёртый даёт `FEATURED_LIMIT_REACHED`. Архивация, скрытие или удаление проекта убирает его из главных и закрывает пропуск. ReorderFeaturedProjects принимает весь набор главных в новом порядке (иначе `FEATURED_ORDER_MISMATCH`). См. ADR-015-project-model.md.

## Жизненный цикл профиля

```text
PRIVATE <-> PUBLISHED
```

Снятие профиля с публикации возвращает его в PRIVATE. Отдельного состояния UNPUBLISHED нет. См. ADR-005-project-lifecycle-and-visibility.md.

## Поля профиля и публикация

Поля, которые заполняет разработчик: `display_name`, `headline`, `bio` (простой текст), `location` — все необязательны, пока профиль PRIVATE. `avatar_url` и `github_login` — данные GitHub. Slug в V1 изменить нельзя.

Проверка при публикации (PRIVATE → PUBLISHED): `display_name` и `headline` должны быть непустыми; иначе `PROFILE_INCOMPLETE`. У опубликованного профиля ни одно из этих полей нельзя очистить. Публикация и снятие с публикации идемпотентны.

Публичный профиль виден, только пока он PUBLISHED. Закрытый, отсутствующий и неверный slug неотличимы (тот же 404). См. ADR-013-profile-editing-and-origin-check.md.

Контакты принадлежат агрегату Profile: по одному `EMAIL`, `TELEGRAM`, `LINKEDIN` и `PHONE`, до 3 `OTHER`, всего не больше 7. Их указывает разработчик, и это не `users.email`, который никогда не публикуется. См. ADR-020-developer-contacts.md.

## Проверка при публикации

Минимум, чтобы перевести проект из DRAFT или ARCHIVED в PUBLISHED:
- название (title)
- краткое описание (summary)
- роль (role)
- вклад (contribution)
- хотя бы одна технология

`description` (полное описание), `problem` и `results` необязательны. Демо, GitHub и скриншоты необязательны. Иначе — `PROJECT_INCOMPLETE` с незаполненными полями.

Опубликованный проект не может потерять обязательное поле при обновлении (та же ошибка). Публикация всегда делает проект PUBLIC; видимость меняется после и в проверку при публикации не входит. См. ADR-015-project-model.md.
