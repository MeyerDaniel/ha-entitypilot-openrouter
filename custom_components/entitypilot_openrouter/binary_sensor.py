"""Connectivity and pending-review diagnostics."""
from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity import EntityCategory
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .sensor import AssistantBaseEntity

PARALLEL_UPDATES = 0


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    coordinator = hass.data[DOMAIN][entry.entry_id]
    entities = [ConnectivityBinarySensor(coordinator, entry), PendingReviewBinarySensor(coordinator, entry)]
    async_add_entities(entities)


class ConnectivityBinarySensor(AssistantBaseEntity, BinarySensorEntity):
    def __init__(self, coordinator, entry):
        super().__init__(coordinator, entry, "connectivity")
        self._attr_name = "Connectivity"
        self._attr_entity_category = EntityCategory.DIAGNOSTIC
        self._attr_icon = "mdi:web"

    @property
    def is_on(self):
        return self.coordinator.connected


class PendingReviewBinarySensor(AssistantBaseEntity, BinarySensorEntity):
    """True only when there is a complete, unexpired reviewable batch."""

    def __init__(self, coordinator, entry):
        super().__init__(coordinator, entry, "review_pending")
        self._attr_name = "Review pending"
        self._attr_icon = "mdi:clipboard-alert-outline"

    @property
    def is_on(self):
        self.coordinator._expire_review()
        return self.coordinator.review.pending
