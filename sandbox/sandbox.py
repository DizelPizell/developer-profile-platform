"""The prototype's command line; run inside the separate WSL distribution (README.md)."""

import argparse
import json
import os
from pathlib import Path


def load_env() -> None:
    """The keys of the local E2B: `export NAME=value` lines written by install.sh."""
    for line in (Path(__file__).parent / "sdk.env").read_text().splitlines():
        name, _, value = line.removeprefix("export ").partition("=")
        os.environ.setdefault(name, value.strip("'\""))


def main() -> int:
    parser = argparse.ArgumentParser(prog="sandbox.py")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("template", help="собрать шаблон ВМ")
    build = commands.add_parser("build", help="адрес репозитория -> вид или причина неудачи")
    build.add_argument("source", help="https://github.com/владелец/репозиторий или каталог")
    commands.add_parser("list", help="собранные проекты")
    remove = commands.add_parser("remove", help="удалить проект и его снимок")
    remove.add_argument("name")
    gateway = commands.add_parser("gateway", help="открыть проекты в браузере")
    gateway.add_argument("--seconds", type=int, default=15 * 60, help="срок сеанса")
    gateway.add_argument("--port", type=int, default=8090)
    args = parser.parse_args()

    load_env()
    import e2b_vm  # reads the keys on import

    if args.command == "template":
        import template

        template.build()
    elif args.command == "build":
        result = e2b_vm.build(args.source)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 0 if result["kind"] else 1
    elif args.command == "list":
        for name, project in e2b_vm.projects().items():
            print(name, project["kind"], project["sha"][:7])
    elif args.command == "remove":
        e2b_vm.remove(args.name)
    else:
        from gateway import serve

        serve(args.seconds, args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
