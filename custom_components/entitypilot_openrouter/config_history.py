"""Durable, credential-free, immutable per-agent configuration revisions.

The Home Assistant config entry is always authoritative. SQLite is an audit,
compare, draft and restoration journal, never a replacement for config entries.
All filesystem I/O is dispatched to Home Assistant's executor.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .const import DOMAIN

SCHEMA_VERSION = 1
DATABASE_NAME = f"{DOMAIN}_config_history.sqlite3"
# Explicitly allow only fields understood by the existing configuration wizard.
# This deliberately prevents credentials or unknown future secrets entering history.
EDITABLE_FIELDS = frozenset({
    "name", "description", "prompt", "response_schema", "action_policy", "model",
    "model_context_length", "state_entities", "history_entities", "history_window",
    "sampling", "generation_values", "reasoning", "pricing", "model_list",
    "connect_timeout", "response_timeout", "max_retries", "retry_delay",
    "capture_request", "run_history_retention_days", "model_filters",
    "model_provider", "model_limit", "model_sort", "model_max_price",
})
# Some fields are managed by the wizard, not known by the Studio editor. Preserve
# them in Home Assistant, but never let Studio overwrite them.
SECRET_FIELDS = {"api_token", "api_key", "token", "password", "secret", "authorization"}


def snapshot_config(entry) -> dict[str, Any]:
    """Make a complete, restorable snapshot of known non-secret wizard fields."""
    effective = {**entry.data, **entry.options}
    data = {key: effective[key] for key in sorted(EDITABLE_FIELDS) if key in effective}
    data["name"] = effective.get("name") or entry.title
    # Always copy via JSON; prevents mutable nested config dictionaries leaking.
    return json.loads(json.dumps(data, ensure_ascii=False, allow_nan=False))


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def config_hash(value: dict) -> str:
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class RevisionConflict(ValueError):
    """Configuration has changed since the editor loaded it."""


class ConfigHistory:
    """One application-wide SQLite repository with serialized writes."""

    def __init__(self, hass):
        self.hass = hass
        self.path = Path(hass.config.path(".storage", DATABASE_NAME))
        self._lock = asyncio.Lock()

    def _open(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA busy_timeout=10000")
        return db

    def _init(self):
        with self._open() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS schema_meta (
                  key TEXT PRIMARY KEY, value TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS agents (
                  agent_id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  created_at TEXT NOT NULL,
                  last_seen_at TEXT NOT NULL,
                  active_revision_id TEXT,
                  active_config_hash TEXT,
                  archived_at TEXT);
                CREATE TABLE IF NOT EXISTS config_revisions (
                  revision_id TEXT PRIMARY KEY,
                  agent_id TEXT NOT NULL REFERENCES agents(agent_id),
                  revision_no INTEGER NOT NULL,
                  parent_revision_id TEXT,
                  restored_from_revision_id TEXT,
                  created_at TEXT NOT NULL,
                  source TEXT NOT NULL,
                  actor_user_id TEXT,
                  change_message TEXT NOT NULL,
                  snapshot_json TEXT NOT NULL,
                  config_hash TEXT NOT NULL,
                  format_version INTEGER NOT NULL,
                  UNIQUE(agent_id, revision_no));
                CREATE INDEX IF NOT EXISTS ix_revisions_agent
                  ON config_revisions(agent_id, revision_no DESC);
                CREATE TABLE IF NOT EXISTS config_drafts (
                  draft_id TEXT PRIMARY KEY,
                  agent_id TEXT NOT NULL REFERENCES agents(agent_id),
                  base_revision_id TEXT,
                  base_config_hash TEXT NOT NULL,
                  owner_user_id TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL,
                  draft_json TEXT NOT NULL,
                  validation_result TEXT);
                CREATE INDEX IF NOT EXISTS ix_drafts_agent ON config_drafts(agent_id, updated_at DESC);
                CREATE TABLE IF NOT EXISTS config_operations (
                  operation_id TEXT PRIMARY KEY,
                  agent_id TEXT NOT NULL REFERENCES agents(agent_id),
                  operation_type TEXT NOT NULL,
                  from_revision_id TEXT,
                  to_revision_id TEXT,
                  source_revision_id TEXT,
                  expected_hash TEXT,
                  target_hash TEXT,
                  target_snapshot_json TEXT,
                  status TEXT NOT NULL,
                  started_at TEXT NOT NULL,
                  finished_at TEXT,
                  actor_user_id TEXT,
                  error_message TEXT);
                CREATE INDEX IF NOT EXISTS ix_operations_agent ON config_operations(agent_id, started_at DESC);
            """)
            db.execute("INSERT OR IGNORE INTO schema_meta(key,value) VALUES('version',?)", (str(SCHEMA_VERSION),))
            version = db.execute("SELECT value FROM schema_meta WHERE key='version'").fetchone()[0]
            if int(version) != SCHEMA_VERSION:
                raise RuntimeError(f"Unsupported EntityPilot configuration database version: {version}")

    async def initialize(self):
        async with self._lock:
            await self.hass.async_add_executor_job(self._init)

    def _add_revision(self, db, agent_id, snap, source, actor, message, restored_from=None):
        old = db.execute("SELECT active_revision_id FROM agents WHERE agent_id=?", (agent_id,)).fetchone()
        parent = old[0] if old else None
        num = db.execute("SELECT COALESCE(MAX(revision_no),0)+1 FROM config_revisions WHERE agent_id=?", (agent_id,)).fetchone()[0]
        revision_id = uuid.uuid4().hex
        checksum = config_hash(snap)
        db.execute("""INSERT INTO config_revisions
            (revision_id,agent_id,revision_no,parent_revision_id,restored_from_revision_id,
             created_at,source,actor_user_id,change_message,snapshot_json,config_hash,format_version)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""", (
            revision_id,agent_id,num,parent,restored_from,utc_now(),source,actor,
            message,canonical_json(snap),checksum,SCHEMA_VERSION,
        ))
        db.execute("UPDATE agents SET active_revision_id=?, active_config_hash=? WHERE agent_id=?", (revision_id,checksum,agent_id))
        return {"revision_id": revision_id, "revision_no": num, "config_hash": checksum}

    def _synchronize(self, agent_id, name, snap):
        now = utc_now()
        with self._open() as db:
            db.execute("INSERT OR IGNORE INTO agents(agent_id,name,created_at,last_seen_at) VALUES(?,?,?,?)", (agent_id,name,now,now))
            db.execute("UPDATE agents SET name=?, last_seen_at=?, archived_at=NULL WHERE agent_id=?", (name,now,agent_id))
            current = db.execute("SELECT active_revision_id, active_config_hash FROM agents WHERE agent_id=?", (agent_id,)).fetchone()
            checksum = config_hash(snap)
            if current[1] == checksum:
                return {"revision_id":current[0],"config_hash":checksum,"created":False}
            # Reconcile a prepared operation after an interrupted HA restart.
            pending = db.execute("""SELECT operation_id,operation_type,actor_user_id,source_revision_id
                FROM config_operations WHERE agent_id=? AND status='prepared' AND target_hash=?
                ORDER BY started_at DESC LIMIT 1""",(agent_id,checksum)).fetchone()
            source = "recovered" if pending else ("initial" if current[0] is None else "external")
            message = ("Recovered configuration change after restart" if pending else
                       "Initial imported configuration" if current[0] is None else "Configuration changed outside Studio")
            result = self._add_revision(db,agent_id,snap,source,pending[2] if pending else None,message,pending[3] if pending else None)
            if pending:
                db.execute("UPDATE config_operations SET status='verified',finished_at=?,to_revision_id=? WHERE operation_id=?", (now,result['revision_id'],pending[0]))
            # Other incomplete prepared operations cannot be deemed successful.
            db.execute("""UPDATE config_operations SET status='interrupted',finished_at=?,error_message='Active config does not match expected target after restart'
                 WHERE agent_id=? AND status='prepared' AND operation_id != ?""", (now,agent_id,pending[0] if pending else ''))
            return {**result,"created":True}

    async def synchronize(self, entry):
        snap = snapshot_config(entry)
        async with self._lock:
            return await self.hass.async_add_executor_job(self._synchronize,entry.entry_id,entry.title,snap)

    def _list(self, agent_id):
        with self._open() as db:
            rows = db.execute("""SELECT revision_id,revision_no,parent_revision_id,restored_from_revision_id,
                created_at,source,actor_user_id,change_message,config_hash FROM config_revisions
                WHERE agent_id=? ORDER BY revision_no DESC LIMIT 250""",(agent_id,)).fetchall()
            return [dict(row) for row in rows]

    async def list_revisions(self, agent_id):
        return await self.hass.async_add_executor_job(self._list,agent_id)

    def _revision(self, agent_id, revision_id):
        with self._open() as db:
            row=db.execute("SELECT * FROM config_revisions WHERE agent_id=? AND revision_id=?",(agent_id,revision_id)).fetchone()
            if row is None:
                raise ValueError("Configuration revision not found")
            result=dict(row)
            result["snapshot"] = json.loads(result.pop("snapshot_json"))
            return result

    async def revision(self, agent_id, revision_id):
        return await self.hass.async_add_executor_job(self._revision,agent_id,revision_id)

    def _draft_save(self, agent_id, base_hash, payload, actor, draft_id):
        now=utc_now()
        with self._open() as db:
            if draft_id:
                current=db.execute("SELECT owner_user_id FROM config_drafts WHERE draft_id=? AND agent_id=?",(draft_id,agent_id)).fetchone()
                if not current:raise ValueError("Unknown draft")
                if current[0] != actor:raise PermissionError("Draft belongs to another administrator")
                db.execute("UPDATE config_drafts SET draft_json=?,updated_at=? WHERE draft_id=?",(canonical_json(payload),now,draft_id))
                return draft_id
            row=db.execute("SELECT active_revision_id FROM agents WHERE agent_id=?",(agent_id,)).fetchone()
            if not row:raise ValueError("Agent has not been synchronized")
            draft_id=uuid.uuid4().hex
            db.execute("""INSERT INTO config_drafts(draft_id,agent_id,base_revision_id,base_config_hash,owner_user_id,created_at,updated_at,draft_json)
                VALUES(?,?,?,?,?,?,?,?)""",(draft_id,agent_id,row[0],base_hash,actor,now,now,canonical_json(payload)))
            return draft_id

    async def save_draft(self, agent_id, base_hash, payload, actor, draft_id=None):
        async with self._lock:
            return await self.hass.async_add_executor_job(self._draft_save,agent_id,base_hash,payload,actor,draft_id)

    def _draft_list(self,agent_id,actor):
        with self._open() as db:
            return [dict(row) for row in db.execute("SELECT draft_id,base_revision_id,base_config_hash,created_at,updated_at FROM config_drafts WHERE agent_id=? AND owner_user_id=? ORDER BY updated_at DESC LIMIT 30",(agent_id,actor)).fetchall()]

    async def list_drafts(self,agent_id,actor):
        return await self.hass.async_add_executor_job(self._draft_list,agent_id,actor)

    def _draft_read(self,agent_id,draft_id,actor):
        with self._open() as db:
            row=db.execute("SELECT draft_json,base_config_hash FROM config_drafts WHERE agent_id=? AND draft_id=? AND owner_user_id=?",(agent_id,draft_id,actor)).fetchone()
            if not row:raise ValueError("Unknown draft")
            return {"configuration":json.loads(row[0]),"base_hash":row[1]}

    async def read_draft(self,agent_id,draft_id,actor):
        return await self.hass.async_add_executor_job(self._draft_read,agent_id,draft_id,actor)

    def _begin(self,agent_id,operation_type,expected,target,actor,source_revision):
        operation_id=uuid.uuid4().hex
        with self._open() as db:
            db.execute("""INSERT INTO config_operations(operation_id,agent_id,operation_type,from_revision_id,
              source_revision_id,expected_hash,target_hash,target_snapshot_json,status,started_at,actor_user_id)
              VALUES(?,?,?,(SELECT active_revision_id FROM agents WHERE agent_id=?),?,?,?,?,'prepared',?,?)""",
              (operation_id,agent_id,operation_type,agent_id,source_revision,expected,config_hash(target),canonical_json(target),utc_now(),actor))
        return operation_id

    async def begin(self,agent_id,operation_type,expected,target,actor,source_revision=None):
        async with self._lock:
            return await self.hass.async_add_executor_job(self._begin,agent_id,operation_type,expected,target,actor,source_revision)

    def _complete(self,agent_id,operation_id,target,actor,message,source_revision):
        with self._open() as db:
            row=db.execute("SELECT expected_hash,target_hash,status FROM config_operations WHERE operation_id=? AND agent_id=?",(operation_id,agent_id)).fetchone()
            if not row or row[2]!='prepared' or row[1]!=config_hash(target):raise RevisionConflict("Prepared operation is missing or changed")
            result=self._add_revision(db,agent_id,target,'restore' if source_revision else 'studio',actor,message,source_revision)
            db.execute("UPDATE config_operations SET status='verified',finished_at=?,to_revision_id=? WHERE operation_id=?",(utc_now(),result['revision_id'],operation_id))
            return result

    async def complete(self,agent_id,operation_id,target,actor,message,source_revision=None):
        async with self._lock:
            return await self.hass.async_add_executor_job(self._complete,agent_id,operation_id,target,actor,message,source_revision)

    def _fail(self,operation_id,error):
        with self._open() as db:
            db.execute("UPDATE config_operations SET status='failed',finished_at=?,error_message=? WHERE operation_id=? AND status='prepared'",(utc_now(),str(error)[:500],operation_id))

    async def fail(self,operation_id,error):
        async with self._lock:
            await self.hass.async_add_executor_job(self._fail,operation_id,error)

    def _delete_agent(self, agent_id: str) -> None:
        """Erase every agent-scoped revision, draft, operation and agent row.

        Child rows intentionally do not use cascade in v1 schema; delete them
        explicitly in one SQLite transaction, leaving other agents untouched.
        """
        db = self._open()
        try:
            # Erase freed record bytes and compact SQLite pages, without
            # dropping any other agent's records or touching core.config_entries.
            db.execute("PRAGMA secure_delete=ON")
            for table in ("config_drafts", "config_operations", "config_revisions"):
                db.execute(f"DELETE FROM {table} WHERE agent_id=?", (agent_id,))
            db.execute("DELETE FROM agents WHERE agent_id=?", (agent_id,))
            db.commit()
            db.execute("VACUUM")
        finally:
            db.close()

    async def delete_agent(self, agent_id: str) -> None:
        async with self._lock:
            await self.hass.async_add_executor_job(self._delete_agent, agent_id)
