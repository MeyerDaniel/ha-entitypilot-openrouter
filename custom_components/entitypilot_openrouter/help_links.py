"""Native configuration-dialog help destinations.

Keep URLs out of translation resources. Home Assistant substitutes the
description placeholders when rendering the translated Markdown.
"""
from __future__ import annotations

WIKI_BASE_URL = "https://github.com/MeyerDaniel/ha-entitypilot-openrouter/wiki"
OPENROUTER_MODELS_URL = "https://openrouter.ai/models"

FLOW_HELP_PAGES = {
    "user": "Getting-Started#api-key",
    "connection": "Getting-Started#api-key",
    "current_states": "Context",
    "history_entities": "Context",
    "history_window": "Context#recorder-time-range",
    "prompt": "Prompt",
    "response_format": "Response-Schema",
    "generation": "Model-Selection",
    "model_filters": "Model-Selection",
    "model": "Model-Selection",
    "review": "Action-Policy",
    "execution": "Operations#operational-settings",
    "run_history": "Operations#execution-history",
}


def flow_description_placeholders(step_id: str) -> dict[str, str]:
    """Return fixed, credential-free links for the requested form."""
    if step_id not in FLOW_HELP_PAGES:
        return {}
    placeholders = {"help_url": f"{WIKI_BASE_URL}/{FLOW_HELP_PAGES[step_id]}"}
    if step_id in ("model_filters", "model"):
        placeholders["model_catalog_url"] = OPENROUTER_MODELS_URL
    return placeholders
