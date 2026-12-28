"""Opt-in local copies of OpenRouter requests for auditing.

No authorization headers are persisted. Prompt contents may be sensitive.
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any


def _atomic_write_text(path: Path, content: str) -> None:
    """Write a mode-0600 file atomically, without exposing secrets to logs."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp_name: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent,
            prefix=".openrouter-", suffix=".tmp", delete=False,
        ) as temporary:
            temp_name = temporary.name
            os.chmod(temp_name, 0o600)
            temporary.write(content)
        os.replace(temp_name, path)
    finally:
        if temp_name is not None and os.path.exists(temp_name):
            os.unlink(temp_name)


def _write_request_copy(json_file: Path, prompt_file: Path, body: dict[str, Any]) -> None:
    """Save the exact logical HTTP JSON body and unescaped prompt for inspection.

    Headers are never included; therefore the API bearer token is not saved.
    The prompt can still contain private Home Assistant state/attributes.
    """
    if "messages" not in body or not body["messages"]:
        raise ValueError("OpenRouter request contains no messages")
    prompt = body["messages"][0]["content"]
    if not isinstance(prompt, str):
        raise ValueError("OpenRouter request message is not text")
    _atomic_write_text(json_file, json.dumps(body, ensure_ascii=False, indent=2) + "\n")
    _atomic_write_text(prompt_file, prompt)


def _write_response_copy(json_file: Path, text_file: Path, body: dict[str, Any]) -> None:
    """Capture the full OpenRouter API response, even if model JSON is invalid.

    Files are private (0600) and contain no request Authorization header.
    They can nevertheless contain private Home Assistant information echoed
    in the AI answer, so they must not be publicly served.
    """
    choices = body.get("choices") or []
    message = (choices[0].get("message") or {}) if choices and isinstance(choices[0], dict) else {}
    raw = message.get("content")
    text = raw if isinstance(raw, str) else json.dumps(raw, ensure_ascii=False)
    _atomic_write_text(json_file, json.dumps(body, ensure_ascii=False, indent=2) + "\n")
    _atomic_write_text(text_file, text)
