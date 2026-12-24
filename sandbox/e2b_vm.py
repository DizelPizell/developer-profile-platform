"""The only module that talks to E2B (ADR-0038): another base replaces this file."""

import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path

from e2b import AsyncSandbox, Sandbox, SandboxException, SandboxNotFoundException

from template import NAME

ROOT = Path(__file__).parent
STATE = ROOT / "projects.json"
PROXY = "127.0.0.1:3002"
GITHUB = re.compile(r"https://github\.com/[A-Za-z0-9-]+/[A-Za-z0-9._-]+")
BUILD_SECONDS = 40 * 60


def projects() -> dict[str, dict]:
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(data: dict[str, dict]) -> None:
    temporary = STATE.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False))
    temporary.replace(STATE)


def bundle(folder: Path) -> bytes:
    """A local folder as a git repository in one file, so samples take the path of a real one."""
    with tempfile.TemporaryDirectory() as temporary:
        git = ["git", "--git-dir", f"{temporary}/git", "--work-tree", str(folder)]
        who = ["-c", "user.name=sample", "-c", "user.email=sample@localhost"]
        for args in (
            ["init", "-q", "-b", "main"],
            ["add", "-A"],
            [*who, "commit", "-q", "-m", "sample"],
            ["bundle", "create", "-q", f"{temporary}/repo.bundle", "HEAD", "main"],
        ):
            subprocess.run([*git, *args], check=True)
        return Path(temporary, "repo.bundle").read_bytes()


def build(source: str) -> dict:
    """Repository address -> build -> trial run -> kind and a snapshot, or the reason."""
    folder = Path(source)
    if not GITHUB.fullmatch(source) and not folder.is_dir():
        raise SystemExit("Нужен адрес вида https://github.com/владелец/репозиторий или каталог")
    name = source.rstrip("/").rsplit("/", 1)[-1].removesuffix(".git")

    began = time.monotonic()
    vm = Sandbox.create(NAME, timeout=BUILD_SECONDS, metadata={"role": "build"})
    try:

        def run(command: str) -> str:
            return vm.commands.run(command, user="root", timeout=0).stdout.strip()

        for file in (ROOT / "vm").glob("*.*"):
            vm.files.write(f"/opt/sandbox/{file.name}", file.read_bytes(), user="root")
        if folder.is_dir():
            vm.files.write("/tmp/repo.bundle", bundle(folder), user="root")
            source = "/tmp/repo.bundle"
        run(f"git clone -q --depth 1 '{source}' /repo")
        sha = run("git -C /repo rev-parse HEAD")
        result = json.loads(run("python3 /opt/sandbox/probe.py").splitlines()[-1])
        result |= {"name": name, "sha": sha}
        if result["kind"]:
            # E2B gives a snapshot 70 seconds, so the writes of the build go to the disk before it.
            os.sync()
            started = time.monotonic()
            try:
                result["snapshot"] = vm.create_snapshot().snapshot_id
            except SandboxException as error:
                result |= {"kind": None, "reason": "SANDBOX_UNAVAILABLE", "log": str(error)}
            result["snapshot_seconds"] = round(time.monotonic() - started, 1)
    finally:
        vm.kill()
    result["total_seconds"] = round(time.monotonic() - began, 1)

    if result["kind"]:  # a failed build leaves the previous snapshot in place
        data = projects()
        old = data.get(name)
        data[name] = result
        save(data)
        if old:
            Sandbox.delete_snapshot(old["snapshot"])
    return result


def remove(name: str) -> None:
    data = projects()
    Sandbox.delete_snapshot(data.pop(name)["snapshot"])
    save(data)


async def start_session(project: dict, seconds: int) -> str:
    """A copy of the project without internet; E2B ends it itself if the gateway dies."""
    vm = await AsyncSandbox.create(
        project["snapshot"],
        timeout=seconds,
        allow_internet_access=False,
        metadata={"role": "session"},
    )
    return vm.sandbox_id


async def stop_session(sandbox_id: str) -> None:
    try:
        await AsyncSandbox.kill(sandbox_id)
    except SandboxNotFoundException:
        pass


async def sessions() -> list[str]:
    """Sessions E2B still runs, whoever started them."""
    paginator = AsyncSandbox.list()
    found = []
    while paginator.has_next:
        found += await paginator.next_items()
    return [vm.sandbox_id for vm in found if vm.metadata.get("role") == "session"]


def proxy_headers(sandbox_id: str, port: int) -> dict[str, str]:
    return {"E2b-Sandbox-Id": sandbox_id, "E2b-Sandbox-Port": str(port)}
