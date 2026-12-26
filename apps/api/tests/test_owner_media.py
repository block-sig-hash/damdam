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


def test_delayed_carrier_start_survives_ringing():
    """Ringing can outlast the six-second post-answer media guard."""
    import asyncio
    from types import SimpleNamespace

    from app.calling.owner_relay import Relay

    async def exercise():
        pilot = OwnerPilot(
            uuid4(),
            "+2348031234567",
            "+2348031234568",
            utc_now() + timedelta(minutes=5),
        )
        dial = MediaDial(pilot, "123", "synthetic")
        dial.sent, dial.session, dial.control = True, "session", "control"
        api = SimpleNamespace(
            state=SimpleNamespace(session_factory=None, call_charging_service=None)
        )
        relay = Relay(api, pilot, dial)
        relay.ready.set()
        messages = asyncio.Queue()
        accepted = asyncio.Event()
        closed = asyncio.Event()

        async def accept():
            accepted.set()

        async def close():
            closed.set()

        ws = SimpleNamespace(
            headers={"host": "api.damdam.tel"},
            query_params={"ticket": dial.ticket},
            receive_json=messages.get,
            accept=accept,
            close=close,
        )
        task = asyncio.create_task(relay.carrier_audio(ws))
        await asyncio.wait_for(accepted.wait(), timeout=1)
        await messages.put({"event": "connected"})
        await asyncio.sleep(7)
        assert not closed.is_set()
        assert not relay.speaking
        await messages.put(
            {
                "event": "start",
                "start": {
                    "call_control_id": "control",
                    "call_session_id": "session",
                    "media_format": {
                        "encoding": "PCMU",
                        "sample_rate": 8000,
                        "channels": 1,
                    },
                },
            }
        )
        await messages.put({"event": "stop"})
        await asyncio.wait_for(task, timeout=1)
        assert relay.phone is ws and closed.is_set() and not relay.speaking

    asyncio.run(exercise())


def test_uplink_only_marks_audible_audio_and_does_not_ignore_carrier_errors():
    import asyncio
    import base64
    from types import SimpleNamespace
    from unittest.mock import AsyncMock

    from app.calling.owner_relay import Relay

    async def exercise():
        pilot = OwnerPilot(
            uuid4(),
            "+2348031234567",
            "+2348031234568",
            utc_now() + timedelta(minutes=5),
        )
        dial = MediaDial(pilot, "123", "synthetic")
        dial.sent, dial.session, dial.control = True, "session", "control"
        api = SimpleNamespace(
            state=SimpleNamespace(session_factory=None, call_charging_service=None)
        )
        relay = Relay(api, pilot, dial)
        relay.ready.set()
        messages = asyncio.Queue()
        ws = SimpleNamespace(
            headers={"host": "api.damdam.tel"},
            query_params={"ticket": dial.ticket},
            receive_json=messages.get,
            accept=AsyncMock(),
            close=AsyncMock(),
            send_json=AsyncMock(),
        )
        await messages.put(
            {
                "event": "start",
                "start": {
                    "call_control_id": "control",
                    "call_session_id": "session",
                    "media_format": {
                        "encoding": "PCMU",
                        "sample_rate": 8000,
                        "channels": 1,
                    },
                },
            }
        )
        task = asyncio.create_task(relay.carrier_audio(ws))
        while relay.phone is None:
            await asyncio.sleep(0)
        voice = bytes([160]) * 160
        browser = SimpleNamespace(send_json=AsyncMock(), receive_bytes=AsyncMock())
        relay.browser = browser
        browser.receive_bytes.side_effect = [voice, b""]
        await relay.microphone(browser)
        ws.send_json.assert_not_called()
        relay.speaking = True
        browser.receive_bytes.side_effect = [
            bytes([127]) * 160,
            bytes([255]) * 160,
            b"",
        ]
        await relay.microphone(browser)
        browser.send_json.assert_not_called()
        browser.receive_bytes.side_effect = [voice] * 12 + [b""]
        await relay.microphone(browser)
        sent = [c.args[0] for c in ws.send_json.call_args_list]
        media = [m for m in sent if m["event"] == "media"]
        assert len(media) == 14
        assert base64.b64decode(media[-1]["media"]["payload"]) == voice
        marks = [m for m in sent if m["event"] == "mark"]
        assert len(marks) == 1
        await messages.put({"event": "mark", "mark": {"name": "unknown"}})
        await messages.put(marks[0])
        await messages.put(marks[0])
        await messages.put(
            {"event": "error", "payload": {"code": 100003, "detail": "private"}}
        )
        await messages.put({"event": "stop"})
        await task
        assert [c.args[0] for c in browser.send_json.call_args_list] == [
            {"phase": "forwarded"},
            {"phase": "acknowledged"},
            {"phase": "media_error"},
        ]
        assert relay.done.is_set()

    asyncio.run(asyncio.wait_for(exercise(), timeout=3))
