"""Static, non-executing discovery of Home Assistant Jinja entity references.

Only literal entity IDs are recognized. Dynamic references are reported rather
than guessed. Discovery never modifies configuration or grants sharing rights.
"""
from __future__ import annotations

import re
from typing import Any

from jinja2 import Environment, TemplateSyntaxError, nodes

_ENTITY_ID = re.compile(r"^[a-z_][a-z0-9_]*\.[a-z0-9_]+$")
_FUNCTIONS = {"states", "state_attr", "is_state", "is_state_attr", "has_value", "expand", "is_state_attr", "closest", "ref"}


def discover_prompt_entities(prompt: str) -> dict[str, Any]:
    if not isinstance(prompt, str):
        return {"entities": [], "dynamic_references": [], "syntax_error": "Prompt is not text"}
    if "{{" not in prompt and "{%" not in prompt:
        return {"entities": [], "dynamic_references": [], "syntax_error": None}
    try:
        tree = Environment().parse(prompt)
    except TemplateSyntaxError as exc:
        return {"entities": [], "dynamic_references": [], "syntax_error": str(exc)}
    found: set[str] = set()
    dynamic: set[str] = set()

    def add(value: str) -> None:
        if _ENTITY_ID.fullmatch(value):
            found.add(value)

    for node in tree.find_all(nodes.Call):
        fn = node.node.name if isinstance(node.node, nodes.Name) else None
        if fn not in _FUNCTIONS:
            continue
        if not node.args:
            dynamic.add(f"{fn}(…)")
            continue
        args = node.args if fn == "expand" else node.args[:1]
        for arg in args:
            if isinstance(arg, nodes.Const) and isinstance(arg.value, str):
                if fn == "ref" and not _ENTITY_ID.fullmatch(arg.value):
                    dynamic.add("ref(invalid entity ID)")
                else:
                    add(arg.value)
            else:
                dynamic.add(f"{fn}(dynamic)")

    # Catch HA patterns such as states.sensor.my_sensor and states['sensor.id']
    for node in tree.find_all(nodes.Getattr):
        if isinstance(node.node, nodes.Getattr) and isinstance(node.node.node, nodes.Name) and node.node.node.name == "states":
            add(f"{node.node.attr}.{node.attr}")
    for node in tree.find_all(nodes.Getitem):
        base = node.node
        if isinstance(base, nodes.Name) and base.name in ("states", "entities"):
            if isinstance(node.arg, nodes.Const) and isinstance(node.arg.value, str):
                add(node.arg.value)
            else:
                dynamic.add(f"{base.name}[dynamic]")
    return {"entities": sorted(found), "dynamic_references": sorted(dynamic), "syntax_error": None}


def prompt_dependency_report(prompt: str, state_entities=None, history_entities=None) -> dict[str, Any]:
    result = discover_prompt_entities(prompt)
    configured = set(state_entities or []) | set(history_entities or [])
    result["missing"] = sorted(set(result["entities"]) - configured)
    result["ready"] = not result["missing"] and not result["dynamic_references"] and not result["syntax_error"]
    return result


def with_current_state_references(configuration: dict) -> dict:
    """Include statically detected Jinja dependencies as current-state inputs.

    Existing Recorder selections take precedence. This is a pure transformation
    so it can be used during validation without mutating a stored configuration.
    """
    result = discover_prompt_entities(configuration.get("prompt", ""))
    if result["syntax_error"]:
        raise ValueError("Invalid prompt Jinja syntax: " + result["syntax_error"])
    if result["dynamic_references"]:
        raise ValueError("Dynamic prompt entity references require literal entity IDs: " +
                         ", ".join(result["dynamic_references"]))
    states = list(configuration.get("state_entities") or [])
    history = set(configuration.get("history_entities") or [])
    for entity_id in result["entities"]:
        if entity_id not in history and entity_id not in states:
            states.append(entity_id)
    return {**configuration, "state_entities": states}


def resolve_ref(entity_id: str) -> str:
    """Prompt-only Jinja helper: returns ID; never performs a HA state lookup."""
    if not isinstance(entity_id, str) or not _ENTITY_ID.fullmatch(entity_id):
        raise ValueError("ref() requires a literal, valid Home Assistant entity ID")
    return entity_id
