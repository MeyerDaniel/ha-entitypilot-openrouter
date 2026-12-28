"""Credential-free evaluation journal, isolated from execution and approval storage.

Evaluations NEVER write to RunRepository or Home Assistant. Metadata is indexed
in a Store; full replay details are held in atomic, private gzip documents.
"""
from __future__ import annotations

import asyncio
import copy
import shutil
import uuid
import math
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .run_repository import _safe_id, _write_gzip, _read_gzip, redact

EVALUATION_KEY = f"{DOMAIN}_evaluation"
RETENTION_DAYS = 90
MAX_INDEX = 200


def _expired_checkpoints(directory, cutoff_timestamp):
    if not directory.is_dir():
        return []
    result = []
    for file in directory.glob('*.partial.json.gz'):
        try:
            if file.stat().st_mtime < cutoff_timestamp:
                result.append(file)
        except OSError:
            continue
    return result


def utcnow():
    return datetime.now(timezone.utc)


class EvaluationRepository:
    def __init__(self, hass, agent_id):
        self.hass = hass
        self.agent_id = _safe_id(agent_id)
        self.directory = Path(hass.config.path('.storage', 'entitypilot_openrouter_evaluations', self.agent_id))
        self._store = Store(hass, 1, f'{DOMAIN}.evaluation_index_{self.agent_id}')
        self._lock = asyncio.Lock()
        self._ready = False
        self.rows = []
        self.shadow = {'enabled': False, 'last_run_at': None, 'today': None, 'daily_count': 0,
                       'candidate_source': 'active', 'candidate_id': None}
        self.outcomes = []
        self.goal = None
        self.pending = []

    async def load(self):
        if self._ready:
            return
        async with self._lock:
            if self._ready:
                return
            saved = await self._store.async_load() or {}
            self.rows = list(saved.get('evaluations') or [])
            self.shadow.update(saved.get('shadow') or {})
            self.outcomes = list(saved.get('outcomes') or [])
            self.goal = saved.get('goal')
            self.pending = list(saved.get('pending') or [])
            await self._prune_locked()
            await self._save()
            self._ready = True

    async def _save(self):
        await self._store.async_save({'evaluations': self.rows,
                                      'outcomes': self.outcomes, 'shadow': self.shadow,
                                      'goal': self.goal, 'pending': self.pending})

    async def _prune_locked(self):
        cutoff = utcnow() - timedelta(days=RETENTION_DAYS)
        kept = []
        for row in self.rows:
            try:
                date = datetime.fromisoformat(row['created_at'])
                recent = date >= cutoff
            except (ValueError, KeyError, TypeError):
                recent = False
            if recent and len(kept) < MAX_INDEX:
                kept.append(row)
            else:
                path = self.directory / (_safe_id(row['id']) + '.json.gz')
                await asyncio.to_thread(path.unlink, missing_ok=True)
        self.rows = kept
        self.outcomes = [item for item in self.outcomes if item.get('checked_at', '') >= cutoff.isoformat()][:1000]
        self.pending = [item for item in self.pending if item.get('due_at', '') >= cutoff.isoformat()][:500]
        # Interrupted case checkpoints are retained for investigation but cannot
        # accumulate indefinitely. Stat/glob must never block the HA event loop.
        stale = await asyncio.to_thread(_expired_checkpoints, self.directory, cutoff.timestamp())
        for file in stale:
            await asyncio.to_thread(file.unlink, missing_ok=True)

    async def checkpoint(self, job_id, kind, cases):
        """Durably save completed read-only cases before beginning the next one.

        A restart leaves this snapshot available for forensic recovery, but
        NEVER automatically sends another billable OpenRouter request.
        """
        await self.load()
        identifier = _safe_id(job_id)
        doc = redact(copy.deepcopy({'job_id': identifier, 'kind': kind,
                                     'saved_at': utcnow().isoformat(), 'cases': cases}))
        await asyncio.to_thread(_write_gzip, self.directory / (identifier + '.partial.json.gz'), doc)

    async def discard_checkpoint(self, job_id):
        identifier = _safe_id(job_id)
        await asyncio.to_thread((self.directory / (identifier + '.partial.json.gz')).unlink, missing_ok=True)

    async def append(self, kind, detail):
        await self.load()
        identifier = uuid.uuid4().hex
        date = utcnow().isoformat()
        doc = redact(copy.deepcopy({'id': identifier, 'kind': kind, 'created_at': date, **detail}))
        summary = {'id': identifier, 'kind': kind, 'created_at': date,
                   'cases': len(doc.get('cases') or []),
                   'metrics': doc.get('metrics') or {},
                   'description': str(doc.get('description') or '')[:140]}
        async with self._lock:
            await asyncio.to_thread(_write_gzip, self.directory / (identifier + '.json.gz'), doc)
            self.rows.insert(0, summary)
            await self._prune_locked()
            await self._save()
        return summary

    async def list(self):
        await self.load()
        return {'evaluations': copy.deepcopy(self.rows),
                'outcomes': copy.deepcopy(self.outcomes[:250]),
                'shadow': copy.deepcopy(self.shadow),
                'goal': copy.deepcopy(self.goal),
                'pending_count': len(self.pending)}

    async def detail(self, identifier):
        await self.load()
        identifier = _safe_id(identifier)
        if not any(row['id'] == identifier for row in self.rows):
            raise ValueError('Unknown evaluation ID')
        return await asyncio.to_thread(_read_gzip, self.directory / (identifier + '.json.gz'))

    async def configure_shadow(self, enabled, source='active', candidate_id=None):
        await self.load()
        async with self._lock:
            self.shadow.update({'enabled': bool(enabled), 'candidate_source': source,
                                'candidate_id': candidate_id})
            await self._save()
            return copy.deepcopy(self.shadow)

    async def reserve_shadow(self, at, *, min_interval_minutes=15, daily_limit=24):
        await self.load()
        async with self._lock:
            if not self.shadow.get('enabled'):
                return False
            day = at.date().isoformat()
            if self.shadow.get('today') != day:
                self.shadow.update({'today': day, 'daily_count': 0})
            previous = self.shadow.get('last_run_at')
            if previous:
                try:
                    elapsed = at - datetime.fromisoformat(previous)
                    if elapsed < timedelta(minutes=min_interval_minutes):
                        return False
                except (ValueError, TypeError):
                    return False
            if self.shadow.get('daily_count', 0) >= daily_limit:
                return False
            self.shadow['last_run_at'] = at.isoformat()
            self.shadow['daily_count'] = self.shadow.get('daily_count', 0) + 1
            await self._save()
            return True

    async def configure_goal(self, goal):
        """Optional read-only observation criterion. Nothing here grants writes."""
        if goal is not None:
            if not isinstance(goal, dict) or set(goal) != {'entity_id','comparison','target','tolerance','delay_minutes'}:
                raise ValueError('Goal must contain entity_id, comparison, target, tolerance and delay_minutes')
            entity = goal['entity_id']
            if not isinstance(entity, str) or not re.fullmatch(r'[a-z_][a-z0-9_]*\.[a-z0-9_]+', entity):
                raise ValueError('Goal observation must reference one fixed Home Assistant entity')
            if goal['comparison'] not in ('at_least','at_most','within'):
                raise ValueError('Goal comparison must be at_least, at_most or within')
            for name in ('target','tolerance'):
                value = goal[name]
                if isinstance(value, bool) or type(value) not in (int,float) or not math.isfinite(value):
                    raise ValueError(f'Goal {name} must be a finite number')
            if not -100000 <= goal['target'] <= 100000 or not 0 <= goal['tolerance'] <= 10000:
                raise ValueError('Goal target or tolerance is outside accepted limits')
            minutes = goal['delay_minutes']
            if type(minutes) is not int or not 1 <= minutes <= 1440:
                raise ValueError('Goal observation delay must be 1–1440 minutes')
        await self.load()
        async with self._lock:
            self.goal = copy.deepcopy(goal)
            # Old criteria must not silently fire after a goal is replaced or removed.
            self.pending = [check for check in self.pending if check.get('kind') != 'goal']
            await self._save()
            return copy.deepcopy(self.goal)

    async def schedule_checks(self, checks):
        await self.load()
        async with self._lock:
            if len(self.pending) + len(checks) > 500:
                raise ValueError('Too many pending outcome checks')
            self.pending.extend(copy.deepcopy(checks))
            await self._save()

    async def due_checks(self, timestamp):
        await self.load()
        async with self._lock:
            return copy.deepcopy([row for row in self.pending if row['due_at'] <= timestamp.isoformat()])

    async def complete_checks(self, checks, outcomes):
        await self.load()
        identifiers = {row['id'] for row in checks}
        async with self._lock:
            self.pending = [row for row in self.pending if row['id'] not in identifiers]
            self.outcomes = (copy.deepcopy(outcomes) + self.outcomes)[:1000]
            await self._prune_locked()
            await self._save()

    async def append_outcomes(self, items):
        await self.load()
        async with self._lock:
            self.outcomes = (list(items) + self.outcomes)[:1000]
            await self._prune_locked()
            await self._save()

    async def delete_agent(self):
        await self._store.async_remove()
        if self.directory.exists():
            await asyncio.to_thread(shutil.rmtree, self.directory)
