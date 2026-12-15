"""Resend delivery for DamDam one-time identity codes."""

import hashlib
import re
from html import escape

import httpx

from app.auth.models import Locale
from app.config import Settings
from app.identity.delivery import DeliveryRequest
from app.identity.models import IdentifierKind, IdentityTokenPurpose

_SUBJECTS = {
    IdentityTokenPurpose.AUTHENTICATE: (
        "Your DamDam sign-in code",
        "Votre code de connexion DamDam",
    ),
    IdentityTokenPurpose.VERIFY_IDENTIFIER: (
        "Verify your email for DamDam",
        "Vérifiez votre adresse e-mail pour DamDam",
    ),
    IdentityTokenPurpose.RECOVER_ACCOUNT: (
        "Recover your DamDam account",
        "Récupérez votre compte DamDam",
    ),
}


class IdentityDeliveryError(Exception):
    """Never retain provider response bodies, addresses or credentials."""


class ResendIdentityTransport:
    def __init__(self, settings: Settings):
        self.settings = settings

    def send(self, request: DeliveryRequest) -> None:
        cfg = self.settings
        if (
            not cfg.resend_api_key
            or request.kind is not IdentifierKind.EMAIL
            or not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", request.value)
            or not (
                cfg.app_env == "production"
                or (
                    cfg.app_env == "staging"
                    and request.value == cfg.identity_pilot_recipient
                )
            )
        ):
            raise IdentityDeliveryError()
        french = request.locale == Locale.FR
        subject = _SUBJECTS[request.purpose][int(french)]
        intro = (
            "Saisissez ce code à usage unique dans DamDam."
            if french
            else "Enter this one-time code in DamDam."
        )
        caution = (
            "Ne partagez pas ce code. Si vous n’avez rien demandé, ignorez ce message."
            if french
            else "Never share this code. If you didn’t request it, ignore this email."
        )
        token = request.token
        body = {
            "from": cfg.resend_from_email,
            "to": [request.value],
            "subject": subject,
            "text": f"{intro}\n\n{token}\n\n{caution}",
            "html": (
                f"<h2>{escape(subject)}</h2><p>{escape(intro)}</p>"
                f'<p><code style="overflow-wrap:anywhere">{escape(token)}</code></p>'
                f"<p>{escape(caution)}</p>"
            ),
        }
        digest = hashlib.sha256(token.encode()).hexdigest()
        try:
            response = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {cfg.resend_api_key}",
                    "Idempotency-Key": f"identity-{digest}",
                },
                json=body,
                timeout=cfg.notification_timeout_seconds,
                follow_redirects=False,
            )
            if response.is_success:
                result = response.json()
                if isinstance(result, dict) and result.get("id"):
                    return
        except (httpx.HTTPError, ValueError):
            pass
        raise IdentityDeliveryError()
