# Developer Profile Platform

> **Не рассказывай, что ты умеешь. Покажи.**

Платформа профессиональных профилей разработчиков. Вместо списка навыков — реальные проекты: демо, скриншоты, роль и вклад автора, данные репозитория на GitHub.

Платформа не ставит оценок: нет рейтингов, баллов за навыки и процентов вклада. Данные GitHub и слова автора всегда подписаны отдельно.

## Статус

- **Публичного запуска не было**, проект работает только локально. V1, v1.2, v2 и v2.1 закрыты без запуска; его условия — в чек-листе [«Запуск V1»](DEPLOY.md#запуск-v1).
- **Последний релиз — v2.1, аккаунты рекрутеров и сохранённые кандидаты.** Что вошло и что отложено — в [скоупе v2.1](docs/release/v2.1/scope/scope-v2.1.md).

## Что уже работает

- **Вход:** разработчики — через GitHub OAuth, рекрутеры — через Яндекс ID; сессии на сервере; удаление аккаунта из кабинета.
- **Профиль** с публичной страницей `/u/{slug}` и контактами; email и телефон открываются по клику.
- **Согласие на распространение:** автор выбирает, какие данные публиковать, и может отозвать согласие.
- **Проекты:** черновик, публикация, архив, видимость, до 3 главных. GitHub и демо не обязательны.
- **Страница проекта:** ссылка на демо, до 6 скриншотов, задача, вклад, результат, README репозитория.
- **Каталог** `/developers`: поиск по имени и заголовку, фильтр по технологиям проектов; только для тех, кто сам это отметил в согласии.
- **Рекрутер** сохраняет открытые профили в личный список `/recruiter`: это ссылки без копии данных, скрытый профиль из списка пропадает.
- **GitHub:** импорт и привязка публичных репозиториев, фоновая синхронизация метаданных, языков и README.
- **Аналитика** для автора: просмотры и клики по дням, без IP и cookie посетителей.

Подробно — в [сценариях использования](docs/usecases.md). Как задуманы экраны — в [макетах](docs/frontend/mockups) (это макеты, а не снимки готового интерфейса).

## Стек и архитектура

| Часть | Технологии |
|---|---|
| Бэкенд | Python 3.13, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 17 |
| Фронтенд | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| Тесты | pytest, Vitest, React Testing Library, Playwright |
| Инфраструктура | Docker Compose, Nginx, GitHub Actions, restic |

```mermaid
flowchart LR
    B[Браузер] --> N[Nginx]
    N -->|"/api/v1/"| A[FastAPI]
    N -->|остальное| F[Next.js]
    N -->|"/media/"| M[(Том media)]
    F -->|SSR| A
    A --> P[(PostgreSQL)]
    A --> M
    A --> G[GitHub API]
    W[Воркер GitHub] --> P
    W --> G
```

Это схема продакшна. Локально Nginx нет: браузер обращается к Next.js на порту 3000 и к FastAPI на порту 8000.

- **Модульный монолит:** модули бэкенда делят один процесс и одну базу ([ADR-0001](docs/release/v1/adr/0001-modular-monolith.md)).
- **Воркер GitHub** — отдельный процесс на том же образе. Очередь заданий — таблица PostgreSQL с `SKIP LOCKED`, без Kafka и Redis ([ADR-0009](docs/release/v1/adr/0009-sync-worker-skip-locked.md)).
- **Один origin за Nginx** на одном хосте ([ADR-0021](docs/release/v1/adr/0021-single-origin-behind-nginx.md)).

## Локальный запуск

Нужны Docker с Compose, Node.js 24 и [OAuth App на GitHub](https://github.com/settings/developers) с callback `http://localhost:8000/api/v1/auth/github/callback`.

1. Создайте `.env` в корне и впишите `GITHUB_CLIENT_ID` и `GITHUB_CLIENT_SECRET` своего OAuth App, `YANDEX_CLIENT_ID` и `YANDEX_CLIENT_SECRET` приложения Яндекс ID (вход рекрутера; без приложения — любые непустые значения). С пустыми значениями бэкенд не стартует.

   ```bash
   cp .env.example .env
   ```

2. Поднимите базу, миграции, API и воркер:

   ```bash
   docker compose up -d --build
   ```

3. Запустите фронтенд:

   ```bash
   cd frontend
   npm ci
   cp .env.example .env.local
   npm run dev
   ```

4. Откройте <http://localhost:3000>. Именно `localhost`, а не `127.0.0.1`: иначе проверка Origin отклонит запросы.

Проверка API — <http://localhost:8000/api/v1/health>, Swagger UI — <http://localhost:8000/docs>. Остановить всё, сохранив данные, — `docker compose down`.

Что проверить руками после запуска — в [проходе по функционалу](docs/testing/manual-walkthrough.md). Воркер и его отладка — в [README бэкенда](backend/README.md).

## Проверки и тесты

Те же проверки идут в [GitHub Actions](.github/workflows) на каждый pull request.

**Бэкенд.** Нужны Python 3.13+ и запущенный PostgreSQL. Тестовая база создаётся один раз, из корня:

```bash
docker compose exec postgres psql -U developer -d developer_platform -c "CREATE DATABASE developer_platform_test;"
```

```bash
cd backend
pip install -c requirements.lock -e ".[dev]"
export DATABASE_URL="postgresql+psycopg://developer:change_me@localhost:5432/developer_platform_test"
ruff check .
ruff format --check .
pytest
```

Имя пользователя и пароль — из вашего `.env`, здесь значения из `.env.example`. В PowerShell вместо `export` — `$env:DATABASE_URL = "…"`. Без доступной базы её тесты пропускаются, а не падают.

**Фронтенд.** Из `frontend/`, с созданным `.env.local`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Сборке нужен доступ к Google Fonts.

**e2e.** Нужен запущенный бэкенд; вход в GitHub не требуется. Из `frontend/`:

```bash
npx playwright install chromium firefox
npm run e2e
```

## Документация

| Вопрос | Где ответ |
|---|---|
| С чего начать, список всех ADR | [docs/README.md](docs/README.md) |
| Как система ведёт себя сейчас | [Сценарии использования](docs/usecases.md) |
| Как она устроена | [Архитектура](docs/architecture/ARCHITECTURE.md), [доменная модель](docs/architecture/DOMAIN_MODEL.md), [схема базы](docs/database/DATABASE_SCHEMA.md) |
| Какой у неё API | [OpenAPI](docs/api/openapi.yaml), [контракт](docs/api/API_CONTRACT.md) |
| Зачем этот продукт | [PRD](docs/product/PRD.md) |
| Как выглядит интерфейс | [Дизайн](docs/frontend/DESIGN.md) |
| Как работать с кодом | [Бэкенд](backend/README.md), [фронтенд](frontend/README.md), [критерии готовности](docs/development/DEFINITION_OF_DONE.md) |
| Как выкладывать, делать бэкапы и следить за сервером | [DEPLOY.md](DEPLOY.md) |
