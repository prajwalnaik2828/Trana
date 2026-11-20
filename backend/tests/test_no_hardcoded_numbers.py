"""AST-based test ensuring no numeric literals are hardcoded outside settings.py.
Owner: Person A.
"""

import ast
from pathlib import Path
import pytest


def get_settings_numeric_values() -> set:
    """Parse app/settings.py and collect all numeric literal values defined in it."""
    backend_dir = Path(__file__).resolve().parents[1]
    settings_file = backend_dir / "app" / "settings.py"
    with open(settings_file, "r", encoding="utf-8") as f:
        tree = ast.parse(f.read(), filename=str(settings_file))

    values = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, (int, float))
            and not isinstance(node.value, bool)
        ):
            values.add(node.value)
    return values


def is_round_3(node: ast.AST, parent: ast.AST) -> bool:
    """Check if node is numeric literal 3 passed as the second argument to round()."""
    if isinstance(node, ast.Constant) and node.value == 3:
        if isinstance(parent, ast.Call):
            func = parent.func
            if (isinstance(func, ast.Name) and func.id == "round") or (
                isinstance(func, ast.Attribute) and func.attr == "round"
            ):
                return True
    return False


def test_no_hardcoded_numbers_in_engine_modules():
    """Verify that no unauthorized numeric literals exist in Person A modules.

    Allowed numbers:
      - 0, 1, 2, -1
      - 0.5 (decay base)
      - 3 (only in rounding calls such as round(x, 3))
      - Any value defined inside settings.py
    """
    repo_backend = Path(__file__).resolve().parents[1]
    app_dir = repo_backend / "app"
    target_modules = ["trust", "priority", "allocation", "tasks", "events"]

    allowed_base = {0, 1, 2, -1, 0.5}
    settings_values = get_settings_numeric_values()

    violations = []

    for mod_name in target_modules:
        mod_dir = app_dir / mod_name
        if not mod_dir.is_dir():
            continue

        for py_file in mod_dir.rglob("*.py"):
            with open(py_file, "r", encoding="utf-8") as f:
                content = f.read()

            tree = ast.parse(content, filename=str(py_file))

            for parent in ast.walk(tree):
                for child in ast.iter_child_nodes(parent):
                    if (
                        isinstance(child, ast.Constant)
                        and isinstance(child.value, (int, float))
                        and not isinstance(child.value, bool)
                    ):
                        val = child.value
                        if val in allowed_base:
                            continue
                        if val in settings_values:
                            continue
                        if is_round_3(child, parent):
                            continue

                        rel_path = py_file.relative_to(repo_backend)
                        violations.append(
                            f"{rel_path}:{child.lineno} -> {val}"
                        )

    assert not violations, (
        f"Found {len(violations)} unauthorized numeric literals outside settings.py:\n"
        + "\n".join(violations)
    )
