"""Checks the github-worker service, the media volume and the deletions journal in
the resolved Compose file
(ADR-018, step 6.6; ADR-0022, step 4.2b; ADR-0031, step 9.9c),
and with --production the file merged with docker-compose.prod.yml (ADR-0021, 9.3;
the backup and restore services, ADR-0026, 9.5).

Run from the repository root, with a .env beside docker-compose.yml:

    python .github/scripts/check_compose.py
    python .github/scripts/check_compose.py --production

It prints only the checks: the output of `docker compose config` holds the values
of .env, so neither that output nor its errors are shown. Standard library only.
"""

import json
import re
import subprocess
import sys

WORKER = "github-worker"
CONTAINER_NAME = "developer-platform-github-worker"
MIN_GRACE_SECONDS = 90
DEPENDS_ON = {
    "postgres": "service_healthy",
    "migrate": "service_completed_successfully",
    "backend": "service_started",
}
DURATION = re.compile(r"(?:\d+(?:\.\d+)?(?:ms|h|m|s))+")
DURATION_PART = re.compile(r"(\d+(?:\.\d+)?)(ms|h|m|s)")
UNIT_SECONDS = {"ms": 0.001, "s": 1, "m": 60, "h": 3600}


def duration_seconds(value: object) -> float | None:
    """A duration as Compose prints it, such as 1m30s, or None if it is not one."""
    if not isinstance(value, str) or not DURATION.fullmatch(value):
        return None
    parts = DURATION_PART.findall(value)
    return sum(float(amount) * UNIT_SECONDS[unit] for amount, unit in parts)


# Every profile: the restore service runs only by hand and is hidden otherwise.
PRODUCTION_FILES = ("-f", "docker-compose.yml", "-f", "docker-compose.prod.yml", "--profile", "*")
# The only service reachable from outside, and the ones that must get no secrets.
PUBLIC_SERVICE = "nginx"
NO_ENV_FILE = ("frontend", "nginx", "certbot", "backup", "restore")
# The screenshot volume (ADR-0022): written by the backend, read by Nginx.
MEDIA_VOLUME = "media"
MEDIA_TARGET = "/srv/media"
# The deletions journal (ADR-0031): written by the backend and migrate, backed up.
DELETIONS_VOLUME = "deletions"
DELETIONS_TARGET = "/srv/deletions"
REPLAY = "python -m app.identity.delete_user --from-journal"


def writes(service: dict, volume_name: str, target: str) -> bool:
    mount = media_mount(service, volume_name) or {}
    return mount.get("target") == target and not mount.get("read_only")


def reads(service: dict, volume_name: str, target: str) -> bool:
    mount = media_mount(service, volume_name) or {}
    return mount.get("target") == target and mount.get("read_only") is True


def media_mount(service: dict, volume_name: str = MEDIA_VOLUME) -> dict | None:
    """The service's mount of a volume, as `docker compose config` prints it."""
    for volume in service.get("volumes") or []:
        if volume.get("type") == "volume" and volume.get("source") == volume_name:
            return volume
    return None


def resolved_config(files: tuple[str, ...] = ()) -> dict | None:
    result = subprocess.run(
        ["docker", "compose", *files, "config", "--format", "json"],
        capture_output=True,
        encoding="utf-8",
        check=False,
    )
    if result.returncode != 0:
        return None
    return json.loads(result.stdout)


def checks(config: dict) -> list[tuple[str, str, bool]]:
    """(label, what is expected, whether it holds) for each check."""
    services = config["services"]
    worker = services[WORKER]
    backend = services["backend"]
    # A service with build and no image gets the image name <project>-<service>.
    backend_image = backend.get("image") or f"{config['name']}-backend"
    images = {worker.get("image"), services["migrate"].get("image"), backend_image}
    grace = duration_seconds(worker.get("stop_grace_period"))
    depends_on = worker.get("depends_on") or {}
    backend_media = media_mount(backend) or {}
    return [
        (
            "h",
            f"backend mounts {MEDIA_VOLUME} at {MEDIA_TARGET} for writing",
            backend_media.get("target") == MEDIA_TARGET and not backend_media.get("read_only"),
        ),
        ("i", f"github-worker does not mount {MEDIA_VOLUME}", media_mount(worker) is None),
        (
            "j",
            f"backend and migrate mount {DELETIONS_VOLUME} at {DELETIONS_TARGET} for writing,"
            f" migrate {MEDIA_VOLUME} too",
            writes(backend, DELETIONS_VOLUME, DELETIONS_TARGET)
            and writes(services["migrate"], DELETIONS_VOLUME, DELETIONS_TARGET)
            and writes(services["migrate"], MEDIA_VOLUME, MEDIA_TARGET),
        ),
        (
            "k",
            "migrate deletes again the accounts of the journal after the migrations",
            REPLAY in " ".join(services["migrate"].get("command") or []),
        ),
        ("a", "github-worker, backend and migrate use one image", len(images) == 1),
        ("b", "restart is unless-stopped", worker.get("restart") == "unless-stopped"),
        (
            "c",
            f"stop_grace_period is at least {MIN_GRACE_SECONDS} seconds",
            grace is not None and grace >= MIN_GRACE_SECONDS,
        ),
        (
            "d",
            f"container_name is {CONTAINER_NAME}",
            worker.get("container_name") == CONTAINER_NAME,
        ),
        ("e", "github-worker publishes no ports", not worker.get("ports")),
        ("f", "github-worker has no build", "build" not in worker),
        (
            "g",
            "depends_on holds postgres, migrate and backend with their conditions",
            all(
                (depends_on.get(service) or {}).get("condition") == condition
                for service, condition in DEPENDS_ON.items()
            ),
        ),
    ]


def production_checks(config: dict) -> list[tuple[str, str, bool]]:
    services = config["services"]
    published = sorted(name for name, service in services.items() if service.get("ports"))
    nginx_media = media_mount(services.get(PUBLIC_SERVICE) or {}) or {}
    backup_media = media_mount(services.get("backup") or {}) or {}
    restore = services.get("restore") or {}
    restore_media = media_mount(restore) or {}
    return [
        (
            "p5",
            f"backup mounts {MEDIA_VOLUME} at {MEDIA_TARGET} read-only",
            backup_media.get("target") == MEDIA_TARGET and backup_media.get("read_only") is True,
        ),
        (
            "p6",
            f"restore runs only by hand and mounts {MEDIA_VOLUME} for writing",
            restore.get("profiles") == ["restore"]
            and restore_media.get("target") == MEDIA_TARGET
            and not restore_media.get("read_only"),
        ),
        (
            "p7",
            f"backup reads {DELETIONS_VOLUME}, restore writes it",
            reads(services.get("backup") or {}, DELETIONS_VOLUME, DELETIONS_TARGET)
            and writes(restore, DELETIONS_VOLUME, DELETIONS_TARGET),
        ),
        (
            "p4",
            f"{PUBLIC_SERVICE} mounts {MEDIA_VOLUME} at {MEDIA_TARGET} read-only",
            nginx_media.get("target") == MEDIA_TARGET and nginx_media.get("read_only") is True,
        ),
        ("p1", f"only {PUBLIC_SERVICE} publishes ports", published == [PUBLIC_SERVICE]),
        (
            "p2",
            f"{', '.join(NO_ENV_FILE)} have no env_file",
            all(name in services and not services[name].get("env_file") for name in NO_ENV_FILE),
        ),
        (
            "p3",
            "every service rotates its logs (max-size)",
            all(
                ((service.get("logging") or {}).get("options") or {}).get("max-size")
                for service in services.values()
            ),
        ),
    ]


def main() -> int:
    production = "--production" in sys.argv[1:]
    config = resolved_config(PRODUCTION_FILES if production else ())
    if config is None:
        print("FAIL docker compose config failed; run `docker compose config -q` to see why")
        return 1
    if WORKER not in config["services"]:
        print(f"FAIL there is no {WORKER} service")
        return 1
    results = checks(config) + (production_checks(config) if production else [])
    for label, expected, holds in results:
        print(f"{'ok  ' if holds else 'FAIL'} ({label}) {expected}")
    return 0 if all(holds for _, _, holds in results) else 1


if __name__ == "__main__":
    sys.exit(main())
