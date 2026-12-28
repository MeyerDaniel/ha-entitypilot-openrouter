"""Fail-closed local policy for manually reviewed or automatic AI-proposed writes.

The model never selects a writable Home Assistant entity or service. A locally
configured allowlist maps an untrusted response field/parameter to one known
number, text, or input_boolean entity. Both execution modes share exactly the same checks.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Mapping
from .jinja_actions import (ActionValidationError, render_and_validate,
    validate_definition, revalidate_approved)



class ApprovalError(ValueError):
    """A proposed change or local validation policy is unsafe or invalid."""


@dataclass(frozen=True)
class ApprovedTarget:
    parameter: str
    entity_id: str
    old: float | str | bool
    new: float | str | bool
    reason: str
    kind: str = "number"
    action_snapshot: dict | None = None
    response_snapshot: dict | None = None

    def as_dict(self) -> dict:
        result = {"parameter": self.parameter, "entity_id": self.entity_id,
                  "from": self.old, "to": self.new, "reason": self.reason}
        if self.kind == "template":
            result["kind"] = "template"
            result["rendered_action"] = self.action_snapshot
        return result


def _finite(value: Any, field: str) -> float:
    if isinstance(value, bool):
        raise ApprovalError(f"{field}: numeric value required")
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ApprovalError(f"{field}: numeric value required") from exc
    if not math.isfinite(result):
        raise ApprovalError(f"{field}: must be finite")
    return result


def validate_policy(raw: Any) -> dict:
    """Validate the canonical v3 Ask/Agent contract, without legacy aliases.

    Ask is hard read-only. Agent evaluates only status=adjust; Human Approval
    gates writes through a human, and No Approval uses the same local checks.
    """
    if not isinstance(raw, dict):
        raise ApprovalError("action_policy is required and must be an object")
    unsupported = set(raw) - {"mode", "approval", "expires_minutes", "actions"}
    if unsupported:
        raise ApprovalError("Unsupported action_policy fields: " + ", ".join(sorted(unsupported)))
    mode = raw.get("mode")
    if mode not in ("ask", "agent"):
        raise ApprovalError("action_policy.mode must be ask or agent")
    approval = raw.get("approval")
    if mode == "ask":
        if "approval" in raw or "expires_minutes" in raw:
            raise ApprovalError("Ask has no approval process or deadline")
    elif approval not in ("human", "none"):
        raise ApprovalError("Agent requires approval=human or approval=none")
    if mode == "agent" and approval == "human":
        minutes = raw.get("expires_minutes", 1440)
        if isinstance(minutes, bool) or not isinstance(minutes, int) or not 60 <= minutes <= 10080:
            raise ApprovalError("expires_minutes must be an integer between 60 and 10080")
    elif "expires_minutes" in raw:
        raise ApprovalError("Approval deadline is only allowed for Agent with Human Approval")
    else:
        minutes = None
    parameters = raw.get("actions", {})
    if not isinstance(parameters, dict):
        raise ApprovalError("action_policy.actions must be an object keyed by action name")
    if mode == "agent" and not parameters:
        raise ApprovalError("Agent requires at least one configured action")
    for key, item in parameters.items():
        if isinstance(item, dict) and {"path", "reason_path", "status_path", "changes_path", "direct", "response_field"}.intersection(item):
            raise ApprovalError(f"{key}: legacy pointer mappings are unsupported")
    seen_entities: set[str] = set()
    normalized = {}
    for key, item in parameters.items():
        if not isinstance(key, str) or not re.fullmatch(r"[a-z][a-z0-9_]*", key):
            raise ApprovalError(f"Invalid parameter name: {key!r}")
        if not isinstance(item, dict):
            raise ApprovalError(f"{key}: parameter definition must be a mapping")
        legacy = {"path", "reason_path", "response_field", "changes_path", "status_path", "direct"}.intersection(item)
        if legacy:
            raise ApprovalError(f"{key}: legacy pointer/alias fields are unsupported: {sorted(legacy)}")
        if key in ("status", "reason", "changes"):
            raise ApprovalError(f"{key}: reserved response field cannot be a writable action")
        if item.get("type") == "template":
            # Never treat the response field as an action selector. Template is a
            # fixed administrator-defined service and target with schema bounds.
            definition = {"type": "template", "template": item.get("template"),
                          "allow": item.get("allow"),
                          "data_constraints": item.get("data_constraints")}
            try:
                validate_definition({**definition, "response_schema": {
                    "type": "object", "properties": {"status": {"type": "string"}},
                }})
            except ActionValidationError as exc:
                raise ApprovalError(f"{key}: {exc}") from exc
            if mode == "agent" and approval == "none":
                # Default-deny automatic device actions beyond a small low-impact
                # catalog. All other template actions require administrator review.
                safe_automatic = {
                    "light.turn_on", "light.turn_off",
                    "input_number.set_value", "number.set_value",
                    "input_text.set_value", "text.set_value",
                    "input_boolean.turn_on", "input_boolean.turn_off",
                }
                if definition["allow"]["actions"] != [
                    a for a in definition["allow"]["actions"] if a in safe_automatic
                ]:
                    raise ApprovalError(f"{key}: this Jinja action requires manual approval")
            normalized[key] = definition
            continue
        entity = item.get("entity_id")
        if not isinstance(entity, str) or "." not in entity:
            raise ApprovalError(f"{key}: entity_id is required")
        domain = entity.split(".", 1)[0]
        kind = item.get("type", "boolean" if domain == "input_boolean" else
                        "number" if domain in ("number", "input_number") else "text")
        if kind == "number" and domain not in ("number", "input_number"):
            raise ApprovalError(f"{key}: numeric writes only support number/input_number")
        if kind == "text" and domain not in ("text", "input_text"):
            raise ApprovalError(f"{key}: text writes only support text/input_text")
        if kind == "boolean" and domain != "input_boolean":
            raise ApprovalError(f"{key}: boolean writes only support input_boolean")
        if kind not in ("number", "text", "boolean"):
            raise ApprovalError(f"{key}: unsupported writable type")
        if entity in seen_entities:
            raise ApprovalError(f"{key}: multiple parameters target {entity}")
        seen_entities.add(entity)
        definition: dict[str, Any] = {"entity_id": entity, "type": kind}
        if kind == "number":
            minimum = _finite(item.get("min"), f"{key}.min")
            maximum = _finite(item.get("max"), f"{key}.max")
            delta = _finite(item.get("max_delta"), f"{key}.max_delta")
            if not minimum < maximum or delta <= 0:
                raise ApprovalError(f"{key}: min < max and max_delta > 0 are required")
            definition.update({"min": minimum, "max": maximum, "max_delta": delta})
            for excluded in ("pattern", "allowed_values", "min_length", "max_length"):
                if excluded in item:
                    raise ApprovalError(f"{key}: {excluded} is only supported for text")
        elif kind == "boolean":
            forbidden = ("min", "max", "max_delta", "min_length", "max_length", "pattern", "allowed_values")
            if any(field in item for field in forbidden):
                raise ApprovalError(f"{key}: boolean accepts only true/false, no numeric or text bounds")
        else:
            maximum = item.get("max_length", 255)
            minimum = item.get("min_length", 0)
            if any(isinstance(v, bool) or not isinstance(v, int) for v in (minimum, maximum)) or not 0 <= minimum <= maximum <= 255:
                raise ApprovalError(f"{key}: min_length/max_length must be integers within 0..255")
            if "min" in item or "max" in item or "max_delta" in item:
                raise ApprovalError(f"{key}: text uses pattern/allowed_values/length, not numeric bounds")
            definition.update({"min_length": minimum, "max_length": maximum})
            if "pattern" in item:
                pattern = item["pattern"]
                if not isinstance(pattern, str) or not pattern or len(pattern) > 200:
                    raise ApprovalError(f"{key}: pattern must be a nonempty regex no longer than 200 characters")
                try:
                    re.compile(pattern)
                except re.error as exc:
                    raise ApprovalError(f"{key}: invalid regular expression: {exc}") from exc
                definition["pattern"] = pattern
            if "allowed_values" in item:
                values = item["allowed_values"]
                if not isinstance(values, list) or not 1 <= len(values) <= 100 or any(
                    not isinstance(value, str) or len(value) > 255 for value in values
                ) or len(set(values)) != len(values):
                    raise ApprovalError(f"{key}: allowed_values must be a list of 1..100 unique strings")
                definition["allowed_values"] = values
            if "pattern" not in definition and "allowed_values" not in definition:
                raise ApprovalError(f"{key}: text writes require pattern or allowed_values")
        normalized[key] = definition
    result = {"mode": mode, "actions": normalized}
    if mode == "agent":
        result["approval"] = approval
        if approval == "human":
            result["expires_minutes"] = minutes
    return result


def validate_policy_schema(schema: Any, policy: dict) -> None:
    """Check named-field write mappings against their strict response schema."""
    if policy["mode"] == "ask":
        return
    if not isinstance(schema, dict) or not isinstance(schema.get("properties"), dict):
        raise ApprovalError("Writable policies need a response schema with named properties")
    props = schema["properties"]
    if props.get("status", {}).get("type") != "string":
        raise ApprovalError("Writable policies require a top-level string status field")
    if props.get("reason", {}).get("type") != "string":
        raise ApprovalError("Writable policies require a top-level string reason field")
    kinds = {"number": ("number", "integer"), "text": ("string",), "boolean": ("boolean",)}
    for name, action in policy["actions"].items():
        if action["type"] == "template":
            try:
                validate_definition({**action, "response_schema": schema})
            except ActionValidationError as exc:
                raise ApprovalError(f"{name}: {exc}") from exc
            continue
        if props.get(name, {}).get("type") not in kinds[action["type"]]:
            raise ApprovalError(f"{name}: response schema type is incompatible with the writable target")


def _entity_state(entity_id: str, state: Any) -> tuple[Any, dict]:
    if state is None:
        raise ApprovalError(f"Missing writable entity {entity_id}")
    raw = state.state if hasattr(state, "state") else state["state"]
    attrs = state.attributes if hasattr(state, "attributes") else state.get("attributes", {})
    if raw in ("unknown", "unavailable", None):
        raise ApprovalError(f"Writable entity {entity_id} is unavailable")
    return raw, dict(attrs or {})


def check_target(change: ApprovedTarget, item: dict, state: Any) -> None:
    """Check stale values and local limits; call before *each* write."""
    current_raw, attrs = _entity_state(change.entity_id, state)
    if item["type"] == "number":
        current = _finite(current_raw, f"{change.entity_id} current")
        old, new = _finite(change.old, "old"), _finite(change.new, "new")
        if not math.isclose(current, old, rel_tol=0, abs_tol=1e-5):
            raise ApprovalError(f"{change.parameter}: stale value; expected {old}, now {current}")
        if not item["min"] - 1e-7 <= new <= item["max"] + 1e-7:
            raise ApprovalError(f"{change.parameter}: outside configured numeric boundaries")
        if abs(new - old) > item["max_delta"] + 1e-7:
            raise ApprovalError(f"{change.parameter}: exceeds max_delta")
        if math.isclose(new, old, rel_tol=0, abs_tol=1e-9):
            raise ApprovalError(f"{change.parameter}: unchanged value")
        if "min" in attrs and new < _finite(attrs["min"], "device min") - 1e-7:
            raise ApprovalError(f"{change.parameter}: below Home Assistant minimum")
        if "max" in attrs and new > _finite(attrs["max"], "device max") + 1e-7:
            raise ApprovalError(f"{change.parameter}: above Home Assistant maximum")
        if "step" in attrs:
            step = _finite(attrs["step"], "device step")
            if step > 0:
                base = _finite(attrs.get("min", 0), "device min")
                if not math.isclose((new - base) / step, round((new - base) / step), rel_tol=0, abs_tol=1e-4):
                    raise ApprovalError(f"{change.parameter}: value does not match entity step {step}")
        return
    if item["type"] == "boolean":
        if current_raw not in ("on", "off"):
            raise ApprovalError(f"{change.parameter}: input_boolean state must be on/off")
        if type(change.old) is not bool or type(change.new) is not bool:
            raise ApprovalError(f"{change.parameter}: boolean old/new must be JSON true/false")
        if (current_raw == "on") is not change.old:
            raise ApprovalError(f"{change.parameter}: stale input_boolean state")
        if change.old == change.new:
            raise ApprovalError(f"{change.parameter}: unchanged boolean")
        return
    if not isinstance(change.old, str) or not isinstance(change.new, str):
        raise ApprovalError(f"{change.parameter}: text value required")
    if current_raw != change.old:
        raise ApprovalError(f"{change.parameter}: stale text value")
    if change.old == change.new:
        raise ApprovalError(f"{change.parameter}: unchanged value")
    length = len(change.new)
    if not item["min_length"] <= length <= item["max_length"]:
        raise ApprovalError(f"{change.parameter}: text length outside configured boundaries")
    if "pattern" in item and re.fullmatch(item["pattern"], change.new) is None:
        raise ApprovalError(f"{change.parameter}: value does not match configured pattern")
    if "allowed_values" in item and change.new not in item["allowed_values"]:
        raise ApprovalError(f"{change.parameter}: value not in allowed_values")
    if "min" in attrs and length < int(attrs["min"]):
        raise ApprovalError(f"{change.parameter}: shorter than Home Assistant minimum")
    if "max" in attrs and length > int(attrs["max"]):
        raise ApprovalError(f"{change.parameter}: longer than Home Assistant maximum")


def build_review(
    response: dict, policy: dict, states: Mapping[str, Any], *,
    response_schema: dict | None = None,
) -> list[ApprovedTarget]:
    """Validate named response values against locally controlled write targets.

    Each allowlist key is a top-level field in the validated JSON response.
    All actions use the same top-level `reason`. No pointer paths, changes
    arrays, or user-provided service/entity identifiers are accepted.
    """
    if policy["mode"] == "ask":
        return []
    if not isinstance(response, dict):
        raise ApprovalError("The AI response must be an object")
    status = response.get("status")
    if not isinstance(status, str) or not status.strip():
        raise ApprovalError("status must be a nonempty string")
    # The configured response schema defines permitted statuses. Only the exact
    # adjust signal may stage actions; all other valid statuses remain read-only.
    if status != "adjust":
        return []
    reason = response.get("reason")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
        raise ApprovalError("reason: a short, nonempty shared reason is required")
    results: list[ApprovedTarget] = []
    for name, item in policy["actions"].items():
        if item["type"] == "template":
            try:
                action = render_and_validate({**item, "response_schema": response_schema}, response)
            except ActionValidationError as exc:
                raise ApprovalError(f"{name}: {exc}") from exc
            if action is not None:
                results.append(ApprovedTarget(name, action.target, None, action.data,
                             reason, "template", action.as_dict(), dict(response)))
            continue
        if name not in response:
            raise ApprovalError(f"{name}: missing top-level response field")
        proposed = response[name]
        current_raw, _ = _entity_state(item["entity_id"], states.get(item["entity_id"]))
        if item["type"] == "number":
            old = _finite(current_raw, f"{name}.current")
            new = _finite(proposed, f"{name}.new")
            if math.isclose(old, new, rel_tol=0, abs_tol=1e-9):
                continue
        elif item["type"] == "boolean":
            if current_raw not in ("on", "off") or type(proposed) is not bool:
                raise ApprovalError(f"{name}: expected a JSON boolean and a working input_boolean")
            old = current_raw == "on"
            new = proposed
            if old == new:
                continue
        else:
            old = current_raw
            new = proposed
            if not isinstance(new, str):
                raise ApprovalError(f"{name}: text value required")
            if old == new:
                continue
        result = ApprovedTarget(name, item["entity_id"], old, new, reason, item["type"])
        check_target(result, item, states.get(result.entity_id))
        results.append(result)
    return results


def expiry_time(created: datetime, policy: dict) -> datetime:
    return created + timedelta(minutes=policy["expires_minutes"])


def policy_as_action_list(raw: Any) -> list[dict[str, Any]]:
    """Expose an existing action policy as editable `- key:` YAML entries."""
    policy = validate_policy(raw)
    return [{"key": name, **definition} for name, definition in policy["actions"].items()]


def policy_from_action_list(
    actions: Any, *, mode: str, approval: str | None = None,
    expires_minutes: int = 1440,
) -> dict:
    """Convert the options-flow YAML action list to a strict v3 policy."""
    if not isinstance(actions, list):
        raise ApprovalError("Actions must be a YAML list of entries with keys")
    mappings = {}
    for row in actions:
        if not isinstance(row, dict) or not isinstance(row.get("key"), str):
            raise ApprovalError("Each action requires a key")
        key = row["key"]
        if key in mappings:
            raise ApprovalError(f"Duplicate action key: {key}")
        mappings[key] = {k: v for k, v in row.items() if k != "key"}
    raw = {"mode": mode, "actions": mappings}
    if mode == "agent":
        raw["approval"] = approval
        if approval == "human":
            raw["expires_minutes"] = expires_minutes
    return validate_policy(raw)


def validate_decisions(changes: list[ApprovedTarget], raw: Any) -> dict[str, str]:
    """Require one explicit, unique approve/reject decision per proposal change.

    Fail closed on missing, duplicate or unknown parameters. No implicit approvals.
    The submitted list is never interpreted as a collection of entity IDs.
    """
    if not isinstance(raw, list) or not raw or len(raw) != len(changes):
        raise ApprovalError("Decisions must cover every proposed change exactly once")
    expected = {change.parameter for change in changes}
    if len(expected) != len(changes):
        raise ApprovalError("Proposal contains duplicate parameter names")
    decisions: dict[str, str] = {}
    for row in raw:
        if not isinstance(row, dict) or set(row) != {"parameter", "decision"}:
            raise ApprovalError("Each decision must contain only parameter and decision")
        parameter, decision = row["parameter"], row["decision"]
        if not isinstance(parameter, str) or parameter not in expected:
            raise ApprovalError(f"Unknown proposed parameter: {parameter!r}")
        if parameter in decisions:
            raise ApprovalError(f"Duplicate decision for {parameter}")
        if decision not in ("approve", "reject"):
            raise ApprovalError(f"{parameter}: decision must be approve or reject")
        decisions[parameter] = decision
    if set(decisions) != expected:
        raise ApprovalError("Decisions must cover every proposed change")
    return decisions
