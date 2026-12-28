"""Public configuration and action contracts for EntityPilot for OpenRouter."""
from __future__ import annotations

from datetime import timedelta

DOMAIN = "entitypilot_openrouter"
AUTHOR = "EntityPilot"
PLATFORMS = ("sensor", "binary_sensor", "select")

DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_CONNECT_TIMEOUT = 30
DEFAULT_RESPONSE_TIMEOUT = 120
DEFAULT_RETRIES = 1
DEFAULT_RETRY_DELAY = 5
DEFAULT_HISTORY_WINDOW = "-4h"
# Display values only; disabled controls are never submitted to the provider.
DEFAULT_TEMPERATURE = 0.2
DEFAULT_TOP_P = 1.0
DEFAULT_TOP_K = 40
DEFAULT_REASONING_EFFORT = "medium"
DEFAULT_BUDGET_SCAN_INTERVAL = timedelta(minutes=30)

DEFAULT_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "answer": {"type": "string"},
        "reasoning_summary": {"type": "string"},
        "value": {"type": "number"},
    },
    "required": ["answer", "reasoning_summary", "value"],
    "additionalProperties": False,
}

# API contract: do not silently substitute legacy configuration fields.
REQUIRED_ENTRY_VERSION = 3
STATUS_NEVER_RUN = "never_run"
STATUS_OK = "ok"
STATUS_ERROR = "error"

SERVICE_ASK = "ask"
SERVICE_REFRESH_BUDGET = "refresh_budget"
SERVICE_APPROVE = "approve"
SERVICE_REJECT = "reject"
SERVICE_DECIDE = "decide"

PRICING_FILTERS = ("all", "free", "paid")
MODEL_LIST_MODES = ("top10", "all")
REASONING_OPTIONS = ("off", "low", "medium", "high")

# Durable per-agent run archive (approval expiry is configured separately).
DEFAULT_RUN_HISTORY_RETENTION_DAYS = 30
MIN_RUN_HISTORY_RETENTION_DAYS = 1
MAX_RUN_HISTORY_RETENTION_DAYS = 90
