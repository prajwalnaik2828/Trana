"""TRANA Configuration and Settings.

All numbers are DEMO ASSUMPTIONS, kept in this ONE settings file.
Never hard-code them anywhere else.
"""

# ==============================================================================
# SHARED (ask the human before editing)
# ==============================================================================

import os

SCENARIO_MINUTE_SECONDS = float(os.getenv("SCENARIO_MINUTE_SECONDS", "20"))  # 20s per scenario minute -> full 8-minute replay takes ~2.5 - 3 minutes

# Scenario and timing constants


# ==============================================================================
# SECTION A (Person A: trust, priority, allocation, tasks, join codes)
# ==============================================================================

# Source trust weights (DEMO ASSUMPTION)
# coordinator: TODO(decision) D1. No entry for "system".
SOURCE_TRUST = {
    "verification_report": 1.0,
    "camp_lead": 0.8,
    "volunteer": 0.8,
    "simulated_sensor": 0.7,
    "citizen": 0.5,
    "coordinator": 0.8,
}

# Freshness half-life in scenario minutes per event type (DEMO ASSUMPTION)
# landslide_risk: TODO(decision) D1
FRESHNESS_HALF_LIFE_MIN = {
    "road_status": 4,
    "water_level": 3,
    "camp_status": 8,
    "stock_report": 8,
    "shortage_request": 6,
    "landslide_risk": 3,
}

# Corroboration factors and bounds (DEMO ASSUMPTION)
CORROBORATION_AGREE_MULTIPLIER = 1.2
CORROBORATION_CONFLICT_MULTIPLIER = 0.5
CONFIDENCE_MAX = 1.0

# Confidence bands (DEMO ASSUMPTION)
BAND_CONFIRMED_MIN = 0.70
BAND_UNCONFIRMED_MIN = 0.40

# Agreement tolerance for corroboration (DEMO ASSUMPTION)
AGREEMENT_TOLERANCE = 0.25  # TODO(decision) D2
ORDINAL_AGREE_STEPS = 1  # TODO(decision) D2

# Expected report intervals and silence detection (DEMO ASSUMPTION)
EXPECTED_REPORT_INTERVAL_MIN = 2
SILENCE_FACTOR = 1.5
SILENT_AFTER_MIN = EXPECTED_REPORT_INTERVAL_MIN * SILENCE_FACTOR
SILENCE_CHECK_INTERVAL_MIN = 0.25  # TODO(decision) D10

# Allocation targets and guarantees (DEMO ASSUMPTION)
TARGET_DAYS = 3
MIN_GUARANTEE_DAYS = 1

# Daily needs per person (DEMO ASSUMPTION)
WATER_LITRES_PER_PERSON_DAY = 15  # check the current Sphere Handbook
FOOD_RATIONS_PER_PERSON_DAY = 1  # simplified

# Hard-override criteria (DEMO ASSUMPTION)
OVERRIDE_WATER_DAYS = 1

# Priority score weights and maximum (DEMO ASSUMPTION)
SCORE_WEIGHTS = {
    "shortfall": 0.40,
    "vulnerable": 0.25,
    "delivery_age": 0.20,
    "access": 0.15,
}
SCORE_MAX = 100

# Priority tier cut-offs (DEMO ASSUMPTION)
TIER_HIGH_MIN = 60
TIER_MEDIUM_MIN = 30

# Delivery age scoring and uncertain tier assignment (DEMO ASSUMPTION)
DELIVERY_AGE_FULL_SCORE_MIN = 10  # TODO(decision) D4
UNCERTAIN_MIN_TIER = "medium"  # TODO(decision) D5

# Task timeouts in scenario minutes (DEMO ASSUMPTION)
TASK_ACCEPT_TIMEOUT_MIN = 3
TASK_COMPLETE_TIMEOUT_MIN = 10

# Volunteer location staleness threshold in scenario minutes (DEMO ASSUMPTION)
VOLUNTEER_LOCATION_MAX_AGE_MIN = 15

# Photo upload size limit in bytes (DEMO ASSUMPTION)
PHOTO_MAX_BYTES = 1_000_000  # TODO(decision) D11

# Contract limits (DEMO ASSUMPTION)
SYNC_MAX_EVENTS = 200
SYNC_PAGE_SIZE = 500
STATE_EVENTS_DEFAULT_LIMIT = 200
STATE_EVENTS_MAX_LIMIT = 500
SSE_KEEPALIVE_SECONDS = 15

# State version hash prefix length and physical constants
STATE_VERSION_LENGTH = 12
EARTH_RADIUS_KM = 6371.0

# Join codes mapping code to identity (DEMO ASSUMPTION, SIMULATED)
JOIN_CODES = {
    "CAMP-A1": {
        "role": "camp_lead",
        "user_id": "lead-a1",
        "camp_id": "camp-a",
        "display_name": "Camp Lead A",  # SIMULATED, TODO(decision)
    },
    "CAMP-B1": {
        "role": "camp_lead",
        "user_id": "lead-b1",
        "camp_id": "camp-b",
        "display_name": "Camp Lead B",  # SIMULATED, TODO(decision)
    },
    "CAMP-C1": {
        "role": "camp_lead",
        "user_id": "lead-c1",
        "camp_id": "camp-c",
        "display_name": "Camp Lead C",  # SIMULATED, TODO(decision)
    },
    "CAMP-D1": {
        "role": "camp_lead",
        "user_id": "lead-d1",
        "camp_id": "camp-d",
        "display_name": "Camp Lead D",  # SIMULATED, TODO(decision)
    },
    "CAMP-E1": {
        "role": "camp_lead",
        "user_id": "lead-e1",
        "camp_id": "camp-e",
        "display_name": "Camp Lead E",  # SIMULATED, TODO(decision)
    },
    "VOL-01": {
        "role": "volunteer",
        "user_id": "vol-01",
        "camp_id": None,
        "display_name": "Volunteer 01",  # SIMULATED
    },
    "VOL-02": {
        "role": "volunteer",
        "user_id": "vol-02",
        "camp_id": None,
        "display_name": "Volunteer 02",  # SIMULATED, TODO(decision)
    },
    "VOL-03": {
        "role": "volunteer",
        "user_id": "vol-03",  # TODO(decision)
        "camp_id": None,
        "display_name": "Volunteer 03",  # SIMULATED, TODO(decision)
    },
    "COORD-01": {
        "role": "coordinator",
        "user_id": "coord-01",
        "camp_id": None,
        "display_name": "Coordinator 01",  # SIMULATED, TODO(decision)
    },
}


def volunteer_user_ids():
    """Return sorted list of user_id values with role 'volunteer'."""
    return sorted(
        info["user_id"]
        for info in JOIN_CODES.values()
        if info.get("role") == "volunteer"
    )


# ==============================================================================
# SECTION C (Person C: routing, insights, simulate)
# ==============================================================================

# Routing parameters and closure penalties (DEMO ASSUMPTION)
ROUTE_AVG_SPEED_KMH = 30
ROUTE_UNCONFIRMED_CLOSURE_PENALTY_MIN = 20
ROUTE_UNKNOWN_ROAD_PENALTY_MIN = 60
MINUTES_PER_HOUR = 60

