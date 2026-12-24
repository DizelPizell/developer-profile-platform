# Деплой

Продакшн — один хост с Docker Compose, один origin за Nginx ([ADR-0021](docs/release/v1/adr/0021-single-origin-behind-nginx.md)). Бэкапы — шаг 9.5, мониторинг — 9.6, CI/CD — 9.4.

## Состав

`docker-compose.prod.yml` дополняет `docker-compose.yml`:

| Сервис | Что делает |
|---|---|
| `nginx` | Единственный с портами наружу (80, 443). TLS, `/api/v1/*` → `backend:8000`, `/media/*` — скриншоты и аватары из тома `media` (только чтение), остальное → `frontend:3000`, 80 → редирект на https, кроме ACME challenge. Тело запроса — до 1 МБ, на загрузке скриншота — до 6 МБ. Журнал доступа — без IP и query string ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md)) |
| `frontend` | Next.js (`node server.js` из standalone-сборки). Собирается под один адрес: `NEXT_PUBLIC_API_URL=https://SERVER_NAME`. Секретов не получает |
| `backend` | Без портов наружу. Доверяет `X-Forwarded-For` и `X-Forwarded-Proto` только от адреса Nginx (`FORWARDED_ALLOW_IPS=NGINX_IP`). Один процесс uvicorn: бюджет запросов к GitHub и кеш списка репозиториев живут в памяти процесса. Пишет скриншоты и копии аватаров в том `media` (`/srv/media`), удалённые аккаунты — в журнал тома `deletions` (`/srv/deletions/deletions.log`). Access-лога у uvicorn нет (`--no-access-log`) |
| `migrate` | Применяет миграции при каждом `up`, затем `python -m app.identity.delete_user --from-journal` — удаляет снова аккаунты из журнала удалений, которые вернуло восстановление, — и завершается; бэкенд и воркер ждут его |
| `github-worker` | Синхронизация GitHub, один процесс |
| `postgres` | Без портов наружу: `docker compose exec postgres psql -U <POSTGRES_USER> <POSTGRES_DB>` |
| `certbot` | Продлевает сертификат дважды в сутки; Nginx перечитывает его раз в 6 часов |
| `backup` | Бэкап базы, тома `media` и журнала удалений в restic-репозиторий вне хоста при старте и раз в сутки ([ADR-0026](docs/release/v1/adr/0026-backups-with-restic.md)); после него — проверка свободного места и пинги мониторинга ([ADR-0027](docs/release/v1/adr/0027-monitoring-external-heartbeats.md)) |
| `restore` | Только вручную (`docker compose run --rm restore`), в `up` не входит: восстановление из бэкапа |

У всех сервисов логи `json-file` с ротацией: 5 файлов по 10 МБ. Опубликованные Docker порты обходят ufw, поэтому наружу их нет ни у кого, кроме Nginx; CI это проверяет (`check_compose.py --production`).

## Сервер

- Linux с Docker Engine и плагином Compose v2.24 или новее (`!reset` в `docker-compose.prod.yml`).
- Firewall: открыты только 22, 80, 443.
- DNS: A-запись `SERVER_NAME` указывает на сервер.
- Пользователь деплоя в группе `docker`. Доступ к Docker равен root: давать его только тем, кому можно видеть секреты.
- GitHub OAuth App для продакшна: Homepage `https://SERVER_NAME`, callback `https://SERVER_NAME/api/v1/auth/github/callback`.

## Секреты и `.env`

Все настройки — в `.env` в корне репозитория на сервере. Файл не в git, права `600`, владелец — пользователь деплоя:

```sh
cp .env.example .env
chmod 600 .env
```

Его читают `backend`, `migrate` и `github-worker` (`env_file`); `postgres` получает только `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`; `backup` и `restore` — данные Postgres, `RESTIC_*`, `AWS_*`, `BACKUP_HEARTBEAT_URL` и `DISK_HEARTBEAT_URL`; `frontend`, `nginx` и `certbot` секретов не получают. Секретов нет в образах.

Что поменять относительно примера:

| Переменная | Значение |
|---|---|
| `COMPOSE_FILE` | `docker-compose.yml:docker-compose.prod.yml` — обычные `docker compose up`, `logs`, `exec` используют оба файла |
| `APP_ENV` | `production` — cookie получают `Secure` |
| `SERVER_NAME` | имя сайта, например `example.com` |
| `FRONTEND_URL` | `https://SERVER_NAME` |
| `GITHUB_CALLBACK_URL` | `https://SERVER_NAME/api/v1/auth/github/callback` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | из OAuth App продакшна (не из dev-приложения) |
| `YANDEX_CALLBACK_URL` | `https://SERVER_NAME/api/v1/auth/yandex/callback` |
| `YANDEX_CLIENT_ID`, `YANDEX_CLIENT_SECRET` | из приложения Яндекс ID для продакшна ([oauth.yandex.ru](https://oauth.yandex.ru), тип «для авторизации пользователей», Redirect URI — как `YANDEX_CALLBACK_URL`; прав не выбирать, а если форма требует — одно, самое узкое) |
| `POSTGRES_PASSWORD` | `openssl rand -hex 32`; тот же пароль — в `DATABASE_URL` |
| `INTERNAL_SUBNET`, `NGINX_IP` | оставить, если подсеть `172.30.10.0/24` не занята на хосте; менять вместе |
| `RESTIC_REPOSITORY` | хранилище бэкапов вне хоста, для S3-совместимого — `s3:https://<endpoint>/<bucket>/<path>` |
| `RESTIC_PASSWORD` | `openssl rand -hex 32`; без него бэкапы не прочитать |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION` | ключ хранилища с доступом только к этому бакету |
| `WORKER_HEARTBEAT_URL`, `BACKUP_HEARTBEAT_URL`, `DISK_HEARTBEAT_URL` | URL трёх проверок у сервиса мониторинга («Мониторинг» ниже), без `/` на конце |

При `APP_ENV=production` бэкенд, `migrate` и воркер не стартуют, если `FRONTEND_URL` не https, `GITHUB_CALLBACK_URL` или `YANDEX_CALLBACK_URL` не на том же origin с путём `/api/v1/auth/github/callback` и `/api/v1/auth/yandex/callback` или пуст `WORKER_HEARTBEAT_URL`: ошибка видна сразу, а не при входе или при первом сбое.

`.env` — единственное место секретов: его копия, вместе с `RESTIC_PASSWORD`, хранится в менеджере паролей владельца, отдельно от сервера и репозитория. В бэкап он не входит: в нём пароль от самого бэкапа.

### Ротация

- `GITHUB_CLIENT_SECRET`: создать новый секрет в OAuth App, заменить в `.env`, `docker compose up -d` (пересоздаст `backend`, `migrate`, `github-worker`), удалить старый секрет в GitHub.
- `YANDEX_CLIENT_SECRET`: выпустить новый пароль приложения на oauth.yandex.ru, заменить в `.env`, `docker compose up -d`. Пока не заменён, рекрутеры не входят; открытые сессии работают.
- `POSTGRES_PASSWORD`: переменная задаёт пароль только при первой инициализации тома, поэтому сначала меняется пароль в базе, потом `.env`:

  ```sh
  docker compose exec postgres psql -U <POSTGRES_USER> -d <POSTGRES_DB> -c "ALTER USER <POSTGRES_USER> PASSWORD '<новый>'"
  ```

  Затем новый пароль — в `POSTGRES_PASSWORD` и `DATABASE_URL`, и `docker compose up -d`.
- Сессии пользователей (`auth_sessions`) от секретов не зависят и при ротации не сбрасываются.

## Первый запуск

1. Клонировать репозиторий, заполнить `.env` (раздел выше).
2. `docker compose up -d --build`. Проверить: `docker compose ps` — `migrate` завершился с кодом 0, остальные `Up`; порты только у `nginx`.
3. Создать репозиторий бэкапов (один раз): `docker compose run --rm backup restic init`, затем `docker compose restart backup` и в `docker compose logs backup` — `backup: done`.
4. Выпустить сертификат (раздел ниже).
5. Пройти «Проверку после запуска». Первый запуск V1 — по чек-листу «Запуск V1» в конце.

## Первый сертификат

До выпуска Nginx стартует с самоподписанным сертификатом (на 30 дней), иначе он не поднимется на 443. DNS уже должен указывать на хост, порт 80 — быть открыт.

1. Выпустить сертификат (сначала с `--staging`, чтобы не упереться в лимиты Let's Encrypt; потом без него):

   ```sh
   docker compose run --rm --entrypoint certbot certbot \
     certonly --webroot -w /var/www/certbot -d example.com --email admin@example.com --agree-tos --no-eff-email --staging
   ```

   После staging-прогона перед боевым выпуском удалить пробный: `docker compose run --rm --entrypoint certbot certbot delete --cert-name example.com`.
2. Переключить Nginx на выпущенный сертификат: `docker compose restart nginx` (в логе — `using the Let's Encrypt certificate`).

Дальше сервис `certbot` продлевает сам.

## Обновление

Выкладывается только `main`, прошедшая CI: ветка защищена (ниже). На сервере, в каталоге репозитория ([ADR-0025](docs/release/v1/adr/0025-manual-deploy-script.md)):

```sh
./deploy.sh
```

Скрипт переходит на `origin/main` (или на коммит: `./deploy.sh <commit>`), запоминает прошлый коммит в `.deploy/previous`, запускает `docker compose up -d --build` и ждёт до 60 секунд ответа `/api/v1/health` и `/` через Nginx. Не дождался — ошибка: смотреть `docker compose logs`. Checkout остаётся в detached HEAD, `git pull` не нужен.

Выкладка упала (сборка, миграция, место на диске), а checkout уже на новом коммите: после исправления причины снова запустить `./deploy.sh`. Если коммит тот же, скрипт не переключает checkout и не трогает `.deploy/previous`, но снова поднимает стек и ждёт ответа сайта.

`migrate` применяет новые миграции до старта бэкенда и воркера; упал — `up` завершается ошибкой, бэкенд и воркер не перезапускаются. Миграции не откатываются автоматически, поэтому если в обновлении есть миграция, скрипт сначала делает бэкап (`docker compose run --rm backup backup.sh`); бэкап не прошёл — ничего не обновляется.

Откат на коммит до последней выкладки:

```sh
./deploy.sh --rollback
```

Если между ними миграция, скрипт откажет: откат с миграцией — восстановление из бэкапа, сделанного перед выкладкой (ниже).

### Защита `main`

В GitHub: Settings → Branches → правило для `main` — «Require a pull request before merging» и «Require status checks to pass» с проверками `Lint and test`, `Build the backend image`, `Lint, typecheck, test and build`, `Build the frontend image`, `Check the Compose file`. Скрипт не проверяет CI сам и опирается на это правило.

## Файлы скриншотов и аватаров

Скриншоты и копии аватаров ([ADR-0032](docs/release/v1/adr/0032-avatar-on-own-server.md)) лежат в именованном томе `media` ([ADR-0022](docs/release/v1/adr/0022-media-on-host-volume.md)); в базе — только путь к файлу. Том и база бэкапятся вместе (ниже): без тома ссылки в базе ведут в `404`, без базы файлы ничьи. Свободное место на диске проверяет мониторинг («Мониторинг» ниже).

Файл удаляется вместе со скриншотом, проектом или аккаунтом; копия аватара заменяется при каждом входе. Если процесс упал между записью файла и строки, файл остаётся без строки. Такие файлы старше суток убирает ручная команда — раз в месяц или после сбоя бэкенда:

```sh
docker compose exec backend python -m app.media.sweep --dry-run
docker compose exec backend python -m app.media.sweep
```

Первая только печатает, что будет удалено; вторая удаляет и печатает удалённое. Если `MEDIA_ROOT` не каталог, команда завершается с кодом 1 и ничего не трогает.

## Жалобы на данные третьих лиц

Обращения приходят на ящик оператора с `/privacy` и из пользовательского соглашения; формы жалоб нет ([ADR-0030](docs/release/v1/adr/0030-consent-to-distribution.md)). Порядок:

1. Скрыть спорное сразу, до проверки: удалить контакт.

   ```sh
   docker compose exec backend python -m app.profile.remove_contact <profile_slug> <EMAIL|TELEGRAM|LINKEDIN|PHONE|OTHER>
   ```

   Команда удаляет все контакты этого типа (`OTHER` — все другие ссылки) и пишет строку `contact removed by operator profile_id=… type=…` без значения. Профиля нет — `no such profile`, ничего не меняется.
2. Проверить жалобу; написать владельцу профиля с его GitHub-логина или контакта.
3. Жалоба подтвердилась — контакт не возвращается; владелец добавит его снова — повторить. Не подтвердилась — владелец добавляет контакт сам.
4. Ответить заявителю. Срок ответа — по пользовательскому соглашению; уточнить у юриста до запуска (ориентир 152-ФЗ — 10 рабочих дней).

Спорный текст профиля или проекта (не контакт) команда не убирает: в V1 это удаление аккаунта по просьбе владельца или `python -m app.identity.delete_user`. Восстановление из снимка возвращает удалённые контакты: после «Восстановления» повторить команду по строкам `contact removed by operator` после времени снимка.

## Бэкапы

Сервис `backup` при старте и раз в сутки ([ADR-0026](docs/release/v1/adr/0026-backups-with-restic.md)):

1. `pg_dump` базы в формате `custom`;
2. `restic backup` дампа, тома `media` и журнала удалений — зашифровано, неизменённые файлы не передаются заново;
3. `restic forget --prune --keep-within 30d`: остаются снимки за 30 дней от последнего, старше нет ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md));
4. по понедельникам `restic check` — целостность репозитория.

Ошибка пишется в `docker compose logs backup` (`backup failed`) и уходит пингом `/fail` в мониторинг; следующая попытка — через сутки. Бэкап вручную:

```sh
docker compose run --rm backup backup.sh
docker compose run --rm backup restic snapshots
```

Хранилище — у другого провайдера или в другом дата-центре, чем сервер: бэкап на том же диске не переживает потери хоста. В бэкапе персональные данные: хост и хранилище — у российских провайдеров ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md)), ключ хранилища — с правами только на свой бакет.

## Восстановление

Базу и том `media` восстанавливают вместе, из одного снимка. Сервис `restore` удаляет базу и создаёт её заново из дампа, а содержимое тома заменяет файлами снимка. Журнал удалений (том `deletions`) не откатывается: в нём удаления после снимка. Пустой журнал (новый хост) `restore` берёт из последнего снимка.

1. Если откатывается выкладка с миграцией — сначала вернуть код: `git checkout --detach <коммит до выкладки>` (он в `.deploy/previous`). Иначе код остаётся текущим: `migrate` при старте доведёт восстановленную базу до него.
2. Остановить тех, кто пишет в базу и том:

   ```sh
   docker compose stop backend github-worker
   ```

3. Восстановить последний снимок или выбранный (`restic snapshots` — список):

   ```sh
   docker compose run --rm restore
   docker compose run --rm restore <snapshot>
   ```

4. `docker compose up -d --build` и «Проверка после запуска». `migrate` после миграций сам удаляет снова аккаунты из журнала, которые вернул снимок ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md)): в `docker compose logs migrate` — строка `journal: N deletion(s) within 30 days, M deleted again`.

На новом хосте: «Первый запуск» с копией `.env` из менеджера паролей (без `restic init` — репозиторий уже есть), затем шаги 2–4. Журнал удалений там берётся из последнего снимка: аккаунты, удалённые после него (до суток), вернутся — то же окно, что у потери данных.

До запуска (9.8) восстановление проверяется один раз по-настоящему: из продакшн-хранилища на отдельной машине. CI проверяет его на каждом PR, но на временной базе и локальном репозитории (`check_backup.sh`).

## Мониторинг

Сервис мониторинга — внешний, не на этом хосте: иначе он молчит, когда хост лежит ([ADR-0027](docs/release/v1/adr/0027-monitoring-external-heartbeats.md)). Подходит любой с HTTP-пробером и dead-man's switch, у которого GET на URL — «жив», `<URL>/fail` — «сбой» (Healthchecks.io, Better Stack). Что завести:

| Проверка | Что делает | Срок / запас |
|---|---|---|
| Пробер `https://SERVER_NAME/api/v1/health` | ждёт `200`; заодно срок сертификата | раз в 5 минут |
| Пробер `https://SERVER_NAME/` | ждёт `200` | раз в 5 минут |
| Воркер → `WORKER_HEARTBEAT_URL` | пинг после итерации без ошибки, не чаще раза в 5 минут | 5 минут / 10 минут |
| Бэкап → `BACKUP_HEARTBEAT_URL` | пинг после бэкапа, `/fail` при ошибке | сутки / 2 часа |
| Диск → `DISK_HEARTBEAT_URL` | пинг раз в сутки, `/fail` при 80% занятого диска | сутки / 2 часа |

Алерты — на почту или в Telegram владельца. URL проверок — секреты: они в `.env` и в логи не пишутся. Ошибка самого пинга не останавливает ни воркер, ни бэкап: в логах `heartbeat failed` и `monitoring: a ping failed`.

Что делать по алерту:

- **Пробер:** `docker compose ps`, `docker compose logs --tail 100 nginx backend frontend`.
- **Воркер:** `docker compose logs --tail 100 github-worker`. `rejected the app credentials` — сменились `GITHUB_CLIENT_ID` или `GITHUB_CLIENT_SECRET` («Ротация»); `an iteration failed` — смотреть базу.
- **Бэкап:** `docker compose logs backup` («Бэкапы»).
- **Диск:** `df -h`, `docker system df`; лишние образы — `docker image prune`.

### Логи

Бэкенд, воркер и команды `python -m app.…` пишут одну строку на запись: `время УРОВЕНЬ логгер: сообщение`, от `INFO` и выше. Журнал запросов бэкенд не ведёт, его пишет Nginx, без IP и строки запроса ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md)). Логи хранит Docker с ротацией («Состав», `docker-compose.prod.yml`).

- Ошибки бэкенда: `docker compose logs --since 1h backend | grep -E " (WARNING|ERROR) "`.
- По жалобе с кодом ошибки: в ответе API и в заголовке `X-Request-ID` — `request_id`; `docker compose logs backend | grep <request_id>` даёт строку ошибки, а у `500` — и трассировку под ней.
- Удаления аккаунтов: `docker compose logs backend | grep "account deleted"`.

До запуска (9.8) один раз проверить, что алерт доходит: `docker compose stop github-worker`, дождаться письма, `docker compose start github-worker`.

## Проверка после запуска

- `curl -I http://SERVER_NAME/` → `301` на `https://`.
- `curl -I https://SERVER_NAME/api/v1/health` → `200` и `Strict-Transport-Security`.
- `curl -I https://SERVER_NAME/` → `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
- `curl -s -o /dev/null -H "X-Forwarded-For: 1.2.3.4" https://SERVER_NAME/api/v1/health`, затем `docker compose logs backend | tail` — в строке реальный адрес клиента, не `1.2.3.4`.
- `curl -I -H "Host: other.example" http://SERVER_NAME/` — соединение закрыто без ответа.
- `POST /api/v1/auth/logout` с `Origin: https://evil.example` → `403 CSRF_ORIGIN_INVALID`.
- `docker compose ps` — порты наружу только у `nginx`; снаружи `nc -z SERVER_NAME 5432` и `8000` не соединяются.
- Вход через GitHub и публикация профиля проходят в браузере.
- Скриншот загружается в форме проекта; `curl -I https://SERVER_NAME/media/projects/<id>/<id>.webp` (адрес — из `url` в ответе) → `200`, `Content-Type: image/webp`, `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security` и те же заголовки против встраивания. `curl -I https://SERVER_NAME/media/` → `404`.

Локально те же проверки проходят с `SERVER_NAME=localhost` и самоподписанным сертификатом (`curl -k`); вход через GitHub — только с отдельным OAuth App, у которого callback `https://localhost/api/v1/auth/github/callback`.

## Запуск V1

Запуск — это момент, когда о сайте говорят публично: ссылка в профиле GitHub, в резюме, в соцсетях. До него сайт может работать, но о нём никто не знает. Пока проверки ниже не пройдены, ссылку не публикуют.

### Можно запускать, если

- [ ] Юрист ответил на вопросы 9.7 ([ADR-0020](docs/release/v1/adr/0020-contacts-separate-table.md), [ADR-0028](docs/release/v1/adr/0028-account-deletion-hard-and-immediate.md)): нужно ли согласие и его дата, кто оператор, где должны храниться данные. Что он потребовал, сделано. Если нужно согласие с датой или хранение в другой стране — это код и, может быть, другой хост, запуск сдвигается.
- [ ] На `/privacy` вместо заглушек «[… — заполнить до запуска]» — оператор и адрес для обращений (`frontend/src/app/privacy/page.tsx`), текст проверен юристом.
- [ ] Сервер и хранилище резервных копий — в России, у российских провайдеров ([ADR-0031](docs/release/v1/adr/0031-data-in-russia-short-retention.md), п. 1): это обещает `/privacy`.
- [ ] В действующих текстах соглашения и согласия (`frontend/src/legal/terms-v2.md`, `distribution-v2.md` — версии из `versions.ts`) нет заглушек «[… — заполнить до запуска]», тексты проверены юристом. До запуска их правят на месте, после — только новый файл и новая версия ([ADR-0030](docs/release/v1/adr/0030-consent-to-distribution.md), п. 5).
- [ ] Юрист ответил, можно ли разработчикам входить через GitHub: ч. 10 ст. 8 149-ФЗ ограничивает способы авторизации на российских сайтах, за нарушение есть штрафы ([ADR-0036](docs/release/v2.1/adr/0036-recruiter-sign-in-yandex-id.md), «Последствия»). Если нельзя, нужен другой вход — это отдельное решение и код.
- [ ] Защита `main` включена («Защита `main`»).
- [ ] OAuth App продакшна и приложение Яндекс ID заведены («Секреты и `.env`»).
- [ ] `restic init` сделан, восстановление настоящего бэкапа на отдельной машине прошло («Восстановление»).
- [ ] Мониторинг заведён, тестовый алерт дошёл («Мониторинг»).

### Порядок

1. DNS указывает на сервер, порты 22, 80, 443 открыты («Сервер»).
2. `.env` заполнен («Секреты и `.env`»), копия — в менеджере паролей.
3. «Первый запуск» и «Первый сертификат».
4. «Проверка после запуска» — заголовки, порты, `X-Forwarded-For`.
5. Проход по продукту (ниже).
6. Тег на выкаченный коммит — видно, что именно запущено:

   ```sh
   git tag -a v1.0.0 -m "V1" "$(git rev-parse HEAD)"
   git push origin v1.0.0
   ```

7. Ссылка публикуется.

### Проход по продукту

В браузере, на `https://SERVER_NAME`. Нужны два аккаунта GitHub: свой и тестовый (его в конце удаляем — на проде не остаётся тестовых данных).

Своим аккаунтом:

1. Вход через GitHub → кабинет.
2. Профиль: имя, заголовок, «О себе», email и Telegram в контактах → «Сохранить» → «Опубликовать».
3. Проект: тексты, технологии, ссылка на демо, два скриншота → «Опубликовать»; в списке проектов — «Сделать главным».
4. «Репозитории GitHub» (`/me/repositories`): «Привязать к проекту» — публичный репозиторий к этому проекту. Через минуту-две, после воркера, в форме проекта — статус синхронизации и языки (`docker compose logs github-worker`, если нет).
5. В окне инкогнито: `/u/<slug>` — профиль, главный проект с блоком GitHub; страница проекта — демо, скриншоты открываются; «Показать email» показывает адрес.
6. «Выйти» → `/login`; `/me` ведёт на `/login`.

Тестовым аккаунтом:

7. Вход, профиль, проект со скриншотом, публикация; адрес скриншота (`/media/…`) запомнить.
8. «Удаление аккаунта» → ввести логин → «Удалить навсегда» → `/login`. Затем `/u/<slug тестового>` → `404`, адрес скриншота → `404`, `docker compose logs backend | grep "account deleted"` — одна строка, `docker compose exec backend tail -n 1 /srv/deletions/deletions.log` — его id.
9. Отозвать доступ приложения у тестового аккаунта в настройках GitHub.

Если шаг не прошёл: ссылку не публикуем, смотрим `docker compose logs`, чиним через PR и `./deploy.sh`. Откатываться в первый запуск некуда — `--rollback` работает со второй выкладки.

### После запуска

- Ошибка, которая портит или раскрывает данные: `docker compose stop nginx` — сайт закрыт целиком, данные не трогаются. Потом починка и `docker compose start nginx`.
- Регрессия после обновления: `./deploy.sh --rollback` («Обновление»).
- Всё, что всплыло в проде, — в `docs/release/v1/scope/post-v1.md`.
