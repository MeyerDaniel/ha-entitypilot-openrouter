# EntityPilot 3.3.15 RC2 — Marketplace readiness audit

**Date:** 28 December 2026. **Public release:** not published. **Test result:** local readiness checks passed; external acceptance pending.

## Evidence

| Check | Home Assistant 2026.11.0 | Home Assistant 2026.12.0 |
|---|---|---|
| Full pytest suite | 13 passed | 13 passed |
| Native Marketplace metadata parser, version gate, source archive install, written-content validation | Pass | Pass |
| Native integration config flow starts | Pass | Pass |
| Studio-created entry loads, registers services, delivers frontend assets, unloads | Pass | Pass |
| Three JSON examples, six representative output responses | Pass | Pass |
| Literal reference discovery and rendering, scoped structured context | Pass | Pass |
| Read-only Ask, no-change, pending approval and expiry | Pass | Pass |
| Numeric limits, stale target, maximum delta | Pass | Pass |
| Real isolated input_text helper – automatic and administrator-approved writes | Pass | Pass |
| Direct non-admin ask/refresh rejected; non-admin and automation-only approval rejected | Pass | Pass |
| Real in-memory Recorder database and history serialization round-trip | Pass | Pass |
| Archived backtest and configuration comparison, no changes to helpers or new approvals | Pass | Pass |
| Legacy entry refused without conversion | Pass | Pass |

Marketplace tests use the installed Home Assistant native Marketplace implementation. They exercise its repository manifest parser, version gate (including rejection below the declared minimum), GitHub-shaped source archive resolution, built-in domain collision check, native write workflow, manifest post-write validation, and byte-for-byte comparison of installed integration files. Only the remote GitHub response bytes and manager notifications are simulated. No live catalog or repository is modified.

Runtime tests execute actual Home Assistant services and Recorder using test fixtures. OpenRouter network responses are mocked, no real model credits are consumed, and test helper changes are made in isolated Home Assistant state.

## Repository checks

- Single integration in `custom_components/entitypilot_openrouter/`; no domain collision with the tested Home Assistant versions.
- Root `hacs.json` correctly declares minimum Home Assistant 2026.11.0. Native Marketplace uses this file despite its historical name. GitHub-generated source release archive is supported.
- Manifest version 3.3.15, documentation and issue tracker, codeowners, integration type, AI model category, cloud connectivity, required frontend dependencies, optional Recorder ordering.
- Custom integration English translation at `translations/en.json`; redundant, identical core-style `strings.json` removed.
- Four local PNG brand assets at the correct standard and high-DPI dimensions.
- JavaScript modules checked for syntax and local import resolution. Python compilation, 11 Wiki chapters, 23 contextual help routes, 38 media assets, JSON examples and the archive integrity verified.
- No old policy conversion script, migration function or historical archive backfill in the fresh-install package. Current config revision and normal crash recovery remain.
- Official Marketplace validation and hassfest workflows included, with no ignored checks. They **have not run on GitHub**.

## Changes from RC1

- Replaced obsolete HACS user setup directions with the native Marketplace path and My Home Assistant install link. Catalog publication remains separate. README installation-only sections have the official Marketplace exclusion markers.
- Fixed a direct user access-control gap: non-admin callers may not directly trigger the agent execution or credit refresh services. System-context configured automations remain supported; human approvals still require authenticated administrator access.
- Clarified that the selected context controls the structured payload; admin-authored Jinja can explicitly include other data and is not a complete data-isolation sandbox.
- Added actual Marketplace source-install, real helper-write and Recorder tests on both supported runtimes, plus archived backtest and comparison checks.
- Added first-publication instructions for repository topics, public release, Wiki and catalog submission.

## Outstanding gates

- Owner tests real browser rendering and navigation, real provider calls using a restricted key and compatible model, and remapped example agents on an isolated Home Assistant install. Test shadow scheduling and outcome observation end to end.
- Owner confirms licensing and screenshot privacy. The screenshots are anonymized v3.3.14 captures; RC2-specific Help controls are not shown. Automated OCR of all 38 images returned no matches for the supplied household names, device-number sample, key prefix or private remote URL pattern. OCR is imperfect; manually review the images before release.
- Publish the main and Wiki repositories and confirm every live Help link. Run GitHub Marketplace validation and hassfest successfully; verify the public custom-repository install and catalog application. No upstream acceptance has been claimed.
- Review security of user-defined automations, entity access, request data and prompts; local tests are not a complete security audit.
- The test environments emitted dependency/environment warnings (15 on 2026.12.0 and 6 on 2026.11.0). No tests failed in the final run.

See [PUBLISHING.md](PUBLISHING.md) for the publication sequence and [Getting started](docs/wiki/Getting-Started.md) for install steps.

Official requirements checked against:
- https://contributors.home-assistant.io/marketplace/reference/repository-structure/
- https://contributors.home-assistant.io/marketplace/reference/validation/
- https://contributors.home-assistant.io/marketplace/reference/hacs-json/
- https://contributors.home-assistant.io/marketplace/guides/integrations/
- https://contributors.home-assistant.io/marketplace/guides/catalog/
