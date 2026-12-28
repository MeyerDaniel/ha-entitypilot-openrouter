# Define your context

One of EntityPilot's fundamental principles is that the AI does not have unrestricted access to Home Assistant. Instead, the remote AI receives a prepared request, not Home Assistant credentials or unrestricted tools. An agent's context selection limits its structured state/history payload. Administrator-authored Jinja is powerful and can include additional Home Assistant data in the rendered prompt; review the complete rendered request before sending it.

Home Assistant can selectively expose entities to voice assistants and AI conversation agents using the standard Device control tool set. This shared exposure mechanism determines which entities can be accessed; it does not by itself create a dedicated input selection per task. Home Assistant also supports per-conversation-agent tool-set choices, including a broader Home Assistant tool set. This comparison is specifically with standard shared Assist exposure, not every AI integration.

**EntityPilot introduces an additional level of granularity: a dedicated context for each individual agent, independent of the ordinary Assist exposure list.**

Define both **which entities** are included and **whether the task requires current states, historical observations, or both**.

The following three illustrative use cases demonstrate how the data scope differs depending on the task. Each agent receives only the entities and current or historical data needed for its specific purpose.

![Comparison of shared Assist exposure and task-specific EntityPilot selections, including current-state and 48-hour history](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/25-comparison-of-shared-assist-exposure-and-task-specific-entitypil.png?raw=true)

### Understanding the three use cases

| Agent | Purpose | Context |
| --- | --- | --- |
| Heating optimization | Review recurring overshoot and suggest a controlled early-shutdown parameter adjustment | Current snapshots and 48 hours of relevant history |
| Indoor climate | Assess current CO₂, temperature and humidity against configured criteria | Current measurements and threshold helper |
| Laundry translation | Translate a current washing machine status into a natural English announcement | One current-state sensor |

A configured heating parameter may be unexposed to general-purpose Assist agents and still be explicitly included in a particular EntityPilot task. The context selection does not modify Assist permissions or grant write access.

## 2 — Select current-state entities

**What:** Select the entities whose latest state and relevant attributes are needed.

**Why:** The AI does not query Home Assistant independently. EntityPilot collects the selected observations and transmits them with the instructions.

**How:** Open **Configuration Studio → Entities** (1). Use **Select an entity** (2) to find an input and click **Add Selected Entities** (3). In the **Data Source** column (4), choose **Latest State** for each entity that only needs current information. Use one row per entity; the Studio maintains the configured state and history selections.

![Entities — select and add current inputs; choose the data source](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/26-entities-select-and-add-current-inputs-choose-the-data-source.png?raw=true)

*Actual EntityPilot v3.3.14 Configuration Studio, cropped and annotated. The four input IDs and friendly names have been replaced with synthetic examples. Use your own entity IDs.*

| Synthetic input | Example state |
| --- | --- |
| `sensor.example_bedroom_temperature` | 20.3°C |
| `sensor.example_bedroom_humidity` | 55% |
| `sensor.example_bedroom_co2` | 1500 ppm |
| `input_number.example_co2_alert_threshold` | 1200 ppm |

A threshold stored in a helper remains user-configurable without editing the prompt. Read-only inputs are separate from authorized output targets.

**Consider:** Select only necessary data. Attributes may contain sensitive information. Ensure units, timestamps and entity IDs are correct. Historical selection also includes the latest snapshot. Do not add an entity to both data-source lists.

## 3 — Select historical entities

**Optional. What:** Select Recorder entities relevant to a time-dependent analysis.

**Why:** One snapshot tells you what is happening now; history describes how conditions have developed. A washing-machine translation needs one state; historical heating analysis needs multiple comparable cycles.

**How:** In the same **Entities** table, change **Data Source** from **Latest State** to **Shared History Range** for each input that needs historical observations (see marker 4 in the actual screenshot above). Leave unrelated inputs set to Latest State. For an agent needing only current values, no historical range is required.

*The captured climate agent uses Latest State for all four inputs. The Shared History Range choice is described in the actual interface, but its dropdown is not open in the supplied capture.*

**Consider:** Recorder retention and entity exclusions determine what data exists. Missing records are not proof that nothing happened. Select only history relevant to the aim of the task. Prompt instructions should reject insufficient or stale evidence.

<a name="recorder-time-range"></a>

## 4 — Define the historical window

The shared Recorder time range applies to entities configured to use history. Choose the shortest useful representative window, for example:

| Window | Typical use |
| --- | --- |
| Last four hours | Recent climate development |
| Last 48 hours | Several comparable heating cycles |
| Last seven days | Energy consumption patterns |

**How:** At the bottom of the **Entities** tab, find **Shared Recorder Time Range**. Select Shared History Range on at least one entity to enable this control. Configure a suitable rolling or calendar range using the formats supported by your installed version (for example, `-48h` or `-2d`). For current-state-only tasks the field remains inactive; its saved value is preserved.

![Shared Recorder Time Range — presets, custom expression and relative amount (inactive until history is selected)](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/27-shared-recorder-time-range-presets-custom-expression-and-relativ.webp?raw=true)

Historical inputs require Home Assistant Recorder to be enabled, the selected entities to be recorded, and the relevant time period to be retained. Current-state-only agents do not require Recorder history.

More data is not necessarily better. Context capacity, responsiveness, privacy and potential costs matter; check whether the selected model supports the resulting request size.

The **Prompt Input Dependencies** panel also shows literal Jinja entity references detected in the prompt. In the displayed v3.3.14 Studio, newly detected literal references are automatically included as current-state inputs when editing the prompt, while existing Recorder history selections are retained. Review these dependencies before activation so the agent's actual scope remains deliberate.

## Why task-specific context matters

Focused inputs reduce unnecessary data exposure and processing, reduce ambiguity and let the agent work on one contained problem. Explicitly include every state needed to interpret the task and to assess current target values. The AI should never invent missing observations.

**The aim is not to share as much information as possible, but as much as necessary.**

Sources for the comparison: [Home Assistant — exposing entities to voice assistants](https://www.home-assistant.io/voice_control/voice_remote_expose_devices/), [AI tools](https://www.home-assistant.io/integrations/llm/), [AI in Home Assistant](https://www.home-assistant.io/docs/ai/).

Next: [Define your prompt](Prompt).

[Return to the EntityPilot wiki](Home)
