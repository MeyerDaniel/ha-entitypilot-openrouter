# Getting started

## Installation

EntityPilot is an independent Home Assistant community integration. It requires Home Assistant 2026.11.0 or later. These versions include the native Marketplace; do not install HACS separately. See [Review and compatibility](Review) for the tested scope.

### Install using the Marketplace (after publication)

[![Open EntityPilot in Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=MeyerDaniel&repository=ha-entitypilot-openrouter&category=integration)

1. In Home Assistant open **Settings → Marketplace**.
2. If EntityPilot is not in the catalog, sign in to GitHub through the Marketplace as a Home Assistant administrator. Choose **Add from link** and enter [https://github.com/MeyerDaniel/ha-entitypilot-openrouter](https://github.com/MeyerDaniel/ha-entitypilot-openrouter). Select **Integration** if prompted.
3. Open EntityPilot and install the release. Restart if requested.
4. Go to **Settings → Devices & services → Add integration** and search for **EntityPilot**.

Adding from a link is possible after public release, before catalog acceptance. Catalog inclusion needs separate review. See [Home Assistant Marketplace](https://www.home-assistant.io/integrations/marketplace).

### Manual installation for local testing

1. Download the intended release source archive.

2. Back up Home Assistant configuration.

3. Copy `custom_components/entitypilot_openrouter/` into `/config/custom_components/` with its directory name unchanged.

4. Restart Home Assistant.

5. Go to **Settings → Devices & services → Add integration** and search for **EntityPilot**.

This is a fresh-install baseline. Use a separate test instance or a verified backup of your existing installation. No automatic configuration or history conversion is included. After installation, add EntityPilot and use its sidebar panel.

## 1 — Establish the OpenRouter connection

### What is OpenRouter?

[OpenRouter](https://openrouter.ai/) is a platform that provides access to AI models from different providers through a unified API. Unlike ChatGPT, which is primarily an AI assistant developed by OpenAI, OpenRouter acts as a gateway to a broader ecosystem of models.

| | ChatGPT | OpenRouter |
| --- | --- | --- |
| Primary purpose | Personal AI assistant | Unified model access |
| Model providers | Primarily OpenAI | Multiple providers, including models from OpenAI, Anthropic, Google and others |
| Pricing | Free and subscription plans | Free and usage-based paid models |
| Integration | OpenAI API is separate from ChatGPT | Single API across compatible models |

The author of EntityPilot deliberately chose OpenRouter to provide flexibility. Users can select different models according to the purpose, technical requirements and budget of each agent. Using EntityPilot does not require a ChatGPT subscription or a paid model.

### Free versus paid models

OpenRouter offers both free and paid AI model endpoints. Free models can have slower responses during peak demand, lower rate limits and fluctuating availability; a paid model is not automatically faster or more capable. Performance depends on the model, provider, workload and task.

| Consideration | Free models | Paid models |
| --- | --- | --- |
| Model inference | Free for eligible free endpoints, subject to restrictions | Usage-based pricing |
| Response time | May vary, particularly during peak demand | Potentially faster or more consistent |
| Availability | May be temporarily limited | Often better suited to frequent execution |
| Usage limits | Can be more restrictive | May offer greater capacity |
| Suitable use | Experimentation, occasional requests | Regular or more demanding workloads |

Start with free models and move to paid models only if your needs justify it. Check the selected model endpoint, actual limits, pricing, paid fallbacks and add-ons.

Official resources: [Models](https://openrouter.ai/models), [Free models](https://openrouter.ai/collections/free-models/), [Free model limitations](https://openrouter.ai/docs/guides/routing/routers/free-router), [API quickstart](https://openrouter.ai/docs/quickstart).

<a name="api-key"></a>

### Obtain an OpenRouter API key

1. Visit [OpenRouter](https://openrouter.ai/) and create an account or sign in.

2. Open [API keys](https://openrouter.ai/keys).

3. Create a standard inference API key named e.g. **EntityPilot**.

4. Configure an appropriate credit limit and, if offered, expiry.

5. Copy the key at creation and store it securely; the full key is not displayed again.

6. Enter the key in the agent's OpenRouter connection configuration in Home Assistant. In Configuration Studio, use **OpenRouter Configuration**; the captured screen shows the key-replacement field for an existing agent.

Use a dedicated key, keep it out of prompts, screenshots, exported examples and public repositories, and revoke/replace it if it is exposed.

Official reference: [OpenRouter API authentication](https://openrouter.ai/docs/api_reference/authentication).

### Connection settings

| Field | Example |
| --- | --- |
| Agent name | Bedroom climate analysis |
| API base URL | `https://openrouter.ai/api/v1` |
| API key | Your private OpenRouter API key |

**Why?** EntityPilot needs a model endpoint and credential to submit requests. Choose a descriptive name for each agent, especially if you will configure several independent tasks.

<a name="create-agent"></a>

### Create or configure an agent in Configuration Studio

Open **Configuration Studio** (1). Choose an existing agent or click **+ Create Agent** (2). Select **General** (3) and give the agent a descriptive name (4). The toolbar provides **Validate** and **Review Changes** (5) before you use **Save & Activate**; **Save for Later** preserves edits without activating them. Configure the remaining steps before activation.

![Configuration Studio — create an agent, general settings and review controls](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/22-configuration-studio-create-an-agent-general-settings-and-review.png?raw=true)

Open **OpenRouter Configuration** (1). The existing agent's **Replace OpenRouter API Key (Optional)** field (2) accepts a replacement credential; leave it alone if the configured key is already correct. A replacement is saved only with Save & Activate. Never paste a key into a prompt or Complete JSON example.

![OpenRouter Configuration — agent API credential field, key hidden](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/23-openrouter-configuration-agent-api-credential-field-key-hidden.png?raw=true)

<a name="account-health"></a>

### Monitor API-key health and usage

Open **OpenRouter Accounts** (1) to see configured and verified keys (2). Account-wide credits (3) are optional and use a separate management credential. The key card shows spending limits and reset intervals, and the agent list (4) identifies which agents share that credential. Provider-reported values can change; key limits are separate from account credits. The screenshot hides the key identifier and private account amounts.

![OpenRouter Accounts — key health, spending limit fields and agents sharing the credential](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/24-openrouter-accounts-key-health-spending-limit-fields-and-agents-.png?raw=true)

**Next:** Define the information the agent receives in [Define your context](Context).

[Return to the EntityPilot wiki](Home)
