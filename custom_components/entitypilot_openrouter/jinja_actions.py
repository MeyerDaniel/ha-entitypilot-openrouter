"""Fail-closed, dependency-light Jinja action renderer for EntityPilot.

Standalone implementation for integration into a future EntityPilot revision.
It intentionally does NOT dispatch Home Assistant actions. Callers must bind
execution to the existing immutable approval, permission and audit lifecycle.

Configuration is controlled by the administrator, not by the AI response.
"""
from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256
import json
import math
import re
from typing import Any, Mapping

import yaml
from jinja2 import StrictUndefined, nodes
from jinja2.exceptions import TemplateError
from jinja2.sandbox import SandboxedEnvironment
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError


class ActionValidationError(ValueError):
    """Malformed or disallowed template, response or resolved action."""


MAX_TEMPLATE_CHARS = 6000
MAX_RENDERED_CHARS = 12000
_ALLOWED_AST = (
    nodes.Template, nodes.Output, nodes.TemplateData, nodes.Name,
    nodes.Getattr, nodes.Getitem, nodes.Const, nodes.Filter,
    nodes.List, nodes.Tuple, nodes.Neg, nodes.Pos,
)
_ALLOWED_FILTERS = frozenset({"int", "float", "round", "min", "max", "abs", "default"})
_ENTITY = re.compile(r"^[a-z_][a-z0-9_]*\.[a-z_0-9]+$")
_ACTION = re.compile(r"^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$")
_HOLES = re.compile(r"{{[\s\S]*?}}")

_ENV = SandboxedEnvironment(undefined=StrictUndefined, autoescape=False,
                            trim_blocks=False, lstrip_blocks=False)
# Deliberately prohibit builtins such as attr, map, select, tojson, etc.
_ENV.filters = {name: _ENV.filters[name] for name in _ALLOWED_FILTERS}
_ENV.globals.clear()


def _validate_jinja(template: str) -> None:
    if not isinstance(template, str) or not template.strip() or len(template) > MAX_TEMPLATE_CHARS:
        raise ActionValidationError("Action template must be 1–6000 characters")
    if "{%" in template or "{#" in template:
        raise ActionValidationError("Only {{ response.field }} substitutions are supported")
    try:
        ast = _ENV.parse(template)
    except TemplateError as exc:
        raise ActionValidationError(f"Jinja syntax error: {exc}") from exc
    for node in ast.find_all(nodes.Node):
        if not isinstance(node, _ALLOWED_AST):
            raise ActionValidationError(f"Prohibited Jinja expression: {type(node).__name__}")
        if isinstance(node, nodes.Name) and node.name != "response":
            raise ActionValidationError(f"Template may access only response, not {node.name}")
        if isinstance(node, nodes.Filter) and node.name not in _ALLOWED_FILTERS:
            raise ActionValidationError(f"Prohibited Jinja filter: {node.name}")
        if isinstance(node, nodes.Getattr) and node.attr.startswith("_"):
            raise ActionValidationError("Private attributes are not available")
        if isinstance(node, nodes.Getitem) and not isinstance(node.arg, nodes.Const):
            raise ActionValidationError("Dynamic indexing is not permitted")


def _yaml_object(source: str) -> dict:
    try:
        obj = yaml.safe_load(source)
    except (yaml.YAMLError, ValueError) as exc:
        raise ActionValidationError("Rendered YAML is not valid") from exc
    if not isinstance(obj, dict):
        raise ActionValidationError("Expected exactly one Home Assistant action mapping")
    if set(obj) != {"action", "target", "data"}:
        raise ActionValidationError("Only action, target and data are permitted")
    if not isinstance(obj["action"], str) or not _ACTION.fullmatch(obj["action"]):
        raise ActionValidationError("Invalid Home Assistant action name")
    target = obj["target"]
    if not isinstance(target, dict) or set(target) != {"entity_id"}:
        raise ActionValidationError("Exactly one static target.entity_id is required")
    if not isinstance(target["entity_id"], str) or not _ENTITY.fullmatch(target["entity_id"]):
        raise ActionValidationError("Only an explicit, single entity target is supported")
    if not isinstance(obj["data"], dict):
        raise ActionValidationError("Action data must be a mapping")
    return obj


def _static_yaml(template: str) -> dict:
    # All dynamic values must remain in service data. Reject anything dynamic
    # in the root action or target. A sentinel stands in for each Jinja value.
    return _yaml_object(_HOLES.sub("0", template))


def _coerce_rendered_numeric(value: Any, constraint: dict) -> Any:
    """Convert templated numeric YAML scalars even when user quoted {{ ... }}.

    No generic string coercion or execution: only a numeric value covered by an
    explicit administrator-set local numeric constraint can be converted.
    """
    kind = constraint.get("type")
    def convert(raw: Any, *, integer: bool) -> Any:
        if not isinstance(raw, str):
            return raw
        pattern = r"[+-]?\d+" if integer else r"[+-]?\d+(?:\.\d+)?"
        if not re.fullmatch(pattern, raw.strip()):
            return raw
        return int(raw) if integer else float(raw)
    if kind == "integer_array" and isinstance(value, list):
        return [convert(item, integer=True) for item in value]
    if kind in ("integer", "number"):
        return convert(value, integer=kind == "integer")
    return value


def _constraint(value: Any, constraint: dict, name: str) -> None:
    typ = constraint.get("type")
    if typ == "integer_array":
        count = constraint.get("length")
        if not isinstance(value, list) or len(value) != count:
            raise ActionValidationError(f"{name}: expected an array of {count} integers")
        for n in value:
            if type(n) is not int or not constraint.get("min", 0) <= n <= constraint.get("max", 255):
                raise ActionValidationError(f"{name}: array values outside configured range")
    elif typ == "integer":
        if type(value) is not int or not constraint.get("min", -math.inf) <= value <= constraint.get("max", math.inf):
            raise ActionValidationError(f"{name}: integer outside configured range")
    elif typ == "number":
        if type(value) not in (int, float) or not math.isfinite(value) or not constraint.get("min", -math.inf) <= value <= constraint.get("max", math.inf):
            raise ActionValidationError(f"{name}: number outside configured range")
    elif typ == "boolean":
        if type(value) is not bool:
            raise ActionValidationError(f"{name}: expected boolean")
    elif typ == "string":
        if not isinstance(value, str) or not constraint.get("min_length", 0) <= len(value) <= constraint.get("max_length", 255):
            raise ActionValidationError(f"{name}: invalid string length")
        if "enum" in constraint and value not in constraint["enum"]:
            raise ActionValidationError(f"{name}: not an allowed value")
    else:
        raise ActionValidationError(f"{name}: unsupported local validation type {typ!r}")


def _normalize_service_value(value: Any, name: str, depth: int = 0) -> Any:
    """Safely normalize rendered YAML scalars without custom JSON constraints.

    Preserve all string values verbatim. A numeric-looking string can be a
    legitimate identifier or textual service parameter (for example, '00123').
    Specific numeric service fields are coerced only after this type check.
    Never allow unknown objects, non-finite numbers or deep nesting.
    """
    if depth > 5:
        raise ActionValidationError(f"{name}: action data is nested too deeply")
    if isinstance(value, str):
        if len(value) > 4096:
            raise ActionValidationError(f"{name}: string is too long")
        return value
    if value is None or isinstance(value, bool) or isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ActionValidationError(f"{name}: numeric value must be finite")
        return value
    if isinstance(value, list) and len(value) <= 100:
        return [_normalize_service_value(item, name, depth + 1) for item in value]
    if isinstance(value, dict) and len(value) <= 100 and all(isinstance(key, str) for key in value):
        return {key: _normalize_service_value(item, name, depth + 1) for key, item in value.items()}
    raise ActionValidationError(f"{name}: invalid action data type or excessive size")


def validate_definition(config: Mapping[str, Any]) -> dict:
    """Compile a template with a strict static target/action allowlist.

    The allowlist must be supplied in trusted Studio config,
    independently of any model output. No scripts/sequences/dynamic services.
    """
    if not isinstance(config, Mapping) or config.get("type") != "template":
        raise ActionValidationError("A template action definition is required")
    template = config.get("template")
    _validate_jinja(template)
    static = _static_yaml(template)
    allow = config.get("allow", {})
    allowed_actions = allow.get("actions", []) if isinstance(allow, dict) else []
    allowed_entities = allow.get("entities", []) if isinstance(allow, dict) else []
    if not isinstance(allowed_actions, list) or not allowed_actions or not isinstance(allowed_entities, list) or not allowed_entities:
        raise ActionValidationError("The administrator must explicitly allow actions and entities")
    if any(not isinstance(a, str) or not _ACTION.fullmatch(a) for a in allowed_actions):
        raise ActionValidationError("Invalid allowlisted action")
    if any(not isinstance(e, str) or not _ENTITY.fullmatch(e) for e in allowed_entities):
        raise ActionValidationError("Invalid allowlisted entity")
    # Disallow potentially dangerous generic/unbounded invocation mechanisms.
    blocked_domains = {"script", "automation", "shell_command", "python_script", "rest_command", "homeassistant", "system_log", "lock", "alarm_control_panel", "button", "update"}
    if any(a.split(".", 1)[0] in blocked_domains for a in allowed_actions):
        raise ActionValidationError("This action domain is restricted")
    if static["action"] not in allowed_actions or static["target"]["entity_id"] not in allowed_entities:
        raise ActionValidationError("Template action or target is not allowlisted")
    data_limits = config.get("data_constraints")
    if data_limits is not None and (not isinstance(data_limits, dict) or set(data_limits) != set(static["data"])):
        raise ActionValidationError("When supplied, local validation rules must cover every data key")
    for name, item in (data_limits or {}).items():
        if not isinstance(name, str) or not isinstance(item, dict) or item.get("type") not in ("integer_array", "integer", "number", "boolean", "string"):
            raise ActionValidationError(f"{name}: invalid data validation rule")
    response_schema = config.get("response_schema")
    if not isinstance(response_schema, dict):
        raise ActionValidationError("The response schema is required")
    try:
        Draft202012Validator.check_schema(response_schema)
    except SchemaError as exc:
        raise ActionValidationError("Invalid response JSON schema") from exc
    return static


@dataclass(frozen=True)
class RenderedAction:
    name: str
    target: str
    data: dict
    approval_hash: str
    reason: str
    def as_dict(self) -> dict:
        return {"action": self.name, "target": {"entity_id": self.target},
                "data": self.data, "approval_hash": self.approval_hash,
                "reason": self.reason}


def render_and_validate(config: Mapping[str, Any], response: Mapping[str, Any]) -> RenderedAction | None:
    """Render for preview. None means a valid, non-adjusting response.

    Crucially: this never calls a service, no matter what the response says.
    The returned hash pins the exact reviewed proposal to the definition.
    """
    static = validate_definition(config)
    if not isinstance(response, Mapping):
        raise ActionValidationError("Response must be an object")
    errors = list(Draft202012Validator(config["response_schema"]).iter_errors(dict(response)))
    if errors:
        raise ActionValidationError("AI response failed the configured JSON schema: " + errors[0].message[:160])
    if response.get("status") not in ("adjust", "no_change"):
        raise ActionValidationError("status must be adjust or no_change")
    reason = response.get("reason")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
        raise ActionValidationError("A nonempty, short reason is mandatory")
    if response["status"] == "no_change":
        return None
    try:
        rendered_text = _ENV.from_string(config["template"]).render(response=dict(response))
    except TemplateError as exc:
        raise ActionValidationError("Jinja rendering failed: " + str(exc)[:200]) from exc
    if len(rendered_text) > MAX_RENDERED_CHARS:
        raise ActionValidationError("Rendered action exceeds size limit")
    value = _yaml_object(rendered_text)
    if value["action"] != static["action"] or value["target"] != static["target"]:
        raise ActionValidationError("Jinja must never change the action or target")
    # An administrator can optionally retain older explicit constraints. Otherwise
    # validate the resolved data using safe primitive checks and HA service schema.
    limits = config.get("data_constraints") or {}
    if limits and set(value["data"]) != set(limits):
        raise ActionValidationError("Rendered action data differs from the configured validation keys")
    for name, data_value in value["data"].items():
        if name in limits:
            value["data"][name] = _coerce_rendered_numeric(data_value, limits[name])
            _constraint(value["data"][name], limits[name], name)
        else:
            value["data"][name] = _normalize_service_value(data_value, name)
    # YAML quotation marks around a complete Jinja expression produce strings.
    # Coerce only well-known numeric Home Assistant fields: never silently
    # convert text values such as input_text.set_value(value="00123").
    if "rgb_color" in value["data"] and "rgb_color" not in limits:
        value["data"]["rgb_color"] = _coerce_rendered_numeric(
            value["data"]["rgb_color"], {"type": "integer_array"})
    if "transition" in value["data"] and "transition" not in limits:
        value["data"]["transition"] = _coerce_rendered_numeric(
            value["data"]["transition"], {"type": "number"})
    # Validate known Home Assistant color and transition fields even when a
    # registered service exposes a permissive/absent schema.
    if "rgb_color" in value["data"]:
        _constraint(value["data"]["rgb_color"],
                    {"type": "integer_array", "length": 3, "min": 0, "max": 255}, "rgb_color")
    if "transition" in value["data"]:
        _constraint(value["data"]["transition"],
                    {"type": "number", "min": 0, "max": 3600}, "transition")
    canonical = json.dumps({"definition": config, "response": response, "action": value},
                           sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    hash_value = sha256(canonical.encode("utf-8")).hexdigest()
    return RenderedAction(value["action"], value["target"]["entity_id"],
                          value["data"], hash_value, reason)


def revalidate_approved(config: Mapping[str, Any], response: Mapping[str, Any],
                        approval_hash: str) -> RenderedAction:
    """Fail closed when the template or response changed after approval."""
    resolved = render_and_validate(config, response)
    if resolved is None or resolved.approval_hash != approval_hash:
        raise ActionValidationError("Approved action is stale or has changed")
    return resolved


def validate_homeassistant_service(hass, rendered: RenderedAction) -> dict:
    """Read-only Home Assistant service/target/schema validation.

    A service can be registered with no schema; in that case Home Assistant
    still validates its action when dispatched. This helper never calls it.
    """
    state = hass.states.get(rendered.target)
    if state is None or state.state in ("unknown", "unavailable"):
        raise ActionValidationError(f"Target {rendered.target} is unavailable")
    domain, service = rendered.name.split(".", 1)
    if domain != rendered.target.split(".", 1)[0]:
        raise ActionValidationError("Service and target domains must match")
    if not hass.services.has_service(domain, service):
        raise ActionValidationError(f"Home Assistant action {rendered.name} is not registered")
    payload = {**rendered.data, "entity_id": rendered.target}
    registry = hass.services.async_services()
    definition = registry.get(domain, {}).get(service)
    schema = getattr(definition, "schema", None)
    if schema is not None:
        try:
            if isinstance(schema, dict):
                import voluptuous as vol  # Bundled with Home Assistant
                schema = vol.Schema(schema)
            schema(payload)
        except Exception as exc:
            raise ActionValidationError(f"Home Assistant service data does not match the registered schema: {str(exc)[:180]}") from exc
    return payload
