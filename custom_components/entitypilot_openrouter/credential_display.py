"""One-way display hint for an OpenRouter token; never return the full secret."""
from __future__ import annotations


def mask_api_token(value: object) -> str:
    if not isinstance(value, str) or not value:
        return "Not Configured"
    if len(value) <= 6:
        return "••••••"  # Too short to reveal six characters safely.
    return value[:3] + "..." + value[-3:]
