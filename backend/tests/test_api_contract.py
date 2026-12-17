"""Every route of the app is in docs/api/openapi.yaml and nothing else is (step 8.5).

The document is the API contract (CLAUDE.md); this keeps a new route from going
undocumented. Methods and paths only: shapes are checked by the frontend's readers.
"""

import re
from pathlib import Path

from app.main import app

OPENAPI = Path(__file__).resolve().parents[2] / "docs" / "api" / "openapi.yaml"
PREFIX = "/api/v1"
METHODS = ("get", "post", "put", "patch", "delete")


def _shape(path: str) -> str:
    # {id} in the document, {project_id} in the code: the names are not the contract.
    return re.sub(r"\{[^}]+\}", "{}", path)


def _documented() -> set[str]:
    # shortcut: reads the document's layout (paths at 2 spaces, methods at 4) instead
    # of parsing YAML; switch to a YAML parser if that layout ever changes.
    found, path = set(), None
    for line in OPENAPI.read_text(encoding="utf-8").splitlines():
        if match := re.fullmatch(r"  (/\S*):", line):
            path = match.group(1)
        elif re.match(r"\S", line):
            path = None
        elif path and (match := re.fullmatch(rf"    ({'|'.join(METHODS)}):", line)):
            found.add(f"{match.group(1).upper()} {_shape(path)}")
    return found


def test_routes_match_the_openapi_document():
    routes = {
        f"{method.upper()} {_shape(path.removeprefix(PREFIX))}"
        for path, operations in app.openapi()["paths"].items()
        for method in operations
    }
    documented = _documented()
    assert len(documented) > 30  # the reader found the document's paths
    assert routes - documented == set(), "routes missing from docs/api/openapi.yaml"
    assert documented - routes == set(), "documented routes the app does not have"
