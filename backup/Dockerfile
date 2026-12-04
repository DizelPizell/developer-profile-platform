# Backups of the database, the media volume and the deletions journal with
# restic (ADR-0026, ADR-0031). No /srv/deletions here: an empty volume would
# take its owner, root, and the backend could not write the journal.
# The Postgres image gives a pg_dump of the server's major version.
FROM postgres:17-alpine

RUN apk add --no-cache restic

COPY --chmod=755 backup.sh restore.sh daily.sh /usr/local/bin/

# Not the Postgres entrypoint: this image never runs a server.
ENTRYPOINT []
CMD ["backup.sh"]
