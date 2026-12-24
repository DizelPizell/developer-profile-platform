#!/usr/bin/env bash
# Installs E2B Embed inside the separate WSL distribution. Run as root in it.
# Safe to run again: every step is idempotent.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(hostname)" != "e2b-sandbox" ]; then
  echo "Run this only inside the separate distribution e2b-sandbox (sandbox/README.md)" >&2
  exit 1
fi

EMBED_COMMIT=7e86344ae76c1a9a07c7bb9b7ac3cca6cd9b627b
EMBED_DIR=/opt/e2b-embed
export DEBIAN_FRONTEND=noninteractive

if ! command -v docker >/dev/null; then
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl git iptables rsync e2fsprogs iproute2 python3-venv >/dev/null
  install -m0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  V='5:29.10.2-1~ubuntu.24.04~noble'
  apt-get install -y -qq "docker-ce=$V" "docker-ce-cli=$V" containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi

mkdir -p "$EMBED_DIR"
cd "$EMBED_DIR"
base="https://raw.githubusercontent.com/e2b-dev/runtime/$EMBED_COMMIT/embed/compose"
curl -fsSL -o compose.yaml "$base/compose.yaml"
curl -fsSL -o .env "$base/.env"
sha256sum -c - <<'S'
370d08088c2bf137260261bcf804bf4506f2105a58769453e7a6909132aac70a  compose.yaml
a0cd6cd456b2ab869dde16a6ccbda8f7212e5ce2d0268654310fa8442ec1c940  .env
S

# WSL distributions share one network: 127.0.0.1:5432 belongs to the platform's database.
sed -i 's/"127.0.0.1:5432:5432"/"127.0.0.1:15432:5432"/; s/@127.0.0.1:5432\//@127.0.0.1:15432\//' compose.yaml
sed -i 's/^#E2B_USAGE_REPORT=off/E2B_USAGE_REPORT=off/' .env
# 2.5 GiB for the VMs: one of 1 GiB (template.py), the second copy of its memory a snapshot
# needs, and a margin, because a failed snapshot gives its pages back late.
echo 'HUGEPAGES=1280' >> .env
grep -q '^E2B_USAGE_REPORT=off$' .env
grep -q '"127.0.0.1:15432:5432"' compose.yaml

docker compose pull -q
# Huge pages need contiguous memory, and the page cache has just filled it.
sync
echo 3 > /proc/sys/vm/drop_caches
echo 1 > /proc/sys/vm/compact_memory
docker compose up -d --wait

cd "$ROOT"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip -q install -r requirements.txt
(umask 077 && docker compose --project-directory "$EMBED_DIR" exec -T ready cat /run/e2b/sdk.env </dev/null > sdk.env)
# On a slow disk a VM may miss E2B's deadline between the steps. Finished steps are kept.
for attempt in 1 2 3; do
  sync
  .venv/bin/python sandbox.py template && exit 0
  echo "The template is not built, attempt $attempt of 3" >&2
done
exit 1
