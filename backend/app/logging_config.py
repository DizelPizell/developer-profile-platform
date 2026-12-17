"""One log format for every process: the API, the worker and the commands (step 8.5).

Plain text, one line a record: read with `docker compose logs` and grep, no log
collector in V1. uvicorn keeps its own handlers; this configures the root logger
that the app's loggers propagate to.
"""

import logging

FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def configure_logging() -> None:
    logging.basicConfig(level=logging.INFO, format=FORMAT)
    # httpx logs every request with its full URL at INFO, GitHub logins included;
    # app.github.client logs the operation and the status instead.
    logging.getLogger("httpx").setLevel(logging.WARNING)
