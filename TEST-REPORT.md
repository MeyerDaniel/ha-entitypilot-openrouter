# EntityPilot 3.3.15 RC4 — Marketplace readiness audit

**Date:** 28 December 2026. **Public release:** not published. **Test result:** 41 local tests passed on each supported Home Assistant version; official RC4 GitHub validation and owner acceptance pending.

## Evidence

| Check | Home Assistant 2026.11.0 | Home Assistant 2026.12.0 |
|---|---|---|
| Full pytest suite | 41 passed | 41 passed |
| Native help links on all 12 configuration form types in config and options, connection alias and model-error redisplay | Pass | Pass |
| Service translation metadata matches services.yaml | Pass | Pass |
| Config-entry-only schema and global flow error translation regression checks | Pass | Pass |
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
- Official Marketplace validation and hassfest workflows included, with no ignored checks. The initial GitHub run for commit `a2b4430` passed source/documentation and both Home Assistant runtime jobs but failed marketplace metadata and hassfest. The RC3 push `8bca1b5` passed four of five jobs, including Marketplace validation, with hassfest rejecting direct translation URLs. RC4 corrects direct URLs across every translation, removes surrounding whitespace from descriptions, and updates all direct GitHub Actions to Node.js 24-compatible versions. No checks or warnings were disabled.
- Local Python compilation, JavaScript syntax checks and offline release checks (including all translation strings, placeholder coverage, Wiki anchors, schema declaration and direct action versions) passed. Both actual Home Assistant runtimes passed all 41 pytest cases. Official Marketplace validation and hassfest have not run against RC4.

## Changes from RC1

- Replaced obsolete HACS user setup directions with the native Marketplace path and My Home Assistant install link. Catalog publication remains separate. README installation-only sections have the official Marketplace exclusion markers.
- Fixed a direct user access-control gap: non-admin callers may not directly trigger the agent execution or credit refresh services. System-context configured automations remain supported; human approvals still require authenticated administrator access.
- Clarified that the selected context controls the structured payload; admin-authored Jinja can explicitly include other data and is not a complete data-isolation sandbox.
- Added actual Marketplace source-install, real helper-write and Recorder tests on both supported runtimes, plus archived backtest and comparison checks.
- Added first-publication instructions for repository topics, public release, Wiki and catalog submission.

## Changes from RC2

- Declare `CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)` to identify EntityPilot as configured through native config entries rather than YAML.
- Move all approval and run-retention errors to flow-level error maps in both config and options; supply clear native abort messages for duplicate agent names and invalid Configuration Studio configuration. No approval limits, action policy or write permissions were changed.
- Add local regression checks for the native schema and translations. Update README, changelog and both documentation copies with release-neutral wording and accurate public repository status. The manifest stays at 3.3.15.

## Changes from RC3

- All 28 translation values containing URLs have been corrected. Native form descriptions preserve all original help destinations via fixed, credential-free `description_placeholders`; model-selection forms also preserve their provider-catalog link. Leading blank lines are removed, matching Hassfest's translation whitespace rule. The default OpenRouter endpoint remains prefilled.
- Service translations now match the published service descriptions, including mixed approval. Removed two stale Ask field descriptions that do not exist in the action UI; no action implementation, schema, permissions, or execution behavior changed.
- Modernized all three workflows: checkout, setup-python and setup-node use v7, the Node.js 24 action runtime; the JavaScript syntax check continues to target Node 22. Automatic Node package caching is disabled because the repository has no npm dependency installation step. No warning suppression or validation exclusions were introduced.
- The offline release check validates all translations and their URL placeholders against the real documentation pages/anchors. Added 26 tests: 24 form results, one connection-menu/model-error test, one service-translation consistency test. All 41 tests passed on each of Home Assistant 2026.11.0 and 2026.12.0.
- Official CI remains decisive. The local checks target the publicly documented Hassfest translation rules and native Home Assistant behavior but do not execute the hosted Hassfest action or Marketplace validation. GitHub must run all five jobs on the patched commit.

References for this change:
- [Home Assistant Hassfest translation validator](https://github.com/home-assistant/core/blob/dev/script/hassfest/translations.py)
- [GitHub checkout](https://github.com/actions/checkout), [setup-python](https://github.com/actions/setup-python) and [setup-node](https://github.com/actions/setup-node)

## Outstanding gates

- Owner tests real browser rendering and navigation, real provider calls using a restricted key and compatible model, and remapped example agents on an isolated Home Assistant install. Test shadow scheduling and outcome observation end to end.
- Owner confirms licensing and screenshot privacy. The screenshots are anonymized v3.3.14 captures; RC2-specific Help controls are not shown. Automated OCR of all 38 images returned no matches for the supplied household names, device-number sample, key prefix or private remote URL pattern. OCR is imperfect; manually review the images before release.
- Apply RC4 to the already-public source repository and push; no Wiki content changes are needed for this patch. Confirm that the temporary test Wiki page has been removed and every live Help link resolves. Run all five GitHub jobs successfully on the corrected commit and inspect annotations for outstanding warnings; verify the public custom-repository install and catalog application. No upstream acceptance has been claimed.
- Review security of user-defined automations, entity access, request data and prompts; local tests are not a complete security audit.
- The test environments still emit upstream pytest, Home Assistant HTTP/aiohttp and backoff dependency warnings (15 on 2026.12.0 and 6 on 2026.11.0). No EntityPilot source warnings or test failures were observed. These dependency warnings were not suppressed; they are distinct from the GitHub Actions Node.js warnings being addressed.

See [PUBLISHING.md](PUBLISHING.md) for the publication sequence and [Getting started](docs/wiki/Getting-Started.md) for install steps.

Official requirements checked against:
- https://contributors.home-assistant.io/marketplace/reference/repository-structure/
- https://contributors.home-assistant.io/marketplace/reference/validation/
- https://contributors.home-assistant.io/marketplace/reference/hacs-json/
- https://contributors.home-assistant.io/marketplace/guides/integrations/
- https://contributors.home-assistant.io/marketplace/guides/catalog/
