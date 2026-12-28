"""Typed, allowlisted Home Assistant write dispatch for validated AI actions.

The model may supply values, never service names. Only the configured target
entity domain and a validated kind determine the service that can be invoked.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class TargetService:
    domain: str
    service: str
    data: dict[str, Any]


def target_service(change: Any) -> TargetService:
    """Construct the only permissible HA service call for a validated target."""
    domain = change.entity_id.split(".", 1)[0]
    if change.kind == "number" and domain in ("number", "input_number"):
        return TargetService(domain, "set_value", {"entity_id": change.entity_id, "value": change.new})
    if change.kind == "text" and domain in ("text", "input_text"):
        return TargetService(domain, "set_value", {"entity_id": change.entity_id, "value": change.new})
    if change.kind == "boolean" and domain == "input_boolean" and type(change.new) is bool:
        return TargetService(domain, "turn_on" if change.new else "turn_off", {"entity_id": change.entity_id})
    raise ValueError(f"Unsupported target or type: {change.entity_id} ({change.kind})")
