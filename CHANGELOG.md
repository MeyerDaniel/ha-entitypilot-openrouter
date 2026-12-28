# Changelog

## 3.3.15 — Initial public release

- Complete native EntityPilot for OpenRouter integration, including Overview, Agent Console, Execution History, Agent Evaluation, OpenRouter Accounts, Configuration Studio and About.
- Centralized contextual GitHub Wiki Help links for all seven primary pages, eight Configuration Studio tabs and important settings.
- Reviewed user guide, anonymized v3.3.14 screenshots, conceptual diagrams and three adapted, validated JSON examples.
- Fresh-install baseline without old configuration migrations or legacy trace import/backfill routines. Preserves current config-entry contracts, configuration history and normal run-journal recovery.
- Evaluation periodic timer is cancelled on Home Assistant shutdown.
- Native Marketplace metadata and validation workflows (the metadata file and upstream GitHub action retain their historical HACS names).
- Native Marketplace installation docs and My Home Assistant install link, cloud connectivity classification, optional Recorder ordering, use only custom integration translations, and guard direct user-triggered agent execution/credit refresh against non-admin callers.
- Native config-entry-only schema and corrected global error translations for approval and retention validation; added regression coverage.
- Preserve configuration-dialog help URLs through native description placeholders, validate all translation strings and align action labels with current action metadata. GitHub Actions use Node.js 24-compatible releases.
