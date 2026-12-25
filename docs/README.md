# Документация

## Принцип

Документы живут рядом с кодом и обновляются в том же PR.
Вся документация — на русском.

Правило выбора документа:

| Вопрос | Документ |
|---|---|
| *Что* входит в релиз | `release/vN/scope/scope-vN.md` |
| *Почему* решили так | `release/vN/adr/NNNN-slug.md` |
| *Как* система ведёт себя сейчас | `usecases.md` |
| *Какая* схема сейчас | `database/DATABASE_SCHEMA.md` |

Подробнее о структуре и шаблонах — `.claude/skills/arch-docs/skill.md`.

---

## Скоуп и ADR

- [Скоуп «Песочница»](release/sandbox/scope/scope-sandbox.md) — автозапуск проектов с GitHub, отдельная дорожка, в работе: прототип
- [Скоуп V2.1](release/v2.1/scope/scope-v2.1.md) — аккаунты рекрутеров и сохранённые кандидаты, закрыт без запуска
- [Скоуп V2](release/v2/scope/scope-v2.md) — каталог разработчиков, закрыт без запуска
- [Скоуп V1.2](release/v1.2/scope/scope-v1.2.md) — README проекта, закрыт без запуска
- [Скоуп V1](release/v1/scope/scope-v1.md) — закрыт без запуска

**ADR** (нумерация сквозная по релизам):

| № | Решение | Файл |
|---|---|---|
| 0001 | Серверная часть — модульный монолит | [ADR-0001](release/v1/adr/0001-modular-monolith.md) |
| 0002 | Kafka и Outbox — исторический ADR (отменён 0008) | [ADR-0002](release/v1/adr/0002-kafka-outbox-superseded.md) |
| 0003 | GitHub-токен шифруется; в V1 не хранится (см. 0016) | [ADR-0003](release/v1/adr/0003-github-token-encryption.md) |
| 0004 | Роль и вклад — поля `projects` | [ADR-0004](release/v1/adr/0004-contribution-as-fields.md) |
| 0005 | Жизненный цикл и видимость проекта — разные измерения | [ADR-0005](release/v1/adr/0005-project-lifecycle-visibility.md) |
| 0006 | Рабочее пространство — только чтение, после V1 (запрет выполнять код снят 0038) | [ADR-0006](release/v1/adr/0006-workspace-readonly.md) |
| 0007 | GitHub — источник технических данных | [ADR-0007](release/v1/adr/0007-github-evidence-source.md) |
| 0008 | Kafka и Outbox не используются в V1 | [ADR-0008](release/v1/adr/0008-no-kafka-v1.md) |
| 0009 | Воркер синхронизации — SKIP LOCKED | [ADR-0009](release/v1/adr/0009-sync-worker-skip-locked.md) |
| 0010 | Модель данных GitHub Evidence | [ADR-0010](release/v1/adr/0010-github-evidence-model.md) |
| 0011 | Частичный успех синхронизации | [ADR-0011](release/v1/adr/0011-sync-partial-success.md) |
| 0012 | Единственный вход — GitHub OAuth | [ADR-0012](release/v1/adr/0012-github-oauth-only.md) |
| 0013 | PATCH-профиль + Origin-проверка | [ADR-0013](release/v1/adr/0013-profile-patch-origin-check.md) |
| 0014 | Next.js App Router + SSR для публичных страниц | [ADR-0014](release/v1/adr/0014-nextjs-ssr-public.md) |
| 0015 | Технологии и витрина — самостоятельные сущности | [ADR-0015](release/v1/adr/0015-project-entities.md) |
| 0016 | V1 читает только публичный GitHub | [ADR-0016](release/v1/adr/0016-github-public-only.md) |
| 0017 | Репозиторий — разделяемый ресурс | [ADR-0017](release/v1/adr/0017-repository-linking.md) |
| 0018 | V1 синхронизирует только метаданные и языки | [ADR-0018](release/v1/adr/0018-github-sync-v1.md) |
| 0019 | GitHub на карточках проектов, без агрегатов | [ADR-0019](release/v1/adr/0019-public-github-on-cards.md) |
| 0020 | Контакты — отдельная таблица, email и телефон по клику | [ADR-0020](release/v1/adr/0020-contacts-separate-table.md) |
| 0021 | В продакшне фронтенд и API работают на одном origin за Nginx на одном хосте | [ADR-0021](release/v1/adr/0021-single-origin-behind-nginx.md) |
| 0022 | Скриншоты хранятся в томе на диске хоста и отдаются Nginx; загрузка идёт через бэкенд | [ADR-0022](release/v1/adr/0022-media-on-host-volume.md) |
| 0023 | Демо в V1 — ссылка с превью, без встраивания в iframe | [ADR-0023](release/v1/adr/0023-demo-link-without-iframe.md) |
| 0024 | Rate limit считается в процессе бэкенда, в памяти, по IP | [ADR-0024](release/v1/adr/0024-rate-limit-in-process.md) |
| 0025 | Выкладка — скрипт `deploy.sh` на сервере, запускаемый вручную; CI проверяет каждый PR | [ADR-0025](release/v1/adr/0025-manual-deploy-script.md) |
| 0026 | База и том `media` бэкапятся restic из сервиса Compose в хранилище вне хоста | [ADR-0026](release/v1/adr/0026-backups-with-restic.md) |
| 0027 | Мониторинг — внешний пробер сайта и dead-man's switch у воркера, бэкапа и диска | [ADR-0027](release/v1/adr/0027-monitoring-external-heartbeats.md) |
| 0028 | Аккаунт удаляется сразу и окончательно; просроченные сессии удаляются при входе | [ADR-0028](release/v1/adr/0028-account-deletion-hard-and-immediate.md) |
| 0029 | Аналитика — анонимные дневные счётчики событий от браузера, без IP и cookie посетителя | [ADR-0029](release/v1/adr/0029-analytics-anonymous-daily-counters.md) |
| 0030 | Публикация требует согласия на распространение по категориям; события согласий хранятся отдельно от аккаунта | [ADR-0030](release/v1/adr/0030-consent-to-distribution.md) |
| 0031 | Данные хранятся в России; бэкапы — 30 дней, журналы — без IP, удаления — в журнале вне базы | [ADR-0031](release/v1/adr/0031-data-in-russia-short-retention.md) |
| 0032 | Аватар копируется в том `media` при входе и отдаётся с нашего origin | [ADR-0032](release/v1/adr/0032-avatar-on-own-server.md) |
| 0033 | e2e-тесты входят через сессию, созданную командой в контейнере | [ADR-0033](release/v1/adr/0033-e2e-session-from-cli.md) |
| 0034 | README хранится как Markdown и рендерится на странице проекта без HTML и без внешних картинок | [ADR-0034](release/v1.2/adr/0034-readme-markdown-rendered-without-html.md) |
| 0035 | Каталог разработчиков показывает только давших согласие на каталог и ищет по проектам, без рейтинга | [ADR-0035](release/v2/adr/0035-developer-catalog-by-consent.md) |
| 0036 | Рекрутер входит через Яндекс ID и получает аккаунт отдельного типа в той же таблице `users` | [ADR-0036](release/v2.1/adr/0036-recruiter-sign-in-yandex-id.md) |
| 0037 | Сохранённый кандидат — ссылка на профиль без копии данных, заметок и оценок | [ADR-0037](release/v2.1/adr/0037-saved-candidates-as-links.md) |
| 0038 | Проект с GitHub сам собирается и пробно запускается в отдельной песочнице, а посетитель получает временную копию в своей ВМ | [ADR-0038](release/sandbox/adr/0038-project-runs-in-separate-sandbox.md) |

---

## Сценарии и схема

- [Сценарии использования](usecases.md) — текущее поведение системы
- [Схема базы данных](database/DATABASE_SCHEMA.md) — актуальная схема и решения

---

## API и продукт

- [Контракт API](api/API_CONTRACT.md)
- [OpenAPI](api/openapi.yaml)
- [PRD](product/PRD.md)

---

## Архитектура и фронтенд

- [Архитектура](architecture/ARCHITECTURE.md)
- [Доменная модель](architecture/DOMAIN_MODEL.md)
- [Дизайн](frontend/DESIGN.md)
- [План фронтенда](frontend/FRONTEND_PLAN.md)
- [Definition of Done — критерии готовности](development/DEFINITION_OF_DONE.md)
