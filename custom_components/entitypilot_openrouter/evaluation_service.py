"""Agent Evaluation orchestration: backtest, comparison, outcomes, shadow.

All evaluation replay and shadow requests are strictly read-only: no coordinator
execution, proposal staging or HA service calls. Network calls use the existing
OpenRouter client only after an administrator explicitly initiates or opts in.
"""
from __future__ import annotations

import asyncio
import copy
import logging
import re
import time
import uuid
from datetime import timedelta
from datetime import datetime, timezone

from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
import voluptuous as vol

from .config_history import snapshot_config
from .const import DOMAIN
from .evaluation_engine import (EvaluationError, archive_case, frozen_prompt,
                                 compare_decisions, compare_proposals, compare_output_fields, archived_baseline,
                                 score_response, metrics, verify_outcome, verify_goal)
from .evaluation_recorder import checkpoints, historic_case
from .evaluation_repository import EvaluationRepository, EVALUATION_KEY, utcnow
from .openrouter_client import OpenRouterClient, OpenRouterError
from .execution_jobs import KEY as JOBS_KEY, AgentAlreadyRunning

_LOGGER = logging.getLogger(__name__)
MAX_CASES = 12


def _public_error(exc: Exception) -> str:
    """Allowlisted diagnostics only. Never echo an untrusted provider response."""
    if isinstance(exc, OpenRouterError):
        status = f"HTTP {exc.http_status}" if exc.http_status else exc.category.replace('_', ' ')
        code = f", code {exc.provider_code}" if exc.provider_code else ""
        request = f", request {exc.request_id}" if exc.request_id else ""
        return (f"OpenRouter {status}{code}{request}; "
                f"{exc.attempts} attempt(s). "
                + ("Rate limited; check quota or retry later." if exc.category == 'rate_limited' else
                   "Authentication failed; check the configured API token." if exc.category == 'authentication' else
                   "Connection timed out; check provider availability." if exc.category == 'timeout' else
                   "Provider returned an invalid response." if exc.category in ('invalid_response', 'invalid_json') else
                   "Check provider availability and model settings."))
    if isinstance(exc, EvaluationError):
        return str(exc)[:300]
    if isinstance(exc, (ValueError, PermissionError)):
        message = str(exc)[:300]
        if any(fragment in message.lower() for fragment in ('token', 'api_key', 'bearer', 'authorization', 'secret')):
            return 'Evaluation validation failed. Check the Home Assistant logs.'
        return message
    return f"Evaluation failed ({type(exc).__name__}). Check the Home Assistant logs."


def _failure_detail(exc: Exception, *, role: str, model: str) -> dict:
    """Persist just enough information to investigate without leaking credentials."""
    result = {'stage': role, 'exception_type': type(exc).__name__,
              'message': _public_error(exc),
              'model': model if re.fullmatch(r'[a-zA-Z0-9_./:-]{1,128}', str(model)) else '[invalid model id]'}
    if isinstance(exc, OpenRouterError):
        result.update(exc.diagnostic())
        result['elapsed_ms'] = getattr(exc, 'elapsed_ms', None)
        result['retry_history'] = getattr(exc, 'retry_history', [])
    else:
        result['category'] = 'historical_validation' if isinstance(exc, EvaluationError) else 'evaluation_error'
        if isinstance(exc, EvaluationError):
            result['reason'] = _public_error(exc)
    return result


def _log_failure(agent_id: str, run_id: str, role: str, detail: dict) -> None:
    # No exception traceback here: aiohttp exceptions can include URLs/headers.
    _LOGGER.error('EntityPilot evaluation failed agent=%s run=%s role=%s model=%s '
                  'category=%s exception=%s http_status=%s code=%s request_id=%s attempts=%s elapsed_ms=%s reason=%s',
                  agent_id, run_id, role, detail.get('model'), detail.get('category'), detail.get('exception_type'),
                  detail.get('http_status'), detail.get('provider_code'), detail.get('request_id'),
                  detail.get('attempts'), detail.get('elapsed_ms'),
                  detail.get('reason', 'See saved evaluation diagnostics'))



class EvaluationManager:
    def __init__(self, hass):
        self.hass = hass
        self.repositories = {}
        self.locks = {}
        self.tasks = set()
        self._timer = None
        self._pending_lock = asyncio.Lock()

    def start(self):
        if self._timer is None:
            from homeassistant.helpers.event import async_track_time_interval
            self._timer = async_track_time_interval(self.hass, self._tick, timedelta(seconds=10), cancel_on_shutdown=True)

    @callback
    def _tick(self, _now):
        """Home Assistant must run this callback on the event loop, not the executor."""
        self._task(self.process_pending())

    async def repository(self, agent_id):
        repo = self.repositories.get(agent_id)
        if repo is None:
            repo = EvaluationRepository(self.hass, agent_id)
            self.repositories[agent_id] = repo
        await repo.load()
        return repo

    def agent(self, agent_id):
        entry = self.hass.config_entries.async_get_entry(agent_id)
        if entry is None or entry.domain != DOMAIN:
            raise ValueError('Unknown EntityPilot agent')
        coordinator = self.hass.data.get(DOMAIN, {}).get(agent_id)
        if coordinator is None:
            raise ValueError('Agent is not loaded')
        return entry, coordinator

    async def candidate_config(self, agent_id, source, ref=None, actor=None):
        entry, _ = self.agent(agent_id)
        if source == 'active':
            return snapshot_config(entry)
        from .config_studio import HISTORY_KEY
        history = self.hass.data[HISTORY_KEY]
        if source == 'revision' and ref:
            return (await history.revision(agent_id, ref))['snapshot']
        if source == 'draft' and ref and actor:
            return (await history.read_draft(agent_id, ref, actor))['configuration']
        raise ValueError('Candidate must be Active, a saved Revision or your Draft')

    async def archived_cases(self, agent_id, run_ids, limit):
        _, coordinator = self.agent(agent_id)
        repo = coordinator.run_repository
        if not isinstance(run_ids, list) or len(run_ids) > MAX_CASES:
            raise ValueError(f'Select at most {MAX_CASES} run IDs')
        known = {row['id'] for row in await repo.list() if row.get('status') == 'ok'}
        selected = list(run_ids) if run_ids else [row['id'] for row in await repo.list() if row.get('status') == 'ok'][:limit]
        if not selected:
            raise ValueError('No successful archived runs are available for replay')
        cases = []
        for identifier in selected[:MAX_CASES]:
            if identifier not in known:
                raise ValueError('Run ID is missing or is not a successful archived run')
            detail = await repo.detail(identifier)
            if detail is None:
                raise ValueError('Archived run details are unavailable')
            payload = await repo.artifact(identifier, 'request')
            try:
                cases.append(archive_case(detail, payload))
            except EvaluationError as exc:
                cases.append({'run_id': identifier, 'error': str(exc)})
        return cases

    async def evaluate_one(self, agent_id, case, configuration):
        if 'error' in case:
            return {'run_id': case['run_id'], 'skipped_reason': case['error']}
        entry, _ = self.agent(agent_id)
        effective = {**entry.data, **entry.options}
        if not effective.get('api_token'):
            raise EvaluationError('Agent has no OpenRouter credential')
        if not isinstance(configuration.get('model'), str) or not configuration['model']:
            raise EvaluationError('Candidate has no model')
        # Configuration validation is intentionally local: no settings are saved.
        from .config_studio import _validate
        validated = _validate(configuration)
        captured = case['context']['entities']
        required = set(validated.get('state_entities') or []) | set(validated.get('history_entities') or [])
        missing = sorted(required - set(captured))
        if missing:
            raise EvaluationError('Historical input is missing required entities: ' + ', '.join(missing[:6]))
        for entity_id in validated.get('history_entities') or []:
            if 'history' not in captured.get(entity_id, {}):
                raise EvaluationError(f'Historical input has no history for {entity_id}')
        archived_window = (case['context'].get('window') or {}).get('expression')
        expected_window = validated.get('history_window') or '-4h'
        if validated.get('history_entities') and archived_window != expected_window:
            raise EvaluationError('Historical history-window settings differ. Use Recorder checkpoint replay to reconstruct this configuration.')
        prompt = frozen_prompt(validated['prompt'], case, self.hass.config.time_zone)
        client = OpenRouterClient(async_get_clientsession(self.hass), effective)
        started = time.monotonic()
        retry_events = []

        async def on_retry(event):
            retry_events.append(event)
            _LOGGER.warning('EntityPilot evaluation retry agent=%s run=%s model=%s '
                            'attempt=%s next_attempt=%s category=%s http_status=%s delay=%ss',
                            agent_id, case['run_id'], validated['model'], event.get('attempts'),
                            event.get('next_attempt'), event.get('category'),
                            event.get('http_status'), event.get('retry_delay_seconds'))

        try:
            completion = await client.complete(
                model=validated['model'], prompt=prompt,
                schema=validated['response_schema'], sampling=validated.get('sampling') or {},
                reasoning=validated.get('reasoning') or 'off', on_retry=on_retry)
        except OpenRouterError as exc:
            exc.elapsed_ms = round((time.monotonic() - started) * 1000)
            exc.retry_history = retry_events
            raise
        took = round((time.monotonic() - started) * 1000)
        outcome = score_response(completion.content, validated, case['context'])
        usage = completion.usage or {}
        raw_cost = usage.get('cost')
        try:
            cost = float(raw_cost) if raw_cost is not None else None
        except (TypeError, ValueError):
            cost = None
        return {'run_id': case['run_id'], 'timestamp': case['timestamp'],
                'model': completion.model, 'candidate': outcome,
                'response': completion.content, 'reference_status':
                (case.get('reference') or {}).get('status'),
                'agrees': compare_decisions(case.get('reference'), completion.content),
                'latency_ms': took, 'attempts': completion.attempts, 'retry_history': retry_events,
                'cost_usd': cost, 'usage': usage,
                'context_source': case.get('context_source', 'immutable_archived_request'),
                'prompt_replay': 'frozen_timestamp_and_historical_context'}

    async def evaluate(self, agent_id, kind, *, limit=6, run_ids=None,
                       candidate_source='active', candidate_id=None,
                       baseline_source='archived', baseline_id=None, actor=None,
                       input_source='archive', period_days=7, interval_minutes=30,
                       progress=None, job_id=None):
        if kind not in ('backtest', 'comparison'):
            raise ValueError('Unknown evaluation type')
        if not isinstance(limit, int) or not 1 <= limit <= MAX_CASES:
            raise ValueError('Evaluation limit must be 1–12')
        lock = self.locks.setdefault(agent_id, asyncio.Lock())
        if lock.locked():
            raise ValueError('An evaluation is already running for this agent')
        async with lock:
            if input_source not in ('archive', 'recorder'):
                raise ValueError('Input Source must be Archive or Recorder')
            candidate = await self.candidate_config(agent_id, candidate_source, candidate_id, actor)
            if input_source == 'archive':
                cases = await self.archived_cases(agent_id, run_ids or [], limit)
            else:
                times = checkpoints(utcnow(), days=period_days,
                                    interval_minutes=interval_minutes, limit=limit)
                cases = []
                for at in times:
                    try:
                        cases.append(await historic_case(self.hass, candidate, at))
                    except EvaluationError as exc:
                        cases.append({'run_id': 'recorder_' + at.strftime('%Y%m%dT%H%M%SZ'),
                                      'error': str(exc), 'timestamp': at.isoformat()})
            baseline = None
            if kind == 'comparison' and input_source == 'recorder' and baseline_source == 'archived':
                raise ValueError('Recorder comparisons require an explicit Baseline Configuration; there is no recorded AI response at each checkpoint')
            if kind == 'comparison' and baseline_source != 'archived':
                baseline = await self.candidate_config(agent_id, baseline_source, baseline_id, actor)
                comparable_fields = ('state_entities', 'history_entities', 'history_window')
                for field in comparable_fields:
                    if baseline.get(field) != candidate.get(field):
                        raise ValueError(f'{field} differs between configurations; comparison inputs must be identical')
            output = []
            repo = await self.repository(agent_id)
            if progress: await progress(0, len(cases), 0, "Preparing historical cases")
            _LOGGER.info('EntityPilot evaluation started agent=%s kind=%s cases=%s candidate_model=%s input=%s',
                         agent_id, kind, len(cases), candidate.get('model'), input_source)
            for case in cases:
                if 'error' in case:
                    _LOGGER.warning('EntityPilot evaluation historical case unavailable agent=%s run=%s',
                                    agent_id, case['run_id'])
                    output.append({'run_id': case['run_id'], 'skipped_reason': case['error']})
                    if job_id: await repo.checkpoint(job_id, kind, output)
                    if progress: await progress(len(output), len(cases), sum(bool(x.get('skipped_reason')) for x in output), 'Historical case skipped')
                    continue
                row = {'run_id': case['run_id'], 'timestamp': case['timestamp']}
                _LOGGER.debug('EntityPilot evaluation case started agent=%s run=%s candidate_model=%s',
                              agent_id, case['run_id'], candidate.get('model'))
                if baseline is not None:
                    try:
                        base = await self.evaluate_one(agent_id, case, baseline)
                        row['baseline'] = base['candidate']
                        row['baseline_response'] = base.get('response')
                        row['baseline_model'] = base.get('model')
                    except Exception as exc:
                        error = _failure_detail(exc, role='baseline', model=baseline.get('model'))
                        row['baseline_error'] = error['message']
                        row['baseline_failure'] = error
                        _log_failure(agent_id, case['run_id'], 'baseline', error)
                else:
                    row['baseline'] = archived_baseline(case)
                    row['baseline_response'] = case.get('reference')
                    row['baseline_model'] = case.get('reference_model')
                try:
                    candidate_result = await self.evaluate_one(agent_id, case, candidate)
                    row.update(candidate_result)
                    row['agrees'] = compare_decisions(row.get('baseline_response'), candidate_result.get('response'))
                    row['proposal_comparison'] = compare_proposals(row.get('baseline'), row.get('candidate'))
                    row['output_comparison'] = compare_output_fields(
                        row.get('baseline_response'), row.get('response'),
                        row.get('baseline'), row.get('candidate'))
                    _LOGGER.info('EntityPilot evaluation case complete agent=%s run=%s model=%s '
                                 'decision_agreement=%s proposal_agreement=%s latency_ms=%s attempts=%s',
                                 agent_id, case['run_id'], row.get('model'), row.get('agrees'),
                                 row['proposal_comparison'].get('agreement'), row.get('latency_ms'),
                                 row.get('attempts'))
                except Exception as exc:
                    detail = _failure_detail(exc, role='candidate', model=candidate.get('model'))
                    row['skipped_reason'] = detail['message']
                    row['failure'] = detail
                    row['latency_ms'] = detail.get('elapsed_ms')
                    _log_failure(agent_id, case['run_id'], 'candidate', detail)
                output.append(row)
                if job_id: await repo.checkpoint(job_id, kind, output)
                if progress: await progress(len(output), len(cases), sum(bool(x.get('skipped_reason')) for x in output),
                                           f"Completed case {len(output)} of {len(cases)}")
            doc = {'description': f'{kind.title()} · {candidate_source} vs {baseline_source}',
                   'cases': output, 'metrics': metrics(output), 'configuration': {
                       'candidate': {'source': candidate_source, 'id': candidate_id,
                                     'model': candidate.get('model')},
                       'baseline': {'source': baseline_source, 'id': baseline_id,
                                    'model': baseline.get('model') if baseline else 'archived'},
                   }, 'safety': {'home_assistant_actions_executed': 0,
                                 'approvals_created': 0,
                                 'input_source': input_source + '_historical_snapshots',
                                 'limitations': 'Archived situations only. No physical counterfactual simulated; '
                                                'agreement is not accuracy. Network inference can incur charges.'}}
            summary = await repo.append(kind, doc)
            if job_id: await repo.discard_checkpoint(job_id)
            _LOGGER.info('EntityPilot evaluation persisted agent=%s evaluation=%s kind=%s '
                         'evaluated=%s skipped=%s decision_agreement=%s proposal_agreement=%s',
                         agent_id, summary['id'], kind, doc['metrics']['evaluated'],
                         doc['metrics']['skipped'], doc['metrics']['decision_agreement'],
                         doc['metrics']['proposal_agreement'])
            return {'summary': summary, 'result': doc}

    async def configure_shadow(self, agent_id, enabled, source, reference, actor):
        self.agent(agent_id)
        if enabled:
            await self.candidate_config(agent_id, source, reference, actor)
            if source == 'draft':
                raise ValueError('Drafts are private; save a revision before enabling persistent Shadow Mode')
        repo = await self.repository(agent_id)
        return await repo.configure_shadow(enabled, source, reference)

    def on_run_complete(self, agent_id, run_id):
        async def worker():
            # Production releases its slot before calling this hook.
            repo = await self.repository(agent_id)
            if not repo.shadow.get('enabled'):
                return
            jobs = self.hass.data.get(JOBS_KEY)
            shadow_job = None
            if jobs is not None:
                try:
                    shadow_job = await jobs.begin(agent_id, 'shadow', mode='background')
                except AgentAlreadyRunning:
                    _LOGGER.info('Shadow evaluation skipped: agent %s is already running', agent_id)
                    return
            failed_shadow = False
            try:
                repo = await self.repository(agent_id)
                if not await repo.reserve_shadow(utcnow()):
                    return
                source = repo.shadow.get('candidate_source', 'active')
                ref = repo.shadow.get('candidate_id')
                candidate = await self.candidate_config(agent_id, source, ref)
                cases = await self.archived_cases(agent_id, [run_id], 1)
                case = cases[0]
                result = await self.evaluate_one(agent_id, case, candidate)
                await repo.append('shadow', {
                    'description': 'Shadow evaluation after production run',
                    'cases': [result], 'metrics': metrics([result]),
                    'configuration': {'candidate': {'source': source, 'id': ref,
                                                    'model': candidate.get('model')}},
                    'safety': {'home_assistant_actions_executed': 0, 'approvals_created': 0}})
            except Exception as exc:
                failed_shadow = True
                detail = _failure_detail(exc, role='shadow', model=(
                    candidate.get('model') if 'candidate' in locals() else 'unknown'))
                _log_failure(agent_id, run_id, 'shadow', detail)
                try:
                    repository = await self.repository(agent_id)
                    failure = {'run_id': run_id, 'skipped_reason': detail['message'], 'failure': detail}
                    await repository.append('shadow', {
                        'description': 'Shadow evaluation skipped',
                        'cases': [failure], 'metrics': metrics([failure]),
                        'safety': {'home_assistant_actions_executed': 0,
                                   'approvals_created': 0}})
                except Exception:
                    _LOGGER.exception('Could not persist shadow evaluation failure')
            finally:
                if shadow_job is not None:
                    await jobs.finish(shadow_job['id'], 'failed' if failed_shadow else 'completed')
        self._task(worker())

    async def configure_goal(self, agent_id, goal):
        self.agent(agent_id)
        repo = await self.repository(agent_id)
        return await repo.configure_goal(goal)

    async def record_submitted(self, agent_id, run_id, changes, submitted):
        """Durably schedule both state verification and optional user goal.

        The calling coordinator has already executed the service. Failure to
        enqueue an observation must never be construed as execution failure.
        """
        if not submitted:
            return
        repo = await self.repository(agent_id)
        now = utcnow()
        snapshots = [copy.deepcopy(item.as_dict() if hasattr(item,'as_dict') else item)
                     for item in changes if (item.entity_id if hasattr(item,'entity_id')
                                             else item.get('entity_id')) in submitted]
        checks = [{'id':uuid.uuid4().hex, 'kind':'state', 'run_id':run_id,
                   'due_at':(now+timedelta(seconds=10)).isoformat(),
                   'change':snapshot} for snapshot in snapshots]
        if repo.goal:
            checks.append({'id':uuid.uuid4().hex, 'kind':'goal', 'run_id':run_id,
                           'due_at':(now+timedelta(minutes=repo.goal['delay_minutes'])).isoformat(),
                           'goal':copy.deepcopy(repo.goal),
                           'source_actions':[s.get('parameter') for s in snapshots]})
        if checks:
            await repo.schedule_checks(checks)

    async def process_pending(self):
        """Resume due observations even after HA restart. Never write devices."""
        if self._pending_lock.locked():
            return
        async with self._pending_lock:
            active = list(self.hass.data.get(DOMAIN, {}))
            for agent_id in active:
                try:
                    repo = await self.repository(agent_id)
                    due = await repo.due_checks(utcnow())
                    if not due:
                        continue
                    outcomes = []
                    for check in due:
                        goal = check.get('goal') if check['kind'] == 'goal' else None
                        change = check.get('change') or {}
                        entity_id = goal['entity_id'] if goal else change.get('entity_id')
                        state = self.hass.states.get(entity_id)
                        observation = dict(state.as_dict()) if state else None
                        verdict = verify_goal(goal,observation) if goal else verify_outcome(change,observation)
                        outcomes.append({'run_id':check.get('run_id'),
                                         'parameter':'Custom Goal' if goal else change.get('parameter'),
                                         'entity_id':entity_id, 'kind':check['kind'],
                                         'checked_at':utcnow().isoformat(),
                                         'service_submitted':True, **verdict})
                    await repo.complete_checks(due,outcomes)
                except Exception:
                    _LOGGER.exception('EntityPilot outcome observation failed for agent %s',agent_id)

    def _task(self, coroutine):
        task = self.hass.async_create_task(coroutine)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def delete_agent(self, agent_id):
        repo = await self.repository(agent_id)
        await repo.delete_agent()
        self.repositories.pop(agent_id, None)
        self.locks.pop(agent_id, None)

    async def list(self, agent_id):
        self.agent(agent_id)
        repo = await self.repository(agent_id)
        result = await repo.list()
        _, coordinator = self.agent(agent_id)
        runs = await coordinator.run_repository.list()
        total = len(runs)
        ok = sum(row.get('status') == 'ok' for row in runs)
        errors = sum(row.get('status') == 'error' for row in runs)
        outcomes = result['outcomes']
        result['scorecard'] = {'runs': total, 'successful_runs': ok, 'failed_runs': errors,
                              'outcomes_verified': sum(o['result'] == 'verified' for o in outcomes),
                              'outcomes_mismatched': sum(o['result'] == 'mismatch' for o in outcomes),
                              'outcomes_unverifiable': sum(o['result'] not in ('verified','mismatch') for o in outcomes),
                              'goal_verified': sum(o.get('kind')=='goal' and o['result']=='verified' for o in outcomes),
                              'goal_mismatched': sum(o.get('kind')=='goal' and o['result']=='mismatch' for o in outcomes),
                              'note': 'Counts cover retained run and evaluation records; no accuracy claim.'}
        result['available_runs'] = [{'id': row['id'], 'started_at': row.get('started_at'),
                                     'model': row.get('model')} for row in runs if row.get('status') == 'ok'][:100]
        return result


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/evaluation/list',
                                   vol.Required('agent_id'): str})
@websocket_api.async_response
async def ws_evaluation_list(hass, connection, msg):
    try:
        connection.send_result(msg['id'], await hass.data[EVALUATION_KEY].list(msg['agent_id']))
    except Exception as exc:
        connection.send_error(msg['id'], 'evaluation_failed', _public_error(exc))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/evaluation/detail',
                                   vol.Required('agent_id'): str,
                                   vol.Required('evaluation_id'): str})
@websocket_api.async_response
async def ws_evaluation_detail(hass, connection, msg):
    try:
        hass.data[EVALUATION_KEY].agent(msg['agent_id'])
        repo = await hass.data[EVALUATION_KEY].repository(msg['agent_id'])
        connection.send_result(msg['id'], await repo.detail(msg['evaluation_id']))
    except Exception as exc:
        connection.send_error(msg['id'], 'evaluation_failed', _public_error(exc))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/evaluation/run',
                                   vol.Required('agent_id'): str,
                                   vol.Required('kind'): vol.In(('backtest', 'comparison')),
                                   vol.Optional('limit', default=6): vol.All(int, vol.Range(min=1,max=12)),
                                   vol.Optional('run_ids', default=[]): [str],
                                   vol.Optional('candidate_source', default='active'): vol.In(('active','revision','draft')),
                                   vol.Optional('candidate_id'): str,
                                   vol.Optional('baseline_source', default='archived'): vol.In(('archived','active','revision','draft')),
                                   vol.Optional('baseline_id'): str,
                                   vol.Optional('input_source', default='archive'): vol.In(('archive','recorder')),
                                   vol.Optional('period_days', default=7): vol.All(int, vol.Range(min=1,max=30)),
                                   vol.Optional('interval_minutes', default=30): vol.In((15,30,60)),
                                   vol.Optional('mode', default='background'): vol.In(('foreground','background'))})
@websocket_api.async_response
async def ws_evaluation_run(hass, connection, msg):
    try:
        arguments = dict(limit=msg['limit'], run_ids=msg['run_ids'],
                         candidate_source=msg['candidate_source'], candidate_id=msg.get('candidate_id'),
                         baseline_source=msg['baseline_source'], baseline_id=msg.get('baseline_id'),
                         actor=getattr(getattr(connection, 'user', None), 'id', None),
                         input_source=msg['input_source'], period_days=msg['period_days'],
                         interval_minutes=msg['interval_minutes'])
        # Manual evaluations always run as backend jobs. Legacy mode parameters
        # are accepted but ignored for clients upgraded from earlier versions.
        job = await hass.data[JOBS_KEY].start_evaluation(
            hass.data[EVALUATION_KEY], msg['agent_id'], msg['kind'], arguments,
            mode='background')
        connection.send_result(msg['id'], {'job': job})
    except AgentAlreadyRunning as exc:
        connection.send_error(msg['id'], 'already_running', str(exc))
    except Exception as exc:
        connection.send_error(msg['id'], 'evaluation_failed', _public_error(exc))



@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/evaluation/shadow',
                                   vol.Required('agent_id'): str,
                                   vol.Required('enabled'): bool,
                                   vol.Optional('candidate_source', default='active'): vol.In(('active','revision')),
                                   vol.Optional('candidate_id'): str})
@websocket_api.async_response
async def ws_evaluation_shadow(hass, connection, msg):
    try:
        result = await hass.data[EVALUATION_KEY].configure_shadow(
            msg['agent_id'], msg['enabled'], msg['candidate_source'],
            msg.get('candidate_id'), getattr(getattr(connection,'user',None),'id',None))
        connection.send_result(msg['id'], result)
    except Exception as exc:
        connection.send_error(msg['id'], 'evaluation_failed', _public_error(exc))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/evaluation/goal',
                                   vol.Required('agent_id'): str,
                                   vol.Required('goal'): vol.Any(None, dict)})
@websocket_api.async_response
async def ws_evaluation_goal(hass,connection,msg):
    try:
        goal=await hass.data[EVALUATION_KEY].configure_goal(msg['agent_id'],msg['goal'])
        connection.send_result(msg['id'],{'goal':goal})
    except Exception as exc:
        connection.send_error(msg['id'],'evaluation_failed',_public_error(exc))


def register_evaluation_commands(hass):
    for command in (ws_evaluation_list, ws_evaluation_detail, ws_evaluation_run, ws_evaluation_shadow, ws_evaluation_goal):
        websocket_api.async_register_command(hass, command)
