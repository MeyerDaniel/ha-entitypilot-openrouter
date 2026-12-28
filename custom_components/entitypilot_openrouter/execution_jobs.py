"""Durable EntityPilot jobs and atomic per-agent admission.

One active task per agent across service requests, Console and Evaluation.
No queued requests and no automatic replay after HA restart. The Console
and Evaluation frontends launch background jobs without a mode dialog.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone, timedelta
import logging
import uuid

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.helpers.storage import Store
from homeassistant.exceptions import HomeAssistantError

from .const import DOMAIN, STATUS_OK
from .evaluation_repository import EVALUATION_KEY

KEY = f"{DOMAIN}_execution_jobs"
_LOGGER = logging.getLogger(__name__)
ACTIVE = frozenset(("accepted", "running"))
FINISHED = frozenset(("completed", "failed", "interrupted"))
VISIBLE_SECONDS = 75
PRODUCTION_STEPS = 8  # Milestones, not an estimate of network wait time.


def now():
    return datetime.now(timezone.utc).isoformat()


class AgentAlreadyRunning(HomeAssistantError):
    """An existing agent operation owns the admission slot."""


class JobManager:
    def __init__(self, hass):
        self.hass = hass
        self._store = Store(hass, 1, KEY)
        self._gate = asyncio.Lock()
        self.jobs = []
        self._active = {}
        self._tasks = set()
        self._ready = False

    async def initialize(self):
        async with self._gate:
            if self._ready:
                return
            saved = await self._store.async_load() or {}
            self.jobs = list(saved.get("jobs") or [])[:200]
            for job in self.jobs:
                if job.get("status") in ACTIVE:
                    job.update(status="interrupted", finished_at=now(),
                               reason="Home Assistant restarted while this job was running. Not resumed to prevent duplicate provider requests or actions.")
            await self._store.async_save({"jobs": self.jobs})
            self._ready = True

    async def _save(self):
        await self._store.async_save({"jobs": self.jobs[:200]})

    def _lookup(self, job_id):
        return next((job for job in self.jobs if job.get("id") == job_id), None)

    def active_for(self, agent_id):
        return self._lookup(self._active.get(agent_id))

    async def begin(self, agent_id, kind, mode="background", total=1):
        if mode not in ("foreground", "background"):
            raise ValueError("Mode must be foreground or background")
        if kind not in ("agent", "backtest", "comparison", "shadow"):
            raise ValueError("Unsupported job type")
        await self.initialize()
        async with self._gate:
            active = self.active_for(agent_id)
            if active:
                reason = (f"Agent already running {active['kind']} job {active['id'][:12]} "
                          f"(started {active['started_at']}). New request rejected; it was not queued.")
                _LOGGER.warning("EntityPilot duplicate rejected agent=%s active_job=%s kind=%s", agent_id, active['id'], kind)
                raise AgentAlreadyRunning(reason)
            job = {"id": uuid.uuid4().hex, "agent_id": agent_id, "kind": kind,
                   "mode": mode, "status": "accepted", "started_at": now(),
                   "finished_at": None, "total": PRODUCTION_STEPS if kind == "agent" else max(1, int(total)), "completed": 0,
                   "progress_unit": "steps" if kind == "agent" else "cases",
                   "approval_required": False,
                   "failed_cases": 0, "stage": "Starting", "reason": None,
                   "result_id": None, "result_kind": None}
            self._active[agent_id] = job["id"]
            self.jobs.insert(0, job)
            # Never evict an active job; the admission map must always resolve.
            active_rows = [x for x in self.jobs if x['status'] in ACTIVE]
            completed_rows = [x for x in self.jobs if x['status'] not in ACTIVE][:100]
            keep = {x['id'] for x in active_rows + completed_rows}
            self.jobs = [x for x in self.jobs if x['id'] in keep]
            try:
                # Fail closed: don't start an operation without a durable admission record.
                await self._save()
            except Exception:
                self._active.pop(agent_id, None)
                self.jobs.remove(job)
                raise
        _LOGGER.info("EntityPilot job started agent=%s job=%s kind=%s mode=%s", agent_id, job["id"], kind, mode)
        return dict(job)

    async def progress(self, job_id, *, completed=None, total=None, stage=None, failed_cases=None, step=None):
        async with self._gate:
            job = self._lookup(job_id)
            if not job or job['status'] not in ACTIVE:
                return
            if step is not None and job.get("kind") == "agent":
                # Only completed milestones advance the progress counter. Waiting
                # for an external API never falsely increases the percentage.
                job["completed"] = max(job.get("completed", 0), min(PRODUCTION_STEPS, int(step)))
            elif completed is not None:
                job['completed'] = int(completed)
            if total is not None:
                job['total'] = int(total)
            if failed_cases is not None:
                job['failed_cases'] = int(failed_cases)
            if stage:
                job['stage'] = str(stage)[:130]
            job['status'] = 'running'
            await self._save()

    async def finish(self, job_id, status, *, reason=None, result_id=None, result_kind=None, approval_required=False):
        async with self._gate:
            job = self._lookup(job_id)
            if not job or job['status'] in FINISHED:
                return
            job.update(status=status, finished_at=now(), stage='Finished',
                       reason=str(reason)[:300] if reason else None,
                       result_id=result_id, result_kind=result_kind,
                       approval_required=bool(approval_required))
            if status == 'completed':
                job['completed'] = job['total']
            # Persist final status before freeing the slot. If storage fails,
            # hold admission closed rather than risking an untracked overlap.
            await self._save()
            if self._active.get(job['agent_id']) == job_id:
                del self._active[job['agent_id']]
        _LOGGER.info('EntityPilot job finished agent=%s job=%s kind=%s status=%s',
                     job['agent_id'], job_id, job['kind'], status)

    def _launch(self, coroutine):
        task = self.hass.async_create_task(coroutine)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _production(self, job, coordinator, kwargs):
        previous_run_id = coordinator._active_run_id
        try:
            await self.progress(job['id'], stage='Preparing agent execution')
            response = await coordinator.execute(_job_id=job['id'], **kwargs)
            run_id = coordinator._active_run_id
            # Completion of the AI request does not imply a pending approval was
            # approved or applied. Route the result shortcut to Agent Console.
            review = response.get('review') if isinstance(response, dict) else None
            approval_required = bool((isinstance(review, dict) and review.get('status') == 'pending')
                                     or getattr(getattr(coordinator, 'review', None), 'pending', False))
            await self.finish(job['id'], 'completed', result_id=run_id, result_kind='run',
                              approval_required=approval_required)
            # Do not trigger Shadow Mode until the production slot is released.
            evaluator = self.hass.data.get(EVALUATION_KEY)
            if evaluator is not None and coordinator.run.status == STATUS_OK:
                evaluator.on_run_complete(coordinator.entry.entry_id, run_id)
            return response
        except BaseException as exc:
            # Never put untrusted provider errors / secrets into the job journal.
            reason = ('Execution cancelled' if isinstance(exc, asyncio.CancelledError)
                      else 'Run failed; inspect Execution History and EntityPilot logs.')
            await self.finish(job['id'], 'interrupted' if isinstance(exc, asyncio.CancelledError) else 'failed', reason=reason,
                              result_id=(coordinator._active_run_id if coordinator._active_run_id != previous_run_id else None), result_kind='run')
            raise

    async def production_service(self, coordinator, **kwargs):
        """Existing synchronous ask API: same admission and execution as Console."""
        job = await self.begin(coordinator.entry.entry_id, 'agent', mode='foreground')
        return await self._production(job, coordinator, kwargs)

    async def start_production(self, coordinator, *, mode='background', **kwargs):
        job = await self.begin(coordinator.entry.entry_id, 'agent', mode=mode)
        async def worker():
            try:
                await self._production(job, coordinator, kwargs)
            except Exception:
                _LOGGER.exception('EntityPilot background agent execution failed agent=%s job=%s', coordinator.entry.entry_id, job['id'])
        self._launch(worker())
        return job

    async def start_evaluation(self, manager, agent_id, kind, kwargs, *, mode='background'):
        job = await self.begin(agent_id, kind, mode=mode, total=kwargs.get('limit') or 1)
        async def worker():
            async def update(completed, total, failed_cases, stage):
                await self.progress(job['id'], completed=completed, total=total, failed_cases=failed_cases, stage=stage)
            try:
                result = await manager.evaluate(agent_id, kind, **kwargs, progress=update, job_id=job['id'])
                await self.finish(job['id'], 'completed', result_id=result['summary']['id'], result_kind='evaluation')
            except BaseException as exc:
                reason = ('Evaluation cancelled' if isinstance(exc, asyncio.CancelledError)
                          else 'Evaluation failed; inspect EntityPilot logs and saved diagnostics.')
                await self.finish(job['id'], 'interrupted' if isinstance(exc, asyncio.CancelledError) else 'failed', reason=reason)
                if not isinstance(exc, asyncio.CancelledError):
                    _LOGGER.exception('EntityPilot evaluation job failed agent=%s job=%s', agent_id, job['id'])
        self._launch(worker())
        return job

    async def list(self):
        await self.initialize()
        return {'jobs': [dict(x) for x in self.jobs[:60]], 'visible_seconds': VISIBLE_SECONDS}

    async def remove_agent(self, agent_id):
        await self.initialize()
        async with self._gate:
            if agent_id in self._active:
                raise AgentAlreadyRunning('Cannot delete an agent with an active job; let it finish first.')
            self.jobs = [job for job in self.jobs if job['agent_id'] != agent_id]
            await self._save()


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/jobs/list'})
@websocket_api.async_response
async def ws_jobs_list(hass, connection, msg):
    try:
        connection.send_result(msg['id'], await hass.data[KEY].list())
    except Exception:
        connection.send_error(msg['id'], 'job_failed', 'Could not list EntityPilot jobs')


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/jobs/agent/start',
                                  vol.Required('agent_id'): str,
                                  vol.Optional('mode', default='background'): vol.In(('foreground','background')),
                                  vol.Optional('window'): str})
@websocket_api.async_response
async def ws_jobs_agent_start(hass, connection, msg):
    try:
        coordinator = hass.data.get(DOMAIN, {}).get(msg['agent_id'])
        if coordinator is None:
            raise ValueError('Agent not loaded')
        job = await hass.data[KEY].start_production(coordinator, mode='background', window=msg.get('window'),
                                                  start=None, end=None, capture_request=False)
        connection.send_result(msg['id'], {'job': job})
    except AgentAlreadyRunning as exc:
        connection.send_error(msg['id'], 'already_running', str(exc))
    except Exception:
        connection.send_error(msg['id'], 'job_failed', 'Could not start agent; inspect EntityPilot logs')


def register_jobs_commands(hass):
    websocket_api.async_register_command(hass, ws_jobs_list)
    websocket_api.async_register_command(hass, ws_jobs_agent_start)
