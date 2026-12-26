"""Single-process Paris pilot. Run only as an isolated, temporary ASGI service."""

import asyncio
import base64
import json
import secrets
from contextlib import suppress
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request, WebSocket
from fastapi.security import HTTPAuthorizationCredentials
from sqlmodel import select

from app.auth.dependencies import get_current_user
from app.auth.models import User, utc_now
from app.calling.lifecycle import CallLifecycleService
from app.calling.models import (
    TERMINAL_ATTEMPT_STATES,
    CallAttempt,
    CallLeg,
    OperationKind,
)
from app.calling.owner import OWNER, OwnerPilot
from app.calling.owner_media import MEDIA, MediaDial, matches_start
from app.db import SessionFactory

ORIGIN = "https://app.damdam.tel"


def audible(frame: bytes) -> bool:
    # Same mu-law decoding and -50 dBFS threshold as the dialer input meter.
    energy = 0
    for byte in frame:
        x = ~byte
        magnitude = ((132 + ((x & 15) << 3)) << ((x >> 4) & 7)) - 132
        energy += magnitude * magnitude
    return energy >= len(frame) * (0.0032 * 32768) ** 2


class Relay:
    def __init__(self, api: FastAPI, pilot: OwnerPilot, dial: MediaDial):
        self.api, self.pilot, self.dial = api, pilot, dial
        self.factory: SessionFactory = api.state.session_factory
        self.lifecycle = CallLifecycleService(
            dial, pilot.authorization, charging=api.state.call_charging_service
        )
        self.attempt: UUID | None = None
        self.phone: WebSocket | None = None
        self.browser: WebSocket | None = None
        self.speaking = False
        self.uplink_mark: str | None = None
        self.acknowledged = False
        self.ready = asyncio.Event()
        self.done = asyncio.Event()

    def authenticate(self, token: str, destination: str) -> User:
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
        user = get_current_user(Request({"type": "http", "app": self.api}), creds)
        self.pilot.check(user, destination)
        return user

    def originate(self, user: User, destination: str) -> None:
        with self.factory() as db:
            attempt = self.pilot.claim(db, user, destination)
            operation = self.lifecycle.begin_operation(
                db, attempt, OperationKind.CREATE_DESTINATION_LEG
            )
            self.attempt = attempt.id
            db.commit()
            leg = self.lifecycle.create_destination_leg(db, attempt, operation)
            db.commit()
            if leg is None or not self.dial.session:
                raise RuntimeError("unconfirmed owner dial")

    def hangup(self) -> None:
        if self.attempt and self.dial.control:
            with self.factory() as db:
                attempt = db.get(CallAttempt, self.attempt)
                leg = db.exec(
                    select(CallLeg).where(
                        CallLeg.attempt_id == self.attempt,
                        CallLeg.provider_call_control_id == self.dial.control,
                    )
                ).first()
                if attempt and leg and attempt.state not in TERMINAL_ATTEMPT_STATES:
                    self.lifecycle.hangup(db, attempt, leg)
                    db.commit()

    def state(self) -> tuple[bool, datetime | None]:
        with self.factory() as db:
            attempt = db.get(CallAttempt, self.attempt)
            if not attempt:
                raise RuntimeError("missing owner attempt")
            return attempt.state in TERMINAL_ATTEMPT_STATES, attempt.answered_at

    async def watch(self, ws: WebSocket) -> None:
        # Only the existing signed webhook handler moves answered_at.
        while not self.done.is_set():
            ended, answered = await asyncio.to_thread(self.state)
            if ended:
                return
            if answered:
                elapsed = max(0.0, (utc_now() - answered).total_seconds())
                if elapsed >= 30 or (elapsed > 6 and self.phone is None):
                    return
                if not self.speaking and self.phone:
                    await ws.send_json(
                        {"phase": "answered", "elapsed": int(elapsed * 1000)}
                    )
                    self.speaking = True
            await asyncio.sleep(0.2)

    async def microphone(self, ws: WebSocket) -> None:
        while True:
            data = await ws.receive_bytes()
            if len(data) != 160:
                return
            if self.phone and self.speaking:
                await self.phone.send_json(
                    {
                        "event": "media",
                        "media": {"payload": base64.b64encode(data).decode("ascii")},
                    }
                )
                # One marker per call, following audible PCMU rather than muted
                # frames. A returned mark acknowledges stream progress only.
                if self.uplink_mark is None and audible(data):
                    self.uplink_mark = secrets.token_hex(8)
                    await ws.send_json({"phase": "forwarded"})
                    await self.phone.send_json(
                        {"event": "mark", "mark": {"name": self.uplink_mark}}
                    )

    async def browser_audio(self, ws: WebSocket) -> None:
        if (
            ws.headers.get("origin") != ORIGIN
            or ws.headers.get("host") != "app.damdam.tel"
            or self.browser
            or self.dial.sent
        ):
            await ws.close()
            return
        await ws.accept()
        try:
            msg = await asyncio.wait_for(ws.receive_json(), 6)
            user = self.authenticate(msg["token"], msg["destination"])
            if self.browser or msg != {
                "action": "dial",
                "token": msg["token"],
                "destination": self.pilot.number,
                "amount": "0.50",
                "seconds": 30,
            }:
                return
            self.browser = ws
            await asyncio.to_thread(self.originate, user, msg["destination"])
            self.ready.set()
            await ws.send_json({"phase": "ringing", "id": str(self.attempt)})
            tasks = [
                asyncio.create_task(self.watch(ws)),
                asyncio.create_task(self.microphone(ws)),
            ]
            try:
                await asyncio.wait(
                    tasks, timeout=125, return_when=asyncio.FIRST_COMPLETED
                )
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
            await ws.send_json({"phase": "ended"})
        except Exception:
            # Never emit a token, media payload, phone number or provider response.
            with suppress(Exception):
                await ws.send_json({"phase": "failed"})
        finally:
            if self.browser is ws:
                self.speaking = False
                self.done.set()
                with suppress(Exception):
                    await asyncio.to_thread(self.hangup)
                with suppress(Exception):
                    if self.phone:
                        await self.phone.close()
            with suppress(Exception):
                await ws.close()

    async def carrier_audio(self, ws: WebSocket) -> None:
        if (
            ws.headers.get("host") != "api.damdam.tel"
            or not self.dial.sent
            or self.done.is_set()
            or self.phone
            or not secrets.compare_digest(
                self.dial.ticket.encode(), ws.query_params.get("ticket", "").encode()
            )
        ):
            await ws.close()
            return
        await ws.accept()
        try:
            # Telnyx can connect the socket while the phone is still ringing.
            # Wait for start across the pickup window. The signed answer is
            # what starts the shorter media guard in watch().
            async def receive_start() -> dict[str, Any]:
                message: dict[str, Any] = await ws.receive_json()
                if message.get("event") == "connected":
                    message = await ws.receive_json()
                return message

            pending = asyncio.create_task(receive_start())
            stopped = asyncio.create_task(self.done.wait())
            try:
                await asyncio.wait(
                    {pending, stopped},
                    timeout=90 + 6,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if self.done.is_set() or not pending.done():
                    return
                first = pending.result()
            finally:
                pending.cancel()
                stopped.cancel()
                await asyncio.gather(pending, stopped, return_exceptions=True)
            await asyncio.wait_for(self.ready.wait(), 12)
            if (
                self.phone
                or self.done.is_set()
                or first.get("event") != "start"
                or not matches_start(
                    first["start"], self.dial.control, self.dial.session
                )
            ):
                return
            self.phone = ws
            while not self.done.is_set():
                msg = await ws.receive_json()
                if msg.get("event") == "error":
                    if self.browser:
                        await self.browser.send_json({"phase": "media_error"})
                    break
                if (
                    msg.get("event") == "mark"
                    and self.uplink_mark is not None
                    and not self.acknowledged
                    and msg.get("mark", {}).get("name") == self.uplink_mark
                    and self.browser
                ):
                    self.acknowledged = True
                    await self.browser.send_json({"phase": "acknowledged"})
                if msg.get("event") == "stop":
                    break
                if msg.get("event") == "media" and self.speaking and self.browser:
                    payload = base64.b64decode(msg["media"]["payload"], validate=True)
                    if not 0 < len(payload) <= 1600:
                        break
                    await self.browser.send_bytes(payload)
        except Exception:
            pass
        finally:
            if self.phone is ws:
                self.done.set()
            with suppress(Exception):
                await ws.close()


def service(relay: Relay) -> FastAPI:
    api = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)

    @api.post("/v1/owner/quote")
    async def quote(request: Request) -> dict[str, Any]:
        try:
            if (
                request.headers.get("origin") != ORIGIN
                or request.headers.get("host") != "app.damdam.tel"
                or relay.dial.sent
            ):
                raise ValueError
            destination = (await request.json())["destination"]
            auth = request.headers["authorization"]
            if not auth.startswith("Bearer "):
                raise ValueError
            user = relay.authenticate(auth[7:], destination)
            with relay.factory() as db:
                view = relay.pilot.quote(db, user, destination)
            return {
                "transport": "owner-media",
                "destination_e164": destination,
                "identity_e164": relay.pilot.caller,
                "destination_country": "NG",
                "destination_kind": "mobile",
                "max_seconds": view.max_seconds,
                "max_charge_amount": str(view.max_charge_amount),
                "available_amount": str(view.available_amount),
                "setup_amount": "0.00",
                "currency": "USD",
                "rate_per_minute_amount": "0.50",
                "fundable": view.fundable,
                "route_enabled": True,
            }
        except Exception:
            raise HTTPException(status_code=404) from None

    api.add_api_websocket_route("/v1/owner/audio", relay.browser_audio)
    api.add_api_websocket_route(MEDIA, relay.carrier_audio)
    return api


def create() -> FastAPI:
    from app.main import app

    cfg = app.state.settings
    if (
        cfg.app_env != "staging"
        or cfg.calling_live_routes_enabled
        or cfg.internet_dialer_enabled
        or cfg.telnyx_api_key
        or not cfg.telnyx_public_key
        or cfg.calling_max_call_seconds != 30
    ):
        raise RuntimeError("invalid staging controls")
    secret = json.loads(Path("/run/owner.json").read_bytes())
    if not secret["key"] or secret["app"] != cfg.telnyx_call_control_application_id:
        raise RuntimeError("wrong owner application")
    with app.state.session_factory() as db:
        user = db.exec(select(User).where(User.email == OWNER)).one()
        pilot = OwnerPilot(
            user.id,
            secret["number"],
            secret["caller"],
            datetime.fromisoformat(secret["expires"]),
            retest=secret.get("retest") is True,
        )
        pilot.prepare(db, user)
        db.commit()
    return service(Relay(app, pilot, MediaDial(pilot, secret["app"], secret["key"])))
