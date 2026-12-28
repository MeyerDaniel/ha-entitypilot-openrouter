"""Built-in request, account, validation and review diagnostics."""
from __future__ import annotations

from datetime import datetime

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import DeviceInfo, EntityCategory
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import AUTHOR, DOMAIN
from .coordinator import AssistantCoordinator
from .request_cost import reported_request_cost
from .approval import validate_policy, ApprovalError

PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator = hass.data[DOMAIN][entry.entry_id]
    entities = [
        SystemSensor(coordinator, entry, "status", "Request status", "mdi:check-circle-outline"),
        SystemSensor(coordinator, entry, "last_execution", "Last execution", "mdi:clock-outline"),
        SystemSensor(coordinator, entry, "last_success", "Last successful response", "mdi:calendar-check"),
        SystemSensor(coordinator, entry, "error", "Last error", "mdi:alert-outline"),
        SystemSensor(coordinator, entry, "response_debug", "Last raw AI response", "mdi:code-json"),
        SystemSensor(coordinator, entry, "model", "Last model", "mdi:brain"),
        SystemSensor(coordinator, entry, "history_records", "History records sent", "mdi:database"),
        SystemSensor(coordinator, entry, "input_tokens", "Input tokens", "mdi:counter"),
        SystemSensor(coordinator, entry, "output_tokens", "Output tokens", "mdi:counter"),
        SystemSensor(coordinator, entry, "request_cost", "Last request cost", "mdi:cash"),
        SystemSensor(coordinator, entry, "budget_remaining", "Remaining budget", "mdi:wallet-outline"),
        SystemSensor(coordinator, entry, "review_status", "Review status", "mdi:clipboard-check-outline"),
        SystemSensor(coordinator, entry, "pending_change_count", "Pending changes", "mdi:clipboard-list-outline"),
    ]
    async_add_entities(entities)


class AssistantBaseEntity(CoordinatorEntity[AssistantCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, coordinator, entry, key):
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)}, name=entry.title,
            manufacturer=AUTHOR, model="EntityPilot for OpenRouter",
            configuration_url="https://github.com/MeyerDaniel/ha-entitypilot-openrouter/wiki",
        )


class SystemSensor(AssistantBaseEntity, SensorEntity):
    def __init__(self, coordinator, entry, key, name, icon):
        super().__init__(coordinator, entry, key)
        self._key = key
        self._attr_name = name
        self._attr_icon = icon
        if key not in ("review_status", "pending_change_count"):
            self._attr_entity_category = EntityCategory.DIAGNOSTIC
        if key in ("budget_remaining", "request_cost"):
            self._attr_native_unit_of_measurement = "USD"
        if key == "request_cost":
            self._attr_suggested_display_precision = 8

    @property
    def native_value(self):
        run = self.coordinator.run
        key = self._key
        if key == "review_status":
            self.coordinator._expire_review()
            return self.coordinator.review.status
        if key == "pending_change_count":
            self.coordinator._expire_review()
            return len(self.coordinator.review.changes) if self.coordinator.review.pending else 0
        if key == "status":
            return run.status
        if key == "response_debug":
            return run.response_validation
        if key == "last_execution":
            return run.started_at.isoformat() if run.started_at else None
        if key == "last_success":
            value = self.coordinator.last_successful_at
            return value.isoformat() if value else None
        if key == "error":
            return (run.error[:255] if run.error else None)
        if key == "model":
            return run.model or self.coordinator.settings.get("model")
        if key == "history_records":
            return run.diagnostics.get("sent_records")
        if key == "input_tokens":
            return run.usage.get("prompt_tokens")
        if key == "output_tokens":
            return run.usage.get("completion_tokens")
        if key == "request_cost":
            return reported_request_cost(run.usage)
        if key == "budget_remaining":
            data = self.coordinator.data
            if not data or data.get("limit") is None:
                return None
            return float(data["limit"]) - float(data.get("usage") or 0)
        return None

    @property
    def extra_state_attributes(self):
        if self._key == "request_cost":
            return {
                "source": "openrouter_usage" if reported_request_cost(self.coordinator.run.usage) is not None else "not_reported",
                "generation_id": self.coordinator.run.generation_id,
                "currency": "USD",
            }
        if self._key in ("review_status", "pending_change_count"):
            try:
                policy = validate_policy(self.coordinator.settings.get("action_policy"))
            except ApprovalError:
                policy = {"mode": "invalid", "approval": None}
            return {
                **self.coordinator.review.as_dict(),
                "mode": policy["mode"],
                "approval": policy.get("approval"),
                "ai_decision": self.coordinator.ai_decision(),
            }
        if self._key == "history_records":
            return {**self.coordinator.run.diagnostics, "capture_files": self.coordinator.run.capture_paths}
        if self._key == "response_debug":
            run = self.coordinator.run
            return {
                "raw_text": run.raw_response,
                "parsed_response": run.parsed_response,
                "validation_status": run.response_validation,
                "validation_error": run.response_validation_error,
                "provider_model": run.response_model,
                "started_at": run.started_at.isoformat() if run.started_at else None,
                "finished_at": run.finished_at.isoformat() if run.finished_at else None,
                "capture_files": dict(run.capture_paths),
                "request_sha256": run.diagnostics.get("prompt_sha256"),
            }
        if self._key == "status":
            return {
                "attempts": self.coordinator.run.attempts,
                "completed_at": self.coordinator.run.finished_at.isoformat() if self.coordinator.run.finished_at else None,
            }
        return {}

