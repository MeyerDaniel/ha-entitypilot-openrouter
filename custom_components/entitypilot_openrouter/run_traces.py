"""Authenticated read-only REST endpoints for the durable EntityPilot run archive.

The archive implementation is in run_repository.py. Views never authorize
approvals or writes, and only Home Assistant administrators can read histories.
"""
from __future__ import annotations

from aiohttp import web
from homeassistant.components.http import HomeAssistantView

from .const import DOMAIN


def _repository(request, entry_id):
    hass = request.app["hass"]
    user = request.get("hass_user")
    if user is None or not user.is_admin:
        raise web.HTTPForbidden(text="Administrator privileges required")
    coordinator = hass.data.get(DOMAIN, {}).get(entry_id)
    if coordinator is None:
        raise web.HTTPNotFound(text="Unknown EntityPilot agent")
    return coordinator.run_repository


def _uncached(payload, view):
    result = view.json(payload)
    result.headers["Cache-Control"] = "no-store"
    return result


class TraceHistoryView(HomeAssistantView):
    """Legacy-compatible lightweight index; no full raw Recorder payloads."""
    url = "/api/entitypilot_openrouter/traces/{entry_id}"
    name = "api:entitypilot_openrouter:traces"
    requires_auth = True

    async def get(self, request, entry_id):
        repository = _repository(request, entry_id)
        return _uncached({"traces": await repository.list(),
                          "retention_days": repository.retention_days}, self)


class RunDetailsView(HomeAssistantView):
    """Fetch a specific historical snapshot only when the user selects the run."""
    url = "/api/entitypilot_openrouter/runs/{entry_id}/{run_id}"
    name = "api:entitypilot_openrouter:run_details"
    requires_auth = True

    async def get(self, request, entry_id, run_id):
        repository = _repository(request, entry_id)
        try:
            doc = await repository.detail(run_id)
        except ValueError:
            raise web.HTTPNotFound(text="Invalid run ID") from None
        if doc is None:
            raise web.HTTPNotFound(text="Unknown or expired run")
        return _uncached({"run": doc}, self)


class RunArtifactView(HomeAssistantView):
    """Load the exact model-bound request or complete response on demand."""
    url = "/api/entitypilot_openrouter/runs/{entry_id}/{run_id}/{artifact}"
    name = "api:entitypilot_openrouter:run_artifact"
    requires_auth = True

    async def get(self, request, entry_id, run_id, artifact):
        if artifact not in ("request", "response", "transport"):
            raise web.HTTPNotFound(text="Unknown artifact")
        repository = _repository(request, entry_id)
        try:
            doc = await repository.detail(run_id)
        except ValueError:
            raise web.HTTPNotFound(text="Invalid run ID") from None
        if doc is None:
            raise web.HTTPNotFound(text="Unknown or expired run")
        return _uncached({"artifact": artifact, "payload": await repository.artifact(run_id, artifact)}, self)
