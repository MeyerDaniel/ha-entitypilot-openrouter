"""EntityPilot configuration: guided creation and section-based options editing."""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

import voluptuous as vol
import yaml
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import callback
from homeassistant.helpers import selector
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import (
    DEFAULT_BASE_URL, DEFAULT_CONNECT_TIMEOUT, DEFAULT_RESPONSE_TIMEOUT,
    DEFAULT_RETRIES, DEFAULT_RETRY_DELAY, DEFAULT_HISTORY_WINDOW,
    DEFAULT_TEMPERATURE, DEFAULT_TOP_P, DEFAULT_TOP_K,
    DEFAULT_REASONING_EFFORT, DOMAIN, MODEL_LIST_MODES, PRICING_FILTERS,
    REASONING_OPTIONS, REQUIRED_ENTRY_VERSION,
)
from .help_links import flow_description_placeholders
from .model_catalog import eligible_models, model_label, rank_models
from .openrouter_client import OpenRouterClient, OpenRouterError
from .response_contract import ContractError, check_schema
from .approval import ApprovalError, validate_policy, validate_policy_schema, policy_as_action_list, policy_from_action_list
from .time_windows import WindowError, resolve_window
from .run_repository import DEFAULT_RETENTION_DAYS, MAX_RETENTION_DAYS, check_retention_days

_LOGGER = logging.getLogger(__name__)


class Wizard:
    """Ordered creation/editing flow without a back-navigation control."""

    _settings: dict[str, Any]
    _is_edit: bool

    def _required(self, name: str, value: Any = None):
        if value is not None:
            return vol.Required(name, default=value)
        return vol.Required(name)

    def _optional(self, name: str, value: Any = None):
        if value is not None:
            return vol.Optional(name, default=value)
        return vol.Optional(name)

    def _form(self, step_id: str, fields: dict, errors: dict | None = None):
        return self.async_show_form(
            step_id=step_id, errors=errors or {}, data_schema=vol.Schema(fields),
            description_placeholders=flow_description_placeholders(step_id),
        )

    def _client(self) -> OpenRouterClient:
        # Avoid delaying setup for multiple retry attempts when validating the key.
        return OpenRouterClient(
            async_get_clientsession(self.hass),
            {
                "base_url": self._settings["base_url"],
                "api_token": self._settings["api_token"],
                "connect_timeout": DEFAULT_CONNECT_TIMEOUT,
                "response_timeout": DEFAULT_RESPONSE_TIMEOUT,
                "max_retries": 0,
                "retry_delay": 0,
            },
        )

    async def _finish(self):
        raise NotImplementedError

    async def _next(self, step):
        if self._is_edit:
            return await self._finish()
        return await step()

    async def async_step_user(self, user_input: dict | None = None):
        errors: dict[str, str] = {}
        if user_input is not None:
            self._settings.update(user_input)
            try:
                await self._client().get_key()
            except OpenRouterError as exc:
                _LOGGER.debug("OpenRouter connection failed: %s", exc)
                errors["base"] = "cannot_connect"
            else:
                return await self._next(self.async_step_current_states)
        s = self._settings
        return self._form("user", {
            self._required("name", s.get("name")): str,
            self._required("base_url", s.get("base_url", DEFAULT_BASE_URL)): str,
            self._required("api_token", s.get("api_token")):
                selector.TextSelector(selector.TextSelectorConfig(
                    type=selector.TextSelectorType.PASSWORD,
                )),
        }, errors)

    async def async_step_current_states(self, user_input: dict | None = None):
        if user_input is not None:
            self._settings["state_entities"] = user_input.get("state_entities") or []
            return await self._next(self.async_step_history_entities)
        return self._form("current_states", {
            self._optional("state_entities", self._settings.get("state_entities", [])):
                selector.EntitySelector(selector.EntitySelectorConfig(multiple=True)),
        })

    async def async_step_history_entities(self, user_input: dict | None = None):
        errors: dict[str, str] = {}
        if user_input is not None:
            history_entities = user_input.get("history_entities") or []
            self._settings["history_entities"] = history_entities
            if not (history_entities or self._settings.get("state_entities")):
                errors["base"] = "no_entities"
            elif history_entities:
                return await self._next(self.async_step_history_window)
            else:
                # No Recorder query, so neither a history field nor a history
                # window is necessary; discard stale options from older setups.
                self._settings.pop("history_window", None)
                return await self._next(self.async_step_prompt)
        return self._form("history_entities", {
            self._optional("history_entities", self._settings.get("history_entities", [])):
                selector.EntitySelector(selector.EntitySelectorConfig(multiple=True)),
        }, errors)

    async def async_step_history_window(self, user_input: dict | None = None):
        if not self._settings.get("history_entities"):
            self._settings.pop("history_window", None)
            return await self._next(self.async_step_prompt)
        errors: dict[str, str] = {}
        if user_input is not None:
            expression = (user_input.get("history_window") or "").strip()
            try:
                resolve_window(
                    expression,
                    now=datetime.now(timezone.utc),
                    timezone_name=self.hass.config.time_zone,
                )
            except (ValueError, WindowError) as exc:
                _LOGGER.debug("Invalid Recorder window: %s", exc)
                errors["history_window"] = "invalid_window"
            else:
                self._settings["history_window"] = expression
                return await self._next(self.async_step_prompt)
        return self._form("history_window", {
            self._required("history_window", self._settings.get("history_window") or DEFAULT_HISTORY_WINDOW):
                selector.TextSelector(selector.TextSelectorConfig()),
        }, errors)

    async def async_step_prompt(self, user_input: dict | None = None):
        errors: dict[str, str] = {}
        if user_input is not None:
            prompt = (user_input.get("prompt") or "").strip()
            if not prompt:
                errors["prompt"] = "required_field"
            else:
                self._settings["prompt"] = prompt
                return await self._next(self.async_step_response_format)
        return self._form("prompt", {
            self._optional("prompt", self._settings.get("prompt")):
                selector.TextSelector(selector.TextSelectorConfig(multiline=True)),
        }, errors)

    async def async_step_response_format(self, user_input: dict | None = None):
        errors: dict[str, str] = {}
        schema = self._settings.get("response_schema")
        raw = json.dumps(schema, indent=2, ensure_ascii=False) if schema is not None else ""
        if user_input is not None:
            raw = user_input.get("response_format") or ""
            try:
                parsed = json.loads(raw)
                check_schema(parsed)
            except (ValueError, json.JSONDecodeError, ContractError) as exc:
                _LOGGER.debug("Bad JSON schema: %s", exc)
                errors["response_format"] = "invalid_schema"
            else:
                self._settings["response_schema"] = parsed
                return await self._next(self.async_step_generation)
        return self._form("response_format", {
            self._optional("response_format", raw):
                selector.TextSelector(selector.TextSelectorConfig(multiline=True)),
        }, errors)

    async def async_step_generation(self, user_input: dict | None = None):
        s = self._settings
        sampling = s.get("sampling") or {}
        values = s.get("generation_values") or {}
        if user_input is not None:
            # Remember slider values even when their Include switches are OFF.
            # Only `sampling` / `reasoning` govern the provider request.
            self._settings["generation_values"] = {
                "temperature": float(user_input.get("temperature", DEFAULT_TEMPERATURE)),
                "top_p": float(user_input.get("top_p", DEFAULT_TOP_P)),
                "top_k": int(user_input.get("top_k", DEFAULT_TOP_K)),
                "reasoning": user_input.get("reasoning", DEFAULT_REASONING_EFFORT),
            }
            self._settings["sampling"] = {
                "temperature": float(user_input["temperature"])
                if user_input.get("temperature_enabled", False) else None,
                "top_p": float(user_input["top_p"])
                if user_input.get("top_p_enabled", False) else None,
                "top_k": int(user_input["top_k"])
                if user_input.get("top_k_enabled", False) else None,
            }
            self._settings["reasoning"] = (
                user_input.get("reasoning", DEFAULT_REASONING_EFFORT)
                if user_input.get("reasoning_enabled", False) else "off"
            )
            return await self._next(self.async_step_model_filters)

        def slider(minimum: float, maximum: float, step: float):
            return selector.NumberSelector(selector.NumberSelectorConfig(
                min=minimum, max=maximum, step=step,
                mode=selector.NumberSelectorMode.SLIDER,
            ))

        reasoning_value = s.get("reasoning", "off")
        return self._form("generation", {
            self._required("temperature_enabled", sampling.get("temperature") is not None):
                selector.BooleanSelector(),
            self._required("temperature", values.get("temperature", sampling.get("temperature") if sampling.get("temperature") is not None else DEFAULT_TEMPERATURE)):
                slider(0, 2, 0.05),
            self._required("top_p_enabled", sampling.get("top_p") is not None):
                selector.BooleanSelector(),
            self._required("top_p", values.get("top_p", sampling.get("top_p") if sampling.get("top_p") is not None else DEFAULT_TOP_P)):
                slider(0, 1, 0.05),
            self._required("top_k_enabled", sampling.get("top_k") is not None):
                selector.BooleanSelector(),
            self._required("top_k", values.get("top_k", sampling.get("top_k") if sampling.get("top_k") is not None else DEFAULT_TOP_K)):
                slider(1, 100, 1),
            self._required("reasoning_enabled", reasoning_value not in (None, "", "off")):
                selector.BooleanSelector(),
            self._required("reasoning", values.get("reasoning", reasoning_value if reasoning_value not in (None, "", "off") else DEFAULT_REASONING_EFFORT)):
                selector.SelectSelector(selector.SelectSelectorConfig(
                    options=[item for item in REASONING_OPTIONS if item != "off"],
                    mode=selector.SelectSelectorMode.DROPDOWN,
                )),
        })

    async def async_step_model_filters(self, user_input: dict | None = None):
        if user_input is not None:
            self._settings.update(user_input)
            return await self._next(self.async_step_model)
        s = self._settings
        return self._form("model_filters", {
            self._required("pricing", s.get("pricing", "all")):
                selector.SelectSelector(selector.SelectSelectorConfig(
                    options=list(PRICING_FILTERS),
                    mode=selector.SelectSelectorMode.DROPDOWN,
                )),
            self._required("model_list", s.get("model_list", "top10")):
                selector.SelectSelector(selector.SelectSelectorConfig(
                    options=list(MODEL_LIST_MODES),
                    mode=selector.SelectSelectorMode.DROPDOWN,
                )),
        })

    async def async_step_model(self, user_input: dict | None = None):
        errors: dict[str, str] = {}
        try:
            catalog = await self._client().list_models()
            candidates = eligible_models(
                catalog,
                pricing=self._settings.get("pricing", "all"),
                sampling=self._settings.get("sampling", {}),
                reasoning=self._settings.get("reasoning", "off"),
            )
            if self._settings.get("model_list") == "top10":
                candidates = rank_models(candidates, await self._client().model_rankings())
        except (OpenRouterError, ValueError) as exc:
            _LOGGER.warning("OpenRouter model catalog unavailable: %s", exc)
            return self._form("model", {}, {"base": "cannot_connect"})
        if not candidates:
            return self._form("model", {}, {"base": "no_models"})
        by_id = {model.id: model for model in candidates}
        if user_input is not None:
            model_id = user_input.get("model")
            if model_id not in by_id:
                errors["model"] = "invalid_model"
            else:
                self._settings["model"] = model_id
                self._settings["model_context_length"] = by_id[model_id].context_length
                return await self._next(self.async_step_review)
        saved = self._settings.get("model")
        return self._form("model", {
            self._optional("model", saved if saved in by_id else None):
                selector.SelectSelector(selector.SelectSelectorConfig(
                    options=[{"value": m.id, "label": model_label(m)} for m in candidates],
                    mode=selector.SelectSelectorMode.DROPDOWN,
                )),
        }, errors)

    async def async_step_review(self, user_input: dict | None = None):
        """Configure the same canonical Ask/Agent action policy as Studio."""
        errors = {}
        previous = self._settings.get("action_policy") or {"mode": "ask", "actions": {}}
        try:
            normalized = validate_policy(previous)
        except ApprovalError:
            normalized = {"mode": "ask", "actions": {}}
        mode = normalized["mode"]
        approval = normalized.get("approval", "human")
        stored_minutes = normalized.get("expires_minutes", 1440)
        default_hours = max(1, min(168, (stored_minutes + 59) // 60))
        hours = default_hours
        actions = policy_as_action_list(normalized)
        raw = yaml.safe_dump(actions, sort_keys=False, allow_unicode=True) if actions else ""
        if user_input is not None:
            mode = user_input.get("agent_mode", mode)
            approval = user_input.get("approval_process", approval)
            hours = user_input.get("approval_timeout_hours", default_hours)
            raw = user_input.get("validation_actions") or ""
            if isinstance(hours, bool) or not isinstance(hours, (int, float)) or not 1 <= hours <= 168 or int(hours) != hours:
                errors["approval_timeout_hours"] = "invalid_approval_timeout"
                hours = default_hours
            else:
                try:
                    parsed = yaml.safe_load(raw) if raw.strip() else []
                    timeout_minutes = int(hours) * 60
                    if self._is_edit and stored_minutes % 60 and int(hours) == default_hours:
                        timeout_minutes = stored_minutes
                    policy = policy_from_action_list(parsed, mode=mode,
                        approval=approval if mode == "agent" else None,
                        expires_minutes=timeout_minutes)
                    validate_policy_schema(self._settings.get("response_schema"), policy)
                except (yaml.YAMLError, ApprovalError) as exc:
                    _LOGGER.debug("Invalid action policy: %s", exc)
                    errors["validation_actions"] = "invalid_action_policy"
                else:
                    retention_days = self._settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS)
                    if mode == "agent" and approval == "human" and retention_days * 1440 < policy["expires_minutes"]:
                        errors["approval_timeout_hours"] = "retention_shorter_than_approval"
                    else:
                        self._settings["action_policy"] = policy
                        return await self._next(self.async_step_execution)
        return self._form("review", {
            self._required("agent_mode", mode):
                selector.SelectSelector(selector.SelectSelectorConfig(options=[
                    {"value": "ask", "label": "Ask — Recommendations Only"},
                    {"value": "agent", "label": "Agent — Validated Actions"}],
                    mode=selector.SelectSelectorMode.DROPDOWN)),
            self._required("approval_process", approval):
                selector.SelectSelector(selector.SelectSelectorConfig(options=[
                    {"value": "human", "label": "Human Approval"},
                    {"value": "none", "label": "No Approval — Automatic Execution"}],
                    mode=selector.SelectSelectorMode.DROPDOWN)),
            self._required("approval_timeout_hours", hours):
                selector.NumberSelector(selector.NumberSelectorConfig(
                    min=1, max=168, step=1, mode=selector.NumberSelectorMode.BOX)),
            self._optional("validation_actions", raw):
                selector.TextSelector(selector.TextSelectorConfig(multiline=True)),
        }, errors)

    async def async_step_execution(self, user_input: dict | None = None):
        if user_input is not None:
            self._settings.update(user_input)
            # A final guard, including older entries edited through options.
            if not (self._settings.get("state_entities") or self._settings.get("history_entities")):
                return await self.async_step_history_entities({"history_entities": []})
            return await self._next(self.async_step_run_history)
        s = self._settings

        def seconds(minimum: int, maximum: int):
            return selector.NumberSelector(selector.NumberSelectorConfig(
                min=minimum, max=maximum, step=1,
                mode=selector.NumberSelectorMode.BOX,
            ))

        return self._form("execution", {
            self._required("connect_timeout", s.get("connect_timeout", DEFAULT_CONNECT_TIMEOUT)):
                seconds(1, 120),
            self._required("response_timeout", s.get("response_timeout", DEFAULT_RESPONSE_TIMEOUT)):
                seconds(5, 900),
            self._required("max_retries", s.get("max_retries", DEFAULT_RETRIES)):
                seconds(0, 5),
            self._required("retry_delay", s.get("retry_delay", DEFAULT_RETRY_DELAY)):
                seconds(0, 30),
        })


    async def async_step_run_history(self, user_input: dict | None = None):
        """Separate run retention from the existing approval expiry policy."""
        saved = self._settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS)
        errors = {}
        if user_input is not None:
            try:
                days = check_retention_days(user_input.get("run_history_retention_days"))
                policy = validate_policy(self._settings.get("action_policy"))
                if policy["mode"] == "agent" and policy["approval"] == "human" and days * 1440 < policy["expires_minutes"]:
                    errors["run_history_retention_days"] = "shorter_than_approval"
                else:
                    self._settings["run_history_retention_days"] = days
                    return await self._finish()
            except (ValueError, TypeError):
                errors["run_history_retention_days"] = "invalid_retention"
        return self._form("run_history", {
            self._required("run_history_retention_days", saved):
                selector.NumberSelector(selector.NumberSelectorConfig(
                    min=1, max=MAX_RETENTION_DAYS, step=1, mode=selector.NumberSelectorMode.BOX,
                )),
        }, errors)


class EntityPilotOpenRouterConfigFlow(Wizard, config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = REQUIRED_ENTRY_VERSION

    def __init__(self):
        self._settings = {}
        self._is_edit = False

    async def _finish(self):
        unique = self._settings["name"].strip().casefold()
        await self.async_set_unique_id(unique)
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title=self._settings["name"], data=self._settings)

    async def async_step_studio(self, user_input: dict | None = None):
        """Create a fully configured agent via the standard Home Assistant flow.

        Studio supplies a credential-free import/export snapshot and a separate
        per-agent OpenRouter API key. Neither is inherited from another agent.
        """
        if not user_input:
            return self.async_abort(reason="invalid_studio_configuration")
        from .config_studio import _validate
        try:
            configuration = _validate(user_input.get("configuration"))
            if not 2 <= len(configuration["name"].strip()) <= 100:
                raise ValueError("Agent name must contain 2–100 characters")
            api_token = user_input.get("api_token")
            if not isinstance(api_token, str) or not 5 <= len(api_token.strip()) <= 2048:
                raise ValueError("OpenRouter API key required")
            # Credentials belong exclusively to the new HA Config Entry, not the
            # Studio JSON snapshot. Never reuse another agent's token implicitly.
            self._settings = {**configuration, "base_url": DEFAULT_BASE_URL,
                              "api_token": api_token.strip()}
        except (TypeError, ValueError, ApprovalError, ContractError):
            return self.async_abort(reason="invalid_studio_configuration")
        return await self._finish()

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry):
        return EntityPilotOpenRouterOptionsFlow(config_entry)


class EntityPilotOpenRouterOptionsFlow(Wizard, config_entries.OptionsFlow):
    def __init__(self, config_entry: ConfigEntry):
        self._entry = config_entry
        self._settings = {**config_entry.data, **config_entry.options}
        self._is_edit = True

    async def async_step_init(self, user_input: dict | None = None):
        return self.async_show_menu(step_id="init", menu_options=[
            "connection", "current_states", "history_entities", "history_window", "prompt",
            "response_format", "generation", "model_filters", "model", "review", "execution", "run_history",
        ])

    async def _finish(self):
        """Options pages return directly to menu, never require walking every step."""
        if not (self._settings.get("state_entities") or self._settings.get("history_entities")):
            return await self.async_step_history_entities({"history_entities": []})
        if self._settings["name"] != self._entry.title:
            self.hass.config_entries.async_update_entry(self._entry, title=self._settings["name"])
        return self.async_create_entry(title="", data=self._settings)

    async def async_step_connection(self, user_input: dict | None = None):
        return await self.async_step_user(user_input)




