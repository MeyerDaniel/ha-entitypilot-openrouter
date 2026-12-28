"""Select platform initialization for the global EntityPilot agent selector."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    # The single global SelectEntity is added by directory.py through the
    # select EntityComponent, not attached to any specific assistant entry.
    return None
