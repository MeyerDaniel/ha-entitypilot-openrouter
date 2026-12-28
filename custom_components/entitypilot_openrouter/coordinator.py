"""Orchestrate validated AI requests and policy-guarded helper changes."""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant, Context
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import template as template_helper
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as dt_util

from .const import (
    DEFAULT_BUDGET_SCAN_INTERVAL, DEFAULT_HISTORY_WINDOW, DOMAIN,
    STATUS_ERROR, STATUS_NEVER_RUN, STATUS_OK,
)
from .history import build_prompt, collect, verify_prompt
from .prompt_dependencies import with_current_state_references, resolve_ref
from .run_repository import RunRepository, DEFAULT_RETENTION_DAYS, check_retention_days
from .jinja_actions import (
    ActionValidationError,
    revalidate_approved,
    validate_homeassistant_service,
)
from .approval import ApprovalError, ApprovedTarget, build_review, check_target, expiry_time, validate_policy, validate_decisions
from .openrouter_client import OpenRouterClient
from .request_capture import _write_request_copy, _write_response_copy
from .response_contract import validate_response
from .time_windows import resolve_window
from .target_services import target_service
from .evaluation_repository import EVALUATION_KEY
from .execution_jobs import KEY as JOBS_KEY

_LOGGER = logging.getLogger(__name__)


@dataclass
class RunState:
    status: str = STATUS_NEVER_RUN
    started_at: datetime | None = None
    finished_at: datetime | None = None
    error: str | None = None
    attempts: int = 0
    model: str | None = None
    usage: dict = field(default_factory=dict)
    generation_id: str | None = None
    diagnostics: dict = field(default_factory=dict)
    capture_paths: dict = field(default_factory=dict)
    # In-memory latest response is intentionally kept even when validation fails.
    # Full on-disk captures exist only when capture_request=True.
    raw_response: str | None = None
    parsed_response: dict | None = None
    response_validation: str = "not_received"
    response_validation_error: str | None = None
    response_model: str | None = None


@dataclass
class ReviewState:
    status: str = "not_evaluated"
    proposal_id: str | None = None
    created_at: datetime | None = None
    expires_at: datetime | None = None
    changes: list[ApprovedTarget] = field(default_factory=list)
    error: str | None = None
    decided_by: str | None = None
    decided_at: datetime | None = None
    submitted: list[str] = field(default_factory=list)
    decisions: dict[str, str] = field(default_factory=dict)
    origin: str = "model"

    @property
    def pending(self) -> bool:
        return self.status == "pending" and bool(self.changes)

    def as_dict(self) -> dict:
        return {
            "status": self.status, "proposal_id": self.proposal_id,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "expires_at": self.expires_at.isoformat() if self.expires_at else None,
            "changes": [c.as_dict() for c in self.changes],
            "error": self.error, "decided_by": self.decided_by,
            "decided_at": self.decided_at.isoformat() if self.decided_at else None,
            "submitted": list(self.submitted),
            "decisions": dict(self.decisions), "origin": self.origin,
        }


class AssistantCoordinator(DataUpdateCoordinator):
    """One config entry is one independently configured virtual assistant."""

    def __init__(self, hass: HomeAssistant, entry) -> None:
        super().__init__(
            hass, _LOGGER, config_entry=entry,
            name=f"{DOMAIN}_{entry.entry_id}",
            update_interval=DEFAULT_BUDGET_SCAN_INTERVAL,
        )
        self.entry = entry
        self.hass = hass
        self.run = RunState()
        self.last_successful_response: dict | None = None
        self.last_successful_at: datetime | None = None
        self.last_successful_response_id: str | None = None
        self.connected = False
        self._lock = asyncio.Lock()
        self._running_execution = False
        self.review = ReviewState()
        self._review_cancel = None
        self.run_repository = RunRepository(hass, entry.entry_id)
        # Kept as alias for legacy consumers; persistent run documents are authoritative.
        self.trace_history = self.run_repository
        self._active_run_id = None
        self._review_run_id = None
        self._retention_cancel = None

    async def _persist_review_outcome(self, *, run_id=None, snapshot=None) -> None:
        """Durably append the decision against its originating run.

        A timer can fire just as another request starts, so asynchronous expiry
        callbacks pass captured identities rather than reading mutable state.
        """
        run_id = run_id or self._review_run_id
        snapshot = snapshot or self.review.as_dict()
        if not snapshot.get("proposal_id"):
            return
        if not await self.run_repository.update_review(run_id, snapshot["proposal_id"], snapshot):
            raise ApprovalError("Cannot link the approval decision to a persisted run")

    async def initialize_history(self) -> None:
        """Restore historical records and latest read-only result after restart."""
        retention = check_retention_days(self.settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS))
        await self.run_repository.load(retention)
        restored_latest = False
        for summary in self.run_repository.records:
            detail = await self.run_repository.detail(summary["id"])
            if not detail:
                continue
            execution = detail.get("execution") or {}
            response = detail.get("response") or {}
            parsed = response.get("parsed")
            status = summary.get("status") or execution.get("status")
            if not restored_latest:
                # A restart must not erase the latest execution metadata on the
                # live dashboard, even when the last request failed.
                self.run = RunState(
                    status=status,
                    started_at=self._parse_saved_time(execution.get("started_at")),
                    finished_at=self._parse_saved_time(execution.get("finished_at")),
                    error=execution.get("error"),
                    attempts=execution.get("attempts") or 0,
                    model=response.get("model"), usage=response.get("usage") or {},
                    generation_id=response.get("generation_id"),
                    diagnostics=detail.get("diagnostics") or {},
                    raw_response=response.get("raw_text"),
                    parsed_response=parsed,
                    response_validation=response.get("validation") or "not_received",
                    response_validation_error=response.get("validation_error"),
                )
                # Pending approvals remain in the archive but are never
                # reconstructed as actionable writes after a restart.
                self.review = ReviewState(status=(summary.get("review_outcome") or {}).get("status")
                                          or ("interrupted" if summary.get("review_status") == "pending"
                                              else summary.get("review_status") or "disabled"))
                restored_latest = True
            if self.last_successful_response is None and status == STATUS_OK and isinstance(parsed, dict):
                self.last_successful_response = parsed
                self.last_successful_at = self._parse_saved_time(execution.get("finished_at"))
            if restored_latest and self.last_successful_response is not None:
                break
        self._retention_cancel = async_track_time_interval(
            self.hass, self._run_retention_cleanup, timedelta(days=1)
        )

    @staticmethod
    def _parse_saved_time(value):
        if not value:
            return None
        return datetime.fromisoformat(value.replace("Z", "+00:00"))

    async def _run_retention_cleanup(self, _now):
        try:
            await self.run_repository.cleanup(
                check_retention_days(self.settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS))
            )
        except Exception:
            _LOGGER.exception("EntityPilot run retention cleanup failed")

    def _cancel_review_timer(self) -> None:
        if self._review_cancel is not None:
            self._review_cancel()
            self._review_cancel = None

    def shutdown(self) -> None:
        """Stop expiry and retention callbacks when the config entry is unloaded."""
        self._cancel_review_timer()
        if self._retention_cancel:
            self._retention_cancel()
            self._retention_cancel = None

    def _expire_review(self) -> None:
        if (self.review.pending and self.review.expires_at is not None
                and dt_util.utcnow() >= self.review.expires_at):
            self._cancel_review_timer()
            self.review.status = "expired"
            if self.review.proposal_id:
                run_id = self._review_run_id
                snapshot = self.review.as_dict()

                async def persist_then_notify():
                    try:
                        await self._persist_review_outcome(run_id=run_id, snapshot=snapshot)
                    except Exception:
                        _LOGGER.exception("Could not archive expired EntityPilot review")
                    finally:
                        # Let listeners refresh only after the new archival status
                        # is visible, avoiding an OK/Pending Run History race.
                        self.async_update_listeners()

                self.hass.async_create_task(persist_then_notify())
            else:
                self.async_update_listeners()

    def _review_timeout(self, _when) -> None:
        self._expire_review()

    def _stage_review(self, response: dict) -> None:
        """Stage a read-only Ask recommendation or an actionable Agent proposal.

        Status=no_change is never interpreted as approval to write. Ask has no
        write or pending-approval path, even with administrator permissions.
        """
        self._cancel_review_timer()
        policy = validate_policy(self.settings.get("action_policy"))
        mode = policy["mode"]
        self.review = ReviewState(status="ask" if mode == "ask" else "no_changes")
        if mode == "ask" and not policy["actions"]:
            return
        states = {definition["entity_id"]: self.hass.states.get(definition["entity_id"])
                  for definition in policy["actions"].values()
                  if definition["type"] != "template"}
        try:
            # Use the same validator for an Ask recommendation, but NEVER create
            # an actionable proposal or enqueue an approval for Ask.
            evaluation = (policy if mode == "agent" else {
                "mode": "agent", "approval": "human", "expires_minutes": 1440,
                "actions": policy["actions"],
            })
            changes = build_review(response, evaluation, states,
                                   response_schema=self.settings["response_schema"])
        except (ApprovalError, ActionValidationError) as exc:
            self.review = ReviewState(status="invalid", error=str(exc))
            return
        if mode == "ask":
            self.review = ReviewState(status="ask", changes=changes, origin="ask")
            return
        if not changes:
            return
        requires_review = policy["approval"] == "human"
        now = dt_util.utcnow()
        self.review = ReviewState(
            status="pending" if requires_review else "validated",
            proposal_id=str(uuid.uuid4()), created_at=now,
            expires_at=expiry_time(now, policy) if requires_review else None,
            changes=changes, origin="model",
        )
        self._review_run_id = self._active_run_id
        if requires_review:
            self._review_cancel = async_call_later(
                self.hass, policy["expires_minutes"] * 60, self._review_timeout
            )
            self.hass.bus.async_fire(
                f"{DOMAIN}_review_requested",
                {"config_entry_id": self.entry.entry_id, **self.review.as_dict()},
            )

    def ai_decision(self) -> str | None:
        """What the latest accepted AI response actually reported, if any."""
        if self.last_successful_response is None:
            return None
        try:
            policy = validate_policy(self.settings.get("action_policy"))
        except ApprovalError:
            return None
        value = self.last_successful_response.get("status") if isinstance(self.last_successful_response, dict) else None
        return value if isinstance(value, str) and value else None

    async def _validate_actor(self, context: Context) -> str:
        """Require a logged-in administrator, not a background automation."""
        user_id = getattr(context, "user_id", None)
        if not user_id:
            raise ApprovalError("A signed-in user is required; background automations cannot approve")
        user = await self.hass.auth.async_get_user(user_id)
        if user is None or not user.is_admin:
            raise ApprovalError("Only a Home Assistant administrator may approve/reject changes")
        return user_id

    def _require_current_proposal(self, proposal_id: str) -> None:
        self._expire_review()
        if not self.review.pending:
            raise ApprovalError("There is no pending proposal")
        if proposal_id != self.review.proposal_id:
            raise ApprovalError("Proposal ID does not match the reviewed proposal")

    def _validated_template_call(self, item: ApprovedTarget, policy: dict):
        """Re-render from the originally reviewed response; reject stale policy.

        No model-controlled action or target can reach async_call.
        """
        definition = policy["actions"].get(item.parameter)
        if not definition or definition.get("type") != "template":
            raise ApprovalError("Template action was removed or changed")
        try:
            rendered = revalidate_approved(
                {**definition, "response_schema": self.settings["response_schema"]},
                item.response_snapshot, item.action_snapshot["approval_hash"])
        except (ActionValidationError, KeyError, TypeError) as exc:
            raise ApprovalError(f"{item.parameter}: approved Jinja action is stale: {exc}") from exc
        if rendered.name != item.action_snapshot["action"] or rendered.target != item.entity_id:
            raise ApprovalError("The proposed target or action has changed")
        try:
            payload = validate_homeassistant_service(self.hass, rendered)
        except ActionValidationError as exc:
            raise ApprovalError(str(exc)) from exc
        domain, service = rendered.name.split(".", 1)
        return domain, service, payload

    async def _submit_changes(
        self, policy: dict, context: Context, actor: str,
        *, decisions: dict[str, str] | None = None,
    ) -> dict:
        """Shared, fail-closed write path for manual and automatic execution.

        A complete preflight happens before the first write, followed by a
        target-state check directly before each individual write. Writes are
        not a transaction; partial failures remain visible in review status.
        """
        if policy["mode"] != "agent":
            raise ApprovalError("Ask mode cannot execute Home Assistant actions")
        if decisions is None:
            # Explicit approval or policy-authorized automatic execution.
            decisions = {change.parameter: "approve" for change in self.review.changes}
        changes = [change for change in self.review.changes
                   if decisions.get(change.parameter) == "approve"]
        if not changes:
            raise ApprovalError("No approved changes to submit")
        try:
            for item in changes:
                if item.kind == "template":
                    self._validated_template_call(item, policy)
                    continue
                check_target(item, policy["actions"][item.parameter],
                             self.hass.states.get(item.entity_id))
                call = target_service(item)
                if not self.hass.services.has_service(call.domain, call.service):
                    raise ApprovalError(f"{item.entity_id}: {call.service} service unavailable")
        except ApprovalError as exc:
            self._cancel_review_timer()
            self.review.status = "conflict"
            self.review.error = str(exc)
            await self._persist_review_outcome()
            self.async_update_listeners()
            raise HomeAssistantError(f"Write blocked: {exc}") from exc
        self._cancel_review_timer()
        self.review.status = "applying"
        self.review.decisions = dict(decisions)
        self.review.decided_by = actor
        self.review.decided_at = dt_util.utcnow()
        # Durable pre-write event: if persistence fails no service write occurs.
        await self._persist_review_outcome()
        # One-shot consumption, even when a service fails.
        self.async_update_listeners()
        try:
            for item in changes:
                if item.kind == "template":
                    domain, service, data = self._validated_template_call(item, policy)
                    await self.hass.services.async_call(domain, service, data,
                                                       blocking=True, context=context)
                else:
                    check_target(item, policy["actions"][item.parameter],
                                 self.hass.states.get(item.entity_id))
                    call = target_service(item)
                    await self.hass.services.async_call(call.domain, call.service, call.data,
                                                       blocking=True, context=context)
                self.review.submitted.append(item.entity_id)
        except Exception as exc:
            evaluator = self.hass.data.get(EVALUATION_KEY)
            if evaluator is not None and self.review.submitted:
                try:
                    await evaluator.record_submitted(self.entry.entry_id, self._review_run_id,
                                                     changes, self.review.submitted)
                except Exception:
                    _LOGGER.exception('Could not schedule outcome observation')
            self.review.status = "partial_failure" if self.review.submitted else "failed"
            self.review.error = str(exc)
            await self._persist_review_outcome()
            self.async_update_listeners()
            self.hass.bus.async_fire(f"{DOMAIN}_review_decided",
                {"config_entry_id": self.entry.entry_id, **self.review.as_dict()})
            raise HomeAssistantError(f"One or more validated writes failed: {exc}") from exc
        evaluator = self.hass.data.get(EVALUATION_KEY)
        if evaluator is not None and self.review.submitted:
            try:
                await evaluator.record_submitted(self.entry.entry_id, self._review_run_id,
                                                 changes, self.review.submitted)
            except Exception:
                _LOGGER.exception('Could not schedule outcome observation')
        self.review.status = (
            "partially_submitted" if "reject" in decisions.values() else "submitted"
        )
        await self._persist_review_outcome()
        self.async_update_listeners()
        self.hass.bus.async_fire(f"{DOMAIN}_review_decided",
            {"config_entry_id": self.entry.entry_id, **self.review.as_dict()})
        return self.review.as_dict()

    async def approve(self, proposal_id: str, context: Context) -> dict:
        """Administrator approves a pending batch: never a background action."""
        user_id = await self._validate_actor(context)
        async with self._lock:
            self._require_current_proposal(proposal_id)
            policy = validate_policy(self.settings.get("action_policy"))
            if policy["mode"] != "agent" or policy["approval"] != "human":
                raise ApprovalError("Human Approval is not configured for this Agent")
            return await self._submit_changes(policy, context, user_id)

    async def decide(self, proposal_id: str, raw_decisions: list[dict], context: Context) -> dict:
        """Administrator commits an explicit per-parameter approve/reject batch.

        All choices are atomic as a *decision*; Home Assistant service writes
        themselves remain nontransactional. The coordinator lock prevents races
        with request execution and other reviewer actions.
        """
        user_id = await self._validate_actor(context)
        async with self._lock:
            self._require_current_proposal(proposal_id)
            policy = validate_policy(self.settings.get("action_policy"))
            if policy["mode"] != "agent" or policy["approval"] != "human":
                raise ApprovalError("Individual decisions require Agent with Human Approval")
            decisions = validate_decisions(self.review.changes, raw_decisions)
            if all(decision == "reject" for decision in decisions.values()):
                self._cancel_review_timer()
                self.review.status = "rejected"
                self.review.decisions = decisions
                self.review.decided_by = user_id
                self.review.decided_at = dt_util.utcnow()
                await self._persist_review_outcome()
                self.async_update_listeners()
                self.hass.bus.async_fire(f"{DOMAIN}_review_decided",
                    {"config_entry_id": self.entry.entry_id, **self.review.as_dict()})
                return self.review.as_dict()
            return await self._submit_changes(policy, context, user_id, decisions=decisions)

    async def _submit_automatic(self) -> None:
        """Apply only a complete prevalidated batch under an explicit auto policy."""
        policy = validate_policy(self.settings.get("action_policy"))
        if policy["mode"] != "agent" or policy["approval"] != "none":
            return
        if self.review.status == "invalid":
            raise ApprovalError(f"Automatic write rejected by local policy: {self.review.error}")
        if self.review.status != "validated":
            return
        # No user context is required: automation permission is granted by
        # explicit local policy, not by an AI-generated instruction.
        await self._submit_changes(policy, Context(), "automatic_policy")

    async def reject(self, proposal_id: str, context: Context) -> dict:
        user_id = await self._validate_actor(context)
        async with self._lock:
            self._require_current_proposal(proposal_id)
            self._cancel_review_timer()
            self.review.status = "rejected"
            self.review.decisions = {change.parameter: "reject" for change in self.review.changes}
            self.review.decided_by = user_id
            self.review.decided_at = dt_util.utcnow()
            await self._persist_review_outcome()
            self.async_update_listeners()
            self.hass.bus.async_fire(f"{DOMAIN}_review_decided",
                {"config_entry_id": self.entry.entry_id, **self.review.as_dict()})
            return self.review.as_dict()

    @property
    def settings(self) -> dict:
        return {**self.entry.data, **self.entry.options}

    def _client(self) -> OpenRouterClient:
        return OpenRouterClient(async_get_clientsession(self.hass), self.settings)

    async def _async_update_data(self) -> dict:
        try:
            budget = await self._client().get_key()
            self.connected = True
            return budget
        except Exception:
            self.connected = False
            raise

    async def execute(
        self,
        *,
        window: str | None = None,
        start: str | None = None,
        end: str | None = None,
        capture_request: bool = False,
        _job_id: str | None = None,
    ) -> dict:
        # Only the active admitted job may enter production execution. All
        # triggers (UI, services, automations) use the same admission path.
        jobs = self.hass.data.get(JOBS_KEY)
        if jobs is not None:
            active = jobs.active_for(self.entry.entry_id)
            if active is None or active['id'] != _job_id or active['kind'] != 'agent':
                if active is not None:
                    raise HomeAssistantError(
                        f"Agent already running {active['kind']} job {active['id'][:12]}; new request rejected, not queued.")
                raise HomeAssistantError('Agent must be executed through the EntityPilot job manager.')
        # Fail fast even for callers that bypass the job API. The normal
        # approval lock still protects serialized writes and pending reviews.
        if self._running_execution:
            raise HomeAssistantError('Agent is already running. Duplicate execution rejected; not queued.')
        self._running_execution = True
        try:
            return await self._execute_admitted(window=window, start=start, end=end,
                                                capture_request=capture_request)
        finally:
            self._running_execution = False

    async def _job_milestone(self, step: int, stage: str) -> None:
        """Persist honest, discrete progress for a production run.

        Steps report completed processing phases. In particular, OpenRouter
        waiting time is unknown and the percentage does not advance on a timer.
        """
        jobs = self.hass.data.get(JOBS_KEY)
        if jobs is None:
            return
        active = jobs.active_for(self.entry.entry_id)
        if active is not None and active.get('kind') == 'agent':
            try:
                await jobs.progress(active['id'], step=step, stage=stage)
            except Exception:
                _LOGGER.warning('EntityPilot job progress update failed for agent %s at step %s',
                                self.entry.entry_id, step, exc_info=True)

    async def _execute_admitted(self, *, window, start, end, capture_request):
        async with self._lock:  # protects review state and execution writes
            self._expire_review()
            if self.review.pending:
                raise HomeAssistantError(
                    "An unreviewed proposal is pending. Approve, reject or let it expire "
                    "before running the assistant again."
                )
            self.run = RunState(status="running", started_at=dt_util.utcnow())
            # Never attach a previous run's completed review to this execution,
            # especially when the new provider response fails before validation.
            self.review = ReviewState(status="not_evaluated")
            self._active_run_id = uuid.uuid4().hex
            self._review_run_id = None
            await self.run_repository.start(
                self._active_run_id, self.settings, self.run.started_at.isoformat(),
                retention_days=check_retention_days(self.settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS)),
            )
            self.async_update_listeners()
            await self._job_milestone(1, "Run created · preparing context")
            try:
                return await self._execute(
                    window=window,
                    start=start,
                    end=end,
                    capture_request=capture_request,
                )
            except Exception as exc:
                self.run.status = STATUS_ERROR
                self.run.error = str(exc)
                if self.run.response_validation in ("received", "parsed"):
                    self.run.response_validation = "rejected"
                    self.run.response_validation_error = str(exc)
                self.run.finished_at = dt_util.utcnow()
                self.async_update_listeners()
                _LOGGER.error("EntityPilot for OpenRouter assistant '%s' failed: %s", self.entry.title, exc)
                raise HomeAssistantError(f"EntityPilot for OpenRouter assistant failed: {exc}") from exc
            finally:
                # Preserve the final execution, its accepted parsed response and full
                # local validation result even when model processing fails.
                try:
                    await self._job_milestone(7, "Saving execution history")
                    await self.run_repository.finish(
                        self._active_run_id, self.run, self.review.as_dict(),
                        proposal_id=self.review.proposal_id if self._review_run_id == self._active_run_id else None,
                    )
                    await self.run_repository.cleanup(
                        check_retention_days(self.settings.get("run_history_retention_days", DEFAULT_RETENTION_DAYS))
                    )
                except Exception:
                    _LOGGER.exception("Could not finalize EntityPilot run archive")

    async def _execute(
        self, *, window: str | None,
        start: str | None, end: str | None, capture_request: bool,
    ) -> dict:
        settings = with_current_state_references(self.settings)
        # Single reference time for relative windows and Recorder boundaries.
        reference = dt_util.utcnow()
        if window and (start is not None or end is not None):
            raise ValueError("Choose either window or start/end, not both")
        history_entities = settings.get("history_entities") or []
        # Current-state-only assistants need no window. Historical arguments
        # from older dashboards are harmlessly ignored if there are no
        # Recorder entities; the request itself never contains fake history.
        if history_entities:
            resolved = resolve_window(
                None if start is not None or end is not None else (
                    window or settings.get("history_window") or DEFAULT_HISTORY_WINDOW
                ),
                now=reference,
                timezone_name=self.hass.config.time_zone,
                start=start,
                end=end,
            )
            self.run.diagnostics["window"] = resolved.as_dict()
        else:
            resolved = None
            self.run.diagnostics["window"] = None
        instructions = template_helper.Template(
            settings["prompt"], self.hass
        ).async_render(variables={"ref": resolve_ref}, parse_result=False)
        await self._job_milestone(2, "Collecting historical and current states")
        collection = await collect(
            self.hass,
            settings.get("state_entities", []),
            settings.get("history_entities", []),
            resolved,
        )
        built = build_prompt(instructions, collection)
        verify_prompt(built, collection)
        checksum = hashlib.sha256(built.encode("utf-8")).hexdigest()
        await self._job_milestone(3, "Prompt and request prepared")
        self.run.diagnostics.update({
            "retrieved_records": collection.total,
            "sent_records": collection.total,
            "per_entity_records": collection.records_by_entity,
            "per_entity_initial_boundary_records": collection.initial_by_entity,
            "prompt_bytes": len(built.encode("utf-8")),
            "prompt_sha256": checksum,
            "truncated": False,
            "serialization_mode": "compact",
        })

        async def capture(body: dict) -> None:
            base = Path(self.hass.config.path("entitypilot_debug"))
            # Config entry IDs are generated hex; restrict path to safe characters.
            safe_id = "".join(c for c in self.entry.entry_id if c.isalnum() or c in "_-" )
            json_file = base / f"{safe_id}_last_request.json"
            prompt_file = base / f"{safe_id}_last_prompt.txt"
            await asyncio.to_thread(_write_request_copy, json_file, prompt_file, body)
            self.run.capture_paths = {"json": str(json_file), "prompt": str(prompt_file)}

        async def capture_model_response(body: dict) -> None:
            await self._job_milestone(4, "OpenRouter responded · capturing response")
            await self.run_repository.record_response(self._active_run_id, body)
            # Called immediately after the provider returns HTTP JSON and
            # BEFORE the model's content is parsed or validated.
            self.run.response_validation = "received"
            self.run.response_model = body.get("model") or settings["model"]
            self.run.usage = body.get("usage") or {}
            self.run.generation_id = body.get("id") if isinstance(body.get("id"), str) else None
            choices = body.get("choices") or []
            message = (choices[0].get("message") or {}) if choices and isinstance(choices[0], dict) else {}
            raw = message.get("content")
            self.run.raw_response = raw if isinstance(raw, str) else None
            if isinstance(raw, str):
                try:
                    parsed = json.loads(raw)
                    self.run.parsed_response = parsed if isinstance(parsed, dict) else None
                except (ValueError, TypeError):
                    self.run.parsed_response = None
            if capture_request:
                base = Path(self.hass.config.path("entitypilot_debug"))
                safe_id = "".join(c for c in self.entry.entry_id if c.isalnum() or c in "_-")
                json_file = base / f"{safe_id}_last_response.json"
                text_file = base / f"{safe_id}_last_response.txt"
                await asyncio.to_thread(_write_response_copy, json_file, text_file, body)
                self.run.capture_paths.update({
                    "response_json": str(json_file),
                    "response_text": str(text_file),
                })
            self.async_update_listeners()

        async def archive_request(body: dict) -> None:
            await self.run_repository.record_request(
                self._active_run_id, body, rendered_prompt=instructions,
                window=resolved.as_dict() if resolved else None,
                effective_options={"window_override": window, "start": start, "end": end,
                                   "capture_request": capture_request},
            )
            if capture_request:
                await capture(body)

        async def archive_transport(payload: dict) -> None:
            await self.run_repository.record_transport(self._active_run_id, payload)

        await self._job_milestone(3, "Waiting for OpenRouter response")
        completion = await self._client().complete(
            model=settings["model"],
            prompt=built,
            schema=settings["response_schema"],
            sampling=settings.get("sampling", {}),
            reasoning=settings.get("reasoning", "off"),
            capture=archive_request,
            capture_response=capture_model_response,
            capture_transport=archive_transport,
        )
        await self._job_milestone(5, "Validating structured AI response")
        validated = validate_response(completion.content, settings["response_schema"])
        # Stage the fully validated response for the write/approval policy.
        await self._job_milestone(6, "Checking action policy and approval requirements")
        self._stage_review(validated)
        await self._submit_automatic()
        self.last_successful_response = validated
        self.last_successful_at = dt_util.utcnow()
        self.last_successful_response_id = str(uuid.uuid4())
        self.run.response_validation = "accepted"
        self.run.response_validation_error = None
        self.run.status = STATUS_OK
        self.run.finished_at = self.last_successful_at
        self.run.model = completion.model
        self.run.usage = completion.usage
        self.run.attempts = completion.attempts
        self.connected = True
        self.async_update_listeners()
        result = {
            "response": validated,
            "review": self.review.as_dict(),
            "model": completion.model,
            "window": resolved.as_dict() if resolved is not None else None,
            "usage": completion.usage,
            "history_records": collection.total,
            "request_sha256": checksum,
        }
        # Event contains the complete structured response but NOT raw source history.
        self.hass.bus.async_fire(
            f"{DOMAIN}_result",
            {"config_entry_id": self.entry.entry_id, **result},
        )
        return result
