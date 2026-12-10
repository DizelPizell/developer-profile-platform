# Архитектура системы

## 1. Контекст

Developer Professional Profile Platform — модульный монолит для публикации профессиональных профилей разработчиков с доказательствами в виде проектов.

## 2. Контекст C4

```mermaid
flowchart LR
    Developer["Разработчик (владелец аккаунта)"]
    Recruiter["Рекрутер / работодатель (анонимный читатель, V1)"]
    Reviewer["Технический ревьюер (анонимный читатель, V1)"]

    Platform["Developer Professional Profile Platform"]

    GitHub["GitHub"]

    Developer --> Platform
    Recruiter --> Platform
    Reviewer --> Platform

    Platform --> GitHub
```

> **Примечание для V1:** рекрутер / работодатель и технический ревьюер — анонимные читатели публичных профилей и страниц проектов. У них нет аккаунта и нет своих ролей и сценариев в V1. Аккаунты рекрутеров, поиск кандидатов и вакансии — это V2.

## 3. Контейнеры

```mermaid
flowchart LR
    Browser["Браузер"]

    Nginx["Nginx"]

    Frontend["Веб-приложение Next.js"]
    API["Модульный монолит FastAPI"]
    DB["PostgreSQL"]
    Media["Том media (скриншоты)"]
    GitHub["GitHub API"]
    Worker["Воркер синхронизации GitHub"]

    Browser -->|HTTPS 443| Nginx
    Nginx -->|"/api/v1/*"| API
    Nginx -->|всё остальное| Frontend
    Frontend -->|"SSR, внутренняя сеть"| API

    API --> DB
    API -->|пишет| Media
    Nginx -->|"/media/*, только чтение"| Media
    API --> GitHub
    Worker --> DB
    Worker --> GitHub
```

Воркер забирает задания из очереди в PostgreSQL опросом и `SELECT ... FOR UPDATE SKIP LOCKED` — это не Kafka и не ретранслятор Outbox. См. docs/release/v1/adr/0008-no-kafka-v1.md и docs/release/v1/adr/0009-sync-worker-skip-locked.md.

Продакшн работает на одном хосте с Docker Compose и одним origin (ADR-0021, [0021-single-origin-behind-nginx.md](../release/v1/adr/0021-single-origin-behind-nginx.md)): Nginx терминирует TLS и — единственный контейнер с публичными портами (80, 443); PostgreSQL, API, фронтенд и воркер доступны только во внутренней сети. Скриншоты лежат в томе Docker на хосте: API их пишет, Nginx отдаёт под `/media/` с того же origin; S3 и MinIO в V1 нет (ADR-0022, [0022-media-on-host-volume.md](../release/v1/adr/0022-media-on-host-volume.md)).

## 4. Синхронный поток

Публичные страницы (серверный рендеринг):

```text
Browser → Nginx → Next.js → FastAPI (internal network, bypasses Nginx) → PostgreSQL
```

Кабинет и другие вызовы из браузера (тот же origin, без CORS в продакшне):

```text
Browser → Nginx (/api/v1/*) → FastAPI → PostgreSQL
```

## 5. Асинхронный поток GitHub

```text
FastAPI
  ↓
PostgreSQL (sync status: NOT_SYNCED -> QUEUED)
  ↓
GitHub Sync Worker (polls github_sync_jobs, claims via SKIP LOCKED)
  ↓
PostgreSQL (sync status: SYNCING -> SYNCED / FAILED)
  ↓
GitHub API
```

Синхронизация GitHub в V1 не использует Kafka и паттерн Outbox. См. docs/release/v1/adr/0008-no-kafka-v1.md и docs/release/v1/adr/0009-sync-worker-skip-locked.md.

## 6. Жизненный цикл проекта и профиля

Жизненный цикл проекта:

```text
DRAFT -> PUBLISHED -> ARCHIVED
```

Видимость проекта (не зависит от жизненного цикла):

```text
PUBLIC
PRIVATE
```

Жизненный цикл профиля:

```text
PRIVATE <-> PUBLISHED
```

Снятие профиля с публикации возвращает его в PRIVATE. Отдельного состояния UNPUBLISHED нет.

См. docs/release/v1/adr/0005-project-lifecycle-visibility.md.

## 7. Архитектурные ограничения

- Модульный монолит.
- Никаких микросервисов в V1.
- Никаких Kafka и паттерна Outbox в V1 (см. docs/release/v1/adr/0008-no-kafka-v1.md).
- Никаких Redis, Kubernetes и другой распределённой инфраструктуры без отдельного решения.
- Источник истины — PostgreSQL.
- Данные GitHub синхронизируются и хранятся у нас, а не запрашиваются у GitHub для каждой публичной страницы.
- Синхронизация GitHub асинхронна и идемпотентна; воркер — отдельный процесс, использующий опрос PostgreSQL и `SKIP LOCKED` (ADR-009).
- GitHub Evidence V1 делится на снимок (сверяется: upsert + удаление отсутствующего) и историю (коммиты, только добавление) — см. docs/release/v1/adr/0010-github-evidence-model.md.
- Выполнение произвольного кода в V1 не входит.
