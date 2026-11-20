"""Event schema validation loader.
Owner: Person A.
"""

import json
from pathlib import Path
from jsonschema import Draft7Validator

# Path = repo root / "contracts" / "events.schema.json", computed from __file__
SCHEMA_PATH = Path(__file__).resolve().parents[3] / "contracts" / "events.schema.json"

with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
    EVENT_SCHEMA = json.load(f)

# Build jsonschema Draft7Validator without format checker
validator = Draft7Validator(EVENT_SCHEMA)

# Expose EVENT_TYPES read directly from the schema
EVENT_TYPES: list[str] = list(EVENT_SCHEMA["properties"]["type"]["enum"])
