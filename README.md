# EntityPilot for OpenRouter

**Intelligent analysis. Controlled actions. Full transparency.**

EntityPilot brings AI-assisted analysis and bounded decision-making into Home Assistant. Each agent receives a deliberately selected context, performs a defined task and returns a structured response. EntityPilot validates the response and controls whether proposed changes may be submitted, either after human approval or automatically within the configured allowlist. It complements normal Home Assistant automations; it is not a safety or emergency controller.

> **v3.3.15 — first-publication release candidate (RC2).** This is a fresh-install test baseline, based on v3.3.14. It contains no conversion of old policies or trace archives. Do not replace a production integration without a verified backup and an isolated acceptance test.

## Get started

- [Complete user guide](docs/wiki/Home.md)
- [Installation and OpenRouter API key](docs/wiki/Getting-Started.md)
- [Configuration examples](docs/wiki/Examples.md)
- [Privacy and security](docs/wiki/Privacy-and-Security.md)
- [Validation and compatibility](docs/wiki/Review.md)

![EntityPilot overview (anonymized v3.3.14 capture)](docs/wiki/assets/08-overview-navigation-pending-reviews-and-latest-executions.png)

<!-- ha-marketplace:exclude-start -->
## Install from the Home Assistant Marketplace

Requires **Home Assistant 2026.11.0 or later**. The native Marketplace replaces HACS on these versions; no separate HACS installation is needed.

[![Open EntityPilot in Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=MeyerDaniel&repository=ha-entitypilot-openrouter&category=integration)

After this repository and a full release are public:

1. Open **Settings → Marketplace**. If EntityPilot is not yet in the catalog, connect GitHub as an administrator and choose **Add from link**.
2. Enter [https://github.com/MeyerDaniel/ha-entitypilot-openrouter](https://github.com/MeyerDaniel/ha-entitypilot-openrouter) and choose **Integration** if asked.
3. Open EntityPilot in the Marketplace and install the release. Restart if Home Assistant requests it.
4. Under **Settings → Devices & services → Add integration**, search for **EntityPilot**. Create an agent using a dedicated OpenRouter API key.
5. Open the EntityPilot sidebar panel. Begin in Ask mode and test with isolated helpers.

Catalog listing is a separate upstream review; adding from a link works before catalog inclusion once the repository is public.

### Manual test installation (before publication)

1. Back up your configuration and use a separate Home Assistant test instance.
2. Extract this archive. Copy only `custom_components/entitypilot_openrouter/` to `/config/custom_components/`.
3. Restart, then add **EntityPilot** under Devices & services. No separate Lovelace resources or YAML are required.
4. Check **About → Info** for version **3.3.15** and use read-only Ask before enabling writes.

<!-- ha-marketplace:exclude-end -->

## Agent examples

Each example is available as credential-free JSON. Use Configuration Studio → Complete JSON → Import JSON. Map the example IDs to your own test entities and select an available, compatible model. Configure your key separately.

- [Laundry translation](docs/wiki/examples/laundry-translation.json) — Ask/read-only response.
- [Bedroom climate](docs/wiki/examples/bedroom-climate.json) — multiple outputs with initial human approval.
- [Historical heating review](docs/wiki/examples/historical-heating.json) — bounded numeric proposals and human approval.

## Documentation and Help

Each main tab has a context-sensitive Help link in the header. Configuration Studio has a topic-specific Help link in every section, with additional guidance at important fields. The links target the [GitHub Wiki](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/wiki). Until that Wiki is published the online links may not resolve; the complete reviewed guide is available locally in `docs/wiki/`, and the ready-to-publish Markdown is in `wiki-publication/`.

See [PUBLISHING.md](PUBLISHING.md) for the publication sequence. Nothing in this package publishes automatically.

## Validation

See [TEST-REPORT.md](TEST-REPORT.md). This is not a live-device or live-OpenRouter certification.

## License

The MIT license from the previous repository candidate is retained for owner review. Confirm the license before public release.
