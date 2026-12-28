"""EntityPilot for OpenRouter: validated AI requests and policy-guarded actions."""
from __future__ import annotations

import logging
from pathlib import Path
import asyncio

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse
from homeassistant.helpers import config_validation as cv
from homeassistant.exceptions import Unauthorized

from .const import (
    DOMAIN, PLATFORMS, REQUIRED_ENTRY_VERSION, SERVICE_ASK, SERVICE_REFRESH_BUDGET, SERVICE_APPROVE, SERVICE_REJECT, SERVICE_DECIDE,
)
from .coordinator import AssistantCoordinator
from .approval import ApprovalError
from .directory import AssistantDirectoryManager, DIRECTORY_DATA_KEY
from .run_traces import TraceHistoryView, RunDetailsView, RunArtifactView
from .config_history import ConfigHistory
from .run_repository import RunRepository
from .config_studio import (HISTORY_KEY, WRITE_LOCK_KEY, INFLIGHT_KEY, PREVIEW_KEY, register_websocket_commands)
from .panel import async_register_application, async_initialize_panel_settings, register_panel_commands
from .evaluation_service import EvaluationManager, register_evaluation_commands
from .evaluation_repository import EVALUATION_KEY
from .execution_jobs import JobManager, KEY as JOBS_KEY, register_jobs_commands
from .openrouter_accounts import AccountsManager, DATA_KEY as ACCOUNTS_KEY, register_accounts_commands

_LOGGER = logging.getLogger(__name__)

# EntityPilot is configured through config entries, not YAML.
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

ASK_SCHEMA = vol.Schema({
    vol.Required("config_entry_id"): cv.string,
    vol.Optional("window"): cv.string,
    vol.Optional("start"): cv.string,
    vol.Optional("end"): cv.string,
    vol.Optional("capture_request"): cv.boolean,
})
DECIDE_SCHEMA = vol.Schema({
    vol.Required("config_entry_id"): cv.string,
    vol.Required("proposal_id"): cv.string,
    vol.Required("decisions"): vol.All([
        vol.Schema({
            vol.Required("parameter"): cv.string,
            vol.Required("decision"): vol.In(("approve", "reject")),
        }, extra=vol.PREVENT_EXTRA)
    ], vol.Length(min=1)),
})
REFRESH_SCHEMA = vol.Schema({vol.Required("config_entry_id"): cv.string})
REVIEW_SCHEMA = vol.Schema({
    vol.Required("config_entry_id"): cv.string,
    vol.Required("proposal_id"): cv.string,
})


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register service actions even before any assistant entries are loaded."""
    _register_actions(hass)
    hass.http.register_view(TraceHistoryView())
    hass.http.register_view(RunDetailsView())
    hass.http.register_view(RunArtifactView())
    history = ConfigHistory(hass)
    await history.initialize()
    hass.data[HISTORY_KEY] = history
    hass.data[WRITE_LOCK_KEY] = {}
    hass.data[INFLIGHT_KEY] = set()
    register_websocket_commands(hass)
    hass.data[ACCOUNTS_KEY] = AccountsManager(hass)
    await hass.data[ACCOUNTS_KEY].initialize()
    register_accounts_commands(hass)
    await async_initialize_panel_settings(hass)
    register_panel_commands(hass)
    hass.data[JOBS_KEY] = JobManager(hass)
    await hass.data[JOBS_KEY].initialize()
    register_jobs_commands(hass)
    hass.data[EVALUATION_KEY] = EvaluationManager(hass)
    hass.data[EVALUATION_KEY].start()
    register_evaluation_commands(hass)
    await async_register_application(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    # First public baseline: do not transform or delete older saved configurations.
    # Refuse unsupported write contracts rather than silently enabling actions.
    legacy_fields = {"review_policy", "outputs", "local_boolean_rules"}
    if entry.version != REQUIRED_ENTRY_VERSION or legacy_fields.intersection({**entry.data, **entry.options}):
        _LOGGER.error(
            "EntityPilot entry '%s' is not compatible with this initial-publication baseline. "
            "No automatic conversion is provided. Back up the existing installation "
            "and configure a fresh agent in a separate test instance.",
            entry.title,
        )
        return False

    coordinator = AssistantCoordinator(hass, entry)
    await coordinator.initialize_history()
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    try:
        await coordinator.async_config_entry_first_refresh()
    except Exception as exc:
        # An unreachable budget endpoint should not prevent use of a valid
        # configured model; successful ask calls work independently.
        _LOGGER.warning("Initial budget lookup failed: %s", exc)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Integration-wide directory is independent from any individual assistant.
    manager = hass.data.get(DIRECTORY_DATA_KEY)
    if manager is None:
        manager = AssistantDirectoryManager(hass)
        hass.data[DIRECTORY_DATA_KEY] = manager
    try:
        await manager.async_activate()
    except Exception:
        # Discovery is auxiliary; do not disable the assistant or its services.
        _LOGGER.exception("Could not initialize EntityPilot agent directory")
    # Snapshot pre-existing agents and capture options-flow edits automatically.
    # The active Home Assistant config entry remains the only source of truth.
    if entry.entry_id not in hass.data.get(INFLIGHT_KEY, set()):
        try:
            await hass.data[HISTORY_KEY].synchronize(entry)
        except Exception:
            _LOGGER.exception("Could not synchronize EntityPilot configuration revision for %s", entry.title)
    entry.async_on_unload(entry.add_update_listener(_reload))
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Delete this agent's own persisted data on *any* HA entry removal.

    Called by Home Assistant after the config entry is removed, including a
    removal from Settings rather than Configuration Studio. Home Assistant owns
    device/entity registry cleanup; never delete user helpers targeted by actions.
    """
    await hass.data[JOBS_KEY].remove_agent(entry.entry_id)
    # Purge repository first; its ID is a validated config entry identifier.
    await RunRepository(hass, entry.entry_id).delete_agent_data()
    evaluation = hass.data.get(EVALUATION_KEY)
    if evaluation is not None:
        await evaluation.delete_agent(entry.entry_id)
    history = hass.data.get(HISTORY_KEY)
    if history is not None:
        await history.delete_agent(entry.entry_id)
    # Legacy optional capture files were named by entry ID, not by agent name.
    safe_id = "".join(c for c in entry.entry_id if c.isalnum() or c in "_-")
    base = Path(hass.config.path("entitypilot_debug"))
    for suffix in ("_last_request.json", "_last_prompt.txt", "_last_response.json", "_last_response.txt"):
        file = base / (safe_id + suffix)
        await asyncio.to_thread(file.unlink, missing_ok=True)
    # Revoke every outstanding live-test preview belonging to this agent.
    for token, preview in tuple(hass.data.get(PREVIEW_KEY, {}).items()):
        if preview.get("agent_id") == entry.entry_id:
            hass.data[PREVIEW_KEY].pop(token, None)
    hass.data.get(WRITE_LOCK_KEY, {}).pop(entry.entry_id, None)
    hass.data.get(f"{DOMAIN}_studio_model_catalog", {}).pop(entry.entry_id, None)
    # A manager may still be retained if other agents exist.
    manager = hass.data.get(DIRECTORY_DATA_KEY)
    if manager is not None:
        manager.refresh()


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    coordinator = hass.data[DOMAIN][entry.entry_id]
    coordinator.shutdown()
    hass.data[DOMAIN].pop(entry.entry_id, None)
    manager = hass.data.get(DIRECTORY_DATA_KEY)
    if manager is not None and await manager.async_deactivate_if_empty():
        hass.data.pop(DIRECTORY_DATA_KEY, None)
    return True


async def _reload(hass, entry):
    await hass.config_entries.async_reload(entry.entry_id)


def _coordinator(hass, config_entry_id):
    result = hass.data.get(DOMAIN, {}).get(config_entry_id)
    if result is None:
        raise vol.Invalid(f"Unknown assistant config entry: {config_entry_id}")
    return result


def _register_actions(hass):
    if hass.services.has_service(DOMAIN, SERVICE_ASK):
        return

    async def require_admin_or_automation(call: ServiceCall) -> None:
        """Do not let a non-admin directly run an agent or expose its context.

        HA automations without a user identity may run configured agents.
        Approval operations independently require a signed-in administrator.
        """
        if call.context.user_id is not None:
            user = await hass.auth.async_get_user(call.context.user_id)
            if user is None or not user.is_active or not user.is_admin:
                raise Unauthorized(context=call.context)

    async def ask(call: ServiceCall) -> dict:
        await require_admin_or_automation(call)
        coordinator = _coordinator(hass, call.data["config_entry_id"])
        result = await hass.data[JOBS_KEY].production_service(coordinator,
            window=call.data.get("window"),
            start=call.data.get("start"),
            end=call.data.get("end"),
            capture_request=False,  # deprecated; immutable run archive contains the request
        )
        return result if call.return_response else None

    async def refresh_budget(call: ServiceCall):
        await require_admin_or_automation(call)
        await _coordinator(hass, call.data["config_entry_id"]).async_request_refresh()

    hass.services.async_register(
        DOMAIN, SERVICE_ASK, ask, schema=ASK_SCHEMA,
        supports_response=SupportsResponse.OPTIONAL,
    )
    hass.services.async_register(
        DOMAIN, SERVICE_REFRESH_BUDGET, refresh_budget, schema=REFRESH_SCHEMA,
    )

    async def approve(call: ServiceCall):
        return await _coordinator(hass, call.data["config_entry_id"]).approve(
            call.data["proposal_id"], call.context
        )

    async def reject(call: ServiceCall):
        return await _coordinator(hass, call.data["config_entry_id"]).reject(
            call.data["proposal_id"], call.context
        )

    hass.services.async_register(DOMAIN, SERVICE_APPROVE, approve, schema=REVIEW_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_REJECT, reject, schema=REVIEW_SCHEMA)

    async def decide(call: ServiceCall):
        return await _coordinator(hass, call.data["config_entry_id"]).decide(
            call.data["proposal_id"], call.data["decisions"], call.context
        )

    hass.services.async_register(DOMAIN, SERVICE_DECIDE, decide, schema=DECIDE_SCHEMA)



