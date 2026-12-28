"""A transport-only asynchronous OpenRouter API client.

Only allowlisted transport metadata is exposed through OpenRouterError. Provider
response bodies and HTTP header dumps never belong in Home Assistant logs.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

import aiohttp

from .model_catalog import ModelSpec
from .const import DEFAULT_CONNECT_TIMEOUT, DEFAULT_RESPONSE_TIMEOUT, DEFAULT_RETRIES, DEFAULT_RETRY_DELAY

_LOGGER = logging.getLogger(__name__)


class OpenRouterError(Exception):
    """Safe failure category and metadata; excludes response text and secrets."""

    def __init__(self, message: str, *, category: str = "provider_error",
                 http_status: int | None = None, provider_code: str | None = None,
                 request_id: str | None = None, retry_after_seconds: float | None = None):
        super().__init__(message)
        self.category = category
        self.http_status = http_status
        self.provider_code = provider_code
        self.request_id = request_id
        self.retry_after_seconds = retry_after_seconds
        self.retryable = False
        self.attempts = 1

    def diagnostic(self) -> dict:
        return {key: value for key, value in {
            "category": self.category, "http_status": self.http_status,
            "provider_code": self.provider_code, "request_id": self.request_id,
            "retry_after_seconds": self.retry_after_seconds,
            "retryable": self.retryable, "attempts": self.attempts,
        }.items() if value is not None}


def _safe_identifier(value: Any) -> str | None:
    """Keep only short ASCII identifiers, never untrusted provider prose."""
    if isinstance(value, (str, int)) and re.fullmatch(r"[a-zA-Z0-9_.:-]{1,80}", str(value)):
        return str(value)
    return None


def _provider_code(raw: str) -> str | None:
    try:
        data = json.loads(raw)
        error = data.get("error") if isinstance(data, dict) else None
        if isinstance(error, dict):
            return _safe_identifier(error.get("code") or error.get("type"))
    except (ValueError, TypeError, AttributeError):
        pass
    return None


def _retry_after(value: Any) -> float | None:
    try:
        if value is None or isinstance(value, bool):
            return None
        seconds = float(value)
        if 0 <= seconds <= 3600 and str(value).strip() and len(str(value)) <= 16:
            return seconds
    except (ValueError, TypeError, OverflowError):
        pass
    return None


@dataclass(frozen=True)
class Completion:
    content: dict
    model: str
    attempts: int
    usage: dict
    reasoning: str | None
    raw_text: str


class OpenRouterClient:
    def __init__(self, session: aiohttp.ClientSession, config: dict):
        self._session = session
        self._url = str(config["base_url"]).rstrip("/")
        self._token = config["api_token"]
        self._connect_timeout = float(config.get("connect_timeout", DEFAULT_CONNECT_TIMEOUT))
        self._response_timeout = float(config.get("response_timeout", DEFAULT_RESPONSE_TIMEOUT))
        self._retries = int(config.get("max_retries", DEFAULT_RETRIES))
        self._retry_delay = float(config.get("retry_delay", DEFAULT_RETRY_DELAY))

    async def _call(self, method: str, path: str, body: dict | None = None, params: dict | None = None,
                    capture_transport: Callable[[dict], Awaitable[None]] | None = None) -> dict:
        timeout = aiohttp.ClientTimeout(
            total=self._connect_timeout + self._response_timeout,
            sock_connect=self._connect_timeout,
            sock_read=self._response_timeout,
        )
        try:
            async with self._session.request(
                method,
                f"{self._url}/{path}",
                headers={
                    "Authorization": f"Bearer {self._token}",
                    "Content-Type": "application/json",
                    "X-Title": "EntityPilot for OpenRouter (community integration)",
                },
                json=body,
                params=params,
                timeout=timeout,
            ) as response:
                raw_text = await response.text()
                if capture_transport:
                    await capture_transport({
                        "http_status": response.status, "raw_text": raw_text,
                        "headers": {k: v for k, v in response.headers.items()
                                    if k.lower() in ("content-type", "retry-after", "x-request-id")},
                    })
                if response.status >= 400:
                    status = response.status
                    category = ("rate_limited" if status == 429 else
                                "authentication" if status == 401 else
                                "permission" if status == 403 else
                                "timeout" if status in (408, 504) else
                                "provider_error" if status >= 500 else "request_rejected")
                    raise OpenRouterError(f"OpenRouter HTTP {status} ({category.replace('_', ' ')})",
                                          category=category, http_status=status,
                                          provider_code=_provider_code(raw_text),
                                          request_id=_safe_identifier(response.headers.get("x-request-id")),
                                          retry_after_seconds=_retry_after(response.headers.get("retry-after")))
                try:
                    data = json.loads(raw_text)
                except json.JSONDecodeError as exc:
                    raise OpenRouterError("OpenRouter returned invalid JSON", category="invalid_json") from exc
                if not isinstance(data, dict):
                    raise OpenRouterError("OpenRouter returned a non-object response", category="invalid_json")
                return data
        except asyncio.TimeoutError as exc:
            raise OpenRouterError("OpenRouter request timed out", category="timeout") from exc
        except aiohttp.ClientError as exc:
            raise OpenRouterError("OpenRouter connection failed", category="network") from exc

    async def list_models(self) -> list[ModelSpec]:
        response = await self._call("GET", "models")
        return [ModelSpec.from_api(item) for item in response.get("data", [])]

    async def get_key(self) -> dict:
        return (await self._call("GET", "key")).get("data") or {}

    async def get_credits(self) -> dict:
        """Account-wide credits; requires an OpenRouter management API key."""
        return (await self._call("GET", "credits")).get("data") or {}

    async def model_rankings(self) -> dict:
        return await self._call("GET", "datasets/rankings-daily")

    async def complete(
        self,
        *,
        model: str,
        prompt: str,
        schema: dict,
        sampling: dict,
        reasoning: str,
        capture: Callable[[dict], Awaitable[None]] | None = None,
        capture_response: Callable[[dict], Awaitable[None]] | None = None,
        capture_transport: Callable[[dict], Awaitable[None]] | None = None,
        on_retry: Callable[[dict], Awaitable[None]] | None = None,
    ) -> Completion:
        body: dict[str, Any] = {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "assistant_response", "strict": True, "schema": schema},
            },
            "provider": {"require_parameters": True},
            "usage": {"include": True},
            "plugins": [{"id": "context-compression", "enabled": False}],
        }
        body.update({k: v for k, v in sampling.items() if v is not None})
        if reasoning != "off":
            body["reasoning"] = {"effort": reasoning}
        if capture:
            await capture(body)

        for attempt in range(self._retries + 1):
            try:
                response = await self._call("POST", "chat/completions", body=body,
                                            capture_transport=capture_transport)
                if capture_response:
                    await capture_response(response)
                try:
                    message = response["choices"][0]["message"]
                    raw_text = message["content"]
                    result = json.loads(raw_text)
                    if not isinstance(result, dict):
                        raise ValueError("Output must be a JSON object")
                except (KeyError, IndexError, TypeError, ValueError) as exc:
                    raise OpenRouterError("OpenRouter returned invalid structured output",
                                          category="invalid_response") from exc
                return Completion(
                    content=result,
                    model=response.get("model", model),
                    attempts=attempt + 1,
                    usage=response.get("usage") or {},
                    reasoning=message.get("reasoning"),
                    raw_text=raw_text,
                )
            except OpenRouterError as exc:
                exc.attempts = attempt + 1
                exc.retryable = (exc.category in ("network", "timeout", "rate_limited") or
                                 exc.http_status in (500, 502, 503, 504))
                if not exc.retryable or attempt >= self._retries:
                    raise
                # Respect numeric Retry-After (especially HTTP 429), but cap the
                # delay to avoid blocking an admin-triggered multi-case replay.
                delay = min(60.0, max(self._retry_delay * (attempt + 1),
                                      exc.retry_after_seconds or 0.0))
                event = {**exc.diagnostic(), "retry_delay_seconds": delay,
                         "next_attempt": attempt + 2}
                _LOGGER.warning("OpenRouter retry attempt=%s next=%s reason=%s http_status=%s delay=%.1fs request_id=%s",
                                exc.attempts, attempt + 2, exc.category, exc.http_status, delay,
                                exc.request_id or "-")
                if on_retry:
                    await on_retry(event)
                await asyncio.sleep(delay)
        raise OpenRouterError("OpenRouter retry loop exhausted", category="provider_error")
