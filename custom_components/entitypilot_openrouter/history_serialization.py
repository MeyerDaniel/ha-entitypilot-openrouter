"""Wire-format boundary for collected Recorder data; never alters collection.

Compact v2 stores timestamp/state maps with shared attributes, and preserves all
other original State.as_dict() fields as per-record extras. Ambiguous keys (equal
millisecond timestamps, missing timestamps) use an ordered
full-record fallback rather than silently losing a measurement.
"""
from __future__ import annotations

import copy
import json
from datetime import datetime, timezone
from typing import Any


def _millis(value: str) -> str | None:
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return None
        epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
        delta = dt.astimezone(timezone.utc) - epoch
        return str((delta.days * 86400 + delta.seconds) * 1000 + delta.microseconds // 1000)
    except (ValueError, TypeError, OverflowError):
        return None


def encode(content: dict) -> dict:
    """Copy the collected context into a prompt wire document."""
    result = {"format": "entitypilot.history.v2", "timestamp_unit": "unix_ms",
              "window": copy.deepcopy(content.get("window")), "entities": {}}
    for entity_id, entry in content["entities"].items():
        encoded = {"current": copy.deepcopy(entry.get("current"))}
        history = entry.get("history")
        if history is not None:
            records = history["records"]
            keys = [_millis(r.get("last_updated")) for r in records]
            if any(k is None for k in keys) or len(set(keys)) != len(keys):
                # Duplicate millisecond timestamps cannot form a JSON map.
                encoded["history"] = {"encoding": "records", "records": copy.deepcopy(records),
                                      "initial_boundary_count": history["initial_boundary_count"]}
            else:
                shared = {}
                if records and all("attributes" in r and r["attributes"] == records[0].get("attributes") for r in records):
                    shared["attributes"] = copy.deepcopy(records[0].get("attributes"))
                values, extras = {}, {}
                for key, record in zip(keys, records):
                    values[key] = record["state"]
                    other = {k: copy.deepcopy(v) for k,v in record.items()
                             if k not in ("entity_id", "state") and not (k == "attributes" and "attributes" in shared)}
                    # Preserve the original timestamp string byte-for-byte for exact reconstruction.
                    # Normal UTC millisecond timestamps can be derived without a text field.
                    canonical = datetime.fromtimestamp(int(key)/1000, timezone.utc).isoformat(timespec="milliseconds")
                    if other.get("last_updated") == canonical:
                        other.pop("last_updated")
                    if other:
                        extras[key] = other
                encoded["history"] = {"encoding": "timestamp_map", "initial_boundary_count": history["initial_boundary_count"],
                                      **shared, "values": values}
                if extras:
                    encoded["history"]["record_extras"] = extras
        result["entities"][entity_id] = encoded
    return result


def decode(document: dict) -> dict:
    """Recreate original Recorder records for strict round-trip comparison."""
    if document.get("format") != "entitypilot.history.v2":
        return copy.deepcopy(document)
    result = {"window": copy.deepcopy(document.get("window")), "entities": {}}
    for entity_id, item in document["entities"].items():
        entry = {"current": copy.deepcopy(item.get("current"))}
        hist = item.get("history")
        if hist is not None:
            if hist["encoding"] == "records":
                records = copy.deepcopy(hist["records"])
            else:
                records = []
                for key, value in hist["values"].items():
                    record = {"entity_id": entity_id, "state": value}
                    if "attributes" in hist:
                        record["attributes"] = copy.deepcopy(hist["attributes"])
                    record["last_updated"] = datetime.fromtimestamp(int(key)/1000, timezone.utc).isoformat(timespec="milliseconds")
                    record.update(copy.deepcopy(hist.get("record_extras", {}).get(key, {})))
                    records.append(record)
            entry["history"] = {"records": records, "initial_boundary_count": hist["initial_boundary_count"]}
        result["entities"][entity_id] = entry
    return result


def verified_encode(content: dict) -> dict:
    # Normalize like the preexisting JSON transport. This also handles HA's
    # immutable nested ReadOnlyDict attributes without unsafe deepcopy.
    normalized = json.loads(json.dumps(content, default=str, ensure_ascii=False))
    encoded = encode(normalized)
    if decode(encoded) != normalized:
        raise ValueError("History serializer verification failed: original Recorder fields changed")
    return encoded
