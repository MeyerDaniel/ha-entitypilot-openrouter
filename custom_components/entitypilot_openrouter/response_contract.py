"""Validate strict structured AI responses."""
from __future__ import annotations

from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, ValidationError




class ContractError(ValueError):
    """Schema, mapping or model-result contract was violated."""


def ensure_system_fields(schema: dict) -> dict:
    """Restore EntityPilot's stable control fields on JSON import/save.

    Preserve existing fields and custom status enums (heating agents may use
    keep/insufficient_data), never silently rename customer fields.  The
    provider requires all strict-schema properties to be present in required.
    """
    if not isinstance(schema, dict) or schema.get("type") != "object":
        raise ContractError("Response schema must be an object JSON Schema")
    result = __import__("copy").deepcopy(schema)
    props = result.setdefault("properties", {})
    if not isinstance(props, dict):
        raise ContractError("Response schema properties must be a mapping")
    if "status" not in props:
        props["status"] = {"type": "string", "enum": ["adjust", "no_change"]}
    if "reason" not in props:
        props["reason"] = {"type": "string", "minLength": 1, "maxLength": 255}
    if props["status"].get("type") != "string":
        raise ContractError("The reserved status field must have type string")
    if props["reason"].get("type") != "string":
        raise ContractError("The reserved reason field must have type string")
    if props["status"].get("description") in (None, "", "Agent decision. 'adjust' requests validated actions; other permitted status values report no requested adjustment, depending on the agent policy."):
        props["status"]["description"] = "AI decision: 'adjust' proposes a change; other statuses request no change."
    if props["reason"].get("description") in (None, "", "Brief factual explanation of the decision, displayed in the run history and approval review."):
        props["reason"]["description"] = "Brief explanation of the AI decision, shown in results and approval reviews."
    result["required"] = list(props)  # Strict OpenRouter mode requires all fields.
    result["additionalProperties"] = False
    return result


def check_schema(schema: dict) -> None:
    if not isinstance(schema, dict) or schema.get("type") != "object":
        raise ContractError("Response schema must be an object JSON Schema")
    try:
        Draft202012Validator.check_schema(schema)
    except SchemaError as exc:
        raise ContractError(str(exc)) from exc
    _check_strict_objects(schema, "#")


def _check_strict_objects(node: Any, location: str) -> None:
    """OpenRouter JSON Schema strict mode requires sealed, fully specified objects."""
    if isinstance(node, list):
        for index, child in enumerate(node):
            _check_strict_objects(child, f"{location}/{index}")
        return
    if not isinstance(node, dict):
        return
    if node.get("type") == "object":
        properties = node.get("properties", {})
        if not isinstance(properties, dict):
            raise ContractError(f"{location}: properties must be an object")
        if node.get("additionalProperties") is not False:
            raise ContractError(f"{location}: strict output requires additionalProperties:false")
        if set(node.get("required", [])) != set(properties):
            raise ContractError(f"{location}: strict output requires every property in required")
    for key in ("properties", "$defs", "definitions", "items", "anyOf", "oneOf", "allOf"):
        if key in node:
            _check_strict_objects(node[key], f"{location}/{key}")
    # properties/$defs are mappings of field names to schemas, not schemas themselves.
    if "type" not in node and "properties" not in node:
        for key, value in node.items():
            if isinstance(value, (dict, list)):
                _check_strict_objects(value, f"{location}/{key}")


def validate_response(data: Any, schema: dict) -> dict:
    check_schema(schema)
    try:
        Draft202012Validator(schema).validate(data)
    except ValidationError as exc:
        path = "/".join(map(str, exc.absolute_path))
        raise ContractError(f"Invalid response at /{path}: {exc.message}") from exc
    if not isinstance(data, dict):
        raise ContractError("Response must be a JSON object")
    return data
