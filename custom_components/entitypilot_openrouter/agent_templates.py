"""Standalone, credential-free starter template for Configuration Studio."""
from __future__ import annotations
import json
from pathlib import Path

DEFAULT_CONFIG_FILE = Path(__file__).parent / "templates" / "default_agent.json"


def load_default_agent() -> dict:
    with DEFAULT_CONFIG_FILE.open(encoding="utf-8") as stream:
        data = json.load(stream)
    if not isinstance(data, dict):
        raise ValueError("Invalid bundled default agent configuration")
    return data
