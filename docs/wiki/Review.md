# Review and compatibility

EntityPilot v3.3.15 is the initial public-release baseline, based on the verified v3.3.14 integration source and the reviewed documentation. Check [GitHub Releases](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/releases) for release availability.

## Validation completed

- Fresh entry creation through the native Configuration Studio backend, integration loading and unloading, service registration, native panel asset delivery, and a mocked OpenRouter request on Home Assistant 2026.11.0 and 2026.12.0: **15 tests passed on each runtime**.
- The native Marketplace source-archive installer and manifest checks passed on both Home Assistant versions using simulated GitHub response bytes. The installed integration files matched the release source byte for byte.
- In-memory Home Assistant Recorder retrieval and history serialization passed, as did real isolated helper writes in automatic and administrator-approval modes. Non-admin direct execution and credit refresh are denied.
- Archived backtest and comparison replayed the recorded state instead of the changed live state and submitted no actions.
- All three complete example configurations passed EntityPilot's own Configuration Studio validator. Both sample responses for each example passed JSON Schema validation.
- A literal Jinja reference was discovered and rendered during a real Home Assistant test run; only the selected example context was sent to the mocked model. History selection takes precedence during resolution.
- Ask did not write a helper, Agent with Human Approval generated a pending proposal, a no-change decision did not stage actions, and an expired proposal was rejected. Numeric target bounds, delta limits and stale-target checks were tested on synthetic states.
- The initial-publication baseline refuses older policy contracts instead of converting saved configurations. No migration code or legacy trace importer is included. Crash-recovery and regular configuration revision/history functions remain in place.
- Help-link routes, documentation pages and local assets were checked for consistency. The source repository and eleven intended GitHub Wiki pages are public. Each button points to its corresponding public Wiki page/anchor.
- Config-entry-only schema and global config/options error translations for approval and retention now have local regression tests. The initial GitHub runtime and documentation workflows passed; the Marketplace and hassfest workflows must be rerun on the corrected commit.

## Important limits

The tests use actual Home Assistant test runtimes with test state, actual in-memory Recorder, native Marketplace archive installation with simulated GitHub downloads, a mocked OpenRouter response, and local HTTP asset delivery. They do not certify a live external model, browser-rendered native UI on every device, live Marketplace/catalog acceptance, real household Recorder history, automatic control of physical equipment, or all shadow-mode and outcome-observation workflows.

The screenshots are anonymized real captures from v3.3.14. New context-sensitive Help links do not appear in these historic captures. Conceptual diagrams are illustrative, not measured equipment performance. In the climate and heating examples, use independent physical safety protections.

## Acceptance before public release

- [ ] Install on a fresh, isolated Home Assistant instance; verify sidebar navigation and Help placement.
- [ ] Test a real OpenRouter request with your own restricted API key and a model supporting strict structured outputs.
- [ ] Import and adapt all three examples via Complete JSON; verify available entities, helper types, history and actual response behavior.
- [ ] Test the pending/expired review UI, automatic mode with isolated helpers, and backtesting, comparison, outcomes and Shadow Mode.
- [ ] Confirm every live GitHub Help link, run native Marketplace validation (hacs/action) and hassfest without ignored checks on the release commit. After release, test the public install by link, then request catalog inclusion.
- [ ] Verify screenshot privacy and confirm licensing before public publication.

See [Getting started](Getting-Started.md) for installation and [Practical examples](Examples.md) for configuration and expected results.

[Return to the EntityPilot wiki](Home.md)
