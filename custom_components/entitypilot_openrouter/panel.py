"""EntityPilot custom panel and integration-wide dashboard access setting.

The panel visibility flag is global. Disabling its administrator restriction
exposes a deliberately limited, read-only overview; privileged APIs remain
administrator-only regardless of this setting.
"""
from __future__ import annotations

import asyncio
from pathlib import Path
import json
import logging

import voluptuous as vol
from homeassistant.components import frontend, websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers.storage import Store

from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
PANEL_URL_PATH = "entitypilot"
STATIC_URL = f"/{DOMAIN}/frontend"
SETTINGS_KEY = f"{DOMAIN}_panel_settings"
SETTINGS_VERSION = 1
SETTINGS_DATA_KEY = f"{DOMAIN}_panel_settings_data"
STORE_DATA_KEY = f"{DOMAIN}_panel_settings_store"
LOCK_DATA_KEY = f"{DOMAIN}_panel_settings_lock"
DEFAULT_ADMIN_ONLY = True
DEFAULT_SHOW_IN_SIDEBAR = True


async def async_initialize_panel_settings(hass) -> None:
    """Load the global option once before registering the panel."""
    store = Store(hass, SETTINGS_VERSION, SETTINGS_KEY)
    persisted = await store.async_load()
    require_admin = DEFAULT_ADMIN_ONLY
    if isinstance(persisted, dict) and type(persisted.get("administrator_only")) is bool:
        require_admin = persisted["administrator_only"]
    hass.data[STORE_DATA_KEY] = store
    hass.data[LOCK_DATA_KEY] = asyncio.Lock()
    show_sidebar = DEFAULT_SHOW_IN_SIDEBAR
    if isinstance(persisted, dict) and type(persisted.get("show_in_sidebar")) is bool:
        show_sidebar = persisted["show_in_sidebar"]
    hass.data[SETTINGS_DATA_KEY] = {
        "administrator_only": require_admin,
        "show_in_sidebar": show_sidebar,
    }


def administrator_only(hass) -> bool:
    return hass.data.get(SETTINGS_DATA_KEY, {}).get("administrator_only", DEFAULT_ADMIN_ONLY)


def show_in_sidebar(hass) -> bool:
    return hass.data.get(SETTINGS_DATA_KEY, {}).get(
        "show_in_sidebar", DEFAULT_SHOW_IN_SIDEBAR
    )


async def _register_panel(
    hass, version: str, only_admin: bool, sidebar_visible: bool = True
) -> None:
    """Register the native custom panel with separate sidebar and ACL settings.

    ``panel_custom.async_register_panel`` does not expose the native
    ``show_in_sidebar`` flag. The equivalent frontend registration preserves
    the exact custom-panel config while allowing the shortcut to be hidden.
    """
    frontend.async_register_built_in_panel(
        hass,
        component_name="custom",
        frontend_url_path=PANEL_URL_PATH,
        sidebar_title="EntityPilot",
        sidebar_icon="mdi:robot-outline",
        show_in_sidebar=sidebar_visible,
        require_admin=only_admin,
        config={
            "_panel_custom": {
                "name": "entitypilot-application",
                "embed_iframe": False,
                "trust_external": False,
                "handle_safe_area": False,
                "module_url": f"{STATIC_URL}/entitypilot-panel.js?v={version}",
            }
        },
    )


async def async_register_application(hass) -> None:
    if hass.data.get(f"{DOMAIN}_panel_registered"):
        return
    await hass.http.async_register_static_paths([
        StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "frontend"), cache_headers=False),
    ])
    version = await hass.async_add_executor_job(
        lambda: json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))["version"]
    )
    await _register_panel(hass, version, administrator_only(hass), show_in_sidebar(hass))
    hass.data[f"{DOMAIN}_panel_version"] = version
    hass.data[f"{DOMAIN}_panel_registered"] = True


async def async_set_panel_settings(
    hass, *, only_admin: bool | None = None,
    show_sidebar: bool | None = None,
) -> dict[str, bool]:
    """Atomically persist both panel flags and re-register the native panel.

    None leaves a setting unchanged; never weaken the independent admin-only
    WebSocket permissions. Recover previous registration if persistence fails.
    """
    if only_admin is not None and type(only_admin) is not bool:
        raise ValueError("Administrator-only must be true or false")
    if show_sidebar is not None and type(show_sidebar) is not bool:
        raise ValueError("Show in sidebar must be true or false")
    async with hass.data[LOCK_DATA_KEY]:
        previous = {
            "administrator_only": administrator_only(hass),
            "show_in_sidebar": show_in_sidebar(hass),
        }
        requested = {
            "administrator_only": previous["administrator_only"] if only_admin is None else only_admin,
            "show_in_sidebar": previous["show_in_sidebar"] if show_sidebar is None else show_sidebar,
        }
        if requested == previous:
            return dict(previous)
        version = hass.data.get(f"{DOMAIN}_panel_version")
        if not version:
            raise RuntimeError("EntityPilot panel is not yet registered")
        frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)
        try:
            await _register_panel(hass, version, requested["administrator_only"], requested["show_in_sidebar"])
            await hass.data[STORE_DATA_KEY].async_save(requested)
        except Exception:
            frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)
            await _register_panel(hass, version, previous["administrator_only"], previous["show_in_sidebar"])
            raise
        hass.data[SETTINGS_DATA_KEY] = requested
        _LOGGER.info("EntityPilot panel settings changed: admin_only=%s sidebar=%s",
                     requested["administrator_only"], requested["show_in_sidebar"])
        return dict(requested)


async def async_set_administrator_only(hass, value: bool) -> bool:
    settings = await async_set_panel_settings(hass, only_admin=value)
    return settings["administrator_only"]


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/panel/settings"})
@websocket_api.async_response
async def ws_panel_settings(hass, connection, msg):
    connection.send_result(msg["id"], {
        "administrator_only": administrator_only(hass),
        "show_in_sidebar": show_in_sidebar(hass),
    })


@websocket_api.require_admin
@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/panel/settings/update",
    vol.Optional("administrator_only"): bool,
    vol.Optional("show_in_sidebar"): bool,
})
@websocket_api.async_response
async def ws_panel_settings_update(hass, connection, msg):
    try:
        if "administrator_only" not in msg and "show_in_sidebar" not in msg:
            connection.send_error(msg["id"], "invalid_settings", "At least one panel setting is required")
            return
        settings = await async_set_panel_settings(
            hass,
            only_admin=msg.get("administrator_only"),
            show_sidebar=msg.get("show_in_sidebar"),
        )
        connection.send_result(msg["id"], settings)
    except Exception:
        _LOGGER.exception("Could not update EntityPilot panel visibility")
        connection.send_error(msg["id"], "panel_update_failed", "Could not update panel access; check Home Assistant logs")


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/panel/public_overview"})
@websocket_api.async_response
async def ws_public_overview(hass, connection, msg):
    """Minimal, non-sensitive overview visible to logged-in non-admin users.

    Do not expose prompts, API credentials, responses, approval data or actions.
    All other EntityPilot WebSocket operations keep their admin guards.
    """
    if administrator_only(hass):
        connection.send_error(msg["id"], "unauthorized", "The EntityPilot panel is administrator-only")
        return
    agents = []
    for entry in hass.config_entries.async_entries(DOMAIN):
        coordinator = hass.data.get(DOMAIN, {}).get(entry.entry_id)
        run = getattr(coordinator, "run", None)
        agents.append({
            "name": entry.title,
            "status": getattr(run, "status", "unknown") if run is not None else "unknown",
        })
    connection.send_result(msg["id"], {"agents": agents})


def register_panel_commands(hass) -> None:
    if hass.data.get(f"{DOMAIN}_panel_ws_registered"):
        return
    for command in (ws_panel_settings, ws_panel_settings_update, ws_public_overview):
        websocket_api.async_register_command(hass, command)
    hass.data[f"{DOMAIN}_panel_ws_registered"] = True
