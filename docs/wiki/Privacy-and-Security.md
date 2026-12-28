# Privacy and security

**The model does not receive unrestricted access to Home Assistant.** EntityPilot collects the selected states, attributes and optional Recorder history and transmits them with your instructions to the configured OpenRouter API endpoint. OpenRouter routes the request to the selected model provider. Consider both services' data handling, retention terms and your routing/account configuration.

- Select the minimum relevant entities and information window. Entity attributes, timestamps and history can reveal sensitive household patterns.

- Administrator-authored Jinja can include additional Home Assistant state or attributes beyond the selected structured context. The reference resolver detects supported literal references; it is not a sandbox for all Jinja expressions. Review the rendered request and avoid broad state enumeration.

- Treat model responses and entity data as untrusted. Prompt instructions are not an enforcement boundary.

- Use only a trusted HTTPS API endpoint; keep API keys out of all examples, screenshots, logs and public repositories. Protect Home Assistant configuration and backups.

- A response schema checks structure, not factual correctness. Human review and independent safety mechanisms remain important.

- Authorize only intended existing helper targets with restrictive local policy. Keep initial test helpers disconnected from actual appliances and downstream automations.

- Approval is time-limited. Recheck values and policies before execution. An expired or stale proposal must not authorize a write.

- Direct agent runs and budget refreshes by signed-in users require administrator access. Admin-configured Home Assistant automations may trigger agents without a user identity; approvals still require a signed-in administrator. Protect access to automations and scripts that invoke agents.

- Use conventional local automation for safety-critical, security-critical, latency-critical or essential control.

- A Home Assistant service submission does not guarantee a physical result. Independently verify target states and equipment behaviour.

- Do not expose or share sensitive diagnostics. The execution archive stores full requests, context and responses; restrict access to the Home Assistant configuration and storage, configure retention, and redact sensitive information before sharing.

- Model prices, availability, provider retention and rate limits can change. Review [OpenRouter documentation](https://openrouter.ai/docs) and [Home Assistant AI privacy guidance](https://www.home-assistant.io/docs/ai/).

A dedicated entity selection is an important data-minimization mechanism, not a guarantee of anonymity. The integration does not eliminate risk arising from other Assist agents, user-defined automations, or the external provider.

Next: [Review and compatibility](Review.md).

[Return to the EntityPilot wiki](Home.md)
