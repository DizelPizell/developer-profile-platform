"""How probe.py reads what the VM shows it: no VM is needed."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "vm"))

import probe


@pytest.mark.parametrize(
    ("files", "compose_builds", "method"),
    [
        ({"compose.yaml", "Dockerfile"}, True, "compose"),
        # Only a database in Compose: the project itself is built another way.
        ({"compose.yaml", "Dockerfile"}, False, "dockerfile"),
        ({"compose.yaml", "main.py"}, False, "railpack"),
        ({"Dockerfile", "main.py"}, False, "dockerfile"),
        ({"main.py"}, False, "railpack"),
    ],
)
def test_choose_method(files, compose_builds, method):
    assert probe.choose_method(files, compose_builds) == method


def test_built_services_skips_ready_images():
    config = {"services": {"db": {"image": "postgres"}, "app": {"build": {"context": "."}}}}
    assert probe.built_services(config) == ["app"]


def test_has_window():
    assert probe.has_window("_NET_CLIENT_LIST(WINDOW): window id # 0x600007")
    assert not probe.has_window("_NET_CLIENT_LIST(WINDOW): window id # ")
    assert not probe.has_window("_NET_CLIENT_LIST:  not found.")


def test_listeners():
    ss = (
        "LISTEN 0 4096 127.0.0.11:41233 0.0.0.0:*\n"
        "LISTEN 0 511 127.0.0.1:3000 0.0.0.0:*\n"
        "LISTEN 0 511 [::1]:3000 [::]:*\n"
        "LISTEN 0 511 *:8080 *:*\n"
        "LISTEN 0 511 127.0.0.1:9000 0.0.0.0:*\n"
        "LISTEN 0 511 0.0.0.0:9000 0.0.0.0:*\n"
    )
    assert probe.listeners(ss) == [(3000, False), (8080, True), (9000, True)]


@pytest.mark.parametrize(
    ("syscall", "polled", "waits"),
    [
        ("0 0x0 0x7f 0x400 0x0 0x0 0x0 0x7ffd 0x7f", [], True),
        ("0 0x5 0x7f 0x400 0x0 0x0 0x0 0x7ffd 0x7f", [], False),
        ("270 0x1 0x7ffd 0x0 0x0 0x0 0x0 0x7ffd 0x7f", [], True),
        ("232 0xd 0x7ffd 0x400 0xffffffff 0x0 0x0 0x7f 0x7f", ["/dev/pts/0"], True),
        ("232 0xd 0x7ffd 0x400 0xffffffff 0x0 0x0 0x7f 0x7f", ["socket:[123]"], False),
        ("230 0x0 0x0 0x7ffd 0x0 0x0 0x0 0x7ffd 0x7f", [], False),  # sleep
        ("running", [], False),
    ],
)
def test_waits_for_input(syscall, polled, waits):
    assert probe.waits_for_input(syscall, polled) is waits
