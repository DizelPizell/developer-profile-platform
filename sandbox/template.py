"""The VM template: Ubuntu with Docker, Compose, Railpack, a virtual screen and VNC."""

from e2b import Template, default_build_logger

NAME = "sandbox-proto"
DOCKER = "5:29.10.2-1~ubuntu.24.04~noble"
RAILPACK = "0.46.2"
RAILPACK_SHA256 = "95342c705a29a0bed31108d03726dbdfb9d4e128464926e13430ce2cf3ebca6c"
RAILPACK_URL = (
    f"https://github.com/railwayapp/railpack/releases/download/v{RAILPACK}/"
    f"railpack-v{RAILPACK}-x86_64-unknown-linux-musl.tar.gz"
)
DOCKER_REPO = (
    "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] "
    "https://download.docker.com/linux/ubuntu noble stable"
)
# In the template, because every build would write their gigabytes anew: E2B gives a snapshot
# 70 seconds, and on a slow disk that much data does not fit in. The tag is the one of RAILPACK.
RAILPACK_IMAGES = [
    f"ghcr.io/railwayapp/railpack-{name}:mise-2026.12.12" for name in ("builder", "runtime")
]
CPU = 2
# A snapshot writes all of it to the disk, twice, within the same 70 seconds.
MEMORY_MB = 1024


def build() -> None:
    template = (
        Template()
        .from_image("ubuntu:24.04")
        .set_user("root")
        .run_cmd(
            [
                "apt-get update && apt-get install -y --no-install-recommends"
                " ca-certificates curl git iproute2 socat python3"
                " xvfb x11vnc x11-utils openbox novnc websockify ttyd fonts-dejavu-core",
                "install -m0755 -d /etc/apt/keyrings"
                " && curl -fsSL https://download.docker.com/linux/ubuntu/gpg"
                " -o /etc/apt/keyrings/docker.asc"
                f" && echo '{DOCKER_REPO}' > /etc/apt/sources.list.d/docker.list",
                "apt-get update && apt-get install -y --no-install-recommends"
                f" docker-ce={DOCKER} docker-ce-cli={DOCKER} containerd.io"
                " docker-buildx-plugin docker-compose-plugin && rm -rf /var/lib/apt/lists/*",
                f"curl -fsSL -o /tmp/rp.tgz {RAILPACK_URL}"
                f" && echo '{RAILPACK_SHA256}  /tmp/rp.tgz' | sha256sum -c"
                " && tar -xzf /tmp/rp.tgz -C /usr/local/bin railpack && rm /tmp/rp.tgz",
            ]
        )
        # The VM restarts between the steps, so Docker may still be starting here.
        .run_cmd(
            [
                "timeout 120 sh -c 'until docker info >/dev/null 2>&1; do sleep 1; done'",
                *(f"docker pull -q {image}" for image in RAILPACK_IMAGES),
                # The package starts its own login terminal on our port.
                "systemctl mask --now ttyd",
            ]
        )
        .set_start_cmd("sleep infinity", "docker info >/dev/null 2>&1")
    )
    Template.build(
        template,
        NAME,
        cpu_count=CPU,
        memory_mb=MEMORY_MB,
        on_build_logs=default_build_logger(),
    )
