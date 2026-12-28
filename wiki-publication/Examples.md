# Practical examples

Three progressively more capable examples based on the supplied configurations demonstrate the benefits of a task-specific context and controlled actions. All entity IDs beginning with example_ are fictional. Create or substitute equivalent Home Assistant entities and test on isolated output helpers before attaching automations.

> These sanitized, credential-free configurations use the v3.3.15 named-field contract. They must be adapted to your installation; use Validate before activation. See [Review and compatibility](Review) for the local test scope.

Each example folder contains a complete agent configuration, a plain-text prompt, response schema, action policy, current-state and history selections, and illustrative inputs and responses.

| Example | Distinct capability | Intended use |
| --- | --- | --- |
| Laundry | One text response | Translation of a device state |
| Climate | Multiple text and boolean responses | Contextual evaluation with a dynamic threshold |
| Heating | Historical data and bounded numeric proposals | Human-reviewed optimization |

## Example 1 — Translate washing machine status

**Goal:** turn a German machine status into friendly English, for possible text-to-speech later. This demonstrates why a small, well-defined response schema is more useful than a free-form answer.

**Create and configure**

| Entity | Role | Hint |
|---|---|---|
| `sensor.example_washer_status` | Existing input | Replace with the sensor exposing the washer's German status. |
| `input_text.example_washer_translation` | Demo output target | Create a Text helper with maximum length 255. Leave it disconnected from TTS. |

- Current-state selection: copy the `examples/01-laundry-translation/state-entities.json`.

- History: none.

- Prompt: `examples/01-laundry-translation/prompt.txt`.

- Response schema: `examples/01-laundry-translation/response-schema.json`.

- Action policy: `examples/01-laundry-translation/action-policy.json`. The example uses **Ask — Read-Only Recommendations** with a named text mapping. No helper update occurs in Ask. To actually write the helper, switch to Agent with Human Approval, and review the proposed value before approving.

- Complete configuration: `examples/01-laundry-translation/agent.json`.

**Expected result** (synthetic input: `Schleudern`)

```json
{
  "status": "adjust",
  "reason": "Translated the supplied German state.",
  "translation": "The washing machine is spinning."
}
```

**Test failure:** change the input to `unavailable`. The `examples/01-laundry-translation/sample-no-change.json` describes an unavailable status, not a completed cycle. No helper update is intended. Verify that the installed mode respects this decision before linking TTS.

**Why this step is useful:** the output field is reusable by a display or an automation after the user has verified the behavior. EntityPilot is not itself a TTS automation in this example.

## Example 2 — Assess bedroom climate

**Goal:** evaluate temperature, humidity and CO₂ at the same time, using an adjustable CO₂ alert threshold supplied by Home Assistant rather than a hard-coded value. This demonstrates multi-field responses and typed output mappings.

**Create and configure**

| Entity | Role | Hint |
|---|---|---|
| `sensor.example_bedroom_temperature` | Current input | Choose a temperature sensor reporting °C. |
| `sensor.example_bedroom_humidity` | Current input | Choose a relative humidity sensor reporting %. |
| `sensor.example_bedroom_co2` | Current input | Choose a CO₂ sensor reporting ppm. |
| `input_number.example_co2_alert_threshold` | Current input | Create Number helper; for a demo use 400–3000 ppm, step 10, initial value 1200. Set an appropriate threshold independently of the example. |
| `input_text.example_climate_co2_analysis` | Output | Text helper, max 255. |
| `input_text.example_climate_temperature_analysis` | Output | Text helper, max 255. |
| `input_text.example_climate_humidity_analysis` | Output | Text helper, max 255. |
| `input_boolean.example_climate_co2_alert` | Output | Toggle helper. |
| `input_boolean.example_climate_temperature_alert` | Output | Toggle helper. |
| `input_boolean.example_climate_humidity_alert` | Output | Toggle helper. |

- Current-state selection: `examples/02-bedroom-climate/state-entities.json`. No history is needed.

- Prompt: `examples/02-bedroom-climate/prompt.txt`. The demo uses 18–21°C and 30–60% as configured alert ranges, with illustrative CO₂ bands; these are not universal health or safety limits. Physical sensor observations must be recent, numeric and plausible.

- Schema: `examples/02-bedroom-climate/response-schema.json`. The three analyses and three true JSON booleans are required.

- Policy: `examples/02-bedroom-climate/action-policy.json`. **Agent mode, human approval initially**, with a one-hour example expiry. The original configuration used automatic approval. Only consider automatic updates after tests and only for isolated helper values; never rely on AI alerts as the sole safety system.

- Complete configuration: `examples/02-bedroom-climate/agent.json`.

**Expected result** (fresh example readings: 20.3°C, 55%, 1500 ppm; alert threshold 1200 ppm)

```json
{
  "status": "adjust",
  "reason": "All readings are valid; the CO₂ alert threshold is exceeded.",
  "co2_analysis": "1500 ppm: poor air quality; ventilate promptly if practical. Alert threshold 1200 ppm exceeded.",
  "temperature_analysis": "20.3°C: within the configured 18–21°C comfort range.",
  "humidity_analysis": "55%: elevated humidity; monitor moisture and condensation.",
  "co2_alert": true,
  "temperature_alert": false,
  "humidity_alert": false
}
```

**Test failure:** use a stale or unavailable sensor. The `examples/02-bedroom-climate/sample-no-change.json` must not change any helper; the false booleans are placeholders, not an all-clear. Also test equality with the threshold (alert false), one unit above (alert true), and a threshold change without editing the prompt. Only status=adjust allows the Agent policy to evaluate actions; verify no-change responses never write.

**Why this step is useful:** a single decision yields consumable typed values, while the adjustable threshold remains a user-controlled input rather than an AI-controlled one. Any voice announcement should be a separate, deterministic Home Assistant automation after validation.

## Example 3 — Review historical heating performance

**Goal:** use the supplied historical heating optimization example to demonstrate trend analysis, reference resolution, multiple actionable numerical fields, range limits, maximum deltas and explicit human approval. This is a demonstration on isolated helpers, not a ready-made heating controller.

**Create and configure readable context**

| Entity | What to select |
|---|---|
| `sensor.example_room_temperature` | Room temperature history. |
| `switch.example_heating_activity` | Heating activity history — read only. |
| `input_boolean.example_heating_eco_mode` | Historical Eco mode. |
| `input_number.example_comfort_target` | Comfort target; read only. |
| `input_number.example_eco_target` | Eco target; read only. |
| `input_number.example_temperature_tolerance` | Target tolerance; read only. |
| `binary_sensor.example_ventilation_blocked` | Ventilation-related blocker. |
| `input_boolean.example_predictive_heating_enabled` | Prediction enabled flag — read only. |
| `input_boolean.example_early_shutdown_enabled` | Early-shutdown enabled flag — read only. |
| `sensor.example_room_co2` | CO₂ context; used by the prompt reference. |

Create five **isolated Number helpers** (not actual equipment controls). The demo limits are adapted from the original export and are not universally appropriate controller limits. The field names, target IDs and policy limits must agree.

| Output field | Target entity | Min / max | Max change per proposal | Demo current / helper step |
|---|---|---:|---:|---:|
| `min_cooling_rate_for_prediction` | `input_number.example_heating_min_cooling_rate_for_prediction` | 0.03–0.30 | 0.01 | 0.08 / 0.01 |
| `min_heating_off_minutes` | `input_number.example_heating_min_heating_off_minutes` | 3–30 | 1 | 10 / 1 |
| `min_heating_run_minutes` | `input_number.example_heating_min_heating_run_minutes` | 15–90 | 1 | 30 / 1 |
| `min_warming_rate_for_early_off` | `input_number.example_heating_min_warming_rate_for_early_off` | 0.03–0.30 | 0.01 | 0.10 / 0.01 |
| `prediction_horizon_hours` | `input_number.example_heating_prediction_horizon_hours` | 0.5–4 | 0.5 | 1.5 / 0.5 |

- Current-state selection: `examples/03-historical-heating/state-entities.json`. Select the five numeric targets as Latest State only.

- Recorder history: `examples/03-historical-heating/history-entities.json`; window `-2d`. Historical selections include the latest snapshot, so each entity is selected only once. Ensure the data covers at least three comparable complete cycles.

- Prompt: `examples/03-historical-heating/prompt.txt`. The `ref('sensor.example_room_co2')` helper renders the literal entity ID; the selected history/current JSON contains its observations.

- Schema: `examples/03-historical-heating/response-schema.json`. Confidence and dominant blocker are informative fields, not writable targets.

- Policy: `examples/03-historical-heating/action-policy.json`. Agent mode, human approval, one-hour expiry. The range and delta are local policy constraints; the prompt asks for at most one changed field. The one-change invariant requires explicit review or independently verified enforcement; it is not guaranteed by individual numeric bounds.

- Complete configuration: `examples/03-historical-heating/agent.json`.

**Expected result** (hypothetical evidence: three comparable cycles with repeated residual warming; only one proposed value differs from the demo snapshot)

```json
{
  "status": "adjust",
  "reason": "Three comparable complete cycles show repeated residual warming; propose testing a small earlier-shutdown rate adjustment on the isolated demonstration helper.",
  "confidence": 0.82,
  "dominant_blocker": "none",
  "min_cooling_rate_for_prediction": 0.08,
  "min_heating_off_minutes": 10,
  "min_heating_run_minutes": 30,
  "min_warming_rate_for_early_off": 0.09,
  "prediction_horizon_hours": 1.5
}
```

Inspect the review: `min_warming_rate_for_early_off` changes from 0.10 to 0.09; all four others are unchanged. The selected change is within the 0.01 delta and configured range. Confidence is the model's self-reported assessment, not a calibrated guarantee. Approve only the isolated helper after checking all current values. Real equipment integrations require independent engineering verification.

**Test failure:** with insufficient history, the `examples/03-historical-heating/sample-no-change.json` must not update any helpers. Try an over-limit proposal, two changed targets, an expired proposal, and a target that has changed since review. Reject any proposal failing your checks. Never attach physical actuators for these tests.

**Why this step is useful:** historical evidence, explicit numerical limits and human review make the recommendation inspectable without delegating direct switches or equipment control to the model.

## Acceptance checklist for these examples

- Run each agent on the intended first-publication version, not an older test build.

- Verify exact import format, wizard labels, model capability, reference resolution, history and approval behavior.

- Verify missing/ambiguous/stale inputs and non-adjust statuses produce no writes in the intended strategy.

- Confirm invalid shape, out-of-bounds values and unauthorized targets are rejected. Check changed-state approvals and expiry.

- Confirm one-change behavior for the advanced example (reject more than one changed value unless independently permitted).

- Record screenshots from a clean test Home Assistant instance with synthetic entities; replace the conceptual diagram if the actual UI differs.

- Keep examples available in a repository folder, with relative links from the README; publish only after review and the verification above.

[Return to the EntityPilot wiki](Home)

<a name="complete-json"></a>

## Review the complete JSON configuration

In Configuration Studio, open **Complete JSON** to inspect an agent's full configuration. This is useful when reviewing multiple settings together or comparing a configuration against a documented example. Start with a copy of an example; substitute your own entity IDs, model choice, context size, and permitted targets. Keep API keys out of the exported configuration and all shared examples. Use **Validate**, review the changes and test with isolated helpers before activating a configuration. Use **Import JSON** to load the entire example or paste it into the editor. Adapt the entity IDs and model, supply the API key separately, then validate before activation.

<a name="configuration-examples"></a>

## Download the agent configurations

These are sanitized, illustrative configuration files. The full documentation archive includes the same JSON plus separate prompts, schemas, policies and sample responses.

- [EntityPilot\_Laundry\_Translation.json](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/examples/laundry-translation.json)

- [EntityPilot\_Bedroom\_Climate.json](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/examples/bedroom-climate.json)

- [EntityPilot\_Historical\_Heating.json](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/examples/historical-heating.json)

Next: [Privacy and security](Privacy-and-Security).
