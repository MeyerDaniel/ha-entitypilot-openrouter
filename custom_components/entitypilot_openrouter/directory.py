"""Native, integration-owned assistant directories and selectors.

The legacy heating selector and room mapping are retained for compatibility.
The generic selector lists all loaded EntityPilot agent entries independently of
rooms, making multiple assistants per room selectable without ambiguity.
"""
from __future__ import annotations

import asyncio
import logging
import re
from collections import Counter

from homeassistant.components.select import SelectEntity
from homeassistant.components.sensor import SensorEntity
from homeassistant.const import MATCH_ALL
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entity_component import DATA_INSTANCES
from homeassistant.helpers.restore_state import RestoreEntity

from .credential_display import mask_api_token
from .const import DOMAIN
from .approval import ApprovalError, validate_policy

_LOGGER = logging.getLogger(__name__)
DIRECTORY_DATA_KEY = f"{DOMAIN}_directory_manager"
DIRECTORY_ENTITY = "sensor.entitypilot_openrouter_directory"
SELECT_ENTITY = "select.entitypilot_openrouter_active_assistant"
ALL_SELECT_ENTITY = "select.entitypilot_openrouter_active_agent"
CONTROLLER_RE = re.compile(
    r"^sensor\.(?P<room>[a-z0-9_]+)_heating_controller_(?P=room)_heating_configuration$"
)

# Maps the coordinator's stable sensor suffixes to EntityPilot system unique IDs.
SYSTEM_KEYS = (
    "status", "last_execution", "last_success", "error", "response_debug",
    "model", "history_records", "input_tokens", "output_tokens",
    "budget_remaining", "request_cost", "review_status", "pending_change_count",
)


def _safe_agent_configuration(settings: dict) -> dict:
    """Expose only display-safe configuration. Never publish prompts/API secrets."""
    try:
        policy = validate_policy(settings.get("action_policy"))
        sampling = settings.get("sampling") or {}
        if not isinstance(sampling, dict):
            sampling = {}
        parameters = {
            key: {
                field: definition[field]
                for field in ("entity_id", "type", "min", "max", "max_delta",
                              "min_length", "max_length", "pattern", "allowed_values",
                              "allow", "data_constraints")
                if field in definition
            }
            for key, definition in policy["actions"].items()
        }
        return {
            "model": settings.get("model", ""),
            "api_key_hint": mask_api_token(settings.get("api_token")),
            "sampling": {
                key: value for key, value in sampling.items()
                if key in ("temperature", "top_p", "top_k") and value is not None
            },
            "reasoning": settings.get("reasoning", "off") or "off",
            "capture_request": bool(settings.get("capture_request", False)),
            "action_policy": {"mode": policy["mode"], "approval": policy.get("approval"), "actions": parameters},
        }
    except ApprovalError:
        # Never claim autonomy if the policy itself cannot be validated.
        return {"model": settings.get("model", ""), "sampling": {},
                "reasoning": "unavailable", "action_policy": {"mode": "invalid", "approval": None, "actions": {}}}


def room_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(value).casefold()).strip("_")


def _room_match(title: str, available_rooms: set[str]) -> str | None:
    tokens = room_key(title)
    matches = [
        room for room in available_rooms
        if tokens == room or tokens.startswith(room + "_")
        or tokens.endswith("_" + room) or ("_" + room + "_") in ("_" + tokens + "_")
    ]
    return max(matches, key=len) if matches else None


def _all_labels(records: list[tuple[str, str]]) -> dict[str, str]:
    """Build deterministic display labels with distinct IDs for duplicate names."""
    counts = Counter(name.casefold().strip() for _entry, name in records)
    labels = {}
    for entry_id, name in sorted(records, key=lambda row: (row[1].casefold(), row[0])):
        title = (name.strip() or "Unnamed assistant")[:225]
        label = f"{title} · {entry_id[-8:]}" if counts[name.casefold().strip()] > 1 else title
        # The final ID suffix is always unique even for two very long same-name entries.
        if label in labels:
            label = f"{title[:200]} · {entry_id}"
        labels[label] = entry_id
    return labels


class AssistantDirectoryManager:
    """Track all assistants independently of individual config-entry lifecycles."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._lock = asyncio.Lock()
        self.sensor: DirectorySensor | None = None
        self.selector: AssistantSelect | None = None  # legacy heating selector
        self.all_selector: AllAssistantSelect | None = None
        self.selected_entry_id: str | None = None
        self.all_selected_entry_id: str | None = None
        self.entries: dict[str, str] = {}  # legacy room -> config entry
        self.reviews: dict[str, str] = {}
        self.devices: dict[str, str] = {}
        self.selection_keys: dict[str, str] = {}
        self.entry_labels: dict[str, str] = {}
        self.assistants: dict[str, dict] = {}
        self.ambiguous_rooms: list[str] = []
        self.all_entries: dict[str, str] = {}  # label -> config entry, all loaded
        self.all_entry_labels: dict[str, str] = {}  # config entry -> label
        self._unsubs: list = []

    async def async_activate(self) -> None:
        async with self._lock:
            if self.sensor is not None:
                self.refresh()
                return
            components = self.hass.data.get(DATA_INSTANCES, {})
            if "sensor" not in components or "select" not in components:
                raise RuntimeError("Sensor and Select components must load before the directory")

            self.refresh()
            self.sensor = DirectorySensor(self)
            self.selector = AssistantSelect(self)
            self.all_selector = AllAssistantSelect(self)
            try:
                await components["sensor"].async_add_entities([self.sensor])
                await components["select"].async_add_entities([self.selector, self.all_selector])
            except Exception:
                for entity in (self.all_selector, self.selector, self.sensor):
                    if entity and entity.hass:
                        await entity.async_remove()
                self.sensor = None
                self.selector = None
                self.all_selector = None
                raise

            self._unsubs = [
                self.hass.bus.async_listen("entity_registry_updated", self._refresh_event),
                self.hass.bus.async_listen("device_registry_updated", self._refresh_event),
                self.hass.bus.async_listen("state_changed", self._controller_state_event),
            ]
            self.refresh()

    @callback
    def _refresh_event(self, event) -> None:
        self.refresh()

    @callback
    def _controller_state_event(self, event) -> None:
        if CONTROLLER_RE.fullmatch(event.data.get("entity_id", "")):
            self.refresh()

    @callback
    def refresh(self) -> None:
        registry = er.async_get(self.hass)
        registered = registry.entities
        rooms = {
            match.group("room")
            for entity_id in self.hass.states.async_entity_ids("sensor")
            if (match := CONTROLLER_RE.fullmatch(entity_id))
        }
        rooms.update(
            match.group("room")
            for entity_id in registered
            if (match := CONTROLLER_RE.fullmatch(entity_id))
        )

        room_records: list[tuple[str, str, str, str, str, bool]] = []
        all_assistants: dict[str, dict] = {}
        coordinators = self.hass.data.get(DOMAIN, {})
        for entry_id, coordinator in coordinators.items():
            entry = coordinator.entry
            settings = {**entry.data, **entry.options}
            explicit = room_key(settings.get("room") or "")
            room = explicit or _room_match(entry.title, rooms)
            if not room and not rooms:
                room = room_key(entry.title)

            # Use the entity registry's stable unique IDs: no guessed entity_id.
            identifiers = {
                key: registry.async_get_entity_id("sensor", DOMAIN, f"{entry_id}_{key}") or ""
                for key in SYSTEM_KEYS
            }
            review = identifiers["review_status"]
            device = ""
            if review:
                reg_entity = registry.async_get(review)
                if reg_entity:
                    device = reg_entity.device_id or ""
            all_assistants[entry_id] = {
                "name": entry.title,
                "room": room or "",  # legacy, non-unique inferred heating room
                "configured_room": explicit,
                "review_entity": review,
                "device_id": device,
                "configuration": _safe_agent_configuration(settings),
                "entities": identifiers,
            }
            if room:
                room_records.append((room, entry.title, entry_id, review, device, bool(explicit)))

        # Keep original heating semantics; a duplicate room is never routed
        # arbitrarily into the legacy Heating Control Center.
        duplicates = {r for r, count in Counter(rec[0] for rec in room_records).items() if count > 1}
        self.ambiguous_rooms = sorted(duplicates)
        entries: dict[str, str] = {}
        reviews: dict[str, str] = {}
        devices: dict[str, str] = {}
        selection_keys: dict[str, str] = {}
        entry_labels: dict[str, str] = {}
        for room, name, entry_id, review, device, explicit in sorted(room_records):
            if room in duplicates:
                continue
            label = room.replace("_", " ").title()
            entries[room] = entry_id
            reviews[room] = review
            devices[room] = device
            selection_keys[label] = room
            entry_labels[entry_id] = label

        self.entries = entries
        self.reviews = reviews
        self.devices = devices
        self.selection_keys = selection_keys
        self.entry_labels = entry_labels
        self.assistants = all_assistants
        self.all_entries = _all_labels([(entry_id, data["name"]) for entry_id, data in all_assistants.items()])
        self.all_entry_labels = {entry_id: label for label, entry_id in self.all_entries.items()}
        if self.selected_entry_id not in entry_labels:
            self.selected_entry_id = next(iter(entry_labels), None)
        if self.all_selected_entry_id not in all_assistants:
            self.all_selected_entry_id = next(iter(self.all_entry_labels), None)
        for entity in (self.sensor, self.selector, self.all_selector):
            if entity is not None and entity.hass is not None:
                entity.async_write_ha_state()

    async def async_deactivate_if_empty(self) -> bool:
        async with self._lock:
            if self.hass.data.get(DOMAIN):
                self.refresh()
                return False
            for unsubscribe in self._unsubs:
                unsubscribe()
            self._unsubs.clear()
            for entity in (self.all_selector, self.selector, self.sensor):
                if entity is not None and entity.hass is not None:
                    await entity.async_remove()
            self.sensor = None
            self.selector = None
            self.all_selector = None
            return True


class DirectorySensor(SensorEntity):
    # This is an ephemeral UI index, not historical data. Its rich live metadata
    # can exceed Recorder's 16 KiB attribute limit with several configured agents.
    # Do not change extra_state_attributes: dashboards consume the live mapping.
    _unrecorded_attributes = frozenset({MATCH_ALL})
    _attr_name = "EntityPilot for OpenRouter Directory"
    _attr_unique_id = "entitypilot_openrouter_global_directory_v1"
    _attr_icon = "mdi:folder-account-outline"
    _attr_should_poll = False

    def __init__(self, manager: AssistantDirectoryManager) -> None:
        self.entity_id = DIRECTORY_ENTITY
        self.manager = manager

    @property
    def native_value(self) -> int:
        return len(self.manager.assistants)

    @property
    def extra_state_attributes(self) -> dict:
        return {
            "entries": dict(self.manager.entries),
            "reviews": dict(self.manager.reviews),
            "devices": dict(self.manager.devices),
            "selection_keys": dict(self.manager.selection_keys),
            "assistants": dict(self.manager.assistants),
            "ambiguous_rooms": list(self.manager.ambiguous_rooms),
            "all_entries": dict(self.manager.all_entries),
        }


class AssistantSelect(SelectEntity, RestoreEntity):
    """Unchanged legacy heating-controller selector."""

    _attr_name = "EntityPilot for OpenRouter Active Assistant"
    _attr_unique_id = "entitypilot_openrouter_global_active_assistant_v1"
    _attr_icon = "mdi:robot-outline"
    _attr_should_poll = False

    def __init__(self, manager: AssistantDirectoryManager) -> None:
        self.entity_id = SELECT_ENTITY
        self.manager = manager

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last:
            entry_id = last.attributes.get("config_entry_id")
            if entry_id in self.manager.entry_labels:
                self.manager.selected_entry_id = entry_id
            elif last.state in self.manager.selection_keys:
                self.manager.selected_entry_id = self.manager.entries.get(
                    self.manager.selection_keys[last.state]
                )

    @property
    def options(self) -> list[str]:
        return list(self.manager.selection_keys)

    @property
    def current_option(self) -> str | None:
        return self.manager.entry_labels.get(self.manager.selected_entry_id)

    @property
    def extra_state_attributes(self) -> dict:
        return {"config_entry_id": self.manager.selected_entry_id}

    async def async_select_option(self, option: str) -> None:
        if option not in self.manager.selection_keys:
            raise HomeAssistantError(f"Unknown heating assistant selection: {option}")
        self.manager.selected_entry_id = self.manager.entries[self.manager.selection_keys[option]]
        self.async_write_ha_state()


class AllAssistantSelect(SelectEntity, RestoreEntity):
    """Stable all-EntityPilot agent selector used by the generic operations view."""

    _attr_name = "EntityPilot for OpenRouter Selected Agent"
    _attr_unique_id = "entitypilot_openrouter_global_selected_agent_v1"
    _attr_icon = "mdi:robot-outline"
    _attr_should_poll = False

    def __init__(self, manager: AssistantDirectoryManager) -> None:
        self.entity_id = ALL_SELECT_ENTITY
        self.manager = manager

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last:
            entry_id = last.attributes.get("config_entry_id")
            if entry_id in self.manager.all_entry_labels:
                self.manager.all_selected_entry_id = entry_id
            elif last.state in self.manager.all_entries:
                self.manager.all_selected_entry_id = self.manager.all_entries[last.state]

    @property
    def options(self) -> list[str]:
        return list(self.manager.all_entries)

    @property
    def current_option(self) -> str | None:
        return self.manager.all_entry_labels.get(self.manager.all_selected_entry_id)

    @property
    def extra_state_attributes(self) -> dict:
        return {"config_entry_id": self.manager.all_selected_entry_id}

    async def async_select_option(self, option: str) -> None:
        if option not in self.manager.all_entries:
            raise HomeAssistantError(f"Unknown gateway selection: {option}")
        self.manager.all_selected_entry_id = self.manager.all_entries[option]
        self.async_write_ha_state()
