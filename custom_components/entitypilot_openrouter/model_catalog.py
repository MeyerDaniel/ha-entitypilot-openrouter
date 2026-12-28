"""Capability-driven model discovery and usage-ranked selection."""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any


class CatalogError(ValueError):
    """Model catalog/rankings do not satisfy selection requirements."""


def _price(value: Any) -> Decimal:
    try:
        result = Decimal(str(value))
        return result if result.is_finite() and result >= 0 else Decimal("Infinity")
    except (InvalidOperation, ValueError):
        return Decimal("Infinity")


@dataclass(frozen=True)
class ModelSpec:
    id: str
    name: str
    supported: frozenset[str]
    input_modalities: frozenset[str]
    prompt_price: Decimal
    completion_price: Decimal
    context_length: int

    @property
    def free(self) -> bool:
        return self.id.endswith(":free") or (
            self.prompt_price == 0 and self.completion_price == 0
        )

    @property
    def paid(self) -> bool:
        return (
            not self.free
            and self.prompt_price.is_finite()
            and self.completion_price.is_finite()
            and (self.prompt_price > 0 or self.completion_price > 0)
        )

    @classmethod
    def from_api(cls, raw: dict) -> "ModelSpec":
        architecture = raw.get("architecture") or {}
        prices = raw.get("pricing") or {}
        return cls(
            id=str(raw.get("id", "")),
            name=str(raw.get("name") or raw.get("id") or ""),
            supported=frozenset(raw.get("supported_parameters") or []),
            input_modalities=frozenset(architecture.get("input_modalities") or []),
            prompt_price=_price(prices.get("prompt", "Infinity")),
            completion_price=_price(prices.get("completion", "Infinity")),
            context_length=int(raw.get("context_length") or 0),
        )


def required_capabilities(sampling: dict, reasoning: str) -> frozenset[str]:
    # Always need JSON schema. An endpoint must support structured_outputs.
    params = {"structured_outputs"}
    for parameter in ("temperature", "top_p", "top_k"):
        if sampling.get(parameter) is not None:
            params.add(parameter)
    if reasoning != "off":
        params.add("reasoning")
    return frozenset(params)


def eligible_models(
    models: list[ModelSpec], *, pricing: str, sampling: dict, reasoning: str
) -> list[ModelSpec]:
    requirements = required_capabilities(sampling, reasoning)
    return sorted(
        (
            model for model in models
            if model.id
            and "text" in model.input_modalities
            and requirements.issubset(model.supported)
            and (pricing == "all" or (pricing == "free" and model.free) or (pricing == "paid" and model.paid))
        ),
        key=lambda m: m.name.casefold(),
    )


def rank_models(eligible: list[ModelSpec], ranking_payload: dict) -> list[ModelSpec]:
    """Rank only by *documented* token use; never invent a model popularity rank."""
    volumes: dict[str, int] = {}
    for row in ranking_payload.get("data", []):
        model_id = row.get("model_permaslug")
        if model_id and model_id != "other":
            try:
                volumes[model_id] = volumes.get(model_id, 0) + int(row["total_tokens"])
            except (TypeError, ValueError, KeyError):
                continue
    # Permaslug and model IDs may differ. Do not falsely rank unmatched aliases.
    ranked = [m for m in eligible if m.id in volumes]
    ranked.sort(key=lambda model: (-volumes[model.id], model.name.casefold()))
    return ranked[:10]


def model_label(model: ModelSpec) -> str:
    tier = "FREE" if model.free else ("PAID" if model.paid else "PRICE UNKNOWN")
    context = f"{model.context_length // 1000}k ctx" if model.context_length else "ctx unknown"
    return f"{model.name} · {tier} · {context} · {model.id}"
