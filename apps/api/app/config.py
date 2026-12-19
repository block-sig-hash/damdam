import re
from base64 import b64decode
from binascii import Error as BinasciiError
from functools import lru_cache
from typing import Literal
from uuid import UUID

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ESIM_ACCESS_PACKAGE_CODE_KEY = re.compile(r"^[A-Z]{2}:\d+$")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: Literal["development", "test", "staging", "production"] = "development"
    database_url: str = "postgresql+psycopg://damdam:damdam@localhost:5432/damdam"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str = Field(
        default="development-only-secret-change-before-deploy",
        min_length=32,
    )
    jwt_access_ttl_minutes: int = 15
    jwt_refresh_ttl_days: int = 30

    posthog_api_key: str = ""
    posthog_host: str = "https://us.i.posthog.com"

    otp_provider_primary: Literal["termii", "twilio"] = "termii"
    otp_provider_secondary: Literal["termii", "twilio"] = "twilio"
    otp_failover_threshold_seconds: int = 180
    otp_request_timeout_seconds: int = 10
    otp_ttl_seconds: int = 600
    otp_attempt_limit: int = 3
    otp_lockout_seconds: int = 60
    otp_resend_cooldown_seconds: int = 30
    otp_requests_per_hour: int = 3

    termii_base_url: str = "https://api.ng.termii.com"
    termii_api_key: str = ""
    termii_sender_id: str = "DamDam"
    termii_webhook_secret: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_verify_service_sid: str = ""

    dashboard_base_url: str = "http://localhost:3000"
    #: Extra browser origins allowed to call the API, comma-separated.
    #:
    #: V05 put a consumer calling client in a browser and `security.md` §10.18
    #: asks for *restrictive* browser origins; this chunk owns that
    #: configuration. The dashboard's own URL is always included, so the common
    #: deployment needs nothing here — this exists for the cases that are
    #: genuinely separate hosts, and it is a list rather than a wildcard because
    #: `*` with `allow_credentials` is refused by every browser anyway and
    #: reads, wrongly, like it works.
    additional_browser_origins: str = ""
    #: A bearer token that may read `/v1/admin/metrics` without an admin session.
    #:
    #: A metrics scraper is a process, not a person, and giving one an operator
    #: login would mean an operator credential living in a scrape config. Empty
    #: by default, which leaves the endpoint admin-only; set it and a scraper
    #: can be granted exactly this one read and nothing else.
    metrics_scrape_token: str = ""
    hto_email_verification_ttl_hours: int = 24
    notification_timeout_seconds: int = 10
    resend_api_key: str = ""
    identity_pilot_recipient: str = ""
    resend_from_email: str = "DamDam <operators@damdam.app>"
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_api_version: str = "v23.0"
    whatsapp_approval_template: str = "hto_account_approved"
    whatsapp_approval_template_fr: str = ""
    whatsapp_family_nomination_template: str = "family_contact_nominated"
    whatsapp_family_nomination_template_fr: str = ""
    whatsapp_activation_template: str = "hto_package_activation"
    whatsapp_activation_template_fr: str = ""
    whatsapp_receipt_template: str = "retail_payment_receipt"
    whatsapp_receipt_template_fr: str = ""
    whatsapp_esim_ready_template: str = "esim_profile_ready"
    whatsapp_esim_ready_template_fr: str = ""
    whatsapp_checkin_template: str = "pilgrim_safe_checkin"
    whatsapp_checkin_template_fr: str = ""
    whatsapp_sos_template: str = "pilgrim_urgent_sos"
    whatsapp_sos_template_fr: str = ""
    whatsapp_sos_cancelled_template: str = "pilgrim_sos_cancelled"
    whatsapp_sos_cancelled_template_fr: str = ""
    firebase_project_id: str = ""
    firebase_access_token: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_webhook_verify_token: str = ""
    family_notify_channel_primary: Literal["whatsapp", "sms"] = "whatsapp"
    family_notify_channel_secondary: Literal["whatsapp", "sms"] = "sms"
    family_notify_fallback_seconds: int = 60
    activation_base_url: str = "https://damdam.app/activate"

    payment_processor_primary: Literal["paystack", "flutterwave"] = "paystack"
    payment_processor_secondary: Literal["paystack", "flutterwave"] = "flutterwave"
    payment_request_timeout_seconds: int = 15
    # Dedicated catalog products only. Configuring products cannot enable a merchant.
    calling_credit_product_ids: frozenset[UUID] = frozenset()
    payment_callback_url: str = "https://damdam.app/payment/callback"
    paystack_base_url: str = "https://api.paystack.co"
    paystack_secret_key: str = ""
    flutterwave_base_url: str = "https://api.flutterwave.com"
    flutterwave_secret_key: str = ""
    flutterwave_webhook_hash: str = ""

    esim_vendor_primary: Literal["monty_mobile", "esim_access", "1global"] = (
        "monty_mobile"
    )
    esim_vendor_secondary: Literal["monty_mobile", "esim_access", "1global"] = (
        "esim_access"
    )
    esim_vendor_tertiary: Literal["monty_mobile", "esim_access", "1global"] = "1global"
    esim_request_timeout_seconds: int = 20
    monty_mobile_base_url: str = ""
    monty_mobile_api_key: str = ""
    esim_access_base_url: str = "https://api.esimaccess.com"
    esim_access_access_code: str = ""
    esim_access_secret_key: str = ""
    esim_access_package_codes: dict[str, str] = Field(default_factory=dict)
    esim_access_allocation_timeout_seconds: int = 35
    oneglobal_base_url: str = ""
    oneglobal_api_key: str = ""

    telnyx_base_url: str = "https://api.telnyx.com/v2"
    telnyx_api_key: str = ""
    telnyx_connection_id: str = ""
    # The browser uses the credential connection. Server-side dial requests
    # must target a separate Voice API application.
    telnyx_call_control_application_id: str = ""
    telnyx_public_key: str = ""
    voice_request_timeout_seconds: int = 15
    telnyx_webhook_tolerance_seconds: int = 300

    # docs/verified-cli-scoping.md §4/§5 — CLI verification hardening
    # (data-model.md §6.40). NIN identity verification and the IDT Express
    # migration are both deliberately unresolved founder/product decisions;
    # these flags default off/unsupported rather than assume an answer.
    nin_verification_enabled: bool = False
    strict_nin_msisdn_match_required: bool = False
    idt_calling_enabled: bool = False
    cli_verification_max_attempts_per_window: int = 5
    cli_verification_rate_limit_window_seconds: int = 3600
    cli_verification_reference_ttl_seconds: int = 600
    cli_pending_idempotency_ttl_seconds: int = 120
    # Guards the SMS-code confirmation step itself (distinct from the
    # start_verification rate limit above, which only throttles issuing new
    # codes) -- without this, a code could be brute-forced against a single
    # already-issued phone_verification_reference. Mirrors OTPService's own
    # otp_attempt_limit/otp_lockout_seconds pattern (otp/service.py).
    cli_verification_confirm_attempt_limit: int = 3
    cli_verification_confirm_lockout_seconds: int = 60

    # Outbound internet calling (US-45, chunk V02). Governed by
    # docs/implementation/voice/GO-NO-GO.md, whose verdict is GO for
    # provider-neutral preparation and NO-GO for a live Telnyx route until
    # blockers B1-B5 close. These default to off; see the validator below for
    # why turning the route on takes more than a flag.
    calling_live_routes_enabled: bool = False
    calling_reviewed_costs_file: str = ""
    #: The recorded account-test artifact proving a client credential cannot
    #: reach emergency or direct PSTN routing on its own (blocker B1). A
    #: reference, not evidence in itself -- but a route cannot be enabled
    #: without somebody naming the artifact a reviewer can go and read.
    calling_containment_evidence_reference: str = ""
    #: ISO country codes this deployment sells outbound calls to. Empty means
    #: none, which is the honest default while no rate deck exists (B2).
    calling_supported_destination_countries: list[str] = Field(default_factory=list)
    #: How long an authorization stays usable. Short on purpose: this is the
    #: window in which a copied client token could spend a grant.
    calling_grant_ttl_seconds: int = 120
    #: The ceiling on any single call, and therefore on any single
    #: reservation. The adapter also enforces a four-hour ceiling.
    calling_max_call_seconds: int = 3600
    #: Client sessions per device per window. The amendment requires calling
    #: and credential issuance to be rate limited.
    calling_sessions_per_device_per_hour: int = 20
    #: How long a settled charge stays provisional while the supplier's own
    #: record could still correct it (US-46). A day by default, because V01
    #: could not establish when a Telnyx CDR is final — and a charge marked
    #: final before the evidence for it exists is a receipt we cannot stand
    #: behind.
    calling_supplier_cost_wait_seconds: int = 86_400
    #: The E.164 identity presented on outbound internet calls. A number we own
    #: and the provider has authorised, never the customer's own: own-number
    #: presentation is deferred (VOICE-EXPANSION.md) and unproven on this route.
    calling_outbound_identity_e164: str = ""

    invoice_storage_backend: Literal["filesystem", "s3"] = "filesystem"
    invoice_storage_path: str = "/tmp/damdam-invoices"
    invoice_s3_endpoint_url: str = ""
    invoice_s3_access_key_id: str = ""
    invoice_s3_secret_access_key: str = ""
    invoice_s3_bucket: str = ""
    invoice_s3_region: str = "auto"
    invoice_bank_name: str = "Configure bank name"
    invoice_account_name: str = "DamDam Nigeria"
    invoice_account_number: str = "Configure account number"

    # docs/security.md — eSIM activation material (chunk 15's vault, chunk 20's
    # delivery endpoints). The key itself never lives here: this is the base64
    # of a 32-byte key supplied per environment, and `key_reference` is the name
    # recorded on every sealed row so a rotation can be identified later.
    #
    # Empty is a supported state and means **no profile can be delivered**. A
    # deployment with no key must fail closed rather than acquire a quiet
    # development default — a Telnyx eSIM profile is one-time-use, so material
    # sealed under a throwaway key is material that cannot be recovered.
    activation_material_key: str = ""
    activation_material_key_reference: str = "activation-material-v1"
    #: Keys this deployment can still *unseal* with, but no longer seals under.
    #:
    #: Format: `reference:base64key` pairs, comma-separated. Rotation is
    #: therefore a two-step deployment with no migration: move the old pair
    #: here, set the new key and reference, deploy. Existing rows keep naming
    #: the key that sealed them and stay readable; new rows use the new key.
    #: A retired key may be dropped once no row references it.
    #:
    #: Without this, rotating the key would make every sealed profile
    #: permanently unreadable — and a Telnyx eSIM profile is one-time-use, so
    #: that is a customer's paid-for line gone, not an inconvenience.
    activation_material_retired_keys: str = ""

    @property
    def retired_activation_material_keys(self) -> dict[str, bytes]:
        """Parse `activation_material_retired_keys` into reference → key."""
        parsed: dict[str, bytes] = {}
        for pair in self.activation_material_retired_keys.split(","):
            entry = pair.strip()
            if not entry:
                continue
            reference, _, encoded = entry.partition(":")
            reference = reference.strip()
            if not reference or not encoded:
                raise ValueError(
                    "ACTIVATION_MATERIAL_RETIRED_KEYS entries must be "
                    f"`reference:base64key`; got {entry!r}"
                )
            if reference in parsed:
                raise ValueError(
                    "ACTIVATION_MATERIAL_RETIRED_KEYS repeats key reference "
                    f"{reference!r}"
                )
            parsed[reference] = b64decode(encoded.strip(), validate=True)
        return parsed

    # The approved calling amendment assigns the outbound internet dialer to
    # V04/V05. Neither is accepted, so the app must not offer one. Flipping this
    # on before then is a deploy that advertises a capability that does not
    # exist, which is why it raises rather than quietly enabling a dead button.
    internet_dialer_enabled: bool = False

    @property
    def browser_origins(self) -> list[str]:
        """Every origin a browser may call this API from, deduplicated."""
        origins = [self.dashboard_base_url.rstrip("/")]
        origins.extend(
            origin.strip().rstrip("/")
            for origin in self.additional_browser_origins.split(",")
            if origin.strip()
        )
        seen: dict[str, None] = {}
        for origin in origins:
            seen.setdefault(origin, None)
        return list(seen)

    @model_validator(mode="after")
    def production_rejects_developer_defaults(self) -> "Settings":
        """Production must not start on the settings that make development easy.

        Each of these is harmless locally and a real incident in production, and
        each fails *at startup* rather than at the first request. A deployment
        that boots and then cannot sign anybody in is discovered by customers; a
        deployment that refuses to boot is discovered by whoever deployed it.

        - **The default JWT secret is public.** It is in this file, in git, and
          in every developer's checkout. Anybody could mint an access token.
        - **Identity mail with no provider is discarded**, silently, by
          `NullDeliveryTransport`. That is the right behaviour in staging and a
          total authentication outage in production: every sign-in link goes
          nowhere and nothing logs an error, because nothing failed.
        - **A localhost browser origin in production** means the CORS list was
          never configured for the real host.
        - **Unsigned provider callbacks** let anyone POST a payment or call
          event. V02 verifies signatures when a key is present; absent one there
          is nothing to verify against.
        """
        if self.app_env != "production":
            return self

        problems: list[str] = []
        if self.jwt_secret == "development-only-secret-change-before-deploy":
            problems.append(
                "JWT_SECRET is still the shared development default, which is "
                "published in this repository"
            )
        if not self.resend_api_key:
            problems.append(
                "RESEND_API_KEY is unset, so identity email would be discarded "
                "silently and no customer could sign in"
            )
        insecure = [
            origin
            for origin in self.browser_origins
            if origin.startswith("http://")
            or "localhost" in origin
            or "127.0.0.1" in origin
        ]
        if insecure:
            problems.append(
                "browser origins must be HTTPS and not localhost in production: "
                + ", ".join(insecure)
            )
        if self.metrics_scrape_token and len(self.metrics_scrape_token) < 32:
            problems.append(
                "METRICS_SCRAPE_TOKEN must be at least 32 characters; it is a "
                "bearer credential and a short one is guessable"
            )
        if not self.telnyx_public_key and self.calling_live_routes_enabled:
            problems.append(
                "TELNYX_PUBLIC_KEY is unset, so provider call events cannot be "
                "verified and anyone could post one"
            )
        if problems:
            raise ValueError(
                "APP_ENV=production refuses this configuration: " + "; ".join(problems)
            )
        return self

    @model_validator(mode="after")
    def idt_calling_is_not_yet_supported(self) -> "Settings":
        # prd.md §5.5: IDT Express is a deliberate Phase 2+ cost-optimization
        # migration, not implemented today. Failing loudly at startup if
        # someone flips this on prevents a silent no-op deploy the way
        # ESIM_ACCESS_PACKAGE_CODES' old-format check does elsewhere.
        if self.idt_calling_enabled:
            raise ValueError(
                "IDT_CALLING_ENABLED is not supported yet -- IDT Express "
                "termination is a Phase 2+ item (prd.md §5.5), not "
                "implemented by this codebase"
            )
        return self

    @model_validator(mode="after")
    def retired_activation_keys_must_parse_and_be_32_bytes(self) -> "Settings":
        """Checked at startup, like the current key and for the same reason.

        A malformed retired key is discovered when somebody taps "show my eSIM"
        for a profile sealed before the last rotation — which is both the worst
        moment and the hardest failure to attribute.
        """
        try:
            retired = self.retired_activation_material_keys
        except Exception as exc:
            raise ValueError(str(exc)) from exc
        for reference, key in retired.items():
            if not re.fullmatch(r"[A-Za-z0-9._-]+", reference):
                raise ValueError(
                    f"retired activation-material key reference {reference!r} "
                    "must contain only letters, digits, dot, underscore or hyphen"
                )
            if len(key) != 32:
                raise ValueError(
                    f"retired activation-material key {reference!r} is "
                    f"{len(key)} bytes; AES-256 needs exactly 32"
                )
        if self.activation_material_key_reference in retired:
            raise ValueError(
                f"{self.activation_material_key_reference!r} is both the "
                "current and a retired key reference; a reference must name "
                "exactly one key"
            )
        if not re.fullmatch(r"[A-Za-z0-9._-]+", self.activation_material_key_reference):
            raise ValueError(
                "ACTIVATION_MATERIAL_KEY_REFERENCE must contain only letters, "
                "digits, dot, underscore or hyphen"
            )
        return self

    @model_validator(mode="after")
    def activation_material_key_must_be_32_bytes(self) -> "Settings":
        # AES-256-GCM, so exactly 32 bytes. Checked at startup rather than at
        # the first delivery: a short or mistyped key discovered when a customer
        # taps "show my eSIM" is discovered at the worst possible moment.
        if not self.activation_material_key:
            return self
        try:
            material = b64decode(self.activation_material_key, validate=True)
        except (BinasciiError, ValueError) as error:
            raise ValueError(
                "ACTIVATION_MATERIAL_KEY must be base64-encoded"
            ) from error
        if len(material) != 32:
            raise ValueError(
                "ACTIVATION_MATERIAL_KEY must decode to exactly 32 bytes for "
                f"AES-256-GCM, got {len(material)}"
            )
        return self

    @model_validator(mode="after")
    def internet_dialer_is_not_yet_accepted(self) -> "Settings":
        # V04 (mobile) and V05 (browser) own outbound internet calling and
        # neither is accepted. Same reasoning as IDT above: a silent no-op deploy
        # that shows customers a dialer button doing nothing is worse than a
        # startup failure somebody reads.
        if self.internet_dialer_enabled:
            raise ValueError(
                "INTERNET_DIALER_ENABLED is not supported yet -- outbound "
                "internet calling is assigned to V04/V05 and neither has been "
                "accepted (docs/implementation/VOICE-EXPANSION.md)"
            )
        return self

    @model_validator(mode="after")
    def live_calling_needs_credentials_and_containment_evidence(self) -> "Settings":
        """A flag alone must not put billable calls on a wire.

        `VOICE-EXPANSION.md`: *UI feature flags alone cannot enable an
        unsupported service.* V01's blocker B1 is that no documentation
        establishes a client credential cannot originate an emergency or direct
        PSTN call, and only an account test can close it. So enabling the live
        route requires the provider credentials *and* a named containment
        artifact, and a deployment that sets the flag without them fails at
        startup rather than accepting calls it cannot bound.
        """
        if not self.calling_live_routes_enabled:
            return self
        missing = [
            name
            for name, value in (
                ("TELNYX_API_KEY", self.telnyx_api_key),
                ("TELNYX_CONNECTION_ID", self.telnyx_connection_id.strip()),
                (
                    "TELNYX_CALL_CONTROL_APPLICATION_ID",
                    self.telnyx_call_control_application_id.strip(),
                ),
                ("TELNYX_PUBLIC_KEY", self.telnyx_public_key),
                (
                    "CALLING_CONTAINMENT_EVIDENCE_REFERENCE",
                    self.calling_containment_evidence_reference,
                ),
                (
                    "CALLING_OUTBOUND_IDENTITY_E164",
                    self.calling_outbound_identity_e164,
                ),
            )
            if not value
        ]
        if missing:
            raise ValueError(
                "CALLING_LIVE_ROUTES_ENABLED requires "
                + ", ".join(missing)
                + " -- blocker B1 (credential containment and emergency "
                "bypass) is open and a flag does not close it"
            )
        application_id = self.telnyx_call_control_application_id.strip()
        if application_id == self.telnyx_connection_id.strip():
            raise ValueError(
                "TELNYX_CALL_CONTROL_APPLICATION_ID must differ from "
                "TELNYX_CONNECTION_ID"
            )
        if not self.calling_supported_destination_countries:
            raise ValueError(
                "CALLING_LIVE_ROUTES_ENABLED requires at least one supported "
                "destination country; selling to an unlisted destination has "
                "no published rate (blocker B2)"
            )
        if self.app_env != "test":
            raise ValueError(
                "Live calling remains blocked until V03 settlement/enforcement "
                "and V01 account-control evidence are independently accepted"
            )
        return self

    @model_validator(mode="after")
    def s3_invoice_storage_must_be_configured(self) -> "Settings":
        if self.invoice_storage_backend == "s3" and not all(
            (
                self.invoice_s3_endpoint_url,
                self.invoice_s3_access_key_id,
                self.invoice_s3_secret_access_key,
                self.invoice_s3_bucket,
            )
        ):
            raise ValueError(
                "S3 invoice storage requires endpoint, credentials, and bucket"
            )
        return self

    @model_validator(mode="after")
    def providers_must_differ(self) -> "Settings":
        if self.otp_provider_primary == self.otp_provider_secondary:
            raise ValueError("OTP primary and secondary providers must differ")
        return self

    @model_validator(mode="after")
    def payment_processors_must_differ(self) -> "Settings":
        if self.payment_processor_primary == self.payment_processor_secondary:
            raise ValueError("Payment primary and secondary processors must differ")
        return self

    @model_validator(mode="after")
    def family_notification_channels_must_differ(self) -> "Settings":
        if self.family_notify_channel_primary == self.family_notify_channel_secondary:
            raise ValueError("Family notification channels must differ")
        return self

    @model_validator(mode="after")
    def esim_vendors_must_be_distinct(self) -> "Settings":
        vendors = {
            self.esim_vendor_primary,
            self.esim_vendor_secondary,
            self.esim_vendor_tertiary,
        }
        if len(vendors) != 3:
            raise ValueError(
                "eSIM primary, secondary, and tertiary vendors must differ"
            )
        return self

    @model_validator(mode="after")
    def esim_access_package_codes_must_use_composite_keys(self) -> "Settings":
        # data-model.md §6.36: keys changed from a bare data_gb integer
        # (e.g. "5") to a "COUNTRY:GB" composite (e.g. "SA:5") so eSIM
        # Access can be destination-aware. The old integer-style key is
        # still valid JSON (JSON object keys are always strings), so an
        # un-updated production env var parses without error and simply
        # never matches EsimAccessProvider's lookup -- every tier quietly
        # reports "not configured", and the vendor cascade to Monty
        # Mobile/1GLOBAL masks the failure from anyone not reading the
        # per-attempt log. Failing at startup instead of at first request
        # turns that into an immediate, unmissable deploy failure.
        if not self.esim_access_package_codes:
            return self
        bad_keys = sorted(
            key
            for key in self.esim_access_package_codes
            if not _ESIM_ACCESS_PACKAGE_CODE_KEY.match(key)
        )
        if bad_keys:
            raise ValueError(
                "ESIM_ACCESS_PACKAGE_CODES keys must use the 'COUNTRY:GB' "
                "composite format introduced by data-model.md §6.36 (e.g. "
                f"'SA:5'), not a bare data_gb key. Invalid key(s): {bad_keys}"
            )
        # The "at least one SA: entry" rule below bakes in today's real
        # business fact -- SA is the only destination ever sold -- the
        # same trigger data-model.md §6.20 names for revisiting bundled
        # single-destination content elsewhere in the codebase. When a
        # real second destination is onboarded, this check needs to
        # change from "must contain SA:" to something destination-aware
        # (e.g. "must contain an entry for the purchasing user's
        # destination"), not be silently satisfied or removed.
        if not any(key.startswith("SA:") for key in self.esim_access_package_codes):
            raise ValueError(
                "ESIM_ACCESS_PACKAGE_CODES is configured but has no 'SA:' "
                "entries; SA is the only real destination sold today, so "
                "eSIM Access would have no usable package code and would "
                "silently report every tier as unconfigured"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
