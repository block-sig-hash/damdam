"""Server-originated owner call. No SIP tokens, recording, bridge or redial."""

import secrets
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx

from app.calling.contract import CallingError, CallOutcomeUnknown, ProviderLegHandle
from app.calling.owner import OwnerPilot
from app.calling.telnyx import DisabledCallingAdapter, _client_state, _handle

MEDIA = "/v1/webhooks/calling/media"


def matches_start(start: dict[str, Any], control: str, session: str) -> bool:
    fmt = start.get("media_format") or {}
    return bool(
        control
        and session
        and start.get("call_control_id") == control
        and start.get("call_session_id") == session
        and fmt.get("encoding") == "PCMU"
        and fmt.get("sample_rate") == 8000
        and fmt.get("channels") == 1
    )


class MediaDial(DisabledCallingAdapter):
    name = "telnyx"

    def __init__(self, pilot: OwnerPilot, application: str, key: str):
        self.pilot = pilot
        self.application = application
        self.headers = {"Authorization": "Bearer " + key}
        self.ticket = secrets.token_urlsafe(32)
        self.sent = False
        self.control = ""
        self.session = ""

    def create_destination_leg(
        self,
        *,
        operation_reference: UUID,
        destination: str,
        identity: str,
        time_limit_seconds: int,
        correlation: str,
    ) -> ProviderLegHandle:
        if (
            self.sent
            or destination != self.pilot.number
            or identity != self.pilot.caller
            or time_limit_seconds != 30
            or self.pilot.clock() >= self.pilot.expiry
            or not self.application.isdigit()
        ):
            raise CallingError("pilot_unavailable")
        self.sent = True
        command = str(operation_reference)
        body = {
            "connection_id": self.application,
            "from": identity,
            "to": destination,
            "command_id": command,
            "time_limit_secs": 30,
            "timeout_secs": 90,
            "retry_on_timeout": False,
            "client_state": _client_state(
                {"attempt_id": correlation, "operation_id": command}
            ),
            "stream_url": "wss://api.damdam.tel" + MEDIA + "?ticket=" + self.ticket,
            "stream_track": "inbound_track",
            "stream_codec": "PCMU",
            "stream_bidirectional_mode": "rtp",
            "stream_bidirectional_codec": "PCMU",
            "stream_bidirectional_sampling_rate": 8000,
            "stream_bidirectional_target_legs": "self",
            "enable_reconnect": False,
        }
        try:
            response = httpx.post(
                "https://api.telnyx.com/v2/calls",
                headers=self.headers,
                json=body,
                timeout=10,
                trust_env=False,
            )
            response.raise_for_status()
            leg = _handle(response.json()["data"], self.application)
            self.control, self.session = leg.control_id, leg.session_id or ""
            return leg
        except (
            httpx.HTTPError,
            CallingError,
            KeyError,
            ValueError,
            TypeError,
            AttributeError,
        ):
            raise CallOutcomeUnknown(
                "unconfirmed owner dial", operation_reference
            ) from None

    def hangup(self, *, operation_reference: UUID, control_id: str) -> None:
        if not control_id or control_id != self.control:
            raise CallingError("pilot_unavailable")
        try:
            url = "https://api.telnyx.com/v2/calls/" + quote(control_id, safe="")
            httpx.post(
                url + "/actions/hangup",
                headers=self.headers,
                json={"command_id": str(operation_reference)},
                timeout=5,
                trust_env=False,
            ).raise_for_status()
        except httpx.HTTPError:
            raise CallOutcomeUnknown(
                "unconfirmed owner hangup", operation_reference
            ) from None
