"""Interpret per-request OpenRouter billing without balance-based estimates."""
from __future__ import annotations

from math import isfinite
from typing import Mapping, Any


def reported_request_cost(usage: Mapping[str, Any] | None) -> float | None:
    """Return provider-reported USD cost, or unknown; zero is a valid cost."""
    if not isinstance(usage, Mapping) or "cost" not in usage:
        return None
    value = usage["cost"]
    if isinstance(value, bool) or value is None:
        return None
    try:
        cost = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return cost if isfinite(cost) and cost >= 0 else None
