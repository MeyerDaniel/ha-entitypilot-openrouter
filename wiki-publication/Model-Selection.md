# Choose an AI model

Since each agent has a particular task, it does not necessarily require the same AI model or generation settings as your other agents. OpenRouter allows you to evaluate options across providers, including free and paid endpoints.

## 9 — Configure optional generation settings

| Parameter | What it affects | Consider |
| --- | --- | --- |
| Temperature | Variation in generated responses | Start with defaults; prefer consistent results for structured tasks |
| Top P | Nucleus sampling | Avoid unnecessary tuning |
| Top K | Candidate-token selection | Not supported by every model |
| Reasoning effort | Requested reasoning behaviour where supported | May affect response time and cost |

The OpenRouter Configuration model catalog indicates compatibility with enabled generation parameters. The Include switches in the reviewed configuration determine which optional parameters are sent; when an option is off it is omitted. Exact model support varies. Reasoning settings do not make a result reliable, and more reasoning does not guarantee correctness.

## 10 — Select a model

**What:** Use the available model list and pricing filters to select an appropriate compatible model.

**Why:** The right balance of functionality, context capacity, structured output compatibility, response time, privacy and price differs by task.

**How:** Open **Configuration Studio → OpenRouter Configuration**, then scroll to **OpenRouter Model Catalog**. Search by model name or ID and choose a pricing tier (1); expand the input/output price range filter (2) if needed. Check the currently selected model (3), compare compatible models' pricing and context limits, and click **Select** on the chosen row (4). Prices are provider-reported estimates per million tokens, not permanent guarantees. The selected free model is a captured example, not a recommendation.

![OpenRouter Model Catalog — filter by price, inspect compatible models and select](https://github.com/MeyerDaniel/ha-entitypilot-openrouter/blob/main/docs/wiki/assets/34-openrouter-model-catalog-filter-by-price-inspect-compatible-mode.png?raw=true)

| Task | What to prioritize |
| --- | --- |
| Translate a washer status | Low cost, fast and faithful short text |
| Assess climate | Reliable structured booleans/text and interpretation of current observations |
| Historical heating | Sufficient input context, historical analysis, structured numerical response |

A free model may be sufficient. During demand peaks free endpoints can have slower response times, lower capacity or become temporarily unavailable; paid is not inherently faster or better. Test model output on representative inputs and monitor actual usage. Verify model pricing/limits before frequent execution, especially when providing long Recorder histories.

Resources: [OpenRouter models](https://openrouter.ai/models), [Free model limitations](https://openrouter.ai/docs/guides/routing/routers/free-router).

Next: [Run, observe and troubleshoot](Operations).

[Return to the EntityPilot wiki](Home)
