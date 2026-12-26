"""Validate Telnyx call.cost evidence independently of customer metering.

Field definitions checked 2026-12-26 against
https://developers.telnyx.com/docs/voice/webrtc/pricing-and-billing
Unknown billing products require review before mapping to ledger components.
"""

import re
from decimal import Decimal

from app.calling.models import SupplierCostComponent

_COMPONENTS = {
    "sip-trunking": SupplierCostComponent.PSTN_TERMINATION,
    "call-control": SupplierCostComponent.VOICE_API,
    "webrtc": SupplierCostComponent.WEBRTC,
}


def _amount(value: object) -> Decimal:
    # Accept extra trailing zeros but never round a supplier observation.
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{1,14}(?:\.[0-9]{1,6}0{0,12})?", value
    ):
        raise ValueError
    return Decimal(value)


def _seconds(value: object) -> int:
    if type(value) is not int or not 0 <= value <= 2_147_483_647:
        raise ValueError
    return value


def cost_parts(
    raw: dict[str, object],
) -> dict[SupplierCostComponent, tuple[Decimal, int]]:
    data = raw.get("data")
    payload = data.get("payload") if isinstance(data, dict) else None
    if not isinstance(payload, dict) or payload.get("status") != "success":
        raise ValueError
    parts = payload.get("cost_parts")
    if not isinstance(parts, list) or not parts:
        raise ValueError
    result: dict[SupplierCostComponent, tuple[Decimal, int]] = {}
    for part in parts:
        if not isinstance(part, dict) or part.get("currency") != "USD":
            raise ValueError
        name = part.get("call_part")
        component = _COMPONENTS.get(name) if isinstance(name, str) else None
        if component is None or component in result:
            raise ValueError
        result[component] = (
            _amount(part.get("cost")),
            _seconds(part.get("billed_duration_secs")),
        )
    if sum(cost for cost, _ in result.values()) != _amount(payload.get("total_cost")):
        raise ValueError
    if max(seconds for _, seconds in result.values()) != _seconds(
        payload.get("billed_duration_secs")
    ):
        raise ValueError
    return result
