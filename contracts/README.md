# /contracts: TRANA contract v1 (DRAFT)

**Status: DRAFT until all three people agree. Then FROZEN and tagged `contract-v1`.**
After freezing, any change needs all three people to agree in the shared chat, and the person who changes it
updates these files and `CHANGELOG.md` in the same hour. Agents must NEVER edit this folder.

## Files
| File | What it is |
|---|---|
| `events.schema.json` | JSON Schema (draft-07) for every event. Source of truth for event fields and payloads. |
| `openapi.yaml` | OpenAPI 3.0.3 definition of every endpoint and response. Authoritative for the API. |
| `DECISIONS.md` | The agreed decisions behind the contract (numbers, rules, deviations). |
| `sample_events/` | One example per event type, plus `scenario_opening.json` (first events of the demo scenario). |
| `sample_responses/` | Example API responses. Use them as fixtures (Person C dashboard) and as the stub server's replies (Person B). |
| `CHANGELOG.md` | Every change after the first draft. |

## Conventions
- JSON, UTF-8. All timestamps are ISO-8601 UTC strings, e.g. `2026-11-20T10:15:30Z`.
- Event `id` is a UUID made on the device. It is the idempotency key. Events are append-only: never update or delete.
- `server_time` and `seq` are set by the server. The sync `cursor` is the last `seq` as a string.
- Units: water and food in `person_days`, medicine in `kits`, blankets in `pieces`.
- Privacy: aggregated counts only. No names or individual records anywhere.
- GeoJSON coordinate arrays are `[lng, lat]`. Named fields use `lat` and `lng`.
- Errors: `{ "error": code, "message": text, "details": {} }`. Codes: invalid_code, validation_error, plan_out_of_date, not_found.
- All time values in settings are in scenario minutes, converted with one constant `SCENARIO_MINUTE_SECONDS`.
  The replay runner stamps each event with the time it is sent, not a time from the file.

## Shared Python interfaces (backend)
```
camp_state(events: list[dict]) -> State        # Person A. Pure function.
  State = { as_of, state_version, camps: [CampState], depots: [DepotState], roads: [RoadState] }   (shapes in openapi.yaml)
recommend(state: State) -> Plan                # Person A. Pure function, no database access. C's what-if calls it.
reachable(camp_id, depot_id, state) -> { "ok": bool, "eta": minutes or None, "warnings": [str] }   # Person C
   STUB until C builds it: return { "ok": True, "eta": None, "warnings": [] }
```

## PLACEHOLDERS to replace before freezing
- Coordinates in the samples are placeholders (coastal Karnataka). Replace when the demo area is chosen.
- Camp names, headcounts and stock numbers are placeholders from the agreed starting table.
- `road-r1`, `road-r2` and sector IDs must match the IDs inside `/scenario/roads.geojson` (Person C owns that file).
- The value of `SCENARIO_MINUTE_SECONDS` is decided once the demo length is known.

## Validation
The files were checked with a small custom checker (all samples validate; invalid examples are rejected; every `$ref` resolves).
That checker is not an official tool. Before freezing, also run an official validator:
a JSON Schema validator on `events.schema.json` and the sample events, and Swagger Editor (or `openapi-spec-validator`) on `openapi.yaml`.
