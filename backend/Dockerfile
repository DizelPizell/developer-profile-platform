FROM python:3.13-slim

WORKDIR /app

COPY pyproject.toml ./
COPY app/ ./app/
COPY alembic.ini ./
COPY alembic/ ./alembic/

COPY requirements.lock ./
RUN pip install --no-cache-dir -c requirements.lock .

# The mount points of the media volume (ADR-0022) and the deletions journal
# (ADR-0031): an empty named volume takes the owner of its directory on its
# first mount, so the app user can write to it.
RUN groupadd --system app \
    && useradd --system --gid app --no-create-home app \
    && chown -R app:app /app \
    && mkdir -p /srv/media /srv/deletions \
    && chown app:app /srv/media /srv/deletions

USER app

EXPOSE 8000

# No access log: Nginx writes one without addresses (ADR-0031, п. 4).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
