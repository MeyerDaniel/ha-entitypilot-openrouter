# Define your action policy

EntityPilot's central engineering principle is that model responses are untrusted. A valid JSON response must not be allowed to choose arbitrary targets or actions. The local action policy explicitly limits the permitted outputs.

## 7 — Configure validated actions

**What:** Map each intended writable response field to an existing supported Home Assistant entity and configure its type/constraints.

**Why:** The model should propose values, not decide which service or entity it may control. Local policy enforcement is independent of the prompt and schema.

**How:** Open **Configuration Studio → Approval & Actions** (1). Choose the mode and approval process (2). Under Allowed Actions, select a top-level **Response Field** and the **Action Type** (3), then select the fixed **Target Entity** (4). The captured Boolean example maps `co2_alert` to a synthetic `input_boolean` helper. The interface also describes a Jinja action with a fixed service and target. All intended writes should remain explicitly authorized.

![Approval & Actions — actual automatic mode and configured Boolean target](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/32-approval-actions-actual-automatic-mode-and-configured-boolean-ta.png?raw=true)

*This real capture shows Agent — Validated Actions with No Approval — Automatic Execution. For initial testing, choose Ask for read-only recommendations or Agent with human approval for proposed changes; enable automatic execution only after verifying the policy against isolated helpers.*

```mermaid
flowchart LR
    A["AI field<br/>co2_alert: true"] --> P["EntityPilot<br/>Validate boolean and target"] --> T["Authorized helper<br/>input_boolean.example_climate_co2_alert"]
    E["AI field<br/>co2_analysis: text"] --> Q["EntityPilot<br/>Validate length and target"] --> U["Authorized helper<br/>input_text.example_climate_co2_analysis"]
```

The actual CO₂ sensor and threshold are inputs. They are not writable just because the agent receives them. Creating and configuring an output helper is a separate step.

### Constraints by target type

| Type | Constraints |
| --- | --- |
| Number/input_number | Minimum, maximum, maximum change per adjustment, supported target bounds |
| Text/input_text | Minimum and maximum text lengths, and supported pattern restrictions |
| Boolean/input_boolean | Actual boolean value (`true` or `false`) |

### Example — numerical policy for heating

Based on the supplied heating export, a named-field action mapping can be expressed as follows:

```json
{
  "min_warming_rate_for_early_off": {
    "entity_id": "input_number.example_heating_min_warming_rate_for_early_off",
    "type": "number",
    "min": 0.03,
    "max": 0.30,
    "max_delta": 0.01
  }
}
```

This is one named entry in the `action_policy.actions` object, targeting an isolated synthetic helper. It is not a full agent configuration. Response fields are read by their top-level names; JSON Pointer mappings and changes arrays are not supported.

Current demo value: 0.10°C/h. The model suggests 0.09°C/h: it meets the configured range and maximum delta. A recommendation of 0.08°C/h exceeds the allowed change per proposal, even though it is within the overall range. A value outside the range or an unauthorized target is blocked.

A lower threshold can allow early shutdown at a lower observed warming rate if the actual controller's other conditions are satisfied. It cannot guarantee an earlier cutoff or a specific room temperature outcome.

*The numerical values and bounds above illustrate a hypothetical proposal. The supplied actual screenshots show action configuration, not a pending change-review card.*

**Consider:** Keep bounds conservative. Prompts may request exactly one adjusted field, but per-field bounds alone do not prove that a multi-field one-change invariant is enforced. Verify that separately or review it manually. Never connect initial test helpers to equipment.

<a name="approval-process"></a>

## 8 — Configure autonomy and approval

In practical terms there are three usage patterns:

| Usage | Intended behaviour |
| --- | --- |
| Analysis only | No writable targets; inspect results without changing Home Assistant |
| Approval-based agent | Stage eligible proposals for human review |
| Autonomous agent | Submit eligible, validated changes without waiting for human approval |

The v3.3.14 Approval & Actions screen describes Ask as read-only recommendations and Agent as validated actions with or without human approval. The displayed automatic mode evaluates proposals only when `status=adjust` and submits permitted, locally validated actions without human approval. Test the selected mode with isolated helpers before linking it to an automation. Response strategy and approval mode are independent.

<a name="proposal-expiry"></a>

### Time-limited proposals

Configure an approval timeout appropriate to how long recommendations remain meaningful. In the supplied heating example, the expiry was 48 hours. Approve valid changes within that period, reject any inappropriate changes, or let the proposal expire.

![Review window and expired proposal blocked](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/33-review-window-and-expired-proposal-blocked.png?raw=true)

A proposal that expires or becomes stale cannot be used as authorization. EntityPilot rechecks applicable restrictions and current target state before submitting approved or automatic changes.

The inspected version supports approval/rejection of whole proposals and explicit per-parameter decisions in a mixed proposal. Do not equate a successful service submission with a physical device state change. Separate helper writes are not an atomic transaction.

### Decision strategy matters

Ask is read-only. Agent mode processes only `status="adjust"`, with the same local value and target constraints whether approval is human or automatic. Any other allowed status requests no action. Human approvals expire after the configured deadline (1 hour to 7 days).

**Trust is not a guarantee of correctness. It is the ability to independently enforce and inspect the defined policy.**

Next: [Choose an AI model (OpenRouter Configuration)](Model-Selection).

[Return to the EntityPilot wiki](Home)
