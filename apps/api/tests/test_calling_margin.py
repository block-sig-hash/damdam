"""Offline Telnyx catalog. All routes and amounts are synthetic fixtures."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app.calling.margin import Cost, MarginGuard, candidate, read_catalog

NOW = datetime(2026, 12, 13, tzinfo=timezone.utc)
ROW = dict(
    iso="NG",
    description="Sample",
    rate="0.193",
    price_per_call=None,
    interval_1=60,
    interval_n=60,
    origination_prefixes=None,
    exact_match=None,
)


def test_catalog_rounds_up_with_both_legs_and_does_not_hide_setup_cost():
    # USD 0.197 / 0.61 = 0.3229508... rounded up to a tenth of a cent.
    assert candidate(ROW, Decimal(".06")) == (Decimal(".323"), Decimal(0))
    assert candidate(dict(ROW, price_per_call=".015"), Decimal(".06")) == (
        Decimal(".323"),
        Decimal(".025"),
    )


@pytest.mark.parametrize(
    "key,value",
    [
        ("rate", "-1"),
        ("rate", "NaN"),
        ("interval_n", 0),
        ("price_per_call", "-1"),
        ("rate", "Infinity"),
        ("interval_1", 6),
    ],
)
def test_invalid_or_unmodelled_prices_cannot_generate_candidates(key, value):
    with pytest.raises(ValueError):
        candidate({**ROW, key: value}, Decimal(".06"))


def test_fee_that_leaves_no_margin_is_refused():
    with pytest.raises(ValueError):
        candidate(ROW, Decimal(".67"))


def reviewed(**changes):
    return Cost.model_validate(
        dict(
            {
                "prefix": "+234803",
                "currency": "NGN",
                "evidence": "fixture only",
                "expires_at": NOW + timedelta(days=1),
                "fee_fraction": ".06",
                "minute_cost": "19.70",
                "setup_cost": "1.50",
            },
            **changes,
        )
    )


def check(guard, **changes):
    return guard.allows(
        **dict(
            {
                "now": NOW,
                "destination": "+2348031234567",
                "currency": "NGN",
                "per_minute": Decimal("32.30"),
                "setup": Decimal("2.46"),
                "increment": 60,
                "minimum": 60,
            },
            **changes,
        )
    )


def test_enforces_33_percent_at_settlement_precision():
    guard = MarginGuard(routes=[reviewed()])
    assert check(guard)
    assert not check(guard, per_minute=Decimal("32.29"))
    assert not check(guard, setup=Decimal("2.45"))
    assert not check(guard, currency="USD")
    assert not check(guard, destination="+2348051234567")
    assert not check(guard, increment=1)
    assert not check(guard, now=NOW + timedelta(days=1))
    assert not check(MarginGuard(routes=[]))


def test_more_specific_expired_route_never_falls_back():
    guard = MarginGuard(
        routes=[reviewed(), reviewed(prefix="+2348031", expires_at=NOW)]
    )
    assert not check(guard)


def test_unreviewed_catalog_cannot_enable_dialling(tmp_path):
    path = tmp_path / "rates.json"
    path.write_text('{"data": [], "updated_at":"2026-12-13T00:00:00Z"}')
    with pytest.raises(ValueError):
        read_catalog(path)
    with pytest.raises(ValueError):
        MarginGuard.model_validate_json(path.read_text())


def test_unreadable_review_fails_closed_without_blocking_recovery(tmp_path):
    file = tmp_path / "review.json"
    assert MarginGuard.for_environment("", "staging").routes == ()
    assert MarginGuard.for_environment(str(file), "production").routes == ()
    file.write_text("broken")
    assert MarginGuard.for_environment(str(file), "staging").routes == ()
    file.write_text(MarginGuard(routes=[reviewed()]).model_dump_json())
    assert check(MarginGuard.for_environment(str(file), "staging"))


@pytest.mark.parametrize("fault", ["stale", "partial", "repeated", "ok"])
def test_telnyx_pages_must_be_one_complete_snapshot(fault):
    from app.calling.telnyx_catalog import fetch_catalog

    def page(number):
        bad = number == 2
        return {
            "meta": {
                "total_pages": 2,
                "total_results": 2,
                "page_number": 1 if bad and fault == "repeated" else number,
                "updated_at": (
                    "2026-12-14T00:00:00Z"
                    if bad and fault == "stale"
                    else "2026-12-13T00:00:00Z"
                ),
            },
            "data": [] if bad and fault == "partial" else [ROW],
        }

    if fault == "ok":
        assert len(fetch_catalog(page)["data"]) == 2
    else:
        with pytest.raises(ValueError):
            fetch_catalog(page)
