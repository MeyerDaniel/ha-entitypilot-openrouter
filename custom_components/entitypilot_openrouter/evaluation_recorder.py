"""Point-in-time Home Assistant Recorder replay for Agent Evaluation.

Each checkpoint uses Recorder snapshots and transitions at or before the
historical cutoff. No live hass.states, no live `now`, no service execution.
Missing source states are recorded as skipped, never replaced with current values.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import math

from .evaluation_engine import EvaluationError
from .history import Collection, _query, _serialize, build_prompt, verify_prompt
from .time_windows import resolve_window

MAX_SOURCE_ENTITIES = 30
MAX_STATES_PER_CHECKPOINT = 12000
MAX_PROMPT_BYTES = 4_000_000


def checkpoints(end: datetime, *, days: int, interval_minutes: int, limit: int) -> list[datetime]:
    """Distribute at most `limit` replay checkpoints on a historical clock grid."""
    if end.tzinfo is None or end.utcoffset() is None:
        raise EvaluationError('Evaluation time must have a timezone offset')
    if not 1 <= days <= 30 or interval_minutes not in (15, 30, 60) or not 1 <= limit <= 12:
        raise EvaluationError('Period, interval or maximum replay count is invalid')
    count = (days * 1440) // interval_minutes
    # Exclude "now" so only completed historical observations are used.
    indices = [1 + round(i * (count-1) / max(1, limit-1)) for i in range(min(limit, count))]
    return [end - timedelta(minutes=interval_minutes * index) for index in reversed(indices)]


def _past_records(rows, as_of):
    """Recorder `include_start_time_state` may contain a pre-window snapshot."""
    result = []
    for row in rows:
        last_updated = getattr(row, 'last_updated', None)
        if last_updated is None or last_updated.tzinfo is None:
            raise EvaluationError('Recorder returned a state without an absolute timestamp')
        if last_updated.astimezone(timezone.utc) <= as_of:
            result.append(row)
    return result


async def historic_case(hass, configuration: dict, at: datetime) -> dict:
    """Build complete input entirely from Recorder at the selected timestamp."""
    if at.tzinfo is None or at > datetime.now(timezone.utc):
        raise EvaluationError('Checkpoint is not in the past')
    latest = configuration.get('state_entities') or []
    historical = configuration.get('history_entities') or []
    entity_ids = list(dict.fromkeys([*latest, *historical]))
    if not entity_ids or len(entity_ids) > MAX_SOURCE_ENTITIES:
        raise EvaluationError(f'Recorder replay requires 1–{MAX_SOURCE_ENTITIES} configured entities')
    if historical:
        resolved = resolve_window(configuration.get('history_window') or '-4h',
                                  now=at, timezone_name=hass.config.time_zone)
        duration = resolved.utc_end - resolved.utc_start
        if duration > timedelta(days=1):
            raise EvaluationError('Recorder checkpoint replay limits each history window to 24 hours')
        since = resolved.utc_start
    else:
        resolved = None
        since = at - timedelta(minutes=15)
    from homeassistant.components.recorder import get_instance
    try:
        raw = await get_instance(hass).async_add_executor_job(_query, hass, since, at, entity_ids)
    except Exception as exc:
        raise EvaluationError('Recorder is unavailable or the historical query failed') from exc
    if not isinstance(raw, dict):
        raise EvaluationError('Recorder returned an invalid history result')
    content = {}
    counts = {}
    boundaries = {}
    for entity in entity_ids:
        past = _past_records(raw.get(entity) or [], at)
        if not past:
            raise EvaluationError(f'No Recorder state available at {at.isoformat()} for {entity}')
        if len(past) > MAX_STATES_PER_CHECKPOINT:
            raise EvaluationError(f'Excessive Recorder history for {entity}; use a shorter window')
        current = _serialize(past[-1])
        entry = {'current': current}
        if entity in historical:
            records = [_serialize(row) for row in past]
            initial = int(past[0].last_updated <= since)
            entry['history'] = {'records': records, 'initial_boundary_count': initial}
            counts[entity] = len(records)
            boundaries[entity] = initial
        content[entity] = entry
    collection = Collection(
        content={'window': resolved.as_dict() if resolved else None, 'entities': content},
        records_by_entity=counts, initial_by_entity=boundaries, window=resolved)
    prompt = build_prompt('REPLAY_INSTRUCTIONS_PLACEHOLDER', collection)
    verify_prompt(prompt, collection)
    if len(prompt.encode('utf-8')) > MAX_PROMPT_BYTES:
        raise EvaluationError('Replay input is too large; shorten history window')
    return {'run_id': 'recorder_' + at.strftime('%Y%m%dT%H%M%SZ'),
            'timestamp': at.isoformat(), 'prompt': prompt, 'context': collection.content,
            'reference': None, 'reference_model': None,
            'context_source': 'recorder_point_in_time'}
