"""The whole path on a running E2B: `SANDBOX_LIVE=1 .venv/bin/pytest` inside the distribution.

Builds take minutes, so projects already built from the same sample are not built again;
`SANDBOX_LIVE=rebuild` builds all of them.
"""

import asyncio
import os
import re
import signal
import socket
import subprocess
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from aiohttp import ClientSession

ROOT = Path(__file__).parents[1]
LIVE = os.environ.get("SANDBOX_LIVE")
if not LIVE:
    pytest.skip("needs a running E2B (SANDBOX_LIVE=1)", allow_module_level=True)
sys.path.insert(0, str(ROOT))

import sandbox

sandbox.load_env()
import e2b_vm

SAMPLES = {
    "console": ("TERMINAL", "railpack"),
    "web": ("WEB", "railpack"),
    "multistage": ("WEB", "dockerfile"),
    "compose": ("WEB", "compose"),
    "desktop": ("DESKTOP", "dockerfile"),
}
PORT = 8091
SECONDS = 12


def wait_for_the_disk() -> None:
    """E2B goes on writing a snapshot after it has answered, and on a slow disk that delays the
    next start past its deadlines."""
    for _ in range(90):
        some = Path("/proc/pressure/io").read_text().split()[1]
        if float(some.removeprefix("avg10=")) < 5:
            return
        time.sleep(2)


@pytest.fixture(scope="module", params=SAMPLES)
def project(request):
    name = request.param
    if LIVE == "rebuild" or name not in e2b_vm.projects():
        wait_for_the_disk()
        print(e2b_vm.build(str(ROOT / "samples" / name)))
        wait_for_the_disk()
    return name


def test_kind_and_method(project):
    built = e2b_vm.projects()[project]
    assert (built["kind"], built["method"]) == SAMPLES[project]


@pytest.mark.parametrize(
    ("dockerfile", "reason"),
    [
        ("FROM alpine:3.23\nRUN false\n", "BUILD_FAILED"),
        ("FROM alpine:3.23\nCMD exit 3\n", "START_FAILED"),
        ("FROM alpine:3.23\nCMD nc -lk -s 127.0.0.1 -p 5000 -e cat\n", "PORT_LOCAL_ONLY"),
        (None, "NOT_DETECTED"),
    ],
)
def test_failure_has_a_reason_and_leaves_nothing(tmp_path, dockerfile, reason):
    (tmp_path / "notes.txt").write_text("nothing to build")
    if dockerfile:
        (tmp_path / "Dockerfile").write_text(dockerfile)
    result = e2b_vm.build(str(tmp_path))
    assert (result["kind"], result["reason"]) == (None, reason), result["log"]
    assert tmp_path.name not in e2b_vm.projects()


@asynccontextmanager
async def gateway(seconds: int = 60):
    process = subprocess.Popen(
        [sys.executable, "sandbox.py", "gateway", "--seconds", str(seconds), "--port", str(PORT)],
        cwd=ROOT,
    )
    try:
        for _ in range(100):
            with socket.socket() as probe:
                if probe.connect_ex(("127.0.0.1", PORT)) == 0:
                    break
            await asyncio.sleep(0.1)
        async with ClientSession(f"http://127.0.0.1:{PORT}") as client:
            yield process, client
    finally:
        process.terminate()
        process.wait(30)


async def open_session(client: ClientSession, name: str) -> tuple[str, str]:
    """The session's host name and the path the visitor is sent to."""
    async with client.post("/sessions", data={"project": name}, allow_redirects=False) as answer:
        assert answer.status == 303, await answer.text()
        host, path = re.fullmatch(r"http://([^/]+)(/.*)", answer.headers["Location"]).groups()
        return host, path


async def get(client: ClientSession, host: str, path: str = "/") -> tuple[int, str]:
    async with client.get(path, headers={"Host": host}) as answer:
        return answer.status, await answer.text()


def test_opens_in_the_browser(project):
    async def scenario():
        async with gateway() as (_, client):
            host, path = await open_session(client, project)
            status, text = await get(client, host, path)
            assert status == 200
            kind = SAMPLES[project][0]
            if kind == "WEB":
                assert f"<title>sample-{project}</title>" in text
            elif kind == "DESKTOP":
                assert "noVNC" in text
                async with client.ws_connect(
                    "/websockify", headers={"Host": host}, protocols=["binary"]
                ) as screen:
                    assert (await screen.receive_bytes(timeout=5)).startswith(b"RFB 003.")
            else:
                assert "ttyd" in text
                async with client.ws_connect(
                    "/ws", headers={"Host": host}, protocols=["tty"]
                ) as terminal:
                    await terminal.send_bytes(b'{"AuthToken":"","columns":80,"rows":24}')
                    await terminal.send_bytes(b"0echo $((6*7))-shell\n")
                    output = b""
                    while b"42-shell" not in output:
                        output += await terminal.receive_bytes(timeout=8)
                    assert "Команда запуска".encode() in output

    asyncio.run(scenario())


def test_copies_do_not_see_each_other():
    async def scenario():
        async with gateway() as (_, client):
            first, _ = await open_session(client, "compose")
            second, _ = await open_session(client, "compose")
            start = int(re.search(r"visits: (\d+)", (await get(client, first))[1])[1])
            assert f"visits: {start + 1}" in (await get(client, first))[1]
            assert f"visits: {start}<" in (await get(client, second))[1]

    asyncio.run(scenario())


def test_session_ends_on_time_and_leaves_nothing():
    async def scenario():
        async with gateway(SECONDS) as (_, client):
            began = time.time()
            host, _ = await open_session(client, "multistage")
            assert (await get(client, host))[0] == 200
            assert len(await e2b_vm.sessions()) == 1
            await asyncio.sleep(SECONDS + 3 - (time.time() - began))
            assert (await get(client, host))[0] == 410
            assert await e2b_vm.sessions() == []

    asyncio.run(scenario())


def test_stopping_the_gateway_ends_sessions():
    async def scenario():
        async with gateway() as (process, client):
            await open_session(client, "multistage")
            assert len(await e2b_vm.sessions()) == 1
            process.send_signal(signal.SIGTERM)
            await asyncio.to_thread(process.wait, 30)
            assert await e2b_vm.sessions() == []

    asyncio.run(scenario())


def test_killed_gateway_leaves_no_eternal_session():
    async def scenario():
        from gateway import NET_SECONDS

        async with gateway(SECONDS) as (process, client):
            await open_session(client, "multistage")
            process.kill()
            assert len(await e2b_vm.sessions()) == 1
            await asyncio.sleep(SECONDS + NET_SECONDS + 5)
            assert await e2b_vm.sessions() == []

    asyncio.run(scenario())


def test_session_has_no_network():
    """No internet, no host, no control port of E2B, no platform."""

    async def scenario():
        sandbox_id = await e2b_vm.start_session(e2b_vm.projects()["multistage"], 60)
        try:
            vm = await e2b_vm.AsyncSandbox.connect(sandbox_id, timeout=60)
            gateway_ip = (
                await vm.commands.run("ip route | awk '/default/{print $3}'", user="root")
            ).stdout.strip()
            host_ip = subprocess.run(
                ["hostname", "-I"], capture_output=True, text=True, check=True
            ).stdout.split()[0]
            targets = ["https://1.1.1.1", "http://1.1.1.1"]
            for ip in (gateway_ip, host_ip):
                # The platform, the API of E2B and its control port without a password.
                targets += [f"http://{ip}:{port}" for port in (8000, 3000, 5008)]
            # An answer, not a connection: the filter of E2B accepts every connection and cuts it.
            checks = [
                vm.commands.run(
                    f"curl -sk -m 4 -o /dev/null -w %{{http_code}} {target} || true", user="root"
                )
                for target in targets
            ]
            for target, done in zip(targets, await asyncio.gather(*checks), strict=True):
                assert done.stdout == "000", target
        finally:
            await e2b_vm.stop_session(sandbox_id)

    asyncio.run(scenario())
