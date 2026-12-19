from datetime import timedelta
from uuid import uuid4

import httpx
import pytest

from app.auth.models import utc_now
from app.calling.contract import CallingError, CallOutcomeUnknown
from app.calling.owner import OwnerPilot
from app.calling.owner_media import MediaDial, matches_start


def test_no_redial_on_ambiguous_response(monkeypatch):
    sent = []

    def lost(url, **kwargs):
        sent.append(kwargs["json"])
        raise httpx.ReadTimeout("unknown")

    monkeypatch.setattr(httpx, "post", lost)
    grant = OwnerPilot(
        uuid4(), "+2348031234567", "+2348031234568", utc_now() + timedelta(minutes=5)
    )
    dial = MediaDial(grant, "123", "synthetic")
    args = dict(
        operation_reference=uuid4(),
        destination=grant.number,
        identity=grant.caller,
        time_limit_seconds=30,
        correlation=str(uuid4()),
    )
    for change in [
        dict(time_limit_seconds=31),
        dict(destination=grant.caller),
        dict(identity=grant.number),
    ]:
        with pytest.raises(CallingError):
            dial.create_destination_leg(**(args | change))
    assert not sent
    with pytest.raises(CallOutcomeUnknown):
        dial.create_destination_leg(**args)
    with pytest.raises(CallingError):
        dial.create_destination_leg(**args)
    assert len(sent) == 1
    body = sent[0]
    assert body["to"] == grant.number
    assert body["timeout_secs"] == 90
    assert body["time_limit_secs"] == 30
    assert body["retry_on_timeout"] is False
    assert body["enable_reconnect"] is False
    assert "record" not in body
    assert body["stream_url"].startswith("wss://api.damdam.tel/")
    assert "synthetic" not in str(body)


def test_media_requires_exact_carrier_session_and_format():
    start = {
        "call_control_id": "control",
        "call_session_id": "session",
        "media_format": {"encoding": "PCMU", "sample_rate": 8000, "channels": 1},
    }
    assert matches_start(start, "control", "session")
    assert not matches_start(start, "other", "session")
    assert not matches_start(start, "control", "other")
    assert not matches_start(start | {"media_format": {}}, "control", "session")
