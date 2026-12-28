"""Pure, no-write evaluation helpers used by backtests, comparisons and shadow runs.

An archive case is a previously *sent* request. Replaying its immutable prompt
avoids historical lookahead and does not substitute today's Home Assistant state.
"""
from __future__ import annotations

from datetime import datetime, timezone
import json
import re
from typing import Any

from .approval import (build_review, validate_policy, validate_policy_schema, _finite, ApprovalError)
from .jinja_actions import render_and_validate, ActionValidationError
from .history_serialization import decode
from .response_contract import validate_response


class EvaluationError(ValueError):
    pass


def archive_case(run_detail: dict, outbound: dict) -> dict:
    if not isinstance(outbound, dict):
        raise EvaluationError('Archived request payload is unavailable')
    msgs = outbound.get('messages')
    if not isinstance(msgs, list) or len(msgs) != 1 or not isinstance(msgs[0], dict):
        raise EvaluationError('Archived request does not contain one stable input message')
    prompt = msgs[0].get('content')
    if not isinstance(prompt, str) or len(prompt) < 5:
        raise EvaluationError('Archived prompt is missing')
    execution = run_detail.get('execution') or {}
    when = execution.get('started_at')
    if not when:
        raise EvaluationError('Archived execution has no historical timestamp')
    moment = datetime.fromisoformat(when.replace('Z', '+00:00'))
    if moment.tzinfo is None or moment > datetime.now(timezone.utc):
        raise EvaluationError('Archived timestamp is invalid or in the future')
    context = historical_context(prompt)
    return {'run_id': run_detail.get('run_id'), 'timestamp': moment.isoformat(),
            'prompt': prompt, 'context': context,
            'reference': (run_detail.get('response') or {}).get('parsed'),
            'reference_schema': (run_detail.get('configuration') or {}).get('response_schema'),
            'reference_configuration': run_detail.get('configuration') or {},
            'reference_validation': (run_detail.get('response') or {}).get('validation'),
            'reference_review': (run_detail.get('review_snapshot') or {}),
            'reference_model': (run_detail.get('response') or {}).get('model')}


def historical_context(prompt: str) -> dict:
    marker = '\nHOME ASSISTANT CONTEXT (JSON). '
    at = prompt.rfind(marker)
    if at < 0:
        raise EvaluationError('Archived request has no verifiable Home Assistant context')
    try:
        encoded = json.loads(prompt.rsplit('\n', 1)[-1])
        context = decode(encoded)
    except (ValueError, KeyError, TypeError, IndexError) as exc:
        raise EvaluationError('Archived Home Assistant context cannot be decoded') from exc
    if not isinstance(context, dict) or not isinstance(context.get('entities'), dict):
        raise EvaluationError('Archived entity context is incomplete')
    return context


def _policy_proposals(parsed: dict, policy: dict, schema: dict) -> list[dict]:
    """Render *proposals* from a validated response and a trusted policy.

    The previous state of the writable target is irrelevant to the proposed
    destination value. The execution-only old-state and max_delta checks remain
    enforced by build_review/check_target and are NEVER weakened by replay.
    """
    if policy['mode'] == 'ask' or parsed.get('status') != 'adjust':
        return []
    reason = parsed.get('reason')
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 1000:
        raise ApprovalError('reason: a short, nonempty shared reason is required')
    result = []
    for name, target in policy['actions'].items():
        if target['type'] == 'template':
            try:
                action = render_and_validate({**target, 'response_schema': schema}, parsed)
            except ActionValidationError as exc:
                raise ApprovalError(f'{name}: {exc}') from exc
            if action is not None:
                result.append({'parameter': name, 'entity_id': action.target,
                               'kind': 'template', 'to': action.data,
                               'rendered_action': action.as_dict(), 'reason': reason})
            continue
        if name not in parsed:
            raise ApprovalError(f'{name}: missing top-level response field')
        value = parsed[name]
        kind = target['type']
        if kind == 'number':
            value = _finite(value, f'{name}.new')
            if not target['min'] <= value <= target['max']:
                raise ApprovalError(f'{name}: outside configured numeric boundaries')
            # max_delta and Home Assistant min/max/step need an old state, so
            # those checks apply ONLY to the optional effective-change result.
        elif kind == 'boolean':
            if type(value) is not bool:
                raise ApprovalError(f'{name}: expected a JSON boolean')
        elif kind == 'text':
            if not isinstance(value, str):
                raise ApprovalError(f'{name}: text value required')
            if not target['min_length'] <= len(value) <= target['max_length']:
                raise ApprovalError(f'{name}: text length outside configured boundaries')
            if 'pattern' in target and re.fullmatch(target['pattern'], value) is None:
                raise ApprovalError(f'{name}: value does not match configured pattern')
            if 'allowed_values' in target and value not in target['allowed_values']:
                raise ApprovalError(f'{name}: value not in allowed_values')
        result.append({'parameter': name, 'entity_id': target['entity_id'],
                       'kind': kind, 'to': value, 'reason': reason})
    return result


def score_response(response: dict, configuration: dict, context: dict) -> dict:
    """Score policy-only proposals without reading any current HA target state.

    `proposed_actions` are *intended outputs*, not proof of feasible writes or
    actual state changes. `effective_changes` is optional, requiring archived
    target states. A missing target does not invalidate proposal comparison.
    """
    try:
        schema = configuration['response_schema']
        parsed = validate_response(response, schema)
        policy = validate_policy(configuration['action_policy'])
        validate_policy_schema(schema, policy)
        proposals = _policy_proposals(parsed, policy, schema)
        result = {'valid': True, 'status': parsed.get('status'),
                  'reason': parsed.get('reason'), 'proposal_count': len(proposals),
                  'proposed_actions': proposals, 'proposal_basis': 'policy_only',
                  'effective_changes': None, 'state_impact': 'not_applicable'}
        if policy['mode'] == 'ask' or parsed.get('status') != 'adjust':
            return result
        entities = context.get('entities', {}) if isinstance(context, dict) else {}
        states = {entity_id: value.get('current') for entity_id, value in entities.items()
                  if isinstance(value, dict)}
        # Only state-bound actions need historical state. Jinja actions are
        # statically allowlisted and rendered from the output itself.
        required = {item['entity_id'] for item in proposals if item['kind'] != 'template'}
        missing = sorted(entity_id for entity_id in required if states.get(entity_id) is None)
        if missing:
            result.update({'state_impact': 'not_captured', 'missing_target_states': missing})
        else:
            try:
                # Unlike policy-only proposals this remains tied to prior state.
                # Importantly it cannot stage/submit anything.
                changes = build_review(parsed, policy, states, response_schema=schema)
                result.update({'state_impact': 'validated',
                               'effective_changes': [c.as_dict() for c in changes],
                               'effective_change_count': len(changes)})
            except (ValueError, TypeError, KeyError) as exc:
                result.update({'state_impact': 'not_verifiable',
                               'state_impact_reason': str(exc)[:300]})
        return result
    except (ValueError, KeyError, TypeError) as exc:
        return {'valid': False, 'status': response.get('status') if isinstance(response, dict) else None,
                'error': str(exc)[:400], 'proposal_count': None, 'proposed_actions': None,
                'proposal_basis': 'unavailable', 'effective_changes': None,
                'state_impact': 'not_verifiable'}


def compare_output_fields(reference: dict | None, candidate: dict | None,
                          reference_score: dict | None, candidate_score: dict | None) -> dict:
    """Compare structured output fields independently of action execution.

    The top-level reason is explanation prose, handled in full diagnostics;
    status has its own decision metric. Other fields (including all Gallery
    climate alert booleans and analysis texts) use strict JSON equality.
    """
    unavailable = {'available': False, 'agreement': None, 'changed': [],
                   'unchanged': [], 'added': [], 'removed': []}
    if (not isinstance(reference, dict) or not isinstance(candidate, dict)
            or not isinstance(reference_score, dict) or not reference_score.get('valid')
            or not isinstance(candidate_score, dict) or not candidate_score.get('valid')):
        return unavailable
    keys = (set(reference) | set(candidate)) - {'reason', 'status'}
    changed, unchanged, added, removed = [], [], [], []
    for name in sorted(keys):
        if name not in reference:
            added.append({'field': name, 'candidate': candidate[name]})
        elif name not in candidate:
            removed.append({'field': name, 'reference': reference[name]})
        elif json.dumps(reference[name], sort_keys=True, ensure_ascii=False, default=str) != json.dumps(candidate[name], sort_keys=True, ensure_ascii=False, default=str):
            changed.append({'field': name, 'reference': reference[name],
                            'candidate': candidate[name]})
        else:
            unchanged.append({'field': name, 'value': candidate[name]})
    return {'available': True, 'agreement': not (added or removed or changed),
            'reference_count': len(reference)-int('status' in reference)-int('reason' in reference),
            'candidate_count': len(candidate)-int('status' in candidate)-int('reason' in candidate),
            'changed': changed, 'unchanged': unchanged, 'added': added, 'removed': removed,
            'comparison_method': 'exact_structured_value'}


def compare_decisions(reference: dict | None, candidate: dict | None) -> bool | None:
    if not isinstance(reference, dict) or not isinstance(candidate, dict):
        return None
    return reference.get('status') == candidate.get('status')


def compare_proposals(baseline: dict | None, candidate: dict | None) -> dict:
    """Compare policy-validated *actions*, not just the AI's status or prose.

    Only compare when both sides have valid, independently policy-validated
    proposal lists. Match by configured parameter + target. The historical
    writable entity state is NOT part of the proposal's identity or value.
    These are simulations and never execute actions.
    """
    unavailable = {'available': False, 'agreement': None, 'added': [],
                   'removed': [], 'changed': [], 'unchanged': [],
                   'reason': 'Valid proposed-action snapshots are unavailable on both sides'}
    if (not isinstance(baseline, dict) or not isinstance(candidate, dict)
            or not baseline.get('valid') or not candidate.get('valid')
            or not isinstance(baseline.get('proposed_actions'), list)
            or not isinstance(candidate.get('proposed_actions'), list)):
        return unavailable

    def index(actions):
        result = {}
        for action in actions:
            if not isinstance(action, dict):
                return None
            key = (action.get('parameter'), action.get('entity_id'))
            if not all(isinstance(v, str) and v for v in key) or key in result:
                return None
            result[key] = action
        return result

    reference = index(baseline['proposed_actions'])
    proposed = index(candidate['proposed_actions'])
    if reference is None or proposed is None:
        return unavailable
    added = [proposed[k] for k in sorted(proposed.keys() - reference.keys())]
    removed = [reference[k] for k in sorted(reference.keys() - proposed.keys())]
    changed = [{'reference': reference[k], 'candidate': proposed[k]}
               for k in sorted(reference.keys() & proposed.keys())
               if _action_signature(reference[k]) != _action_signature(proposed[k])]
    unchanged = [proposed[k] for k in sorted(reference.keys() & proposed.keys())
                 if _action_signature(reference[k]) == _action_signature(proposed[k])]
    return {'available': True, 'agreement': not (added or removed or changed),
            'reference_count': len(reference), 'candidate_count': len(proposed),
            'added': added, 'removed': removed, 'changed': changed,
            'unchanged': unchanged}


def _action_signature(action: dict) -> str:
    # A rendered template embeds a human-readable reason and a review hash;
    # neither should turn equivalent service proposals into disagreements.
    rendered = action.get('rendered_action')
    signature = {'kind': action.get('kind'), 'to': action.get('to')}
    if isinstance(rendered, dict):
        signature['rendered_action'] = {
            field: rendered.get(field) for field in ('action', 'target', 'data')}
    return json.dumps(signature, sort_keys=True, separators=(',', ':'),
                      ensure_ascii=False, default=str)


def archived_baseline(case: dict) -> dict:
    """Validate archived output under its own original saved policy.

    The saved review is *effective staged changes* (which may omit unchanged
    values); it must never replace the complete mapped output proposals.
    """
    response = case.get('reference')
    if not isinstance(response, dict):
        return {'valid': False, 'status': None, 'source': 'archived_unavailable'}
    result = score_response(response, case.get('reference_configuration') or {}, case.get('context') or {})
    if result.get('valid'):
        result['source'] = 'archived_replayed_original_policy'
        recorded = (case.get('reference_review') or {}).get('changes')
        if isinstance(recorded, list) and all(isinstance(item, dict) for item in recorded):
            result['archived_effective_changes'] = recorded
            result['archived_effective_count'] = len(recorded)
        return result
    return {'valid': False, 'status': response.get('status'),
            'proposal_count': None, 'proposed_actions': None,
            'source': 'archived_unavailable', 'error': result.get('error')}


def metrics(cases: list[dict]) -> dict:
    tested = [row for row in cases if row.get('candidate')]
    valid = [row for row in tested if row['candidate'].get('valid')]
    comparable = [row for row in tested if row.get('agrees') is not None]
    action_comparable = [row['proposal_comparison'] for row in cases
                         if isinstance(row.get('proposal_comparison'), dict)
                         and row['proposal_comparison'].get('available')]
    output_comparable = [row['output_comparison'] for row in cases
                         if isinstance(row.get('output_comparison'), dict)
                         and row['output_comparison'].get('available')]
    latency = [row['latency_ms'] for row in tested if isinstance(row.get('latency_ms'), (int, float))]
    cost = [row['cost_usd'] for row in tested if isinstance(row.get('cost_usd'), (int, float))]
    return {'evaluated': len(tested), 'skipped': len(cases) - len(tested),
            'valid': len(valid), 'invalid': len(tested) - len(valid),
            'adjust': sum(row['candidate'].get('status') == 'adjust' for row in tested),
            'decision_agreement': round(sum(row['agrees'] for row in comparable) / len(comparable) * 100, 1) if comparable else None,
            'comparable': len(comparable),
            'proposal_agreement': round(sum(item['agreement'] for item in action_comparable)
                                        / len(action_comparable) * 100, 1) if action_comparable else None,
            'proposal_comparable': len(action_comparable),
            'proposal_differing': sum(not item['agreement'] for item in action_comparable),
            'output_comparable': len(output_comparable),
            'output_agreement': round(sum(item['agreement'] for item in output_comparable)
                                      / len(output_comparable) * 100, 1) if output_comparable else None,
            'output_differing': sum(not item['agreement'] for item in output_comparable),
            'provider_failures': sum(any(isinstance(row.get(key), dict) and
                                         row[key].get('category') not in ('historical_validation', 'evaluation_error')
                                         for key in ('failure', 'baseline_failure')) for row in cases),
            'historical_validation_failures': sum(any(isinstance(row.get(key), dict) and
                                                    row[key].get('category') == 'historical_validation'
                                                    for key in ('failure', 'baseline_failure'))
                                                  for row in cases),
            'other_failures': sum(any(isinstance(row.get(key), dict) and
                                       row[key].get('category') == 'evaluation_error'
                                       for key in ('failure', 'baseline_failure')) for row in cases),
            'latency_avg_ms': round(sum(latency) / len(latency)) if latency else None,
            'reported_cost_usd': round(sum(cost), 7) if len(cost) == len(tested) and tested else None,
            'cost_complete': len(cost) == len(tested) and bool(tested)}


def verify_outcome(change: dict, current: dict | None) -> dict:
    """Compare HA's *reported state*, not a physical/causal outcome."""
    if not current or current.get('state') in ('unknown', 'unavailable', None):
        return {'result': 'unavailable', 'detail': 'Target state not available'}
    state = str(current['state'])
    attrs = current.get('attributes') or {}
    if change.get('kind') != 'template':
        new = change.get('to')
        if isinstance(new, bool):
            matched = (state == ('on' if new else 'off'))
        elif isinstance(new, (int, float)) and not isinstance(new, bool):
            try:
                matched = abs(float(state) - float(new)) <= 0.0001
            except (ValueError, TypeError):
                matched = False
        else:
            matched = state == new
        return {'result': 'verified' if matched else 'mismatch', 'reported_state': state}
    action = change.get('rendered_action') or {}
    verb = action.get('action', '')
    data = action.get('data') or {}
    if verb.endswith('.turn_off'):
        return {'result': 'verified' if state == 'off' else 'mismatch', 'reported_state': state}
    if verb.endswith('.turn_on') and state != 'on':
        return {'result': 'mismatch', 'reported_state': state}
    if 'rgb_color' in data:
        values = attrs.get('rgb_color')
        intended = data['rgb_color']
        if (isinstance(values, (list, tuple)) and len(values) == 3 and
                isinstance(intended, list) and len(intended) == 3):
            try:
                differences = [abs(float(a) - float(b)) for a, b in zip(values, intended)]
                return {'result': 'verified' if max(differences) <= 12 else 'mismatch',
                        'reported_state': state, 'reported_rgb': list(values),
                        'rgb_tolerance': 12}
            except (TypeError, ValueError):
                pass
        return {'result': 'not_verifiable', 'reported_state': state,
                'detail': 'Reported RGB is missing or not comparable'}
    if verb.endswith('.turn_on'):
        return {'result': 'verified', 'reported_state': state}
    return {'result': 'not_verifiable', 'reported_state': state,
            'detail': 'This action has no configured state-based success criterion'}


def frozen_prompt(instructions: str, case: dict, timezone_name: str = "UTC") -> str:
    """Render only the recorded past context. Never resolve `now()` from live HA.

    Only a small, explicit subset of HA's template functions is supported.
    Unsupported or uncaptured source requests fail rather than leak future state.
    """
    from jinja2 import StrictUndefined
    from jinja2.sandbox import SandboxedEnvironment
    original = case['prompt']
    marker = '\nHOME ASSISTANT CONTEXT (JSON). '
    position = original.rfind(marker)
    if position < 0:
        raise EvaluationError('Archived context cannot be spliced safely')
    from zoneinfo import ZoneInfo
    timestamp = datetime.fromisoformat(case['timestamp']).astimezone(ZoneInfo(timezone_name))
    entities = case['context']['entities']

    def entry(entity_id):
        if entity_id not in entities:
            raise EvaluationError(f'Historical entity {entity_id} was not captured; no live fallback is permitted')
        result = entities[entity_id].get('current')
        if result is None:
            raise EvaluationError(f'No historical snapshot for {entity_id}')
        return result

    def states(entity_id):
        return entry(entity_id).get('state', 'unknown')

    def state_attr(entity_id, attribute):
        return (entry(entity_id).get('attributes') or {}).get(attribute)

    def is_state(entity_id, value):
        return states(entity_id) == value

    env = SandboxedEnvironment(undefined=StrictUndefined, autoescape=False)
    env.globals.clear()
    def ref(entity_id):
        entry(entity_id)  # Fail closed: archived input must contain this entity.
        return entity_id

    env.globals.update({'now': lambda: timestamp, 'ref': ref, 'states': states,
                        'state_attr': state_attr, 'is_state': is_state})
    try:
        rendered = env.from_string(instructions).render()
    except EvaluationError:
        raise
    except Exception as exc:
        raise EvaluationError('Candidate prompt uses templates that cannot be safely replayed: '
                              + str(exc)[:180]) from exc
    if not rendered.strip():
        raise EvaluationError('Candidate historical instructions are empty')
    return rendered + original[position:]


def verify_goal(goal: dict, observed: dict | None) -> dict:
    """Evaluate configured numeric outcome after an observation delay."""
    if not observed or observed.get('state') in (None,'unknown','unavailable'):
        return {'result':'unavailable', 'detail':'Goal measurement is unavailable'}
    try:
        value = float(observed['state'])
        if not __import__('math').isfinite(value):
            raise ValueError('Non-finite goal state')
    except (TypeError,ValueError):
        return {'result':'not_verifiable','detail':'Goal sensor did not report a numeric value',
                'reported_state': str(observed.get('state'))[:100]}
    target = goal['target']
    tol = goal['tolerance']
    mode = goal['comparison']
    passed = ((value >= target-tol) if mode == 'at_least' else
              (value <= target+tol) if mode == 'at_most' else abs(value-target) <= tol)
    return {'result':'verified' if passed else 'mismatch', 'reported_value':value,
            'target_value':target, 'comparison':mode, 'tolerance':tol}
