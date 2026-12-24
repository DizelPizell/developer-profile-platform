"""Runs inside the VM as root: builds /repo, starts it and finds out what it is (ADR-0038).

Prints one JSON line, the same shape for a success and a failure. Standard library only.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

REPO = Path("/repo")
LOG = Path("/var/log/sandbox-build.log")
PLAN = Path("/tmp/railpack-plan.json")
OVERRIDE = Path("/tmp/compose.override.json")
FRONTEND = "ghcr.io/railwayapp/railpack-frontend:v0.46.2"
IMAGE = "sandbox-app"
COMPOSE_FILES = ("compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml")

BUILD_SECONDS = 20 * 60
TRIAL_SECONDS = 3 * 60
# A program is taken for a terminal one only after it has waited for input this long:
# a server may read its standard input or be slow to open the port.
SETTLE_SECONDS = 5
LOCAL_ONLY_SECONDS = 30

APP_PORT = 8080
# Not 8000: a Compose project publishes its own ports in the same VM.
WEB_PORT = 18000
VNC_PORT = 6080
TERMINAL_PORT = 7681

X11 = "/tmp/.X11-unix"


class Failed(Exception):
    def __init__(self, reason: str, message: str = "") -> None:
        super().__init__(message)
        self.reason = reason


def sh(*args: str, **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, **kwargs)


def daemon(*args: str) -> None:
    """Starts a process that outlives this script and is saved in the snapshot."""
    subprocess.Popen(
        args,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )


# --- how to build ---


def choose_method(files: set[str], compose_builds: bool) -> str:
    if compose_builds:
        return "compose"
    return "dockerfile" if "Dockerfile" in files else "railpack"


def compose_file(files: set[str]) -> str | None:
    return next((name for name in COMPOSE_FILES if name in files), None)


def built_services(config: dict) -> list[str]:
    return [name for name, service in config.get("services", {}).items() if "build" in service]


def run_build(*args: str) -> None:
    with LOG.open("a") as log:
        try:
            done = subprocess.run(
                args, cwd=REPO, stdout=log, stderr=subprocess.STDOUT, timeout=BUILD_SECONDS
            )
        except subprocess.TimeoutExpired:
            raise Failed("BUILD_TIMEOUT") from None
    if done.returncode:
        raise Failed("BUILD_FAILED")


def railpack_plan() -> None:
    done = sh("railpack", "prepare", str(REPO), "--plan-out", str(PLAN))
    with LOG.open("a") as log:
        log.write(done.stdout + done.stderr)
    if done.returncode or not PLAN.exists():
        no_command = "start command" in (done.stdout + done.stderr).lower()
        raise Failed("NOTHING_TO_RUN" if no_command else "NOT_DETECTED")
    if not json.loads(PLAN.read_text()).get("deploy", {}).get("startCommand"):
        raise Failed("NOTHING_TO_RUN")


def build_and_start() -> str:
    """Builds the project, starts it and returns the method."""
    files = {path.name for path in REPO.iterdir()}
    if ".env.example" in files and ".env" not in files:
        shutil.copy(REPO / ".env.example", REPO / ".env")

    name = compose_file(files)
    services: list[str] = []
    if name:
        config = sh("docker", "compose", "-f", name, "config", "--format", "json", cwd=REPO)
        if config.returncode:
            LOG.write_text(config.stderr)
            raise Failed("BUILD_FAILED")
        services = built_services(json.loads(config.stdout))

    method = choose_method(files, bool(services))
    if method == "compose":
        extra = {"environment": {"DISPLAY": ":0"}, "volumes": [f"{X11}:{X11}"]}
        extra |= {"tty": True, "stdin_open": True}
        OVERRIDE.write_text(json.dumps({"services": {service: extra for service in services}}))
        compose = ("docker", "compose", "-f", name, "-f", str(OVERRIDE), "--progress", "plain")
        run_build(*compose, "build")
        run_build(*compose, "up", "-d")
        return method

    if method == "dockerfile":
        run_build("docker", "buildx", "build", "--progress", "plain", "--load", "-t", IMAGE, ".")
    else:
        railpack_plan()
        run_build(
            *("docker", "buildx", "build", "--progress", "plain", "--load", "-t", IMAGE),
            *("--build-arg", f"BUILDKIT_SYNTAX={FRONTEND}", "-f", str(PLAN), "."),
        )
    started = sh(
        *("docker", "run", "-dit", "--name", "app", "-e", f"PORT={APP_PORT}"),
        *("-e", "DISPLAY=:0", "-v", f"{X11}:{X11}", IMAGE),
    )
    if started.returncode:
        with LOG.open("a") as log:
            log.write(started.stderr)
        raise Failed("START_FAILED")
    return method


# --- what it is ---


def has_window(xprop: str) -> bool:
    """Reads `xprop -root _NET_CLIENT_LIST`; the window manager keeps the list."""
    return "0x" in xprop


def listeners(ss: str) -> list[tuple[int, bool]]:
    """Ports from `ss -tlnH` and whether each is open to other addresses than the loopback."""
    found: dict[int, bool] = {}
    for line in ss.splitlines():
        address, _, port = line.split()[3].rpartition(":")
        if address == "127.0.0.11":  # Docker's own DNS in the containers of a Compose network
            continue
        local = address.strip("[]").startswith(("127.", "::1"))
        found[int(port)] = found.get(int(port), False) or not local
    return sorted(found.items())


def waits_for_input(syscall: str, polled: list[str]) -> bool:
    """Reads /proc/PID/syscall: the program sleeps in a read of its terminal.

    `polled` is what its epoll instances watch: Node.js reads the terminal through epoll.
    """
    fields = syscall.split()
    if len(fields) < 2 or not fields[0].isdigit():
        return False
    number = int(fields[0])
    if number == 0:  # read
        return int(fields[1], 16) == 0
    if number in (232, 281, 441):  # epoll_wait, epoll_pwait, epoll_pwait2
        return any(target.startswith("/dev/pts/") for target in polled)
    # shortcut: poll and select do not say what they wait for, so a daemon without a port may
    # pass for a terminal program; read its arguments if S.2 shows such mistakes.
    return number in (7, 23, 270, 271)


def epoll_targets(pid: int) -> list[str]:
    targets = []
    for info in Path(f"/proc/{pid}/fdinfo").iterdir():
        for watched in re.findall(r"^tfd:\s+(\d+)", info.read_text(), re.M):
            targets.append(os.readlink(f"/proc/{pid}/fd/{watched}"))
    return targets


class Container:
    def __init__(self, data: dict) -> None:
        self.id = data["Id"]
        self.running = data["State"]["Running"]
        self.exit_code = data["State"]["ExitCode"]
        self.pid = data["State"]["Pid"]
        networks = data["NetworkSettings"]["Networks"].values()
        self.ip = next((net["IPAddress"] for net in networks if net["IPAddress"]), "")

    def ports(self) -> list[tuple[int, bool]]:
        return listeners(sh("nsenter", "-t", str(self.pid), "-n", "ss", "-tlnH").stdout)

    def waits(self) -> bool:
        for pid in sh("docker", "top", self.id, "-o", "pid").stdout.split()[1:]:
            try:
                syscall = Path(f"/proc/{pid}/syscall").read_text()
                if waits_for_input(syscall, epoll_targets(int(pid))):
                    return True
            except OSError:  # the process is gone
                continue
        return False


def containers(method: str) -> list[Container]:
    """The project's own containers: with Compose only the services built from the code."""
    if method == "compose":
        services = json.loads(OVERRIDE.read_text())["services"]
        ids = []
        for service in services:
            ids += sh(
                *("docker", "ps", "-aq", "--filter", f"label=com.docker.compose.service={service}")
            ).stdout.split()
    else:
        ids = ["app"]
    return [Container(data) for data in json.loads(sh("docker", "inspect", *ids).stdout)]


def http_type(ip: str, port: int) -> str | None:
    """The content type of the answer, or None if the port does not speak HTTP."""
    done = sh(
        *("curl", "-s", "-m", "3", "-o", "/dev/null", "-w", "%{http_code} %{content_type}"),
        f"http://{ip}:{port}/",
    )
    code, _, kind = done.stdout.partition(" ")
    return None if code in ("", "000") else kind


def detect(method: str) -> tuple[str, str | None]:
    """The kind and, for WEB, the address inside the VM."""
    deadline = time.monotonic() + TRIAL_SECONDS
    waiting_since = answered_since = local_since = None
    while time.monotonic() < deadline:
        now = time.monotonic()
        if has_window(sh("xprop", "-display", ":0", "-root", "_NET_CLIENT_LIST").stdout):
            return "DESKTOP", None

        apps = containers(method)
        alive = [app for app in apps if app.running]
        ports = [(app, port, is_open) for app in alive for port, is_open in app.ports()]
        if ports and not any(is_open for *_, is_open in ports):
            local_since = local_since or now
            if now - local_since >= LOCAL_ONLY_SECONDS:
                raise Failed("PORT_LOCAL_ONLY")
        else:
            local_since = None
        answers = {}
        for app, port, is_open in ports:
            if is_open and (kind := http_type(app.ip, port)) is not None:
                answers[f"{app.ip}:{port}"] = kind
        if answers:
            answered_since = answered_since or now
            # A program on Electron opens a port before its window, so give the window time.
            if now - answered_since >= SETTLE_SECONDS:
                html = [address for address, kind in answers.items() if "text/html" in kind]
                return "WEB", (html or list(answers))[0]

        if not alive:
            if all(app.exit_code == 0 for app in apps):
                return "TERMINAL", None
            raise Failed("START_FAILED")
        if not ports and any(app.waits() for app in alive):
            waiting_since = waiting_since or now
            if now - waiting_since >= SETTLE_SECONDS:
                return "TERMINAL", None
        else:
            waiting_since = None
        time.sleep(1)
    raise Failed("START_FAILED")


# --- what the visitor opens ---


def wait_for_port(port: int) -> None:
    for _ in range(300):  # a minute: on a busy disk websockify starts slowly
        if f":{port} " in sh("ss", "-tlnH").stdout:
            return
        time.sleep(0.2)
    raise Failed("SANDBOX_UNAVAILABLE")


def open_entry(kind: str, address: str | None, method: str) -> tuple[int, str]:
    """Starts the VM's own server for this kind; returns its port and path."""
    if kind == "WEB":
        port, path = WEB_PORT, "/"
        daemon("socat", f"TCP-LISTEN:{port},fork,reuseaddr", f"TCP:{address}")
    elif kind == "DESKTOP":
        port, path = VNC_PORT, "/vnc.html?autoconnect=1&resize=scale"
        daemon("x11vnc", "-display", ":0", "-forever", "-shared", "-nopw", "-localhost")
        wait_for_port(5900)
        daemon("websockify", "--web", "/usr/share/novnc", str(port), "127.0.0.1:5900")
    else:
        port, path = TERMINAL_PORT, "/"
        if method == "compose":
            image = json.loads(sh("docker", "inspect", containers(method)[0].id).stdout)[0]["Image"]
        else:
            image = IMAGE
            sh("docker", "rm", "-f", "app")
        daemon("ttyd", "-W", "-p", str(port), "sh", "/opt/sandbox/terminal.sh", image)
    wait_for_port(port)
    return port, path


def main() -> dict:
    began = time.monotonic()
    LOG.write_text("")
    daemon("Xvfb", ":0", "-screen", "0", "1280x800x24", "-ac")
    for _ in range(50):
        if Path(X11, "X0").exists():
            break
        time.sleep(0.2)
    daemon("env", "DISPLAY=:0", "openbox")

    result: dict = {"kind": None, "reason": None}
    try:
        result["method"] = method = build_and_start()
        built = time.monotonic()
        result["build_seconds"] = round(built - began, 1)
        kind, address = detect(method)
        result["port"], result["path"] = open_entry(kind, address, method)
        result["kind"] = kind
        result["trial_seconds"] = round(time.monotonic() - built, 1)
    except Failed as error:
        result["reason"] = error.reason
        result["log"] = LOG.read_text()[-3000:]
        logs = sh("docker", "logs", "--tail", "40", "app")
        result["log"] += logs.stdout if logs.returncode == 0 else ""
    return result


if __name__ == "__main__":
    print(json.dumps(main()))
    sys.stdout.flush()
