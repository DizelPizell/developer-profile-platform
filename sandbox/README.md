# Песочница: прототип S.1

Проверяет основу из [ADR-0038](../docs/release/sandbox/adr/0038-project-runs-in-separate-sandbox.md): репозиторий сам собирается и запускается в отдельной ВМ, а по нажатию открывается его временная копия. Шаги и критерии — в [скоупе](../docs/release/sandbox/scope/scope-sandbox.md).

Это **не часть платформы**: продакшн Compose, backend и frontend про каталог не знают. Запускать только свой код: сборка идёт с открытым интернетом, а изоляция проверяется на S.2.

## Что нужно

- Windows 11 с WSL **3.0.5** или новее: E2B Embed требует ядро 6.8+, у WSL 2.6.3 ядро 6.6. Обновление перезапускает WSL и останавливает контейнеры Docker Desktop.
- 16 ГБ памяти и быстрый SSD, 50 ГБ свободного места. Почему диск важен — в «Ограничениях».
- Отдельный дистрибутив: установка меняет `/etc`, модули ядра и `sysctl`, резервирует 2,5 ГБ памяти под ВМ. Ядро у всех дистрибутивов WSL общее, поэтому память занята, пока WSL не перезапущен.

## Установить

PowerShell, из корня репозитория. Образ — `ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz` с [cloud-images.ubuntu.com](https://cloud-images.ubuntu.com/wsl/releases/24.04/current/), сумма рядом в `SHA256SUMS`.

```powershell
wsl --import e2b-sandbox E:\WSL\e2b-sandbox E:\WSL\downloads\ubuntu-24.04.rootfs.tar.gz --version 2
```

Закрыть дистрибутиву диски и программы Windows, чтобы туда не попали `.env` и ключи платформы:

```powershell
wsl -d e2b-sandbox -- sh -c "printf '[boot]\nsystemd=true\n[automount]\nenabled=false\n[interop]\nenabled=false\nappendWindowsPath=false\n[network]\nhostname=e2b-sandbox\n' > /etc/wsl.conf"
```

```powershell
wsl --terminate e2b-sandbox
```

Скопировать каталог и установить. Повторный запуск безопасен:

```powershell
Copy-Item -Recurse -Force sandbox \\wsl.localhost\e2b-sandbox\opt\
```

```powershell
wsl -d e2b-sandbox -- bash /opt/sandbox/host/install.sh
```

## Пользоваться

```powershell
wsl -d e2b-sandbox --cd /opt/sandbox -- .venv/bin/python sandbox.py build samples/web
```

Вместо каталога можно дать `https://github.com/владелец/репозиторий`. Команда печатает вид (`TERMINAL`, `WEB`, `DESKTOP`) или причину неудачи с концом журнала. Неудачная сборка прежний снимок не трогает.

```powershell
wsl -d e2b-sandbox --cd /opt/sandbox -- .venv/bin/python sandbox.py gateway
```

Открыть <http://localhost:8090> и нажать «Открыть». Сеанс живёт 15 минут (`--seconds`). Ctrl+C останавливает шлюз и все сеансы. Команды `list` и `remove имя` — список и удаление.

## Проверки

```powershell
wsl -d e2b-sandbox --cd /opt/sandbox -- .venv/bin/pytest -q
```

Без E2B проверяется только разбор. Весь путь, срок и уборка — с `SANDBOX_LIVE`; `rebuild` собирает образцы заново:

```powershell
wsl -d e2b-sandbox --cd /opt/sandbox -- env SANDBOX_LIVE=rebuild .venv/bin/pytest -v
```

## Остановить и запустить снова

```powershell
wsl -d e2b-sandbox --cd /opt/e2b-embed -- docker compose stop
```

```powershell
wsl -d e2b-sandbox --cd /opt/e2b-embed -- docker compose up -d --wait
```

После перезапуска Windows или WSL тоже нужна вторая команда. **WSL сам усыпляет дистрибутив без открытого окна**, вместе с E2B: на время работы держите открытым `wsl -d e2b-sandbox`. После пробуждения дайте E2B пару минут, первые запуски будут медленными или неудачными.

## Вернуть место на диске

Файл диска дистрибутива сам не уменьшается, а удалённые снимки E2B место не освобождают (см. «Ограничения»). Удалить E2B со всеми снимками — первые две команды следующего раздела, затем:

```powershell
wsl -d e2b-sandbox -- fstrim /
```

```powershell
wsl --terminate e2b-sandbox
```

```powershell
wsl --manage e2b-sandbox --compact
```

После этого — снова `install.sh`. Список проектов `projects.json` тоже удалить: он ссылается на стёртые снимки. На машине владельца файл уменьшился с 88,7 до 7,0 ГБ, остальные дистрибутивы и Docker Desktop работали.

## Удалить полностью

Дистрибутив удаляется вместе с образами, снимками и базами E2B:

```powershell
wsl -d e2b-sandbox --cd /opt/e2b-embed -- docker compose down -v
```

```powershell
wsl -d e2b-sandbox --cd /opt/e2b-embed -- docker compose --profile purge run --rm host-teardown
```

```powershell
wsl --unregister e2b-sandbox
```

```powershell
Remove-Item -Recurse E:\WSL
```

Остальные настройки общего ядра сбросит `wsl --shutdown` — он остановит и Docker Desktop. Обновлённый WSL остаётся; вернуть прежний можно установщиком `wsl.2.6.3.0.x64.msi` со [страницы выпусков](https://github.com/microsoft/WSL/releases/tag/2.6.3), это не проверялось.

## Как устроено

| Файл | Что делает |
|---|---|
| `host/install.sh` | Docker и E2B Embed закреплённых версий, порт базы 15432, отчёт об использовании выключен |
| `template.py` | Шаблон ВМ: Docker, Compose, Railpack, виртуальный экран, VNC |
| `vm/probe.py` | Внутри ВМ: выбор способа, сборка, пробный запуск, вид или причина |
| `e2b_vm.py` | Единственный модуль, который знает про E2B |
| `gateway.py` | Страница проектов, сеансы и прокси на поддоменах `*.localhost` |
| `samples/` | Пять своих проектов для проверок |

Каждая копия — отдельная ВМ из снимка, без интернета. Срок сеанса держит шлюз, а E2B завершает ВМ сам на 15 секунд позже, если шлюз упал.

## Ограничения

- **Снимок обязан успеть за 70 секунд** — срок зашит в E2B. Он пишет память и диск ВМ дважды, поэтому на медленном или занятом диске сборка заканчивается `SANDBOX_UNAVAILABLE`. Лекарство — повторить, когда диск свободен. Собирать по одному. По той же причине сборка шаблона иногда срывается, и `install.sh` повторяет её до трёх раз.
- **Удаление снимка не освобождает диск.** `remove` и пересборка убирают снимок из E2B, но файлы остаются. Способа убрать их по одному не нашли, только снос целиком. Один проект занимает 3–5 ГБ.
- **Две копии одновременно** при 2,5 ГБ памяти под ВМ и 1 ГБ на ВМ. Третья получает «Свободных мест нет». Во время сборки мест ещё меньше.
- **E2B занимает порт 3000**, как `next dev`. Остановите E2B или запускайте фронтенд на другом порту.
- **Порты E2B без пароля.** На Windows они видны только на `127.0.0.1`, но другие дистрибутивы WSL и контейнеры могут до них дойти.
- **Интернет при сборке открыт**, списка реестров нет. В сеансе интернета нет совсем, списка доменов тоже нет.
- **Compose только из готовых образов** не запускается как проект: нужен сервис с `build`.
- **Нет** завершения при простое, одноразовых ссылок, предупреждения перед чужой страницей, исправления вида вручную, очереди и связи с платформой: это S.4–S.7.
