# Define the expected response

An ordinary AI conversation produces prose. That is useful for people, but difficult for automation to interpret reliably. A JSON Schema defines a structured response contract, enabling EntityPilot to independently validate the model's answer.

## 6 — Configure JSON Schema

**What:** Define the required JSON fields, their data types, permitted values and constraints.

**Why:** Separate decisions, explanations and proposed values so EntityPilot can process them predictably.

**How:** Open **Configuration Studio → Response Schema** (1). Use **Fields** for a flat, typed response or **JSON** for a nested schema (2). Review protected system fields `status` and `reason` (3), then add your task-specific fields and types (4). The real climate configuration shows Boolean alert flags and string analyses. The status field is mandatory; the Reason checkbox controls whether explanation text must be nonempty. Strict output mode requires all defined fields in the response.

![Response Schema — fields, JSON mode, system and custom response properties](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/31-response-schema-fields-json-mode-system-and-custom-response-prop.png?raw=true)

```mermaid
flowchart LR
    S["Response schema"] --> AI["AI generates structured JSON"] --> V["EntityPilot validates"]
    V -->|Valid| P["Action policy or analysis result"]
    V -->|Invalid| R["Reject action processing"]
```

## Example: CO₂ assessment

| Field | Expected type | Purpose |
| --- | --- | --- |
| `status` | String, allowed values adjust/no_change | Indicates whether an adjustment is proposed |
| `reason` | String | Explanation for the decision |
| `co2_analysis` | Text, 1–255 characters | Human-readable assessment |
| `co2_alert` | Boolean | Whether the defined alert threshold is exceeded |

This small example demonstrates structure; the full climate agent returns three assessments and three booleans.

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "status": {"type": "string", "enum": ["adjust", "no_change"]},
    "reason": {"type": "string", "minLength": 1, "maxLength": 1000},
    "co2_analysis": {"type": "string", "minLength": 1, "maxLength": 255},
    "co2_alert": {"type": "boolean"}
  },
  "required": ["status", "reason", "co2_analysis", "co2_alert"]
}
```

Valid illustrative AI response:

```json
{
  "status": "adjust",
  "reason": "The CO₂ concentration exceeds the configured threshold.",
  "co2_analysis": "1500 ppm; ventilation recommended. Threshold 1200 ppm exceeded.",
  "co2_alert": true
}
```

Invalid response:

```json
{
  "status": "adjust",
  "co2_alert": "probably"
}
```

Required fields are absent and the alert is not a boolean. EntityPilot rejects this for action processing.

## Validation does not mean authorization

- Response schema: is the response structurally valid?

- Action policy: is the proposed target/value permitted?

- Approval policy: can the permitted change be submitted now?

A schema cannot determine factual correctness. A technically valid boolean can be wrong. Use deterministic safety checks separately. When inputs are unavailable, return a schema-valid non-adjust decision. In v3.3.15, Agent mode evaluates proposals only for status=adjust; Ask is read-only.

**Consider:** Match field names consistently between prompt, schema and action mapping. Select a model that supports the required structured output. Do not relax the contract just to obtain an apparently successful response.

Next: [Define your action policy (Approval & Actions)](Action-Policy).

[Return to the EntityPilot wiki](Home)
