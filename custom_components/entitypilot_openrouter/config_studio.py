"""Administrator-only Configuration Studio WebSocket API.

The API never accepts credentials, never writes .storage/core.config_entries, and
never bypasses the existing response and write-policy validators. Active config
remains owned by Home Assistant's ConfigEntry manager.
"""
from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from decimal import Decimal
import time
import uuid
from homeassistant.core import Context
from typing import Any

import voluptuous as vol
import yaml
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.const import __version__ as HOME_ASSISTANT_CORE_VERSION

from .approval import ApprovalError, validate_policy, validate_policy_schema
from .agent_templates import load_default_agent
from .credential_display import mask_api_token
from .model_catalog import ModelSpec, required_capabilities
from .openrouter_client import OpenRouterClient
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from .config_history import (
    ConfigHistory, EDITABLE_FIELDS, RevisionConflict, config_hash, snapshot_config,
)
from .const import DOMAIN, REASONING_OPTIONS, PRICING_FILTERS, DEFAULT_BASE_URL
from .response_contract import ContractError, check_schema, ensure_system_fields
from .run_repository import check_retention_days
from .jinja_actions import (render_and_validate, validate_definition, ActionValidationError, validate_homeassistant_service)
from .prompt_dependencies import prompt_dependency_report, with_current_state_references
from .time_windows import resolve_window
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)
HISTORY_KEY = f"{DOMAIN}_configuration_history"
WRITE_LOCK_KEY = f"{DOMAIN}_configuration_write_locks"
INFLIGHT_KEY = f"{DOMAIN}_configuration_inflight"
PREVIEW_KEY = f"{DOMAIN}_action_preview_tokens"
PREVIEW_TTL_SECONDS = 120


def _entry(hass, agent_id):
    entry = hass.config_entries.async_get_entry(agent_id)
    if entry is None or entry.domain != DOMAIN:
        raise ValueError("Unknown EntityPilot agent")
    return entry


def _history(hass) -> ConfigHistory:
    return hass.data[HISTORY_KEY]


def _identity(connection):
    return getattr(getattr(connection, "user", None), "id", None)


def _validate(candidate: dict) -> dict:
    """Apply the same core safety constraints as the wizard, without any writes."""
    if not isinstance(candidate, dict):
        raise ValueError("Configuration must be an object")
    unrecognized = set(candidate) - EDITABLE_FIELDS
    if unrecognized:
        raise ValueError("Unknown or protected configuration fields: " + ", ".join(sorted(unrecognized)))
    if not isinstance(candidate.get("prompt"), str) or not candidate["prompt"].strip():
        raise ValueError("Prompt must not be empty")
    if not isinstance(candidate.get("model"), str) or not candidate["model"].strip():
        raise ValueError("Model must not be empty")
    if not isinstance(candidate.get("name"), str) or not candidate["name"].strip():
        raise ValueError("Agent name must not be empty")
    if "description" in candidate and (not isinstance(candidate["description"], str) or len(candidate["description"]) > 500):
        raise ValueError("Description must be text of at most 500 characters")
    # Validate the collection types *before* dependency normalization; a string
    # source must never be silently converted to a list of characters.
    for key in ("state_entities", "history_entities"):
        arr = candidate.get(key) or []
        if not isinstance(arr, list) or any(not isinstance(v, str) or not v for v in arr):
            raise ValueError(f"{key} must be a list of entity IDs")
    candidate = with_current_state_references(candidate)
    # Reject ambiguous duplicate entity assignments, retaining the original JSON shape.
    if set(candidate.get("state_entities") or []) & set(candidate.get("history_entities") or []):
        raise ValueError("An entity cannot be both a latest-state and history source")
    for key in ("state_entities", "history_entities"):
        arr = candidate.get(key) or []
        if not isinstance(arr, list) or any(not isinstance(v, str) or not v for v in arr):
            raise ValueError(f"{key} must be a list of entity IDs")
    if not (candidate.get("state_entities") or candidate.get("history_entities")):
        raise ValueError("At least one current or historical entity is required")
    if candidate.get("history_entities"):
        resolve_window(candidate.get("history_window") or "-4h", now=dt_util.utcnow(),
                       timezone_name="UTC")  # syntax/safety check; execution resolves in HA local timezone
    candidate = {**candidate, "response_schema": ensure_system_fields(candidate.get("response_schema"))}
    check_schema(candidate["response_schema"])
    policy = validate_policy(candidate.get("action_policy"))
    validate_policy_schema(candidate.get("response_schema"), policy)
    retention = check_retention_days(candidate.get("run_history_retention_days", 30))
    if policy["mode"] == "agent" and policy["approval"] == "human" and retention * 1440 < policy["expires_minutes"]:
        raise ValueError("Run-history retention cannot be shorter than manual approval expiry")
    if candidate.get("reasoning", "off") not in REASONING_OPTIONS:
        raise ValueError("Invalid reasoning mode")
    if candidate.get("pricing", "all") not in PRICING_FILTERS:
        raise ValueError("Invalid model pricing filter")
    for key, lower, upper in (("connect_timeout",1,120),("response_timeout",5,900),
                              ("max_retries",0,5),("retry_delay",0,30)):
        if key in candidate:
            value = candidate[key]
            if isinstance(value, bool) or not isinstance(value, int) or not lower <= value <= upper:
                raise ValueError(f"{key} must be an integer from {lower} to {upper}")
    for key in ("sampling", "generation_values"):
        if key in candidate and not isinstance(candidate[key], dict):
            raise ValueError(f"{key} must be an object")
    return json.loads(json.dumps(candidate, ensure_ascii=False, allow_nan=False))


def _merge(current, changes):
    if not isinstance(changes, dict):
        raise ValueError("Changes must be an object")
    extras = set(changes) - EDITABLE_FIELDS
    if extras:
        raise ValueError("Protected fields cannot be edited: " + ", ".join(sorted(extras)))
    target = {**current, **changes}
    return _validate(target)


def _diff(before, after):
    return [{"field":name,"before":before.get(name),"after":after.get(name)}
            for name in sorted(set(before)|set(after)) if before.get(name)!=after.get(name)]


async def _status(hass,agent_id):
    entry=_entry(hass,agent_id)
    # Skip baseline synchronization during a write initiated by Studio.
    history=_history(hass)
    if agent_id not in hass.data.get(INFLIGHT_KEY,set()):
        await history.synchronize(entry)
    active=snapshot_config(entry)
    revisions=await history.list_revisions(agent_id)
    return {"agent_id":agent_id,"name":entry.title,"credential_configured":bool(({**entry.data, **entry.options}).get("api_token")),"api_key_hint":mask_api_token(({**entry.data, **entry.options}).get("api_token")),"configuration":active,
            "config_hash":config_hash(active),"active_revision":revisions[0] if revisions else None,
            "revisions":revisions}


def _reply_error(connection,msg,error):
    # Do not leak full payloads or credentials in errors.
    # Never echo provider errors containing credentials or request contents.
    connection.send_error(msg["id"], "invalid_configuration",
                          "Could not complete this operation. Review the fields and Home Assistant logs."
                          if any(word in str(error).lower() for word in ("token", "authorization", "api_key", "bearer"))
                          else str(error)[:600])


async def _apply(hass,agent_id,expected_hash,target,actor,message,restore_id=None,api_token=None):
    locks=hass.data[WRITE_LOCK_KEY]
    lock=locks.setdefault(agent_id,asyncio.Lock())
    async with lock:
        entry=_entry(hass,agent_id)
        current=snapshot_config(entry)
        if config_hash(current)!=expected_hash:
            raise RevisionConflict("Configuration changed since it was loaded. Reload and compare before saving.")
        coordinator=hass.data.get(DOMAIN,{}).get(agent_id)
        if coordinator is not None and getattr(coordinator.review, "status", "") in {"pending", "applying"}:
            raise RevisionConflict("Resolve or expire the active approval before changing this agent")
        history=_history(hass)
        # The caller already synchronized this entry before opening Studio.
        operation=await history.begin(agent_id,"restore" if restore_id else "save",expected_hash,target,actor,restore_id)
        hass.data.setdefault(INFLIGHT_KEY,set()).add(agent_id)
        try:
            # Keep all private and unknown config data/options, but replace only
            # known editable fields. Never mutate files under .storage directly.
            data={k:v for k,v in entry.data.items() if k not in EDITABLE_FIELDS}
            options={k:v for k,v in entry.options.items() if k not in EDITABLE_FIELDS}
            options.update(target)
            if api_token is not None:
                # The token is deliberately never part of `target`, revisions,
                # diffs, SQLite operations, downloads or browser export JSON.
                # Store replacement credentials in entry.data so options cannot
                # shadow the newly supplied credential.
                options.pop("api_token", None)
                data["api_token"] = api_token
                hass.data.get(f"{DOMAIN}_studio_model_catalog", {}).pop(agent_id, None)
            hass.config_entries.async_update_entry(entry, title=target.get("name",entry.title),
                                                   data=data, options=options)
            verified=snapshot_config(entry)
            if config_hash(verified)!=config_hash(target):
                raise RevisionConflict("Home Assistant did not persist the requested configuration")
            result=await history.complete(agent_id,operation,verified,actor,message,restore_id)
            return {"saved":True,**result}
        except Exception as exc:
            # Avoid writing provider error messages containing credential text
            # into the persistent SQLite operation journal.
            await history.fail(operation, ValueError("Credential update failed") if api_token is not None else exc)
            raise
        finally:
            hass.data[INFLIGHT_KEY].discard(agent_id)


def register_websocket_commands(hass: HomeAssistant):
    """Register once per integration domain, not once per agent."""
    if hass.data.get(f"{DOMAIN}_studio_ws_registered"):
        return
    for fn in (ws_studio_agents,ws_studio_get,ws_studio_template,ws_studio_models,ws_studio_info,ws_studio_render_validate,ws_studio_test_execute,ws_studio_delete,ws_studio_validate_new,ws_studio_validate,ws_studio_prompt_dependencies,ws_studio_apply,ws_studio_create,
               ws_studio_revision,ws_studio_draft_save,ws_studio_drafts,ws_studio_draft_get):
        websocket_api.async_register_command(hass,fn)
    hass.data[f"{DOMAIN}_studio_ws_registered"]=True


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/template"})
@websocket_api.async_response
async def ws_studio_template(hass, connection, msg):
    """Serve the same standalone JSON configuration used by import/export."""
    try:
        configuration = await hass.async_add_executor_job(load_default_agent)
        connection.send_result(msg["id"], {"configuration": configuration})
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/info"})
@websocket_api.async_response
async def ws_studio_info(hass, connection, msg):
    """Report the installed integration version from its actual manifest."""
    try:
        manifest = await hass.async_add_executor_job(
            lambda: json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))
        )
        connection.send_result(msg["id"], {"name": manifest.get("name", "EntityPilot"),
                                             "version": manifest.get("version", "unknown"),
                                             "homeassistant_core_version": HOME_ASSISTANT_CORE_VERSION})
    except Exception as exc:
        _reply_error(connection, msg, exc)


def _catalog_rows(models: list[ModelSpec]):
    """Present accurate per-million-token rates; never classify unknown as free."""
    rows = []
    for model in models:
        if not model.id or "text" not in model.input_modalities:
            continue
        # Structured JSON output is required by EntityPilot's completion contract.
        if "structured_outputs" not in model.supported:
            continue
        tier = "free" if model.free else "paid" if model.paid else "unknown"
        def rate(price: Decimal):
            return str(price * Decimal(1000000)) if price.is_finite() and price >= 0 and tier != "unknown" else None
        rows.append({"id":model.id,"name":model.name,"tier":tier,
                     "context_length":model.context_length,
                     "prompt_per_million":rate(model.prompt_price),
                     "completion_per_million":rate(model.completion_price),
                     "supported":sorted(model.supported)})
    return sorted(rows, key=lambda row: (row["name"].casefold(), row["id"]))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/models",
                                   vol.Optional("agent_id"): str,
                                   vol.Optional("api_token"): vol.All(str, vol.Length(min=5, max=2048))})
@websocket_api.async_response
async def ws_studio_models(hass, connection, msg):
    """Fetch structured-output model metadata, never returning the secret.

    A new agent uses its own typed API key. Existing agents can use their
    saved token or a newly typed replacement. Public model metadata alone is
    returned. Pending-key results are never cached.
    """
    try:
        supplied_token = msg.get("api_token")
        agent_id = msg.get("agent_id")
        if not supplied_token and not agent_id:
            raise ValueError("Enter this agent's OpenRouter API key first")
        if agent_id:
            entry = _entry(hass, agent_id)
            current = {**entry.data, **entry.options}
            base_url = current.get("base_url") or DEFAULT_BASE_URL
        else:
            current = {}
            base_url = DEFAULT_BASE_URL
        api_token = supplied_token or current.get("api_token")
        if not api_token:
            raise ValueError("The agent has no configured OpenRouter API key")
        cache = hass.data.setdefault(f"{DOMAIN}_studio_model_catalog", {})
        now = time.monotonic()
        cached = cache.get(agent_id) if agent_id and not supplied_token else None
        if cached and now - cached[0] < 300:
            rows = cached[1]
        else:
            client = OpenRouterClient(async_get_clientsession(hass), {
                "base_url": base_url, "api_token": api_token,
                "connect_timeout": 10, "response_timeout": 30,
                "max_retries": 0, "retry_delay": 0,
            })
            rows = _catalog_rows(await client.list_models())
            if agent_id and not supplied_token:
                cache[agent_id] = (now, rows)
        connection.send_result(msg["id"], {"models": rows, "source": "OpenRouter",
                                             "cached": bool(cached and now-cached[0] < 300)})
    except Exception:
        # OpenRouter may echo user-supplied credentials in transport errors.
        # Do not return raw provider exception text to a browser.
        connection.send_error(msg["id"], "model_catalog_failed",
                              "OpenRouter model lookup failed. Check this agent's API key and connectivity.")


async def _verify_selected_model(hass, configuration: dict, *, agent_id: str | None = None,
                                 api_token: str | None = None) -> None:
    """Fail closed when enabled generation options are unsupported by the model.

    Run this *server-side* for preview, save, new agents and drafts, not merely
    from the Studio table. The exact model ID and its declared supported_parameters
    are checked against OpenRouter metadata. Never expose an API credential in
    error messages or persistent configuration history.
    """
    model_id = configuration.get("model")
    required = required_capabilities(configuration.get("sampling") or {},
                                     configuration.get("reasoning", "off"))
    entry = _entry(hass, agent_id) if agent_id else None
    current = ({**entry.data, **entry.options} if entry else {})
    token = api_token or current.get("api_token")
    if not token:
        raise ValueError("An OpenRouter API Key is required to verify the selected model")
    cache = hass.data.setdefault(f"{DOMAIN}_studio_model_catalog", {})
    previous = cache.get(agent_id) if agent_id and not api_token else None
    timestamp = time.monotonic()
    if previous and timestamp - previous[0] < 300:
        rows = previous[1]
    else:
        client = OpenRouterClient(async_get_clientsession(hass), {
            "base_url": current.get("base_url") or DEFAULT_BASE_URL,
            "api_token": token,
            "connect_timeout": 10, "response_timeout": 30,
            "max_retries": 0, "retry_delay": 0,
        })
        try:
            rows = _catalog_rows(await client.list_models())
        except Exception as exc:
            _LOGGER.warning("OpenRouter capability verification failed (%s)", type(exc).__name__)
            raise ValueError("Cannot verify model capabilities with OpenRouter. Check connectivity and API Key; configuration was not saved") from None
        if agent_id and not api_token:
            cache[agent_id] = (timestamp, rows)
    selected = next((row for row in rows if row["id"] == model_id), None)
    if selected is None:
        raise ValueError(f"Selected model {model_id!r} is not listed as a structured-output text model by OpenRouter")
    missing = sorted(required - set(selected["supported"]))
    if missing:
        raise ValueError(f"Selected model {model_id!r} does not support enabled options: {', '.join(missing)}. Disable those options or select another model")


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/render_validate",
                                   vol.Optional("agent_id"): str,
                                   vol.Required("configuration"): dict,
                                   vol.Required("action_key"): str,
                                   vol.Required("response"): dict})
@websocket_api.async_response
async def ws_studio_render_validate(hass, connection, msg):
    """Administrator-only, strictly read-only preview of an unsaved action.

    Never calls a Home Assistant service and does not mutate SQLite.
    """
    try:
        # Only the action, sample response and schema are relevant to local
        # rendering. No model, API key, prompt, entity list or catalog lookup.
        configuration = msg["configuration"]
        # Agent identity is optional for a brand-new unsaved agent. For an
        # existing agent, tie the preview token to its live ConfigEntry so it
        # cannot be used after that entry is removed.
        scoped_agent = msg.get("agent_id")
        if scoped_agent:
            _entry(hass, scoped_agent)
        if not isinstance(configuration, dict):
            raise ValueError("Preview configuration must be an object")
        schema = ensure_system_fields(configuration.get("response_schema"))
        check_schema(schema)
        raw_policy = configuration.get("action_policy") or {}
        parameters = raw_policy.get("actions") if isinstance(raw_policy, dict) else None
        if not isinstance(parameters, dict):
            raise ValueError("The action list is required for local testing")
        definition = parameters.get(msg["action_key"])
        if not isinstance(definition, dict) or definition.get("type") != "template":
            raise ValueError("Choose a configured Jinja action")
        # An explicit fixed action/target is still required; user-edited
        # templates must never accept AI-provided dynamic service names.
        rendered = render_and_validate({**definition, "response_schema": schema},
                                       msg["response"])
        if rendered is None:
            result = {"valid": True, "skipped": True,
                      "explanation": "status=no_change: no action will be executed"}
        else:
            validate_homeassistant_service(hass, rendered)
            # Ask is permanently read-only. An unsaved Ask configuration cannot
            # obtain a live execution token even when its YAML is valid.
            preview_mode = raw_policy.get("mode")
            if preview_mode not in ("ask", "agent"):
                raise ValueError("Choose Ask or Agent to preview a template")
            result = {"valid": True, "skipped": False,
                      "rendered_action": rendered.as_dict(),
                      "note": "Preview only. No Home Assistant service executed."}
            if preview_mode == "agent":
                preview_id = uuid.uuid4().hex
                tokens = hass.data.setdefault(PREVIEW_KEY, {})
                timestamp = time.monotonic()
                for key, item in list(tokens.items()):
                    if item["expires"] <= timestamp:
                        tokens.pop(key, None)
                tokens[preview_id] = {"action": rendered, "user_id": _identity(connection),
                                      "agent_id": scoped_agent,
                                      "expires": timestamp + PREVIEW_TTL_SECONDS}
                result.update({"preview_id": preview_id,
                               "preview_expires_seconds": PREVIEW_TTL_SECONDS})
        connection.send_result(msg["id"], result)
    except Exception as exc:
        _reply_error(connection, msg, exc)




@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/test_execute",
                                   vol.Required("preview_id"): vol.All(str, vol.Length(min=32, max=32))})
@websocket_api.async_response
async def ws_studio_test_execute(hass, connection, msg):
    """One-time, admin-only execution of a recently validated action.

    The client cannot supply a different service/target/payload at execution
    time. Tokens expire in two minutes and are consumed before any await.
    """
    try:
        pending = hass.data.setdefault(PREVIEW_KEY, {}).pop(msg["preview_id"], None)
        if not pending or pending["expires"] < time.monotonic():
            raise ValueError("Action preview expired. Render and validate again")
        if pending["user_id"] != _identity(connection):
            raise PermissionError("Action preview belongs to another administrator")
        if pending.get("agent_id"):
            live = _entry(hass, pending["agent_id"])
            live_policy = validate_policy({**live.data, **live.options}.get("action_policy"))
            if live_policy["mode"] != "agent":
                raise PermissionError("Ask agents cannot execute actions")
        action = pending["action"]
        payload = validate_homeassistant_service(hass, action)
        domain, service = action.name.split(".", 1)
        context = Context(user_id=_identity(connection))
        await hass.services.async_call(domain, service, payload, blocking=True, context=context)
        if pending.get('agent_id'):
            try:
                from .evaluation_repository import EVALUATION_KEY
                evaluator = hass.data.get(EVALUATION_KEY)
                if evaluator is not None:
                    await evaluator.record_submitted(pending['agent_id'], 'test_' + msg['preview_id'],
                        [{'parameter':'Test Execution', 'kind':'template', 'entity_id':action.target,
                          'rendered_action':action.as_dict()}], [action.target])
            except Exception:
                _LOGGER.exception('Could not schedule test execution observation')
        _LOGGER.warning("Administrator %s test-executed %s for %s",
                        _identity(connection), action.name, action.target)
        hass.bus.async_fire(f"{DOMAIN}_test_execution", {
            "action": action.name, "target": action.target, "test": True}, context=context)
        state = hass.states.get(action.target)
        connection.send_result(msg["id"], {"executed": True,
            "action": action.name, "target": action.target,
            "state_after": state.state if state else None,
            "note": "Live test executed. The resulting state may take time to update."})
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/delete",
                                   vol.Required("agent_id"): str,
                                   vol.Required("expected_hash"): str,
                                   vol.Required("confirm_name"): str})
@websocket_api.async_response
async def ws_studio_delete(hass, connection, msg):
    """Remove the HA ConfigEntry; async_remove_entry owns scoped deep cleanup."""
    try:
        agent_id = msg["agent_id"]
        lock = hass.data[WRITE_LOCK_KEY].setdefault(agent_id, asyncio.Lock())
        async with lock:
            entry = _entry(hass, agent_id)
            if msg["confirm_name"] != entry.title:
                raise ValueError("Enter the exact current Agent Name to confirm deletion")
            if msg["expected_hash"] != config_hash(snapshot_config(entry)):
                raise RevisionConflict("Agent configuration changed. Reload before deleting")
            coordinator = hass.data.get(DOMAIN, {}).get(agent_id)
            if coordinator and coordinator.review.status in ("pending", "applying"):
                raise ValueError("Resolve pending approvals before deleting this agent")
            result = await hass.config_entries.async_remove(agent_id)
            if result is not True and result is not None:
                raise ValueError("Home Assistant could not remove this agent")
        connection.send_result(msg["id"], {"deleted": True, "agent_id": agent_id})
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/validate_new",
                                   vol.Required("configuration"): dict,
                                   vol.Optional("api_token"): vol.All(str, vol.Length(min=5, max=2048))})
@websocket_api.async_response
async def ws_studio_validate_new(hass, connection, msg):
    try:
        configuration = _validate(msg["configuration"])
        if not 2 <= len(configuration["name"].strip()) <= 100:
            raise ValueError("Agent name must contain 2–100 characters")
        await _verify_selected_model(hass, configuration, api_token=msg.get("api_token"))
        connection.send_result(msg["id"], {"valid": True, "config_hash":config_hash(configuration),
                                            "prompt_dependencies":prompt_dependency_report(
                                                configuration["prompt"],configuration.get("state_entities"),
                                                configuration.get("history_entities"))})
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/create",
                                   vol.Required("api_token"): vol.All(str, vol.Length(min=5, max=2048)),
                                   vol.Required("configuration"): dict})
@websocket_api.async_response
async def ws_studio_create(hass, connection, msg):
    """Create an agent with the Studio's exact validated export format."""
    try:
        configuration = _validate(msg["configuration"])
        if not 2 <= len(configuration["name"].strip()) <= 100:
            raise ValueError("Agent name must contain 2–100 characters")
        await _verify_selected_model(hass, configuration, api_token=msg["api_token"])
        result = await hass.config_entries.flow.async_init(
            DOMAIN,
            context={"source": "studio"},
            data={"configuration": configuration, "api_token": msg["api_token"]},
        )
        if result["type"] != "create_entry":
            raise ValueError(f"Could not create agent: {result.get('reason', result['type'])}")
        created = result["result"]
        connection.send_result(msg["id"], {"created":True,"agent_id":created.entry_id,
                                            "name":configuration["name"]})
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/agents"})
@websocket_api.async_response
async def ws_studio_agents(hass,connection,msg):
    try:
        entries=[e for e in hass.config_entries.async_entries(DOMAIN)]
        connection.send_result(msg["id"],{"agents":[{"agent_id":e.entry_id,"name":e.title} for e in entries]})
    except Exception as exc:
        _reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/get",vol.Required("agent_id"):str})
@websocket_api.async_response
async def ws_studio_get(hass,connection,msg):
    try:connection.send_result(msg["id"],await _status(hass,msg["agent_id"]))
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/prompt_dependencies",
                                   vol.Required("prompt"): str,
                                   vol.Optional("state_entities", default=[]): [str],
                                   vol.Optional("history_entities", default=[]): [str]})
@websocket_api.async_response
async def ws_studio_prompt_dependencies(hass, connection, msg):
    """Static analysis only. No Jinja execution or access to entity states."""
    try:
        if len(msg["prompt"]) > 200_000:
            raise ValueError("Prompt is too long to analyze")
        connection.send_result(msg["id"], prompt_dependency_report(
            msg["prompt"], msg["state_entities"], msg["history_entities"]))
    except Exception as exc:
        _reply_error(connection, msg, exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/validate",vol.Required("agent_id"):str,
                                   vol.Required("configuration"):dict,
                                   vol.Optional("api_token"):vol.All(str,vol.Length(min=5,max=2048))})
@websocket_api.async_response
async def ws_studio_validate(hass,connection,msg):
    try:
        entry=_entry(hass,msg["agent_id"])
        current=snapshot_config(entry)
        candidate=_merge(current,msg["configuration"])
        await _verify_selected_model(hass, candidate, agent_id=msg["agent_id"], api_token=msg.get("api_token"))
        connection.send_result(msg["id"],{"valid":True,"changes":_diff(current,candidate),"config_hash":config_hash(candidate),"prompt_dependencies":prompt_dependency_report(candidate["prompt"],candidate.get("state_entities"),candidate.get("history_entities"))})
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/apply",vol.Required("agent_id"):str,
                                   vol.Required("expected_hash"):str,vol.Required("configuration"):dict,
                                   vol.Optional("message",default="Configuration updated in Studio"):str,
                                   vol.Optional("restore_revision_id"):str,
                                   vol.Optional("api_token"):vol.All(str, vol.Length(min=5,max=2048))})
@websocket_api.async_response
async def ws_studio_apply(hass,connection,msg):
    try:
        agent_id=msg["agent_id"]
        _entry(hass,agent_id)
        current=snapshot_config(_entry(hass,agent_id))
        restored_from=msg.get("restore_revision_id")
        if restored_from:
            row=await _history(hass).revision(agent_id,restored_from)
            if row["snapshot"]!=msg["configuration"]:
                raise ValueError("Restore content must match the selected immutable revision")
            # Restore exactly the historical non-secret configuration, rather
            # than merging removed keys back in from today's active settings.
            target=_validate(row["snapshot"])
        else:
            target=_merge(current,msg["configuration"])
        replacement = msg.get("api_token")
        await _verify_selected_model(hass, target, agent_id=agent_id, api_token=replacement)
        result=await _apply(hass,agent_id,msg["expected_hash"],target,_identity(connection),
                            msg["message"][:200],restored_from,replacement)
        connection.send_result(msg["id"],result)
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/revision",vol.Required("agent_id"):str,
                                   vol.Required("revision_id"):str})
@websocket_api.async_response
async def ws_studio_revision(hass,connection,msg):
    try:
        _entry(hass,msg["agent_id"])
        connection.send_result(msg["id"],await _history(hass).revision(msg["agent_id"],msg["revision_id"]))
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/drafts",vol.Required("agent_id"):str})
@websocket_api.async_response
async def ws_studio_drafts(hass,connection,msg):
    try:
        _entry(hass,msg["agent_id"])
        connection.send_result(msg["id"],{"drafts":await _history(hass).list_drafts(msg["agent_id"],_identity(connection))})
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/draft_get",vol.Required("agent_id"):str,
                                   vol.Required("draft_id"):str})
@websocket_api.async_response
async def ws_studio_draft_get(hass,connection,msg):
    try:
        _entry(hass,msg["agent_id"])
        connection.send_result(msg["id"],await _history(hass).read_draft(msg["agent_id"],msg["draft_id"],_identity(connection)))
    except Exception as exc:_reply_error(connection,msg,exc)


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/studio/draft_save",vol.Required("agent_id"):str,
                                   vol.Required("expected_hash"):str,vol.Required("configuration"):dict,
                                   vol.Optional("draft_id"):str})
@websocket_api.async_response
async def ws_studio_draft_save(hass,connection,msg):
    try:
        entry=_entry(hass,msg["agent_id"])
        current=snapshot_config(entry)
        candidate=_merge(current,msg["configuration"])
        await _verify_selected_model(hass, candidate, agent_id=msg["agent_id"])
        draft_id=await _history(hass).save_draft(msg["agent_id"],msg["expected_hash"],candidate,
                                                    _identity(connection),msg.get("draft_id"))
        connection.send_result(msg["id"],{"draft_id":draft_id})
    except Exception as exc:_reply_error(connection,msg,exc)
