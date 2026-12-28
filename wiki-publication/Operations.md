# Run, observe and troubleshoot

<a name="operational-settings"></a>

## 11 — Configure operational settings

Choose appropriate connection and response timeouts, retry limits and retry delay. **Configuration Studio → Advanced Settings** (1) shows Run Retention (Days), Connection Timeout (Seconds), Response Timeout (Seconds), Retry Attempts and Delay Between Retries (Seconds) (2). The captured example uses 30 days, 30 seconds, 120 seconds, one retry and five seconds, respectively; these are captured values, not verified defaults. Retries can create additional requests and costs.

**Why?** External services may be slow, rate-limited or unavailable. An AI analysis must not prevent essential deterministic Home Assistant operations from continuing.

**Consider:** Configure run-history retention based on operational needs and data retention policy. The execution archive provides request/response history; retention is separate from approval expiry.

![Advanced Settings — retention, timeouts and retry settings](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/35-advanced-settings-retention-timeouts-and-retry-settings.png?raw=true)

## 12 — Execute, review, refine

```mermaid
flowchart LR
    A["Configure"] --> B["Execute"] --> C["Inspect"] --> D["Refine"] --> E["Automate"]
    D --> B
```

Create a new test agent, select isolated helpers, run it manually, inspect the response and any proposed values, test missing input and invalid values, then enable automation only when behaviour is understood.

<a name="agent-console"></a>

### Agent Console

Open **Agent Console** (1), select the agent (2) and click **Run** to use the saved prompt and history window. **Last 4h** or **Last 24h** temporarily override only the history window (3). Inspect Agent Status & Configuration (4), including execution and review state, configured and actual response model, and proposed changes. The historical screenshot still includes old request-capture labels; requests now use the immutable run archive. The pictured run shows No Changes; it is not an approval example. Review any actual proposal independently before approval.

![Agent Console — select agent, run analysis and inspect status](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/36-agent-console-select-agent-run-analysis-and-inspect-status.png?raw=true)

The registered actions are `entitypilot_openrouter.ask`, `approve`, `reject`, `decide` and `refresh_budget`. Existing agent identification uses the configuration entry ID. Inspect **Developer Tools → Actions** for the actual installed action schema. Use Home Assistant triggers/schedules to invoke agents recurrently; do not confuse this with an independent built-in scheduler.

<a name="execution-history"></a>

### Execution History — inspect a retained run

Open **Execution History** (1), select the agent (2), and select a run from the retained run list (3). Inspect the selected execution (4), including status, model, timestamps, review state, approval timing, history record count, token usage, provider-reported cost and response validation. Expand configuration or captured request details when available. A submission is not evidence that the resulting physical or helper state changed.

![Execution History — select a retained execution and inspect details](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/37-execution-history-select-a-retained-execution-and-inspect-detail.png?raw=true)

<a name="agent-evaluation"></a>

### Agent Evaluation — test before activating changes

Open **Agent Evaluation** (1), choose the agent (2), and select **Backtesting**, **Comparison**, **Outcomes** or **Shadow Mode** (3). The backtesting panel (4) lets you choose an input source, period, maximum replay cases and candidate configuration, then click Run Backtest. It compares with archived responses in the displayed example. The interface states that archived execution replay uses recorded context, not live states, and never submits actions. A replay may still send archived context to OpenRouter and incur model charges.

![Agent Evaluation — backtesting, comparison, outcomes and Shadow Mode](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/38-agent-evaluation-backtesting-comparison-outcomes-and-shadow-mode.png?raw=true)

Review saved evaluation results and inspect individual cases. Decision agreement alone does not establish output agreement, correctness, or causal impact; compare actual outputs and independently verify reported outcomes. Confirm the installation's evaluation and Shadow Mode isolation before relying on it.

*The supplied real captures show run controls, historical execution details and evaluation. A live pending/expired approval and individual approval/rejection controls are not shown; capture those states separately before final publication if a click-by-click approval walkthrough is needed.*

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Integration not visible | Folder structure, manifest, restart and log output |
| Authentication or model listing fails | API key, trusted base URL, account restrictions and model availability |
| Missing history | Recorder exclusions, retention and requested time window |
| Slow or large input | Reduce entities and history; check provider context and rate limits |
| Invalid JSON | Prompt/schema alignment and model support for structured output |
| No proposed change | Status, response strategy, field mapping, unchanged values and local limits |
| Approval fails | Current proposal ID, expiry, administrator permission and stale target |
| Partial changes submitted | Inspect per-change results and actual target states; do not blindly retry |
| Cost is not displayed | Check OpenRouter usage; absence of reported cost does not prove a free request |
| Dashboard missing | Verify the installation directory and native panel registration; restart and refresh the browser |

Provide a redacted error report with Home Assistant and EntityPilot versions, wizard step and sanitized diagnostic evidence. Never upload keys, private conversation data or raw home history.

Next: [Practical examples](Examples) or [Privacy and security](Privacy-and-Security).

[Return to the EntityPilot wiki](Home)
