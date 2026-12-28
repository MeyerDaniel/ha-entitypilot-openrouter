"""Per-agent, file-backed run journal: complete snapshots and append-only approval events.

The index uses Home Assistant Store; large payloads live in separate, atomically
written gzip JSON files. No Recorder data is summarized or sampled here.
"""
from __future__ import annotations

import asyncio
import copy
import gzip
import hashlib
import json
import logging
import os
import re
import shutil
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from homeassistant.helpers.storage import Store

from .const import (
    DOMAIN, DEFAULT_RUN_HISTORY_RETENTION_DAYS,
    MIN_RUN_HISTORY_RETENTION_DAYS, MAX_RUN_HISTORY_RETENTION_DAYS,
)

_LOGGER = logging.getLogger(__name__)
DEFAULT_RETENTION_DAYS = DEFAULT_RUN_HISTORY_RETENTION_DAYS
MAX_RETENTION_DAYS = MAX_RUN_HISTORY_RETENTION_DAYS
MIN_RETENTION_DAYS = MIN_RUN_HISTORY_RETENTION_DAYS
SECRET_FIELDS = ("api_token", "access_token", "authorization", "password", "secret", "api_key", "client_secret")


def check_retention_days(value):
    # HA NumberSelector may return a float even when configured with step=1.
    if (isinstance(value, bool) or not isinstance(value, (int, float))
            or not float(value).is_integer() or not MIN_RETENTION_DAYS <= value <= MAX_RETENTION_DAYS):
        raise ValueError("Run retention must be a whole number between 1 and 90 days")
    return int(value)


def redact(value):
    """Exclude credentials from permanent snapshots (including nested settings)."""
    if isinstance(value, dict):
        return {str(key): ("[REDACTED]" if any(secret in str(key).lower() for secret in SECRET_FIELDS)
                           else redact(item)) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [redact(item) for item in value]
    return value


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str, allow_nan=False).encode("utf-8")


def _write_gzip(path: Path, value):
    """Atomic replacement. Directory is private to the HA configuration owner."""
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    raw = json_bytes(value)
    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(prefix=".new-", suffix=".gz", dir=path.parent)
        with os.fdopen(fd, "wb") as handle:
            with gzip.GzipFile(fileobj=handle, mode="wb", compresslevel=6, mtime=0) as encoded:
                encoded.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    finally:
        if tmp and os.path.exists(tmp):
            os.unlink(tmp)
    return len(raw)


def _discover_run_files(directory: Path) -> list[Path]:
    """Scan archived journals in an executor; pathlib.glob may block the HA loop."""
    if not directory.exists():
        return []
    return list(directory.glob("*/run.json.gz"))


def _read_gzip(path: Path):
    with gzip.open(path, "rb") as stream:
        return json.loads(stream.read())


def _append_event(path: Path, event):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    with os.fdopen(fd, "ab") as handle:
        handle.write(json_bytes(event) + b"\n")
        handle.flush()
        os.fsync(handle.fileno())


def _read_events(path: Path):
    if not path.exists():
        return []
    with open(path, "rb") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def _safe_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", value):
        raise ValueError("Invalid identifier")
    return value


def _parse_timestamp(value):
    if not value:
        return None
    try:
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


class RunRepository:
    """One repository per integration config entry; lock serializes index/event updates."""

    def __init__(self, hass, entry_id):
        self.hass = hass
        self.entry_id = _safe_id(entry_id)
        self.directory = Path(hass.config.path(".storage", "entitypilot_openrouter_runs", self.entry_id))
        self._store = Store(hass, 1, f"{DOMAIN}.run_index_{self.entry_id}")
        self._lock = asyncio.Lock()
        self.records = []
        self.retention_days = DEFAULT_RETENTION_DAYS

    def _path(self, run_id, name="run.json.gz"):
        return self.directory / _safe_id(run_id) / name

    async def load(self, retention_days=DEFAULT_RETENTION_DAYS):
        self.retention_days = check_retention_days(retention_days)
        async with self._lock:
            stored = await self._store.async_load() or {}
            self.records = stored.get("runs", [])
            # Repair if an index update was interrupted after writing the run document.
            known = {row["id"] for row in self.records}
            for file in await asyncio.to_thread(_discover_run_files, self.directory):
                run_id = file.parent.name
                if run_id in known:
                    continue
                try:
                    document = await asyncio.to_thread(_read_gzip, file)
                    self.records.append(self._summary(document))
                except (OSError, ValueError, TypeError):
                    _LOGGER.exception("Could not recover EntityPilot run %s", file)
            await self._reconcile_interrupted()
            await self._cleanup_locked(retention_days)
            await self._save_index()

    def _summary(self, doc, legacy_id=None):
        execution = doc.get("execution") or {}
        response = doc.get("response") or {}
        review = doc.get("review_snapshot") or {}
        return {
            "id": doc["run_id"], "legacy_id": legacy_id, "imported_at": doc.get("imported_at"),
            "started_at": execution.get("started_at"), "finished_at": execution.get("finished_at"),
            "status": execution.get("status", "running"), "error": execution.get("error"),
            "model": response.get("model") or (doc.get("configuration") or {}).get("model"),
            "generation_id": response.get("generation_id"), "usage": response.get("usage") or {},
            "diagnostics": doc.get("diagnostics") or {},
            "review_status": doc.get("review_at_execution") or "not_evaluated",
            "mode": (doc.get("configuration") or {}).get("action_policy", {}).get("mode"),
            "approval_process": (doc.get("configuration") or {}).get("action_policy", {}).get("approval"),
            "approval_created_at": review.get("created_at"),
            "approval_expires_at": review.get("expires_at"),
            "proposal_id": doc.get("proposal_id"), "response_validation": response.get("validation"),
            "response_validation_error": response.get("validation_error"),
            "raw_response": None, "capture_files": doc.get("legacy_capture_paths") or {},
            "legacy_incomplete": bool(doc.get("legacy_incomplete")), "review_outcome": None,
        }

    async def _save_index(self):
        self.records.sort(key=lambda row: row.get("started_at") or "", reverse=True)
        await self._store.async_save({"schema_version": 1, "runs": self.records})

    async def _reconcile_interrupted(self):
        for item in self.records:
            if item.get("status") == "running":
                item["status"] = "interrupted"
                # The journal carries the authoritative recovery record, even if summary is stale.
                await asyncio.to_thread(_append_event, self._path(item["id"], "events.jsonl"), {
                    "id": uuid.uuid4().hex, "type": "execution_interrupted", "at": datetime.now(timezone.utc).isoformat(),
                    "message": "Home Assistant restarted before the execution completed",
                })
            events = await asyncio.to_thread(_read_events, self._path(item["id"], "events.jsonl"))
            self._apply_events(item, events)
            # Never resurrect an actionable pending approval after restart.
            previous = item.get("review_outcome") or {}
            if previous.get("status") == "applying":
                # We cannot infer which writes succeeded before the process exited.
                state = "verification_unknown"
                note = "An approval write was in progress during restart. Verify target values manually; nothing was replayed."
            elif previous.get("status") in ("pending", "validated") or (not previous and item.get("review_status") in ("pending", "validated")):
                try:
                    document = await asyncio.to_thread(_read_gzip, self._path(item["id"]))
                    expires = _parse_timestamp(previous.get("expires_at") or (document.get("review_snapshot") or {}).get("expires_at"))
                except (OSError, ValueError):
                    expires = None
                state = "expired" if expires and datetime.now(timezone.utc) >= expires else "interrupted"
                note = "The pending approval was interrupted by restart and is no longer actionable; run a new analysis."
            else:
                continue
            event = {"id": uuid.uuid4().hex, "type": "review_recovered", "at": datetime.now(timezone.utc).isoformat(),
                     "proposal_id": item.get("proposal_id"), "review": {"status": state, "error": note}}
            await asyncio.to_thread(_append_event, self._path(item["id"], "events.jsonl"), event)
            self._apply_events(item, [event])

    @staticmethod
    def _apply_events(summary, events):
        for event in events:
            if event.get("type") in ("review", "review_recovered", "legacy_review_outcome"):
                summary["review_outcome"] = event.get("review")
            if event.get("type") == "execution_interrupted":
                summary["status"] = "interrupted"

    async def start(self, run_id, configuration, started_at, *, retention_days):
        check_retention_days(retention_days)
        async with self._lock:
            doc = {"schema_version": 1, "run_id": _safe_id(run_id),
                   "agent": {"config_entry_id": self.entry_id, "title": configuration.get("name")},
                   "execution": {"started_at": started_at, "finished_at": None, "status": "running", "error": None},
                   "configuration": redact(copy.deepcopy(configuration)), "request": None, "response": None,
                   "diagnostics": {}, "review_at_execution": None, "proposal_id": None,
                   "retention_at_creation_days": retention_days, "legacy_incomplete": False}
            await asyncio.to_thread(_write_gzip, self._path(run_id), doc)
            self.records.insert(0, self._summary(doc))
            await self._save_index()

    async def record_request(self, run_id, body, *, rendered_prompt, window, effective_options):
        async with self._lock:
            # Write the actual outgoing body BEFORE sending it, not a reconstruction afterward.
            payload = json_bytes(body)
            await asyncio.to_thread(_write_gzip, self._path(run_id, "request.json.gz"), body)
            doc = await asyncio.to_thread(_read_gzip, self._path(run_id))
            doc["request"] = {"payload_file": "request.json.gz",
                              "payload_bytes": len(payload),
                              "payload_sha256": hashlib.sha256(payload).hexdigest(),
                              "window": window,
                              "effective_options": effective_options,
                              "rendered_prompt": rendered_prompt}
            await asyncio.to_thread(_write_gzip, self._path(run_id), doc)

    async def record_transport(self, run_id, transport):
        """Append each HTTP result (including errors and retries) in arrival order."""
        async with self._lock:
            event = {"at": datetime.now(timezone.utc).isoformat(), **transport}
            await asyncio.to_thread(_append_event, self._path(run_id, "transport.jsonl"), event)

    async def record_response(self, run_id, response):
        async with self._lock:
            payload = json_bytes(response)
            await asyncio.to_thread(_write_gzip, self._path(run_id, "response.json.gz"), response)
            doc = await asyncio.to_thread(_read_gzip, self._path(run_id))
            doc["provider_payload_bytes"] = len(payload)
            doc["provider_payload_sha256"] = hashlib.sha256(payload).hexdigest()
            await asyncio.to_thread(_write_gzip, self._path(run_id), doc)

    async def finish(self, run_id, run, review, *, proposal_id=None):
        async with self._lock:
            doc = await asyncio.to_thread(_read_gzip, self._path(run_id))
            doc["execution"].update({"finished_at": run.finished_at.isoformat() if run.finished_at else None,
                                     "status": run.status, "error": run.error, "attempts": run.attempts})
            doc["response"] = {"payload_file": "response.json.gz" if self._path(run_id, "response.json.gz").exists() else None,
                               "payload_bytes": doc.get("provider_payload_bytes"),
                               "payload_sha256": doc.get("provider_payload_sha256"),
                               "raw_text": run.raw_response, "parsed": run.parsed_response,
                               "model": run.model or run.response_model, "generation_id": run.generation_id,
                               "usage": run.usage, "validation": run.response_validation,
                               "validation_error": run.response_validation_error}
            doc["diagnostics"] = run.diagnostics
            doc["review_at_execution"] = review.get("status")
            doc["proposal_id"] = proposal_id
            doc["review_snapshot"] = review
            await asyncio.to_thread(_write_gzip, self._path(run_id), doc)
            row = next((i for i in self.records if i.get("id") == run_id), None)
            if row is None:
                self.records.insert(0, self._summary(doc))
                row = self.records[0]
            else:
                existing_outcome = row.get("review_outcome")
                row.update(self._summary(doc))
                row["review_outcome"] = existing_outcome
            await self._save_index()

    async def update_review(self, run_id, proposal_id, review):
        if not run_id or not proposal_id:
            return False
        async with self._lock:
            row = next((i for i in self.records if i.get("id") == run_id), None)
            if row is None:
                return False
            # Review IDs cannot be reassigned to a different historical run.
            if row.get("proposal_id") not in (None, proposal_id):
                return False
            event = {"id": uuid.uuid4().hex, "type": "review", "at": datetime.now(timezone.utc).isoformat(),
                     "proposal_id": proposal_id, "review": redact(copy.deepcopy(review))}
            await asyncio.to_thread(_append_event, self._path(run_id, "events.jsonl"), event)
            row["proposal_id"] = proposal_id
            row["review_outcome"] = event["review"]
            # Expiration belongs to the originating proposal, not the run retention.
            row["approval_created_at"] = review.get("created_at") or row.get("approval_created_at")
            row["approval_expires_at"] = review.get("expires_at") or row.get("approval_expires_at")
            await self._save_index()
            return True

    async def list(self):
        summaries = copy.deepcopy(self.records)
        for item in summaries:
            ended = _parse_timestamp(item.get("finished_at") or item.get("started_at") or item.get("imported_at"))
            item["expires_at"] = (ended + timedelta(days=self.retention_days)).isoformat() if ended else None
        return summaries

    async def detail(self, run_id, include_payload=False):
        _safe_id(run_id)
        if not any(i["id"] == run_id for i in self.records):
            return None
        try:
            doc = await asyncio.to_thread(_read_gzip, self._path(run_id))
            doc["events"] = await asyncio.to_thread(_read_events, self._path(run_id, "events.jsonl"))
            doc["transport_attempt_count"] = len(await asyncio.to_thread(
                _read_events, self._path(run_id, "transport.jsonl")
            ))
            if include_payload:
                for section in ("request", "response"):
                    path = self._path(run_id, f"{section}.json.gz")
                    doc[f"{section}_payload"] = await asyncio.to_thread(_read_gzip, path) if path.exists() else None
            return doc
        except (OSError, ValueError):
            _LOGGER.exception("Could not load EntityPilot run detail %s", run_id)
            return None

    async def artifact(self, run_id, kind):
        """Read one archived payload, not both, for the detail-on-demand UI."""
        _safe_id(run_id)
        if kind not in ("request", "response", "transport"):
            raise ValueError("Unknown artifact")
        if not any(row["id"] == run_id for row in self.records):
            return None
        if kind == "transport":
            return await asyncio.to_thread(_read_events, self._path(run_id, "transport.jsonl"))
        file = self._path(run_id, f"{kind}.json.gz")
        if not file.exists():
            return None
        return await asyncio.to_thread(_read_gzip, file)

    async def cleanup(self, retention_days):
        self.retention_days = check_retention_days(retention_days)
        async with self._lock:
            await self._cleanup_locked(self.retention_days)
            await self._save_index()

    async def _cleanup_locked(self, retention_days):
        now = datetime.now(timezone.utc)
        kept = []
        for row in self.records:
            finished = _parse_timestamp(row.get("finished_at") or row.get("started_at") or row.get("imported_at"))
            if finished is None or now - finished < timedelta(days=retention_days):
                kept.append(row)
                continue
            # Do not purge a pending approval that has not yet reached its own deadline.
            if row.get("review_status") == "pending" and not row.get("review_outcome"):
                try:
                    doc = await asyncio.to_thread(_read_gzip, self._path(row["id"]))
                    expires = _parse_timestamp((doc.get("review_snapshot") or {}).get("expires_at"))
                    if expires and expires > now:
                        kept.append(row)
                        continue
                except (OSError, ValueError):
                    kept.append(row)  # Fail safe on unreadable records.
                    continue
            try:
                await asyncio.to_thread(shutil.rmtree, self._path(row["id"]).parent)
            except FileNotFoundError:
                pass
            except OSError:
                _LOGGER.exception("Could not delete expired EntityPilot run %s", row["id"])
                kept.append(row)  # Do not remove its index entry if files remain.
                continue
        self.records = kept


    async def delete_agent_data(self) -> None:
        """Permanently remove this entry's run payloads and HA Store indexes."""
        async with self._lock:
            await self._store.async_remove()
            await asyncio.to_thread(shutil.rmtree, self.directory, ignore_errors=True)
            self.records.clear()
