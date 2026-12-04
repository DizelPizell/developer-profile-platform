#!/bin/sh
# One backup to the restic repository (ADR-0026): a dump of the database, then
# the media volume and the deletions journal (ADR-0031), then old snapshots
# removed. Reads PG* and RESTIC_* from the environment; the repository is
# created once by hand (DEPLOY.md).
set -eu

mkdir -p /backup
pg_dump --format=custom --file=/backup/database.dump
restic backup --host developer-platform /backup/database.dump /srv/media /srv/deletions
rm /backup/database.dump

# 30 days from the newest snapshot, the one just taken (ADR-0031, п. 2); not
# --keep-daily 30, which counts days with a snapshot and keeps older ones.
restic forget --host developer-platform --prune --keep-within 30d
# Reads every pack's header: a damaged repository is found before a restore needs it.
if [ "$(date +%u)" = 1 ]; then
    restic check
fi
echo "backup: done"
