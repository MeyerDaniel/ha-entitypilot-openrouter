"""Home Assistant state and full, unsampled Recorder history collector."""
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from .time_windows import TimeWindow
from .history_serialization import verified_encode, decode


class HistoryError(Exception):
    """Requested Recorder history could not be obtained completely."""


@dataclass
class Collection:
    content: dict
    records_by_entity: dict[str, int]
    initial_by_entity: dict[str, int]
    window: TimeWindow | None

    @property
    def total(self) -> int:
        return sum(self.records_by_entity.values())


def _query(hass, start, end, entities):
    from homeassistant.components.recorder import history

    return history.get_significant_states(
        hass, start, end, entity_ids=entities,
        include_start_time_state=True,
        significant_changes_only=False,
        minimal_response=False,
        no_attributes=False,
    )


def _serialize(state) -> dict:
    """Copy Home Assistant's immutable state snapshot before enrichment.

    State.as_dict() returns a ReadOnlyDict in modern Home Assistant. Never
    mutate that cached, immutable representation (or its nested attributes).
    A shallow copy is sufficient: only a top-level timestamp is potentially
    added, and all nested Recorder attributes remain unchanged.
    """
    record = dict(state.as_dict())
    last_reported = getattr(state, "last_reported", None)
    if last_reported is not None and "last_reported" not in record:
        record["last_reported"] = last_reported.isoformat()
    return record


async def collect(hass, state_entities: list[str], history_entities: list[str], window: TimeWindow | None) -> Collection:
    """Collect one stable window for all entities, preserving each Recorder row."""
    ordered = list(dict.fromkeys([*state_entities, *history_entities]))
    data: dict[str, Any] = {}
    for entity_id in ordered:
        state = hass.states.get(entity_id)
        data[entity_id] = {
            "current": _serialize(state) if state is not None else None
        }

    counts: dict[str, int] = {}
    boundaries: dict[str, int] = {}
    if history_entities:
        if window is None:
            raise HistoryError("Recorder history entities require a history window")
        from homeassistant.components.recorder import get_instance
        try:
            histories = await get_instance(hass).async_add_executor_job(
                _query, hass, window.utc_start, window.utc_end, history_entities
            )
        except Exception as exc:
            raise HistoryError(f"Recorder history request failed: {exc}") from exc
        for entity_id in dict.fromkeys(history_entities):
            rows = histories.get(entity_id) or []
            if not rows:
                raise HistoryError(
                    f"No Recorder records or initial state for {entity_id}. "
                    "Check Recorder exclusions and retention."
                )
            records = [_serialize(row) for row in rows]
            # Recorder may synthesize a snapshot exactly at window start.
            # It is a boundary, not proof of an event at that instant.
            initial = 1 if rows[0].last_updated <= window.utc_start else 0
            counts[entity_id] = len(records)
            boundaries[entity_id] = initial
            data[entity_id]["history"] = {
                "records": records,
                "initial_boundary_count": initial,
            }

    return Collection(
        content={"window": window.as_dict() if window is not None else None, "entities": data},
        records_by_entity=counts,
        initial_by_entity=boundaries,
        window=window,
    )


def build_prompt(instructions: str, collection: Collection) -> str:
    """Build a provider prompt from an independently validated wire document."""
    payload = verified_encode(collection.content)
    if collection.window is None:
        description = "Current-state-only request; no Recorder history."
    else:
        description = (
            "History uses entitypilot.history.v2: entity IDs are entity keys; "
            "history.values maps Unix millisecond UTC timestamps to original string states. "
            "record_extras preserves per-record metadata; timestamp_map may fall back to "
            "full records for ambiguous timestamps. Initial boundary records are snapshots "
            "NOT transitions. Current values are independent live snapshots. "
            "Reconstruct events chronologically and correlate entities by timestamp."
        )
    return (instructions + "\n\nHOME ASSISTANT CONTEXT (JSON). " + description + "\n"
            + json.dumps(payload, separators=(",", ":"), ensure_ascii=False, default=str))


def verify_prompt(prompt: str, collection: Collection) -> None:
    """Verify full record equality, not just record counts."""
    document = json.loads(prompt.rsplit("\n", 1)[-1])
    original = json.loads(json.dumps(collection.content, default=str, ensure_ascii=False))
    if decode(document) != original:
        raise HistoryError("History payload failed exact Recorder data round-trip verification")
