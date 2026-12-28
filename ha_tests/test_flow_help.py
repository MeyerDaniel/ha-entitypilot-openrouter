"""Validate contextual help on real HA form results, including error paths."""

import json
from pathlib import Path
from string import Formatter
from unittest.mock import patch

import pytest
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant.common import MockConfigEntry

from custom_components.entitypilot_openrouter.config_flow import (
    EntityPilotOpenRouterConfigFlow,
    EntityPilotOpenRouterOptionsFlow,
)
from custom_components.entitypilot_openrouter.const import DEFAULT_BASE_URL, DOMAIN
from custom_components.entitypilot_openrouter.model_catalog import ModelSpec
from custom_components.entitypilot_openrouter.openrouter_client import OpenRouterClient

ROOT = Path(__file__).resolve().parent.parent
TRANSLATIONS = json.loads(
    (ROOT / "custom_components" / DOMAIN / "translations/en.json").read_text()
)
WIKI = "https://github.com/MeyerDaniel/ha-entitypilot-openrouter/wiki"
PAGES = {
    "user": "Getting-Started#api-key",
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
MODEL = ModelSpec.from_api({
    "id": "example/model",
    "name": "Example model",
    "supported_parameters": ["structured_outputs"],
    "architecture": {"input_modalities": ["text"]},
    "pricing": {"prompt": "0", "completion": "0"},
    "context_length": 10000,
})


def make_flow(hass, section):
    settings = {
        "name": "Example agent",
        "base_url": DEFAULT_BASE_URL,
        "api_token": "synthetic-test-key",
        "state_entities": ["sensor.example_current"],
        "history_entities": ["sensor.example_temperature"],
        "history_window": "-4h",
        "model_list": "all",
        "model": MODEL.id,
    }
    if section == "config":
        flow = EntityPilotOpenRouterConfigFlow()
        flow._settings.update(settings)
    else:
        entry = MockConfigEntry(domain=DOMAIN, title=settings["name"], data=settings)
        flow = EntityPilotOpenRouterOptionsFlow(entry)
    flow.hass = hass
    flow.flow_id = "local-help-test"
    flow.handler = DOMAIN
    return flow


def assert_help(result, section, step):
    assert result["type"] == FlowResultType.FORM
    assert result["step_id"] == step
    expected = {"help_url": f"{WIKI}/{PAGES[step]}"}
    if step in ("model_filters", "model"):
        expected["model_catalog_url"] = "https://openrouter.ai/models"
    assert result["description_placeholders"] == expected
    description = TRANSLATIONS[section]["step"][step]["description"]
    assert {name for _, name, _, _ in Formatter().parse(description) if name} == expected.keys()
    for url in expected.values():
        assert f"]({url})" in description.format(**expected)


@pytest.mark.parametrize("section", ["config", "options"])
@pytest.mark.parametrize("step", list(PAGES))
async def test_each_native_form_provides_help(hass, section, step):
    flow = make_flow(hass, section)
    with patch.object(OpenRouterClient, "list_models", return_value=[MODEL]):
        result = await getattr(flow, f"async_step_{step}")()
    assert_help(result, section, step)


async def test_options_connection_menu_and_error_keep_help(hass):
    flow = make_flow(hass, "options")
    # The existing connection menu delegates to the common user form.
    assert_help(await flow.async_step_connection(), "options", "user")
    with patch.object(OpenRouterClient, "list_models", return_value=[]):
        result = await flow.async_step_model()
    assert result["errors"] == {"base": "no_models"}
    assert_help(result, "options", "model")


def test_native_service_translations_match_services_yaml():
    import yaml

    services = yaml.safe_load(
        (ROOT / "custom_components" / DOMAIN / "services.yaml").read_text()
    )
    assert TRANSLATIONS["services"].keys() == services.keys()
    for name, service in services.items():
        assert TRANSLATIONS["services"][name]["fields"].keys() == service["fields"].keys()
