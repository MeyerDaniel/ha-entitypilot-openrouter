# EntityPilot for Home Assistant

*Intelligent analysis. Controlled actions. Full transparency.*

> **EntityPilot v3.3.15:** Initial public-release baseline, designed for fresh installations. Screenshots show the v3.3.14 interface; contextual Help links were added for v3.3.15. See the GitHub Releases page for release availability. See [Review and compatibility](Review).

> **Community integration.** The examples use synthetic entity IDs; substitute your own entities and verify the task in a test environment.

<a name="what-is-entitypilot"></a>

## What is EntityPilot?

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/01-automation.png" alt="automation" width="72" height="72" align="left"> Home Assistant excels at automating everyday tasks through predefined rules and conditions. However, not every real-world situation can be reduced to a fixed threshold, a simple condition or a predefined sequence of actions. Furthermore, parameters that work well today may become less effective as environmental conditions, seasonal influences or usage patterns change over time.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/02-contextual-intelligence.png" alt="contextual intelligence" width="72" height="72" align="left"> EntityPilot bridges this gap by bringing AI-assisted analysis and decision-making into Home Assistant within clearly defined boundaries. By interpreting current observations, recognizing historical patterns and evaluating the behaviour of existing systems, EntityPilot can identify opportunities for improvement and recommend adjustments where appropriate.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/03-control-by-design.png" alt="control by design" width="72" height="72" align="left"> **Control by design. A fundamental principle of EntityPilot is that the AI model is never granted unrestricted access to Home Assistant.** EntityPilot acts as an independent control layer, determining which information is shared with the AI, which responses are considered valid and which actions are permitted.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/04-practical-use-cases.png" alt="practical use cases" width="72" height="72" align="left"> Whether optimizing heating parameters based on a building's thermal behaviour, adapting garden irrigation to changing soil and weather conditions, refining ventilation strategies or identifying opportunities to reduce energy consumption, EntityPilot helps transform raw data into meaningful insights, recommendations and controlled actions.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/05-autonomy.png" alt="autonomy" width="72" height="72" align="left"> **You decide how much autonomy you want to delegate to the AI.** EntityPilot can be used purely for analysis and recommendations, operated in an approval-based mode where proposed changes can be reviewed, accepted or rejected before they are applied, or run autonomously, applying validated changes within the boundaries you have explicitly defined. This allows you to progressively build confidence in the AI's decisions before granting it greater autonomy.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/06-integration.png" alt="integration" width="72" height="72" align="left"> Rather than replacing existing automations, EntityPilot complements them with an additional layer of contextual intelligence, while ensuring that you remain in control of what the AI knows, what it decides, what it is permitted to change and under which conditions those changes are executed.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/07-ambition.png" alt="ambition" width="72" height="72" align="left"> **Its ambition is not simply to automate more, but to make existing automations more adaptive, effective and responsive to changing conditions — with the degree of autonomy and control that you choose.**

<br clear="left">

## Explore the EntityPilot interface

EntityPilot provides a dedicated workspace for creating, validating, running and evaluating agents. The real v3.3.14 screenshot shows the seven tabs (1), the pending-review queue (2), and the latest executions across agents (3). Names and private identifiers have been anonymized; orange numbered outlines are documentation annotations.

![Overview — navigation, pending reviews and latest executions](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/08-overview-navigation-pending-reviews-and-latest-executions.png?raw=true)

**Overview — monitor all agents at a glance.** View pending reviews, recent executions, execution and review status, input/output token usage and provider-reported cost. Open an execution for more detail.

**Agent Console — operate an individual agent.** Select an agent, run an analysis using its saved prompt and history window or a temporary 4h/24h override, and inspect its configured and actual model, results, status and proposed changes. [Run and inspect an agent](Operations).

**Execution History — investigate what happened.** Review retained executions in a read-only archive, inspect recorded approvals, model, token usage, costs and request details where captured. This separates past executions from the current configuration.

**Agent Evaluation — assess and refine before trusting a configuration.** Backtest recorded situations, compare configurations, review reported action outcomes and evaluate candidates in Shadow Mode. Matching historical decisions is not proof of accuracy or causal impact. [Evaluation walkthrough](Operations).

**OpenRouter Accounts — keep provider usage under control.** Inspect API-key health, spending-limit information and which agents share a credential. Optionally configure a separate management key for account-wide credits. [Configure OpenRouter](Getting-Started).

**Configuration Studio — define and maintain each agent.** Configure its identity, prompt, selected entities, response schema, allowed actions, approval policy, OpenRouter model and advanced settings. Validate and review edits, save drafts or activate changes, inspect Complete JSON, and preview/compare earlier revisions. Restoring a prior configuration creates a new revision rather than overwriting history.

**About — integration information.** The tab is available in the navigation; its contents are not shown in the supplied screenshots.

## How does EntityPilot work?

**EntityPilot Agent.** EntityPilot is the integration and independent control layer; an EntityPilot Agent is an individually configured task within that integration. Each agent has its own purpose, selected context, instructions, AI model, expected response and action policy. You can configure multiple agents for different purposes, such as analysing energy consumption or optimizing garden irrigation. The agent defines the task and its boundaries; the AI model interprets the information provided.

EntityPilot acts as an intermediary between Home Assistant and the AI model. When an agent runs, EntityPilot collects selected information from Home Assistant, combines it with your instructions and submits it to the agent's configured AI model through OpenRouter. Once the model has returned its response, EntityPilot validates it against the defined contract and policy. Depending on the selected operating mode, it makes insights available, presents proposed changes for approval or submits eligible, validated changes to Home Assistant.

```mermaid
flowchart LR
    HA["Home Assistant<br/>States and history"] --> E1["EntityPilot Agent<br/>Prepare context and prompt"]
    E1 --> AI["AI model<br/>via OpenRouter"]
    AI --> E2["EntityPilot<br/>Validate and control"]
    E2 --> OUT["Home Assistant<br/>Insights or permitted changes"]
    classDef ep fill:#e2f1e8,stroke:#438477,color:#172b42;
    classDef ai fill:#f0eaf9,stroke:#8465b3,color:#172b42;
    class E1,E2 ep;
    class AI ai;
```

Throughout the process, EntityPilot remains responsible for collecting information, communicating with the AI, validating responses and controlling action execution. The AI does not receive direct, unrestricted access to Home Assistant.

## What does it mean to be controlled by EntityPilot?

EntityPilot is the independent control layer. Instead of relying on an AI model to follow instructions, it validates the response locally and enforces the permissions and constraints the user has established. The model proposes; EntityPilot decides whether a proposed action is eligible; the existing Home Assistant controller operates the equipment.

### One real-world problem: Underfloor heating overshoot

Underfloor heating is one of many situations that EntityPilot can help address. A floor continues releasing stored heat after the heater is switched off. Waiting until the room reaches its desired temperature may be too late. Historical heating cycles may reveal repeated overshoots, allowing an AI to recommend a conservative change to an existing controller parameter.

![Illustrative temperature curves showing conventional and earlier heating shutdown, residual warming and target temperature](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/09-illustrative-temperature-curves-showing-conventional-and-earlier.png?raw=true)

*Illustrative curves, not measured or predicted performance.*

Rather than directly switching the heating system, the agent can suggest changing an authorized early-shutdown warming-rate threshold. In this example, the configured current value is 0.10°C/h, and the proposal is 0.09°C/h. The allowed range is 0.03–0.30°C/h and the maximum permitted change is 0.01°C/h. A lower threshold may make earlier shutdown eligible where all other controller conditions are satisfied. The existing controller remains responsible for actual operation.

*The numerical proposal is a hypothetical example of the policy, not an actual pending review. See [Define your action policy](Action-Policy) for the real Approval & Actions screen.*

### A proposal can expire

A recommendation that was appropriate when generated may become unsuitable as conditions change. The approval window is configurable. If a proposal is not approved before expiry, it cannot be executed; a new analysis is needed. EntityPilot also rechecks applicable constraints and current target values at submission.

![Approval timeline with a 48-hour review period, approval, rejection, and expired proposal blocked](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/10-approval-timeline-with-a-48-hour-review-period-approval-rejectio.png?raw=true)

| Component | Responsibility |
| --- | --- |
| AI model | Interpret observations and recommend improvements |
| EntityPilot | Validate responses, enforce permissions and manage approval or execution |
| Home Assistant | Operate the existing controller and its independent safeguards |
| You | Define boundaries and choose the level of autonomy |

**Trust is not placed in the AI always making the right decision, but in a control layer that enforces explicit boundaries.** Validation does not guarantee the correctness of a recommendation or the physical safety of downstream automations.

## When should you use EntityPilot?

EntityPilot complements conventional Home Assistant automations; it is not a replacement for deterministic control.

![EntityPilot decision architecture matrix — review and configurable autonomy](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/11-entitypilot-decision-architecture-matrix-review-and-configurable.png?raw=true)

The important distinction is the nature of the decision, not the device. The same system may benefit from AI-assisted interpretation or planning while relying on deterministic automation for actual execution and independent protection. The more serious the consequences of an incorrect or delayed decision, the more important it is to keep AI outside the critical execution path.

### Where EntityPilot adds value

Think in reusable application patterns, not devices. The first four patterns are adapted from the [Enterprise Integration Patterns catalog](https://www.enterpriseintegrationpatterns.com/patterns/messaging/index.html); the remaining ones represent AI-assisted analysis, planning and controlled feedback. These are examples of how EntityPilot could use selected entity states and historical information. The linked projects and blueprints are independently documented examples from the Home Assistant ecosystem, not EntityPilot deployments or a claim of feature parity.

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/12-transformation.png" alt="transformation" width="72" height="72" align="left"> **Semantic transformation — Message Translator.** Convert an existing state or message into something more useful to its recipient. **Examples:** Translate appliance statuses into another language, turn technical error codes into plain language, or produce a natural announcement. Related adoption: [Smart Announcements](https://github.com/mike-nott/smart-announcements).

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/13-enrichment.png" alt="enrichment" width="72" height="72" align="left"> **Contextual enrichment — Content Enricher.** Add meaning to an event by considering other selected entities. **Examples:** Make a laundry reminder relevant to household presence, put a garden watering reminder in the context of weather, or explain why an ordinary notification matters now. Related adoption: [LLM-powered Smart Notifications blueprint](https://gist.github.com/w3z315/ca37fdf7042b90798b2a7d96d9885923).

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/14-aggregation.png" alt="aggregation" width="72" height="72" align="left"> **Aggregation and summarization — Aggregator-inspired.** Combine many observations or historical events into one useful report. **Examples:** A daily household activity digest, a calendar and weather briefing from available entity data, or a weekly overview of energy use. Related adoption: [Home Assistant's daily summary](https://www.home-assistant.io/voice_control/assist_daily_summary/) and [Home Assistant HeartBeat](https://community.home-assistant.io/t/home-assistant-heartbeat-periodic-home-devices-heartbeat-with-llm-summary/884847).

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/15-routing.png" alt="routing" width="72" height="72" align="left"> **Classification and routing — Content-Based Router / Message Filter-inspired.** Interpret non-critical event information and return a structured category or flag that an existing automation can use. **Examples:** Separate routine appliance notifications from maintenance reminders, classify a delivery event from an upstream event description, or group informational alerts for a digest. Related adoption: [LLM Vision event summaries and notification filtering](https://llmvision.gitbook.io/getting-started/setup/blueprint). EntityPilot would consume the resulting entity information; direct image or video analysis is not assumed.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/04-practical-use-cases.png" alt="practical use cases" width="72" height="72" align="left"> **Pattern analysis and diagnostics — Advisory analysis.** Look at current observations and relevant history to highlight unusual behaviour or suggest what to investigate. **Examples:** An appliance running noticeably longer than usual, an unexpectedly inactive sensor, or unexplained recurring electricity consumption. Related adoption: [Home Generative Agent Sentinel](https://github.com/goruck/home-generative-agent/blob/main/docs/sentinel.md), which separates deterministic detection from optional AI triage. An AI explanation is a hypothesis, not proof of a fault.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/16-planning.png" alt="planning" width="72" height="72" align="left"> **Planning and recommendations — Decision support.** Compare alternatives using the information supplied and suggest an appropriate next step. **Examples:** Suggest when to run flexible appliances based on tariffs and solar forecasts, propose a garden watering schedule, or suggest meals from an available inventory. Related adoption: [AI-generated recipe dashboard](https://community.home-assistant.io/t/what-should-i-cook-today-display-ai-generated-recipes-directly-on-your-ha-dashboard/996054).

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/05-autonomy.png" alt="autonomy" width="72" height="72" align="left"> **Bounded adaptation — Feedback and control.** Use observations over time to propose conservative changes to existing automation parameters rather than rewriting the automation itself. **Examples:** Refine ordinary reminder intervals, tune a permitted garden irrigation duration within locally enforced limits, or adjust a non-critical scheduling preference. Related architectural example: [Helios Solar](https://github.com/LuBuss/helios-solar), a specialized AI-assisted controller with an independent safety shield and observation-only mode; its model and hardware control are not EntityPilot features. Start in analysis or approval mode and grant autonomous writes only within explicit, independently enforced bounds.

<br clear="left">

### Where EntityPilot should not be used

The question is not merely whether a model can produce a decision, but whether a wrong, late or unavailable decision is acceptable. Even a structurally valid AI response can be factually incorrect. Keep the following responsibilities outside the AI execution path. See [NIST's Generative AI Risk Management Profile](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf) for background on incorrect outputs and oversight.

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/03-control-by-design.png" alt="control by design" width="72" height="72" align="left"> **Life safety, emergencies and risk of harm.** Never make AI responsible for detecting, interpreting, suppressing or taking the necessary response to a fire, CO alarm, medical emergency, dangerous equipment condition or other imminent hazard. Keep certified alarms, emergency responses and physical safeguards independent; AI may only provide a non-critical supplementary explanation outside that path.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/17-deadline.png" alt="deadline" width="72" height="72" align="left"> **Time-critical and real-time execution.** Do not introduce an external AI request into an operation with a strict response deadline, such as a physical light switch, immediate motion-triggered lighting or equipment shutdown. Local deterministic automation must respond without waiting for the model.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/18-authorization.png" alt="authorization" width="72" height="72" align="left"> **Security, identity and access authorization.** Do not rely on model interpretations to unlock doors, grant access, disable alarm protections or authenticate people. Use explicit authorization, trusted identity checks and local policies; limit the information sent to the AI.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/19-availability.png" alt="availability" width="72" height="72" align="left"> **Essential services and guaranteed availability.** Do not make essential equipment or household functions dependent on a model, the internet, provider quotas or the availability of EntityPilot. Existing controllers must continue operating independently when an AI request fails, times out or is rejected.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/20-deterministic-rules.png" alt="deterministic rules" width="72" height="72" align="left"> **Simple, predictable decisions.** If the rule is already known, use a standard Home Assistant automation: lights at sunset, an exact timer or a fixed non-critical threshold. Introducing AI adds complexity and variability without providing meaningful value.

<br clear="left">

<img src="https://raw.githubusercontent.com/MeyerDaniel/ha-entitypilot-openrouter/main/docs/wiki/assets/21-uncertainty.png" alt="uncertainty" width="72" height="72" align="left"> **Unreliable evidence or uncontrolled consequences.** Do not apply proposals when inputs are missing, stale or ambiguous, or where the consequences cannot be bounded or independently checked. Never treat a valid JSON response, model confidence score or human approval as proof that an action is safe. Keep irreversible, high-impact and unrestricted device actions outside autonomous AI decisions.

<br clear="left">

```mermaid
flowchart TB
    EP["EntityPilot — intelligence and optimization<br/>Analyse, interpret, recommend, adjust permitted parameters"] --> HA["Home Assistant — deterministic execution<br/>Automations, device operation and independent safeguards"]
    classDef ep fill:#e2f1e8,stroke:#438477,color:#172b42;
    class EP ep;
```

Use conventional automation when you know exactly what should happen. Use EntityPilot when determining what should happen requires additional interpretation, analysis or contextual understanding.

<a name="configuration-guide"></a>

## Configuring an EntityPilot agent

Each agent has its own task, contextual inputs, model, response contract and permissions. The high-level steps are:

```mermaid
flowchart LR
    A["1. Connect"] --> B["2. Context"] --> C["3. Prompt"] --> D["4. Response"] --> E["5. Approval & Actions"] --> F["6. Model"] --> G["7. Execution"]
```

| Step | Purpose |
| --- | --- |
| Connect | Establish API access through OpenRouter and name the agent |
| Context | Select current states and, if useful, historical observations |
| Prompt | Define the task and decision criteria |
| Response | Establish the expected structured response |
| Approval & Actions | Define permitted actions and independent constraints; choose analysis, approval or automatic execution |
| Model | Select an appropriate AI model and optional generation settings |
| Execution | Configure operational limits; run and inspect results |

Start with one contained task, manually inspect its results and progressively expand its capabilities once you have established confidence. An agent can later be invoked from an existing Home Assistant automation.

## Explore the documentation

- [01 — Getting started](Getting-Started)

- [02 — Define your context](Context)

- [03 — Define your prompt](Prompt)

- [04 — Define the expected response](Response-Schema)

- [05 — Define your action policy](Action-Policy)

- [06 — Choose an AI model](Model-Selection)

- [07 — Run, observe and troubleshoot](Operations)

- [08 — Practical examples](Examples)

- [09 — Privacy and security](Privacy-and-Security)

- [10 — Review and compatibility](Review)
