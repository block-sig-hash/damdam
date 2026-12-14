"""Offline SIP price candidates and the separate, reviewed call admission policy."""

from __future__ import annotations

import argparse
import csv
import json
import logging
from datetime import datetime
from decimal import ROUND_CEILING, Decimal
from pathlib import Path
from typing import Any

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.money import round_money

TARGET = Decimal("0.33")
SOURCE = "https://api.telnyx.com/v2/pricing/products/elastic-sip-outbound"
# Scenario only. Actual approved costs must include all billable legs.
BROWSER = Decimal("0.002")
VOICE_API = Decimal("0.002")


class Cost(BaseModel):
    """Treasury-reviewed upper bounds in the selling currency, all origins."""

    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)
    prefix: str = Field(pattern=r"^\+[1-9][0-9]{0,14}$")
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    evidence: str = Field(min_length=1)
    expires_at: AwareDatetime
    fee_fraction: Decimal = Field(ge=0, lt=Decimal("0.67"), allow_inf_nan=False)
    minute_cost: Decimal = Field(gt=0, allow_inf_nan=False)
    setup_cost: Decimal = Field(ge=0, allow_inf_nan=False)


class MarginGuard(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    routes: tuple[Cost, ...]

    @model_validator(mode="after")
    def unique(self) -> MarginGuard:
        if len({(r.prefix, r.currency) for r in self.routes}) != len(self.routes):
            raise ValueError("duplicate cost route")
        return self

    @classmethod
    def for_environment(cls, filename: str, env: str) -> MarginGuard | None:
        if filename:
            try:
                return cls.model_validate_json(Path(filename).read_bytes())
            except (OSError, ValueError):
                # Keep the worker available for hangup and settlement.
                logging.error("Invalid calling cost review. New call pricing disabled.")
                return cls(routes=())
        # Integration fixtures use synthetic tariffs and no provider.
        return None if env == "test" else cls(routes=())

    def allows(
        self,
        *,
        now: datetime,
        destination: str,
        currency: str,
        per_minute: Decimal,
        setup: Decimal,
        increment: int,
        minimum: int,
    ) -> bool:
        # Only started-minute tariffs are modelled. Require exact currency
        # units so rounding a short call cannot take it below the floor.
        if increment != 60 or minimum not in (0, 60):
            return False
        route = max(
            (
                r
                for r in self.routes
                if r.currency == currency and destination.startswith(r.prefix)
            ),
            key=lambda r: len(r.prefix),
            default=None,
        )
        if route is None or now >= route.expires_at:
            return False
        available = Decimal(1) - TARGET - route.fee_fraction
        return (
            per_minute == round_money(per_minute, currency)
            and setup == round_money(setup, currency)
            and per_minute * available >= route.minute_cost
            and setup * available >= route.setup_cost
        )


def candidate(row: dict[str, Any], fee: Decimal) -> tuple[Decimal, Decimal]:
    """Indicative USD floors. Never infer a prefix from a carrier description."""
    if row["interval_1"] != 60 or row["interval_n"] != 60:
        raise ValueError("unmodelled supplier interval")
    if not fee.is_finite() or not Decimal(0) <= fee < 1 - TARGET:
        raise ValueError("invalid effective payment fee")
    available = 1 - TARGET - fee

    def floor(value: str, extra: Decimal) -> Decimal:
        if not isinstance(value, str):
            raise ValueError("expected a quoted decimal")
        cost = Decimal(value)
        if not cost.is_finite() or cost < 0:
            raise ValueError("invalid supplier charge")
        return ((cost + extra) / available).quantize(
            Decimal("0.001"), rounding=ROUND_CEILING
        )

    setup = row["price_per_call"]
    return floor(row["rate"], BROWSER + VOICE_API), floor(
        "0" if setup is None else setup, Decimal(0)
    )


def read_catalog(path: Path) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(path.read_bytes())
    if (
        data.get("source") != SOURCE
        or not isinstance(data.get("data"), list)
        or not data["data"]
        or not datetime.fromisoformat(data["updated_at"]).tzinfo
    ):
        raise ValueError("expected a dated Telnyx outbound SIP snapshot")
    return data


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--fee-fraction", required=True, type=Decimal)
    args = parser.parse_args()
    data = read_catalog(args.snapshot)
    rows = []
    for row in data["data"]:
        minute, setup = candidate(row, args.fee_fraction)
        rows.append(
            (
                data["updated_at"],
                row["iso"],
                row["description"],
                row["origination_prefixes"],
                row["exact_match"],
                row["rate"],
                row["price_per_call"],
                args.fee_fraction,
                minute,
                setup,
                "review origin" if row["origination_prefixes"] else "review prefix",
            )
        )
    with args.output.open("w", newline="", encoding="utf-8") as fp:
        writer = csv.writer(fp)
        writer.writerow(
            (
                "supplier_updated_at",
                "iso",
                "description",
                "origination",
                "exact_match",
                "sip_usd_per_min",
                "supplier_usd_setup",
                "fee_fraction",
                "indicative_min_usd_per_min",
                "indicative_min_usd_setup",
                "unpublished",
            )
        )
        for record in rows:
            writer.writerow(
                "'" + item
                if isinstance(item, str)
                and item.lstrip().startswith(("=", "+", "-", "@"))
                else item
                for item in record
            )


if __name__ == "__main__":
    main()
