"""Fresh install, actual Studio validation, and synthetic inference; no network or devices."""
import json
from pathlib import Path
from unittest.mock import patch
import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant.common import MockConfigEntry

from custom_components.entitypilot_openrouter.const import DOMAIN, REQUIRED_ENTRY_VERSION
from custom_components.entitypilot_openrouter.openrouter_client import OpenRouterClient
from custom_components.entitypilot_openrouter.config_studio import _validate
from custom_components.entitypilot_openrouter.prompt_dependencies import resolve_ref, with_current_state_references
from custom_components.entitypilot_openrouter.response_contract import check_schema
from jsonschema import validate

ROOT = Path(__file__).resolve().parent.parent
EXAMPLES = ROOT / 'docs/wiki/examples'

def example(name):
    return json.loads((EXAMPLES / name / 'agent.json').read_text())

def test_config_entry_only_schema(caplog):
    """No YAML setup; unrelated Home Assistant config is preserved."""
    from custom_components.entitypilot_openrouter import CONFIG_SCHEMA
    config = {"homeassistant": {}, DOMAIN: {}}
    assert CONFIG_SCHEMA({"homeassistant": {}}) == {"homeassistant": {}}
    assert CONFIG_SCHEMA(config) == config
    assert f"The {DOMAIN} integration does not support YAML setup" in caplog.text


def test_flow_error_translations_are_global():
    """HA resolves errors by flow section, not under a flow step."""
    path = ROOT / "custom_components" / DOMAIN / "translations/en.json"
    t = json.loads(path.read_text())
    codes = {"invalid_approval_timeout", "retention_shorter_than_approval",
             "invalid_retention", "shorter_than_approval"}
    for section in ("config", "options"):
        assert codes <= t[section]["error"].keys()
        assert all(t[section]["error"][code] for code in codes)
        assert all("error" not in step for step in t[section]["step"].values())
    assert "invalid_studio_configuration" in t["config"]["abort"]
    assert "already_configured" in t["config"]["abort"]


async def test_user_can_start_config_flow(hass: HomeAssistant):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] == FlowResultType.FORM
    assert result["step_id"] == "user"

@pytest.mark.parametrize("folder", ["01-laundry-translation", "02-bedroom-climate", "03-historical-heating"])
def test_configuration_and_sample_responses(folder):
    config = _validate(example(folder))
    check_schema(config["response_schema"])
    assert not set(config["state_entities"]) & set(config["history_entities"])
    for f in ("sample-response.json", "sample-no-change.json"):
        validate(json.loads((EXAMPLES / folder / f).read_text()), config["response_schema"])

def test_reference_discovery_and_rejection():
    c = {"prompt":"Evaluate {{ ref('sensor.example_temperature') }}.",
         "state_entities":[], "history_entities":[]}
    assert with_current_state_references(c)["state_entities"] == ["sensor.example_temperature"]
    c["history_entities"] = ["sensor.example_temperature"]
    assert with_current_state_references(c)["state_entities"] == []
    assert resolve_ref("sensor.example_temperature") == "sensor.example_temperature"
    with pytest.raises(ValueError):
        with_current_state_references({**c,"prompt":"{{ ref(entity_id) }}"})
    with pytest.raises(ValueError):
        resolve_ref("not a valid entity")

async def test_legacy_entry_is_not_converted(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="Legacy fixture", version=REQUIRED_ENTRY_VERSION,
                            data={"review_policy":{"mode":"automatic"}})
    entry.add_to_hass(hass)
    from custom_components.entitypilot_openrouter import async_setup_entry
    before=dict(entry.data)
    assert not await async_setup_entry(hass,entry)
    assert dict(entry.data)==before

async def test_create_run_and_unload(hass, hass_client):
    """Create using actual Complete JSON path and execute a mocked provider response."""
    configuration = example("01-laundry-translation")
    configuration["model"] = "test/model"
    configuration["prompt"] += "\nSelected input: {{ ref('sensor.example_washer_status') }}"
    hass.states.async_set("sensor.example_washer_status","Schleudern")
    hass.states.async_set("sensor.unselected_secret","not for AI")
    hass.states.async_set("input_text.example_washer_translation","Unchanged",{"min":0,"max":255})
    with patch.object(OpenRouterClient,"get_key",return_value={"limit":1,"usage":0}):
        result = await hass.config_entries.flow.async_init(DOMAIN,context={"source":"studio"},
                   data={"configuration":configuration,"api_token":"test-only"})
        assert result["type"] == FlowResultType.CREATE_ENTRY, result
        entry=result["result"]
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
        assert entry.version==REQUIRED_ENTRY_VERSION
        for service in ("ask","decide","approve","reject","refresh_budget"):
            assert hass.services.has_service(DOMAIN,service)
        assert hass.states.get("sensor.entitypilot_openrouter_directory") is not None
        client=await hass_client()
        for asset, marker in [("entitypilot-panel.js","context-help"),
                             ("configuration-studio.js","helpLinkHTML('studio',this._tab)"),
                             ("help-links.js","https://github.com/MeyerDaniel/ha-entitypilot-openrouter")]:
            response=await client.get(f"/{DOMAIN}/frontend/{asset}")
            assert response.status==200,asset
            assert marker in await response.text()
        expected=json.loads((EXAMPLES/"01-laundry-translation/sample-response.json").read_text())
        with patch.object(OpenRouterClient,"_call",return_value={
            "id":"synthetic-generation","model":"test/model",
            "choices":[{"message":{"content":json.dumps(expected)}}],
            "usage":{"prompt_tokens":20,"completion_tokens":10,"cost":0}}) as call:
            result=await hass.services.async_call(DOMAIN,"ask",{"config_entry_id":entry.entry_id},blocking=True,return_response=True)
            assert result["response"]==expected,result
            assert result["review"]["status"]=="ask", result
            # No Home Assistant entity write in Ask; captured prompt has only selected observations.
            assert hass.states.get("input_text.example_washer_translation").state=="Unchanged"
            request=next(c.kwargs["body"] for c in call.await_args_list if c.args[:2]==("POST","chat/completions"))
            content=request["messages"][0]["content"]
            assert "Selected input: sensor.example_washer_status" in content
            assert "Schleudern" in content
            assert "not for AI" not in content
            # Immutable archive-based backtest and comparison, even after the
            # live entity changes. Replays must not create an approval or write.
            from custom_components.entitypilot_openrouter.evaluation_repository import EVALUATION_KEY
            evaluator=hass.data[EVALUATION_KEY]
            hass.states.async_set("sensor.example_washer_status","Live value should not be replayed")
            for kind in ("backtest","comparison"):
                evaluation=await evaluator.evaluate(entry.entry_id,kind,limit=1)
                assert evaluation["result"]["metrics"]["evaluated"]==1,evaluation
                assert evaluation["result"]["metrics"]["valid"]==1,evaluation
                assert evaluation["result"]["safety"]["home_assistant_actions_executed"]==0
                assert evaluation["result"]["safety"]["approvals_created"]==0
                latest=next(c.kwargs["body"] for c in reversed(call.await_args_list) if c.args[:2]==("POST","chat/completions"))
                replay=latest["messages"][0]["content"]
                assert "Schleudern" in replay and "Live value should not be replayed" not in replay
            assert hass.states.get("input_text.example_washer_translation").state=="Unchanged"
        assert await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state==ConfigEntryState.NOT_LOADED

def test_numeric_policy_bounds_and_no_change():
    from custom_components.entitypilot_openrouter.approval import (
        ApprovalError, build_review, check_target, validate_policy,
    )
    p=validate_policy({"mode":"agent","approval":"human","expires_minutes":60,
        "actions":{"threshold":{"type":"number","entity_id":"input_number.synthetic",
                                "min":3,"max":10,"max_delta":1}}})
    states={"input_number.synthetic":{"state":"5","attributes":{"min":3,"max":10,"step":1}}}
    assert not build_review({"status":"no_change","threshold":99,"reason":"Missing data"},p,states)
    response={"status":"adjust","threshold":6,"reason":"Synthetic evidence"}
    change=build_review(response,p,states)[0]
    assert change.entity_id=="input_number.synthetic" and change.new==6
    with pytest.raises(ApprovalError,match="stale"):
        check_target(change,p["actions"]["threshold"],{"state":"7"})
    with pytest.raises(ApprovalError,match="max_delta"):
        build_review({**response,"threshold":7},p,states)
    with pytest.raises(ApprovalError,match="boundaries"):
        build_review({**response,"threshold":11},p,states)
    with pytest.raises(ApprovalError):
        validate_policy({"mode":"agent","approval":"human","expires_minutes":60,
          "actions":{"threshold":{"type":"number","entity_id":"switch.unpermitted",
                                  "min":3,"max":10,"max_delta":1}}})

async def test_pending_approval_and_no_change(hass):
    from datetime import timedelta
    from homeassistant.util import dt as dt_util
    from custom_components.entitypilot_openrouter.approval import ApprovalError
    configuration=example("01-laundry-translation")
    configuration["name"]="Synthetic human approval"
    configuration["model"]="test/model"
    configuration["action_policy"].update(mode="agent",approval="human",expires_minutes=60)
    hass.states.async_set("sensor.example_washer_status","Schleudern")
    hass.states.async_set("input_text.example_washer_translation","Unchanged",{"min":0,"max":255})
    with patch.object(OpenRouterClient,"get_key",return_value={"limit":1,"usage":0}):
        result=await hass.config_entries.flow.async_init(DOMAIN,context={"source":"studio"},
                   data={"configuration":configuration,"api_token":"test-only"})
        assert result["type"]==FlowResultType.CREATE_ENTRY
        entry=result["result"]
        await hass.async_block_till_done()
        assert entry.state==ConfigEntryState.LOADED
        coordinator=hass.data[DOMAIN][entry.entry_id]
        async def run_response(expected):
            with patch.object(OpenRouterClient,"_call",return_value={
                "id":"mocked","model":"test/model","choices":[{"message":{"content":json.dumps(expected)}}],
                "usage":{}}):
                return await hass.services.async_call(DOMAIN,"ask",{"config_entry_id":entry.entry_id},
                            blocking=True,return_response=True)
        valid=json.loads((EXAMPLES/"01-laundry-translation/sample-response.json").read_text())
        nochange=json.loads((EXAMPLES/"01-laundry-translation/sample-no-change.json").read_text())
        r=await run_response(nochange)
        assert r["review"]["status"]=="no_changes"
        r=await run_response(valid)
        assert r["review"]["status"]=="pending"
        assert coordinator.review.pending
        assert hass.states.get("input_text.example_washer_translation").state=="Unchanged"
        proposal_id=coordinator.review.proposal_id
        coordinator.review.expires_at=dt_util.utcnow()-timedelta(seconds=1)
        with pytest.raises(ApprovalError):
            coordinator._require_current_proposal(proposal_id)
        assert hass.states.get("input_text.example_washer_translation").state=="Unchanged"
        assert await hass.config_entries.async_unload(entry.entry_id)

@pytest.mark.parametrize("approval", ["none", "human"])
async def test_real_helper_write_permissions(hass, hass_admin_user, hass_read_only_user, approval):
    from homeassistant.setup import async_setup_component
    from homeassistant.core import Context
    from homeassistant.exceptions import Unauthorized
    from custom_components.entitypilot_openrouter.approval import ApprovalError

    assert await async_setup_component(hass, "input_text", {"input_text": {
        "example_washer_translation": {"name": "Test helper", "max": 255, "initial": "Unchanged"}
    }})
    configuration=example("01-laundry-translation")
    configuration["model"]="test/model"
    configuration["action_policy"].update(mode="agent", approval=approval)
    if approval=="human":
        configuration["action_policy"]["expires_minutes"]=60
    hass.states.async_set("sensor.example_washer_status","Schleudern")
    with patch.object(OpenRouterClient,"get_key",return_value={"limit":1,"usage":0}):
        result=await hass.config_entries.flow.async_init(DOMAIN,context={"source":"studio"},
                  data={"configuration":configuration,"api_token":"test-only"})
        assert result["type"] == FlowResultType.CREATE_ENTRY, result
        entry=result["result"]
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
        args={"config_entry_id":entry.entry_id}
        expected=json.loads((EXAMPLES/"01-laundry-translation/sample-response.json").read_text())
        with patch.object(OpenRouterClient,"_call",return_value={
            "id":"synthetic-write", "model":"test/model",
            "choices":[{"message":{"content":json.dumps(expected)}}],"usage":{}
        }) as provider:
            with pytest.raises(Unauthorized):
                await hass.services.async_call(DOMAIN,"ask",args,blocking=True,return_response=True,
                                               context=Context(user_id=hass_read_only_user.id))
            provider.assert_not_called()
            with pytest.raises(Unauthorized):
                await hass.services.async_call(DOMAIN,"refresh_budget",args,blocking=True,
                                               context=Context(user_id=hass_read_only_user.id))
            # System/automation context is deliberately supported.
            r=await hass.services.async_call(DOMAIN,"ask",args,blocking=True,return_response=True)
            if approval=="human":
                assert r["review"]["status"]=="pending"
                assert hass.states.get("input_text.example_washer_translation").state=="Unchanged"
                coordinator=hass.data[DOMAIN][entry.entry_id]
                proposal=coordinator.review.proposal_id
                with pytest.raises(ApprovalError):
                    await coordinator.approve(proposal,Context(user_id=hass_read_only_user.id))
                with pytest.raises(ApprovalError):
                    await coordinator.approve(proposal,Context())
                await hass.services.async_call(DOMAIN,"approve",{**args,"proposal_id":proposal},
                  blocking=True,context=Context(user_id=hass_admin_user.id))
            else:
                assert r["review"]["status"]=="submitted",r
            assert hass.states.get("input_text.example_washer_translation").state==expected["translation"]
        assert await hass.config_entries.async_unload(entry.entry_id)

async def test_actual_recorder_roundtrip(recorder_mock, hass):
    from datetime import timedelta
    from homeassistant.util import dt as dt_util
    from pytest_homeassistant.components.recorder.common import async_wait_recording_done
    from custom_components.entitypilot_openrouter.history import collect, build_prompt, verify_prompt
    from custom_components.entitypilot_openrouter.time_windows import resolve_window
    hass.states.async_set("sensor.test_temperature","20",{"unit_of_measurement":"°C"})
    await async_wait_recording_done(hass)
    hass.states.async_set("sensor.test_temperature","21",{"unit_of_measurement":"°C"})
    hass.states.async_set("sensor.unselected_private","private")
    await async_wait_recording_done(hass)
    window=resolve_window("-1h",now=dt_util.utcnow()+timedelta(seconds=1),timezone_name=hass.config.time_zone)
    collection=await collect(hass,[],["sensor.test_temperature"],window)
    assert collection.records_by_entity["sensor.test_temperature"] >= 2
    assert [row["state"] for row in collection.content["entities"]["sensor.test_temperature"]["history"]["records"]][-2:]==["20","21"]
    prompt=build_prompt("Synthetic historical test",collection)
    verify_prompt(prompt,collection)
    assert "unselected_private" not in prompt
