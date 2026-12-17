import os
import re
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent

# A fresh interpreter: pytest installs its own logging handlers in this one.
SCRIPT = """
import logging
import app.main
logging.getLogger("app.check").info("info line")
logging.getLogger("app.check").warning("warning line")
logging.getLogger("httpx").info("HTTP Request: GET https://api.github.com/users/someone")
"""


def test_api_process_logs_with_level_and_logger_name():
    result = subprocess.run(
        [sys.executable, "-c", SCRIPT],
        cwd=BACKEND,
        env=os.environ,
        capture_output=True,
        text=True,
        check=True,
    )
    lines = result.stderr.splitlines()
    assert any(re.fullmatch(r"\S+ \S+ INFO app\.check: info line", line) for line in lines), lines
    assert any(line.endswith("WARNING app.check: warning line") for line in lines), lines
    assert "someone" not in result.stderr
