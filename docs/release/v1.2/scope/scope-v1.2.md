# Scope v1.2 — зафиксировано 2026-12-17

> **Статус: в работе.**

Перед v1.2 идёт [`scope-v1.md`](../../v1/scope/scope-v1.md): по коду он закрыт, но запуск (9.8b) отложен владельцем до консультации со вторым юристом. v1.2 — первая работа после V1. Она вливается в `main`, но в запуск V1 не входит: V1 выкатывается коммитом-кандидатом `649986d`, `deploy.sh` умеет выкатить конкретный коммит. (V1.1 — аналитика, уже сделана в рамках `scope-v1.md`.)

## Что входит

1. **README репозитория на публичной странице проекта** — текст README из GitHub, синхронизируется воркером и рендерится без HTML и без внешних картинок.

## Ключевые решения

| Решение | ADR |
|---|---|
| README — категория синхронизации `readme`, хранится как Markdown до 100 КБ, отдаётся только на странице проекта полем `readme`, рендерится в React без HTML и картинок | [0034](../adr/0034-readme-markdown-rendered-without-html.md) |

## README

- [ ] R.0: ADR о хранении и рендеринге README ([0034](../adr/0034-readme-markdown-rendered-without-html.md)), этот скоуп; только документы
- [ ] R.1: бэкенд
  - миграция: `readme` в CHECK `github_sync_category_status.category`; колонки `github_repositories.readme_markdown` и `readme_html_url`;
  - `GitHubApiClient.get_readme` (`GET /repos/{owner}/{repo}/readme`), `404` — нет файла, лимит `README_MAX_BYTES`, ошибка `INVALID_README`;
  - категория `readme` в процессоре воркера в своей короткой транзакции; `404` README не идёт в правило «два 404»;
  - `MANUAL_SYNC_COST` 7 → 8;
  - условие публичного `github` — только `metadata` и `languages`;
  - поле `readme` в `PublicProjectPage`, `openapi.yaml`, тест whitelist в `app/consent/public.py`;
  - тесты: нет файла, больше лимита, битый base64, сбой сохраняет старое, `readme: null` при `github: null`
- [ ] R.2: макет блока README на `project-page.png` (с README, без README, слишком большой, 375 px), экран в `DESIGN.md`, шаг R.3 в `FRONTEND_PLAN.md`; только документы
- [ ] R.3: фронтенд
  - `react-markdown` + `remark-gfm`; сначала проверка, что рендерится в Server Component;
  - читатель `readme` в `getPublicProject` (неверный объект скрывает только блок, с одной строкой лога, как у `github`);
  - секция «README» на `/u/{slug}/projects/{id}`: картинки — ссылками, относительные ссылки — на GitHub, опасные схемы — текстом, заголовки ниже уровня секции, «Открыть на GitHub»;
  - юнит-тесты рендера (`<script>`, `javascript:`, `<img>`, относительная ссылка), e2e не меняется, если в стенде нет README
- [ ] R.4: `usecases.md` (сценарий страницы проекта), статус ADR-0034 → «принято»

## Порядок реализации

1. R.0 → R.1 → R.2 → R.3 → R.4

Каждый шаг начинается после мержа предыдущего.

## Открытые вопросы

- **README чужого репозитория.** Можно ли показывать README репозитория, где разработчик только `CONTRIBUTOR`, — вопрос к юристу вместе с остальными ([`scope-v1.md`](../../v1/scope/scope-v1.md), «Открытые вопросы»). До ответа README показывается при любой связи, кроме `NONE`, как и остальные данные GitHub. Если ответ «нельзя» — только при `OWNER` ([0034](../adr/0034-readme-markdown-rendered-without-html.md), «Риски»).

## Вне v1.2

- Картинки README (копирование на свой сервер) — если их отсутствие станет главной жалобой ([0034](../adr/0034-readme-markdown-rendered-without-html.md), «Отвергнуто»).
- Дерево файлов, код и история — рабочее пространство ([0006](../../v1/adr/0006-workspace-readonly.md)), после README.
- Условные запросы с `ETag`.
