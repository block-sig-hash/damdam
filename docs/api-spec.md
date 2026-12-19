# API Specification

> **Current scope:** the September 2026 reset in §7.26 and
> [PRD §10](prd.md) governs conflicts with earlier text. Use the
> [scope disposition](implementation/SCOPE-DISPOSITION.md) and
> [decision register](implementation/DECISIONS.md) for retained, retired
> and proposed behavior. These are target requirements; existing code and
> supported transition paths remain subject to their applicable checks.

# DamDam — Version 0.1

This document is the canonical route inventory and contract.
FastAPI generates the live, always-current OpenAPI 3.0 spec at
`/docs` and `/openapi.json` directly from the Pydantic models
defined against data-model.md — that generated spec should be
exported and committed to `docs/api-spec.yaml` on every schema
change (CI step, see infrastructure.md §11.4), with this markdown
file kept as the human-readable companion.

**Base URL:** `https://api.damdam.app/v1`
**Auth:** Bearer JWT (pilgrim + admin), separate JWT scope for HTO
operators (`aud: hto_dashboard` claim), separate scope for admin
(`aud: admin`)
**Content-Type:** `application/json` throughout, except file
uploads (`multipart/form-data`) and webhooks (raw payload per
provider spec)

System health endpoints sit outside the `/v1` API prefix:

```
GET /health/live
  200: { status: "alive" }
  Cheap process liveness only; does not probe dependencies.

GET /health
  200: { status: "ready", checks: { postgres: "ok", redis: "ok" } }
  503: { status: "not_ready", checks: {
           postgres: "ok" | "unavailable",
           redis: "ok" | "unavailable"
         } }
  Deployment and uptime readiness gate. Both dependencies are probed on every
  request; no dependency failure silently falls back to a healthy response.
```

---

## 7.1 Authentication

```
POST   /auth/otp/request
  Body: { phone_number: string, locale: "en"|"fr" = "en" }
  200: { message: "OTP sent" }
  429: { error: "rate_limited", retry_after: int }
  409: { error: "account_exists" }
  503: { error: "otp_unavailable" }

POST   /auth/otp/verify
  Body: { phone_number: string, otp: string, platform: "ios"|"android",
          locale: "en"|"fr" = "en" }
  200: { access_token, refresh_token, user: {.., locale}, is_new_user: bool }
  400: { error: "invalid_otp" | "otp_expired" }
  423: { error: "locked", retry_after: int }
  503: { error: "otp_unavailable" }

POST   /auth/pin/set
  Auth required
  Body: { pin: string }
  200: { message: "PIN set" }
  400: { error: "pin_too_weak" }

POST   /auth/pin/verify
  Auth required (session token, pre-PIN-unlock state)
  Body: { pin: string }
  200: { unlocked: true }
  400: { error: "invalid_pin" | "pin_not_set" }
  423: { error: "locked", retry_after: int }

POST   /auth/pin/recovery/request
  Body: { phone_number: string, locale: "en"|"fr" = "en" }
  200: { message: "OTP sent" }
  404: { error: "account_not_found" }
  429: { error: "rate_limited", retry_after: int }
  503: { error: "otp_unavailable" }

POST   /auth/pin/recovery/verify
  Body: { phone_number: string, otp: string, platform: "ios"|"android",
          locale: "en"|"fr" = "en" }
  200: { access_token, refresh_token, user: {..}, is_new_user: false }
  Resets the PIN attempt lock and returns an authenticated session;
  the client then replaces the PIN through `/auth/pin/set`.
  400: { error: "invalid_otp" | "otp_expired" }
  423: { error: "locked", retry_after: int }

POST   /auth/token/refresh
  Body: { refresh_token: string }
  200: { access_token, refresh_token }
  401: { error: "invalid_refresh_token" }

POST   /auth/hto/register
  Body: { business_name, operator_name, email, password,
          phone_number, nahcon_licence_number, locale: "en"|"fr" = "en" }
  201: { message: "Verification email sent" }
  409: { error: "email_already_registered" }

POST   /auth/hto/verify-email
  Body: { token: string }
  200: { message: "Email verified, pending admin approval" }
  400: { error: "invalid_verification_token" }

POST   /auth/hto/login
  Body: { email, password }
  200: { access_token, refresh_token, operator: {..} }
  401: { error: "invalid_credentials" }
  403: { error: "email_not_verified" | "pending_approval" | "rejected" }
```

---

## 7.2 Pilgrim Profile & Onboarding

```
GET    /me
  Auth required
  200: { id, phone_number, first_name, last_name, email,
          verified_cli, departure_date, locale, platform, packages: [..] }

PATCH  /me
  Auth required
  Body: { first_name?, last_name?, email?, departure_date? }
  200: { ...updated user }

DELETE /me/account
  Auth required
  202: { status: "pending_deletion", deletion_scheduled_for: datetime }
  Starts the 30-day soft-delete grace period from security.md §10.3,
  immediately revokes refresh tokens, and invalidates the account for normal
  authentication. A scheduled retention task hard-deletes the account at the
  deadline. Reversal during the grace period is an authenticated support/admin
  operation for MVP; no public restore endpoint is introduced here.

PUT    /me/device-token
  Auth required
  Body: { fcm_token: string, platform: "ios" | "android" }
  200: { registered: true }
  Upserts by globally unique FCM app-installation token and refreshes
  its user association/timestamp. Added by US-13 to fill the push-token
  schema gap documented in data-model.md §6.20.

POST   /me/family-contact
  Auth required
  Body: { phone_number: string, name?: string, locale: "en"|"fr" = "en" }
  201: { id, phone_number, name, locale, notified_of_nomination: bool }
  409: { error: "family_contact_exists" }
  503: { error: "notification_unavailable" }

PATCH  /me/family-contact
  Auth required
  Body: { phone_number?: string, name?: string, locale?: "en"|"fr" }
  200: { ...updated contact }
  404: { error: "family_contact_not_found" }
  503: { error: "notification_unavailable" }

GET    /me/emergency-contact
  Auth required
  US-12 AC-12.2 — the HTO operator's number is per-pilgrim, read
  live from the pilgrim's assigned organization, not static
  content (see data-model.md §6.20). DamDam's own support WhatsApp
  number and the Arabic phrasebook are bundled client-side per
  AC-12.3 and are not part of this response.
  200: { hto_operator_name, hto_operator_phone_number }
       Both null for a direct/retail pilgrim with no assigned HTO.

GET    /activation/{activation_code}
  No auth required (pre-login preview, shown before OTP/PIN)
  200: { valid: bool, reason: "activation_code_already_used"|
          "activation_code_expired"|null, organization_name,
          pricing_tier_name }
  404: { error: "activation_code_invalid" }

POST   /me/activation/redeem
  Auth required — works identically for a pilgrim who just
  completed OTP/PIN (AC-07.4) or one already signed in (AC-07.5)
  Body: { activation_code: string }
  200: { package_id, pricing_tier_name, data_gb_total,
          pstn_minutes_total, status: "active" }
  403: { error: "activation_code_phone_mismatch" }
  404: { error: "activation_code_invalid" }
  409: { error: "activation_code_already_used" }
  410: { error: "activation_code_expired" }

POST   /me/verify-cli
  Auth required
  200: { message: "Verification OTP sent to registered number" }

POST   /me/verify-cli/confirm
  Auth required
  Body: { otp: string }
  200: { verified_cli: true }

POST   /me/device-compatibility
  Auth required
  Body: { platform: "ios"|"android", device_model: string,
          os_version?: string, esim_supported: bool }
  201: { logged: true }
```

---

## 7.3 Pricing & Packages

```
GET    /pricing/tiers
  No auth required (public pricing page)
  200: { tiers: [{ id, name, ngn_price, data_gb, pstn_minutes,
          is_group_tier, min_group_size?, max_group_size?,
          per_person_ngn_rate? }] }
  `ngn_price` is the current admin-set `pricing_tiers.ngn_price`
  value. The read path performs no FX lookup or client-specific
  price calculation (prd.md §5.9, data-model.md §6.16).

POST   /packages/purchase
  Auth required
  Body: { pricing_tier_id: string, group_size?: int }
  200: { package_id, processor: "paystack"|"flutterwave",
          processor_reference, checkout_url }
  400: { error: "invalid_group_size" }
  404: { error: "pricing_tier_not_found" }
  503: { error: "payment_unavailable" }
  Note: `processor` and `checkout_url` are generic — Paystack is
  used unless its checkout initialization call fails, in which
  case the backend falls back to Flutterwave automatically before
  this response is returned. See `data-model.md` §6.7. The client
  never needs processor-specific logic; it opens `checkout_url` in
  a web view regardless of which processor issued it.

GET    /packages/{id}/status
  Auth required
  200: { status: "pending"|"active"|"expired",
          data_gb_total, data_gb_remaining,
          pstn_minutes_total, pstn_minutes_remaining }
  Used by the checkout success-screen polling fallback (§5.3
  failure mode in prd.md) and Home balance refresh (US-17). The
  `*_total` fields are the immutable purchase-time package snapshots,
  not values re-read from a mutable pricing tier.
  Ownership is enforced against the authenticated pilgrim; another
  user's package returns 404.

GET    /packages/{id}/geofence
  Auth required
  200: { latitude: number, longitude: number, radius_meters: number,
          request_id: string }
  404: { error: "package_not_found" }
       | { error: "destination_geofence_not_configured" }
  Resolves arrival-alert configuration from the package's immutable
  destination_country snapshot. Ownership is enforced exactly as for
  /packages/{id}/status; another user's package returns 404. A destination
  without a configured row fails closed and never falls back to SA.

GET    /me/packages
  Auth required
  200: { packages: [{ id, tier_name, status, group_size,
          data_gb_remaining, pstn_minutes_remaining, expires_at }] }
```

---

## 7.4 eSIM

```
POST   /packages/{id}/esim/issue
  Auth required
  Triggered automatically post-payment; also callable manually as
  a retry if issuance failed
  200: { esim_profile_id, iccid, activation_code_lpa,
          qr_code_url, status }
  502: { error: "aggregator_unavailable" }
  Idempotent by package: an already-issued profile is returned without
  calling an aggregator again. Supplier order comes from
  ESIM_VENDOR_PRIMARY/SECONDARY/TERTIARY. If all three fail, the same
  response records a persistent backoff job; attempt 3 enters the admin queue.
  eSIM Access uses its signed order/query API and the configured Saudi plan-code
  map; an accepted but still-allocating order is retried against eSIM Access
  with the same package transaction id and does not cascade (which would buy a
  duplicate). Monty Mobile and 1GLOBAL issuance URLs target their configured
  partner adapters because their commercial wire schemas are partner-gated.

GET    /packages/{id}/esim
  Auth required
  200: { esim_profile_id, iccid, qr_code_url, status,
          downloaded_at?, activated_at? }

POST   /packages/{id}/esim/mark-downloaded
  Auth required
  Called by the app after invoking the platform eSIM download API
  (Android) or after the user confirms manual installation (iOS —
  no platform callback exists, so this is a self-reported user
  confirmation on iOS specifically)
  200: { status: "downloaded" }

POST   /packages/{id}/esim/mark-activated
  Auth required
  Called after the app's connectivity check succeeds
  post-activation
  200: { status: "activated" }
  Idempotent: an already-activated profile keeps its original
  activated_at timestamp.
```

`mark-activated` is implemented by US-13. The existing `GET /hto/pilgrims` response derives its
`esim_status` from the package's `esim_profiles.status` (`issued`, `downloaded`,
or later `activated`), while the pre-existing `incompatible` follow-up state
takes precedence.

---

## 7.5 Voice / Calling

**Vendor decided: Telnyx.** The original draft of this section was
written against Twilio's specific API shapes as a placeholder,
explicitly flagged as provisional pending the Phase 0 quote
comparison (`prd.md` §6) between Twilio and Telnyx. That comparison
resolved in Telnyx's favor. As flagged in the original draft, this
is a real amendment, not a find-and-replace — Telnyx's Call Control
API is webhook-and-REST-command driven (the app issues explicit
commands like dial/answer/hangup via API calls in response to
webhook events), structurally different from Twilio's TwiML
pattern (where the webhook handler returns XML markup Twilio then
executes). The endpoints below reflect that shape at the contract
level; confirm exact Telnyx payload field names against Telnyx's
current API docs at implementation time, the same way Codex
confirmed exact field shapes against Termii's and Twilio's official
docs when implementing US-01.

```
GET    /voice/eligibility?phone_number={nigerian_number}
  Auth required
  Contextual lookup used after a complete number is entered/selected; it does
  not enumerate users and accepts only a full Nigerian number.
  200: { allowed, call_type: "pstn" | "app_to_app",
         destination?: string, reason?: "cli_not_verified" |
         "pstn_balance_exhausted", pstn_minutes_remaining }
  Registered target → app_to_app, allowed even when the caller is unverified
  or has zero PSTN minutes. The target's Telnyx SIP username is provisioned and
  returned only by POST /voice/token, keeping this GET lookup side-effect free.
  Non-registered target → PSTN, requiring verified_cli and positive balance.

POST   /voice/token
  Auth required
  Body: { to_number: string }
  200: { token: string, sip_username: string, expires_at,
         call_type: "pstn" | "app_to_app", destination: string }
  Short-lived Telnyx WebRTC credential for the client SDK
  (cross-platform — same endpoint serves iOS and Android)
  Each user has a distinct Telnyx telephony credential. The app requests a
  token only when starting a call and refreshes before `expires_at`.
  403 cli_not_verified: PSTN only; app-to-app remains allowed
  409 pstn_balance_exhausted: PSTN only; app-to-app remains allowed

POST   /webhooks/telnyx/call-events
  Telnyx-signed webhook (Call Control API), not user-facing
  Headers: telnyx-timestamp, telnyx-signature-ed25519
  Body: Telnyx Call Control event payload (call initiated,
  answered, hangup, etc.)
  Signature: base64 Ed25519 over `{timestamp}|{raw_request_body}` using the
  account public key, with a 5-minute replay window. This follows the existing
  reject-before-parse signed-webhook pattern but not Paystack's HMAC algorithm.
  401 invalid_webhook_signature: missing, malformed, stale, or invalid signature
  400 invalid_webhook_payload: authentic signature but malformed event envelope
  200: on the client call.initiated event, looks up the SIP credential owner,
  requires verified_cli + a positive balance for PSTN, and creates the outbound
  leg with `from` set to that user's verified Nigerian number and
  `time_limit_secs` capped to the current balance; bridges on call.answered.
  On call.hangup, writes one call_log keyed by Telnyx `call_leg_id` and deducts
  duration from the locked active package row. Duplicate events are no-ops and
  the balance is clamped at zero.

GET    /me/calls
  Auth required
  Query: ?limit=20
  200: { calls: [{ id, call_type, to_number?, duration_seconds,
          pstn_minutes_charged, started_at }] }
```

**CLI-verification amendment (AC-14.1/AC-14.10/AC-14.11, data-model.md
§6.40):** the `VerifiedCallerIdentity` state machine replaces the retired
`verified_cli` login-OTP shortcut. `POST /voice/token` and
`GET /voice/eligibility` now require an `active` `VerifiedCallerIdentity`
row for PSTN, not `users.verified_cli` (unchanged for `app_to_app`).

```
POST   /voice/cli/verify
  Auth required
  Body: { phone_number: string }
  201: VerifiedCallerIdentity (id, phone_number, status: "phone_verification_pending",
       phone_verification_status, consent_version, consent_at, created_at, updated_at)
  Starts Telnyx Verified Numbers phone-possession proof for any Nigerian
  number, independent of the account's login number (AC-14.10). Subject to
  a per-user sliding-window rate limit.
  400 invalid_phone_number
  429 cli_verification_rate_limited
  503 phone_verification_unavailable

POST   /voice/cli/{identity_id}/confirm
  Auth required
  Body: { code: string }
  200: VerifiedCallerIdentity, status advances to "consent_required"
       (or "identity_verification_pending" if NIN_VERIFICATION_ENABLED,
       disabled by default -- see verified-cli-scoping.md §4)
  Subject to a per-identity attempt lockout on top of the phone-number rate
  limit above -- distinct from it, since this guards the code guess itself,
  not how many codes get issued (data-model.md §6.40).
  400 verification_code_invalid | invalid_state
  404 caller_identity_not_found
  429 cli_verification_rate_limited (too many wrong codes against this
      identity_id; locked out for CLI_VERIFICATION_CONFIRM_LOCKOUT_SECONDS)

POST   /voice/cli/{identity_id}/consent
  Auth required
  Body: { consent_version: string, device_session_id?: string }
  200: VerifiedCallerIdentity, status: "active"
  Records a versioned, revocable CallerIdConsent row (IP address taken
  from the request, not the body). Activating a new number automatically
  revokes any prior `active` identity for the same user -- at most one
  active CLI per user (data-model.md §6.40's partial unique index).
  409 invalid_state | number_already_verified_elsewhere (the number is
      already `active` on a different account)

POST   /voice/cli/revoke
  Auth required
  204: no body
  AC-14.11: immediately prevents new PSTN calls; does not force-terminate
  an in-flight call.
  404 no_active_caller_id

POST   /voice/cli/lost-sim
  Auth required
  204: no body
  Same effect as /voice/cli/revoke, recorded with revocation_reason
  "lost_sim" for audit purposes.

GET    /voice/cli/status
  Auth required
  200: VerifiedCallerIdentity | null
  Returns the current `active` identity, or the most recent attempt if
  none is active.
```

---

## 7.6 Check-in & SOS

```
POST   /checkins
  Auth required
  Body: { client_generated_id: uuid, timestamp: iso8601,
          latitude?: float, longitude?: float }
  200: { id, received_at }
  Idempotent on client_generated_id — safe to retry
  409: checkin_id_conflict (UUID already belongs to another pilgrim)
  429: checkin_rate_limited (a different check-in was accepted in the last 15 min)

POST   /sos
  Auth required
  Body: { client_generated_id: uuid, timestamp: iso8601,
          latitude?: float, longitude?: float }
  200: { id, status: "active" }
  Idempotent on client_generated_id

POST   /sos/{id}/cancel
  Auth required
  200: { status: "cancelled" }

GET    /me/checkins
  Auth required
  Query: ?limit=10
  200: { checkins: [{ id, timestamp, latitude?, longitude? }] }

GET    /webhooks/meta/whatsapp
  Meta subscription verification; validates hub.verify_token and echoes
  hub.challenge as text for hub.mode=subscribe

POST   /webhooks/meta/whatsapp
  Meta WhatsApp delivery-status webhook — shared by check-in (AC-15.10) and
  SOS family (AC-22.3); a wamid uniquely correlates to at most one of the
  two notification tables, so one signed endpoint checks both.
  Verifies X-Hub-Signature-256 (HMAC SHA256 of the raw body using the Meta app
  secret) before parsing. A delivered `wamid` suppresses the scheduled SMS
  fallback. Missing/malformed signatures return 401 invalid_webhook_signature;
  authentic malformed JSON returns 400 invalid_webhook_payload.
  200: { processed: int }
```

---

## 7.7 HTO Dashboard — Manifests

```
POST   /hto/manifests
  HTO auth required
  Body: { name?: string }
  201: { manifest_id, status: "draft" }

POST   /hto/manifests/{id}/upload
  HTO auth required
  Body: multipart CSV file (`file`), UTF-8, maximum 500 data rows
  Required headers: first_name, last_name, phone_number
  Optional headers: passport_number, seat_number
  200: { total_rows, valid_rows, invalid_rows: [{ row_number,
          reason }], preview: [{ id, row_number, first_name,
          last_name, phone_number, passport_number?, seat_number?,
          validation_status: "valid"|"duplicate_warning", warning? }] }
  Duplicate phone numbers remain in preview with duplicate_warning;
  malformed rows remain staged only until confirmation.
  400: malformed_csv | missing_required_columns | row_limit_exceeded
  415: csv_required

POST   /hto/manifests/{id}/confirm
  HTO auth required
  Removes invalid staged rows and retains valid/duplicate-warning rows.
  200: { status: "validated", pilgrim_count: int }
  400: no_valid_rows
  409: manifest_already_confirmed

POST   /hto/manifests/{id}/group
  HTO auth required
  Body: { manifest_pilgrim_ids: [uuid], group_size: int }
  Groups selected (unordered) rows under a shared family_group_id
  for a Family-tier purchase (data-model.md §6.4)
  200: { family_group_id: uuid }

PUT    /hto/manifests/{id}/group/{group_id}
  HTO auth required
  Body and response: same as POST; replaces the complete unordered group

DELETE /hto/manifests/{id}/group/{group_id}
  HTO auth required
  204: removes the grouping while leaving pilgrims unordered

GET    /hto/pricing-tiers
  HTO auth required
  200: { tiers: [{ id, name, retail_price_ngn, wholesale_price_ngn,
          estimated_margin_ngn, is_group_tier, min_group_size?,
          max_group_size? }] }

POST   /hto/manifests/{id}/order
  HTO auth required
  Body: { pricing_tier_id: string, manifest_pilgrim_ids: [uuid] }
  Explicit pilgrim selection required — a manifest can have
  multiple orders across different tiers/groupings
  (data-model.md §6.5). manifest_pilgrim_ids must all currently
  have manifest_order_id = NULL.
  200: { manifest_order_id, total_ngn, invoice_url }
  400: invalid_pilgrim_selection | family_group_required |
       complete_family_group_required | individual_pilgrims_required
  409: { error: "pilgrims_already_ordered",
         details: { pilgrim_ids: [uuid] } }

GET    /hto/manifests/{id}/order/{order_id}
  HTO auth required
  200: { id, tier_name, pilgrim_count, wholesale_price_ngn,
         total_ngn, status, invoice_url, payment_confirmed_at? }

GET    /hto/manifests/{id}/order/{order_id}/invoice
  HTO auth required; ownership is checked against both manifest and order
  200: application/pdf

GET    /hto/manifests/{id}/orders
  HTO auth required
  200: { orders: [{ id, tier_name, pilgrim_count, total_ngn,
          status }] }

GET    /hto/manifests/{id}/unordered-pilgrims
  HTO auth required
  200: { pilgrims: [{ id, name, phone_number, family_group_id? }] }
  Powers the selection pool for both the Group and Order screens

GET    /hto/manifests
  HTO auth required
  200: { manifests: [{ id, name, status, valid_rows,
          created_at }] }
```

---

## 7.8 HTO Dashboard — Pilgrim Monitoring

```
GET    /hto/pilgrims
  HTO auth required
  Query: ?manifest_id= (optional — omitted, this aggregates across
         every manifest the calling organization owns, which is
         what the cross-manifest HTO Home roster (frontend-
         dashboard.md §9.3 Screen 4, data-model.md §6.38) calls
         with no filter; risk-sort AC-18.1, amber-highlight
         AC-18.3, and search AC-18.7 are all implemented
         client-side against this same full-list response, not as
         new server query params — a per-manifest or per-org
         roster is small enough that server-side pagination/sort
         isn't warranted yet)
  200: { pilgrims: [{ id, name, phone_number, manifest_id,
          manifest_name?, tier, esim_status, last_checkin_at?,
          sos_status, activation_status }] }

GET    /hto/pilgrims/{id}
  HTO auth required
  200: { ...full detail including checkin history }

GET    /hto/sos-alerts
  HTO auth required
  Query: ?status=active
  200: { alerts: [{ id, pilgrim_name, pilgrim_phone, timestamp,
          latitude?, longitude?, status }] }

POST   /hto/sos-alerts/{id}/resolve
  HTO auth required
  200: { status: "resolved" }
  409: sos_already_cancelled (a pilgrim already cancelled this alert)
  A resolved alert's still-pending/failed trigger-event notification rows
  are never sent or retried again (data-model.md §6.26).

POST   /hto/push-subscriptions
  HTO auth required
  Body: { fcm_token: string }
  204
  Associates the operator's browser FCM registration token with that
  organization's own SOS push topic (hto-{organization_id}) via Firebase's
  Instance ID API, server-side — a browser cannot subscribe itself
  directly, it can only obtain the token from Firebase's client SDK.
  503: push_subscription_failed (Firebase unavailable or misconfigured)

GET    /hto/reports/provisioning.csv
  HTO auth required
  Query: ?manifest_id= (optional; omitted = all of the operator's
         manifests) &date_from=&date_to= (optional, YYYY-MM-DD,
         filtered on purchase_date)
  200: text/csv, Content-Disposition: attachment
       Columns: name, phone, tier, purchase_date, esim_status,
       check_in_count, sos_events (AC-20.2, in this order)
       Generated synchronously (AC-20.4: measured under 30s at 500
       rows in real testing — see api-spec.md §7.21, no async/job_id
       path needed). Only rows whose manifest_order has reached
       `provisioned` are included (data-model.md §6.14).
  See §7.21 for the full amendment, including a pre-existing spec
  discrepancy this replaces.
```

---

## 7.9 Webhooks (Inbound, external providers)

```
POST   /webhooks/paystack
  Paystack-signed (HMAC SHA512 header verification)
  Handles: charge.success
  Idempotent on transaction.processor_reference (prd.md §5.3;
  data-model.md §6.7 — field renamed from paystack_reference)
  200: { processed: true|false } (`false` for duplicates and
       non-success events, so processor retries stop cleanly)
  401: { error: "invalid_webhook_signature" }

POST   /webhooks/flutterwave
  Flutterwave-signed (verif-hash header verification)
  Handles: charge.completed
  Same idempotency pattern as the Paystack webhook above, on
  transaction.processor_reference. Normally this follows a
  Flutterwave fallback checkout; if the primary timed out after
  accepting the same generated reference, the first valid signed
  success webhook from either processor wins and records the actual
  processor without provisioning twice.
  Same response/error contract as Paystack. Both routes activate
  the pending package synchronously before returning, then dispatch
  the receipt with a durable retry checkpoint (data-model.md §6.18).

POST   /webhooks/telnyx/call-events  (see §7.5)

POST   /webhooks/whatsapp/status
  Meta-signed
  Delivery status callbacks for outbound WhatsApp messages —
  feeds sos_notifications.status (data-model.md §6.2)

POST   /webhooks/otp/termii
  Termii-signed delivery report (`X-Termii-Signature`, HMAC-SHA512)
  Marks the correlated OTP delivery as confirmed. Returns 200 for
  valid reports, including non-delivered terminal states; invalid
  signatures return 401. This is an internal provider callback and
  does not expose a vendor-specific shape to app clients.
```

---

## 7.10 Admin

```
GET    /admin/hto-operators
  Admin auth required
  Query: ?status=pending|approved|rejected
  200: { operators: [{ id, business_name, operator_name, email,
          phone_number, nahcon_licence_number, email_verified,
          approval_status, created_at }] }

POST   /admin/hto-operators/{id}/approve
  Admin auth required
  200: { approval_status: "approved" }
  Triggers operator approval notifications via email + WhatsApp

POST   /admin/hto-operators/{id}/reject
  Admin auth required
  Body: { reason: string }  (reject only)
  200: { approval_status: "rejected" }

GET    /admin/manifest-orders
  Admin auth required
  Query: ?status=awaiting_payment&search=
  200: { orders: [{ id, hto_business_name, manifest_name,
          pilgrim_count, total_ngn, invoice_url, days_pending }] }

GET    /admin/manifest-orders/{id}/invoice
  Admin auth required
  200: application/pdf

POST   /admin/manifest-orders/{id}/confirm-payment
  Admin auth required
  200: { status: "provisioning" }
  Idempotently records manual payment and triggers the background
  provisioning job (data-model.md §6.14)

GET    /admin/pricing-tiers
  Admin auth required
  200: { tiers: [{ id, name, ngn_price, is_group_tier }] }

PATCH  /admin/pricing-tiers/{id}
  Admin auth required
  Body: { ngn_price: number }  (> 0)
  200: { id, name, old_ngn_price, new_ngn_price, percent_change,
          changed_at }
  Writes a `pricing_tier_price_changes` audit row (admin, old
  value, new value, timestamp — AC-26.4); the new price is live
  immediately for subsequent reads (prd.md §5.9/US-26)

GET    /admin/sos-notifications/failed
  200: { notifications: [{ id, pilgrim_name, channel,
          failure_reason, sos_timestamp, retry_count }] }

POST   /admin/sos-notifications/{id}/retry
POST   /admin/sos-notifications/retry-bulk
  Body: { notification_ids: [uuid] }

GET    /admin/device-compatibility-log
  Admin auth required
  Query: ?esim_supported=false&platform=ios
  200: { entries: [{ id, device_model, platform, os_version,
          esim_supported, checked_at }] }
  Used to build the "known incompatible devices" list. Scoped to
  device_compatibility_log rows with event_type=compatibility_check
  only — issuance_attempt rows (data-model.md §6.19) share the same
  table but populate a disjoint set of fields (aggregator,
  attempt_succeeded, no device_model/platform/esim_supported) and
  are not returned here.

POST   /admin/packages/{id}/cancel
  Admin auth required
  200: { id, status: "cancelled" }
  404: package_not_found
  AC-25.3/25.4 (see data-model.md §6.30/§6.31): sets the package's
  status to `cancelled` and writes an `audit_log` row
  (`package_cancelled_by_admin`). Cancel-only — no balance
  reversal, chain re-linking, or payment refund/credit; calling it
  on an already-cancelled package is a no-op (idempotent, no
  duplicate audit row). Lets an admin undo one side of a mistaken
  duplicate purchase; see §7.13 for why this is a narrow exception
  rather than a reopening of "manual package editing."
```

---

## 7.11 Rate Limiting

| Endpoint group | Limit |
|---|---|
| `/auth/otp/request` | 3 per phone number per hour |
| `/auth/pin/verify` | 5 attempts, then 30-min lock |
| `/checkins` | 1 per 15 min per user |
| `/sos` | No limit |
| All other authenticated endpoints | 100 req/min per user |
| Public endpoints (`/pricing/tiers`) | 60 req/min per IP |

## 7.12 Error Response Shape

Standard across all endpoints:

```json
{
  "error": "machine_readable_code",
  "message": "Human-readable explanation",
  "details": {}
}
```

---

## 7.13 Admin UI Scope

The admin endpoints above are surfaced through 5 bare-bones
screens in the shared HTO/Admin Next.js dashboard (not a raw API
tool) — see frontend-dashboard.md §9.1, Screens 13–18:

1. **HTO Operator Approvals** — `/admin/hto-operators/*`
2. **Manifest Payment Confirmation** — `/admin/manifest-orders/*`
   (highest-traffic admin screen pre-Hajj-season; needs
   search/filter by HTO name from day one)
3. **Failed Notification Queue** — `/admin/sos-notifications/*`
   (includes bulk retry, given a systemic outage could produce
   many failed rows at once)
4. **Device Compatibility Log** — `/admin/device-compatibility-log`
   (read-only, now filterable by platform)
5. **Naira Pricing Management** — `/admin/pricing-tiers/*`
   (manual, on-demand price updates per prd.md §5.9/US-26 — no
   live FX API dependency, no scheduled job)

Auth: `admin_users` table with role-based route guards in Next.js
middleware, same JWT-scope pattern (`aud: admin`) as the HTO
dashboard's `aud: hto_dashboard` distinction — both dashboards
share one Next.js codebase with role-conditional routing.

Explicitly not in the admin UI for MVP: user search/lookup, manual
package editing, refund processing, analytics dashboards. Anything
outside these four screens is a direct database action for MVP,
acceptable given expected pilot volume.

`POST /admin/packages/{id}/cancel` (§7.10, added for US-25 AC-25.3)
is a narrow, deliberate exception to "no manual package editing":
it can only flip a package to `cancelled`, nothing else about a
package is editable through it. It exists because chaining
(data-model.md §6.30) means a mistaken duplicate purchase is no
longer silently blocked — an admin needs a way to undo one side of
it. It does not reverse balance, re-link a chain, or touch
payment/refund state, so it doesn't reopen the refund-processing
exclusion above; automatic reversal remains future work tied to
the payment-abstraction refund capability in
scaling-infrastructure.md.

---

## 7.14 Amendment — US-01 OTP Delivery Failover Contract

US-01's provider failover requires a delivery-confirmation input,
not merely confirmation that Termii accepted the send request. The
Termii delivery-report webhook above is therefore part of the OTP
provider abstraction: its `message_id` is correlated to short-lived
Redis challenge state and never stored on the pilgrim account.

`POST /auth/otp/request` now documents the already-required
`account_exists` result (AC-01.7) and the total-provider-outage result
from PRD §5.1. Neither response leaks which provider was attempted.

---

## 7.15 Amendment — US-02 PIN Recovery Contract

AC-02.4 requires OTP recovery to remain available even while PIN
verification is locked. The dedicated recovery request route therefore
reuses the provider-agnostic OTP service while explicitly allowing an
existing account; ordinary signup requests continue returning
`account_exists` per AC-01.7. Successful recovery clears only the PIN
failure counters, issues a normal authenticated session, and requires
the pilgrim to choose a replacement PIN through the existing PIN-set
route.

---

## 7.16 Amendment — US-04 HTO Registration and Approval Contract

US-04 makes email verification and manual DamDam-admin approval
independent activation gates. An operator therefore receives an
`email_not_verified` response until the signed 24-hour verification
link is used, then `pending_approval` until an admin reviews the stored
NAHCON licence number. The licence is displayed to the admin exactly
as submitted and is not sent to a programmatic validation provider
for MVP.

The HTO approvals list is added so the specified Admin Screen 14 can
review pending registrations without direct database access. Approval
is admin-authenticated and dispatches both Resend email and WhatsApp
Business notifications through internal provider abstractions; vendor
response shapes do not leak into the API contract.

---

## 7.17 Amendment — Organization-Backed HTO Identity

The HTO authentication and admin-review endpoints are now backed by the
generic `organizations` entity described in `data-model.md` §6.11. US-04
registrations always create an organization with `org_type = hto_operator`;
enterprise and government values are reserved and are not accepted by the HTO
login or approval flow.

This is deliberately not a public contract change. The existing `/auth/hto/*`
and `/admin/hto-operators/*` paths, request and response field names, status
codes, JWT audience, and error codes remain unchanged so current dashboard
clients and all US-04 acceptance criteria continue to work without migration.

---

## 7.18 Amendment — US-03 Family Contact Nomination Delivery

`POST /me/family-contact` and `PATCH /me/family-contact` accept the same local
Nigerian mobile-number format as pilgrim signup, persist it in E.164 form, and
derive ownership exclusively from the authenticated pilgrim access token.
There is no family-contact confirmation or authentication flow.

The Meta WhatsApp template is dispatched through the internal notification
abstraction after the nomination is committed. Successful delivery sets
`notified_of_nomination = true`. If Meta is unavailable, the API returns
`notification_unavailable` while retaining the contact with the flag false;
PATCHing the same number retries the missing notification. Changing the number
resets the flag and notifies the new contact, while name-only edits do not send
duplicate messages. A second POST returns `family_contact_exists`; clients use
PATCH for AC-03.3 updates.

---

## 7.19 Amendment — US-07 Pilgrim Activation Contract

`GET /activation/{activation_code}` is deliberately unauthenticated — Flow B
in `frontend-mobile.md` §8.2 opens straight to the Activation Code Entry
screen from a deep link, before the pilgrim has signed in at all, and needs
enough to reassure them (their HTO's name, the tier) without waiting on
OTP/PIN first. It never returns pilgrim-identifying fields (name, phone,
passport) — only what an HTO operator and tier name reveal, which is no more
sensitive than what the WhatsApp message itself already said (AC-07.2). An
unknown code 404s; a known-but-already-used-or-expired code still 200s with
`valid: false` and a `reason`, so the client can show a specific message
("already used" vs. a hard error) rather than treating every non-2xx the same
way.

`POST /me/activation/redeem` is the single endpoint behind both AC-07.4 and
AC-07.5 — the backend does not distinguish "new" from "existing" pilgrim.
Both are just an authenticated pilgrim with a code: a new pilgrim gets there
by completing OTP + PIN first (the account now exists, the access token is
already issued), an existing pilgrim gets there already signed in. "OTP → PIN
→ package auto-attached" (AC-07.4) describes client-side sequencing, not a
different server contract — the mobile client calls redeem once it has both
a token and the code, regardless of which path produced the token.

Redemption enforces that the authenticated pilgrim's phone number matches the
`manifest_pilgrims` row the code was issued for (both E.164) — a code
delivered to one WhatsApp number should not be redeemable by a different
account, even if that account somehow obtains the code string. This isn't a
documented acceptance criterion but follows directly from AC-07.1's delivery
model; see `data-model.md` §6.15.

There is no endpoint for *generating* an activation code here — that's
`POST /admin/manifest-orders/{order_id}/confirm-payment`'s job (§7.10,
`prd.md` §5.2's "provisioning" step, `data-model.md` §6.14), which sets
`activation_code`/`activation_code_expires_at` per pilgrim once payment is
confirmed. This endpoint only redeems what that flow already produced —
`ActivationService.redeem` reads the tier via
`manifest_pilgrims.manifest_order_id → manifest_orders.pricing_tier_id`, not
a denormalized copy on `manifest_pilgrims` itself.

---

## 7.20 Amendment — US-17 Package Status Snapshot Totals

US-17 review found that `GET /packages/{id}/status` exposed only remaining
data and PSTN minutes even though AC-17.3 requires the Home screen to compare
data remaining with the amount purchased. A client that first observed an
already-consumed package could not reconstruct that denominator correctly;
treating the first observed remainder as 100% produced false healthy states.

The response now includes `data_gb_total` and `pstn_minutes_total`, using the
existing immutable purchase-time snapshot columns on `packages` documented in
`data-model.md` §6.3/§6.29. No new table or column is introduced. Data warning
state is computed as `data_gb_remaining / data_gb_total < 20%`; voice warning
state remains the separate absolute rule `pstn_minutes_remaining < 5` from
AC-17.3. Both reach the red exhausted state at zero.

---

## 7.21 Amendment — US-20 HTO Provisioning Report

**Supersedes a pre-existing spec discrepancy, flagged explicitly rather
than silently overwritten:** §7.8 previously sketched
`GET /hto/manifests/{id}/report?format=csv` as a placeholder, with a
mandatory manifest in the path and an async 202/`job_id` escape hatch
for large manifests. That shape predates this implementation and was
never referenced anywhere else in `/docs` (checked: not in
`testing-qa.md`, `data-model.md`, or `frontend-dashboard.md`) or built
against. It doesn't fit AC-20.3 as written — "filterable by manifest
**and date range**" reads as an optional filter over a
cross-manifest report, not a report that only ever exists scoped to
one manifest by URL. The real endpoint is
`GET /hto/reports/provisioning.csv`, with `manifest_id` as an
*optional* query parameter (omitted = every one of the operator's
manifests) alongside `date_from`/`date_to`. The async/`job_id` path is
dropped: AC-20.4's own 500-row/30s ceiling was measured for real (not
assumed) at ~0.1s server-side generation time against a real Postgres
database (`tests/test_provisioning_report_performance_postgres.py`),
so a synchronous response comfortably clears the bar with no queue
infrastructure needed.

**Row scope:** a pilgrim only appears once their `manifest_order` has
reached `ManifestOrderStatus.PROVISIONED` — `data-model.md` §6.14
defines that status as "every selected pilgrim has a delivered
activation link," i.e. genuinely provisioned. Pilgrims still
`awaiting_payment`/`paid`/`provisioning` are excluded; this is a
*provisioning* report, not a manifest roster (that's already
`GET /hto/pilgrims`, §7.8).

**"Purchase date" (AC-20.2) and the date-range filter (AC-20.3):**
`manifest_orders.payment_confirmed_at` — the only per-pilgrim date this
report has, since HTO packages are purchased at the order level, not
per pilgrim (`data-model.md` §6.14). The date-range filter applies to
this field.

**Check-in count / SOS events (AC-20.2):** lifetime totals for the
pilgrim's linked user account, not scoped to the date-range filter —
a check-in the week after a June-dated purchase still counts toward
that pilgrim's row even if the report itself is filtered to June.
eSIM status reuses the exact same rank/precedence logic as
`GET /hto/pilgrims` (§7.8, `app/esim/service.py`
`HtoPilgrimService.list_pilgrims`) so the two surfaces never disagree
about the same pilgrim's status.

**Cross-tenant isolation:** identical pattern to `GET /hto/pilgrims` —
scoped at the query level via `Manifest.organization_id`, not at the
UI layer; verified with a negative test
(`test_cross_tenant_isolation_one_hto_cannot_see_another_hto_report_data`)
that one operator cannot pull another's rows even by guessing the
other's `manifest_id` directly in the query string.

**Frontend doc gap, flagged not guessed past:** `frontend-dashboard.md`
lists "Reports" as Screen 12 in the §9.1 inventory but had zero
per-screen specification — no data/elements/states section, the same
category of gap `frontend-mobile.md`'s Screen 17 had before US-11. A
minimal per-screen spec has been added to `frontend-dashboard.md` §9.3
covering the assumptions made (manifest selector, date-range picker,
"Download CSV" button, loading state for the generation window).

---

## 7.22 Amendment — US-13 Destination-Keyed Arrival Geofence

`GET /packages/{id}/geofence` adds the package-owned configuration read used
before Android geofence registration. It follows the existing package-status
authorization contract: authentication is required, another user's package is
indistinguishable from a missing package (`package_not_found`, 404), and the
server derives the destination from `packages.destination_country` rather than
trusting a client-supplied country. The response contains `latitude`,
`longitude`, `radius_meters`, and a stable `request_id` for the native geofence.

Only SA is configured for MVP, using US-13's existing Jeddah values. An
unconfigured destination returns `destination_geofence_not_configured` (404),
with no silent fallback to SA. iOS native geofencing remains a pre-existing
platform-completeness gap and is explicitly outside this destination-
abstraction amendment; AC-13.7's permission-free date banner remains the
reliable cross-platform trigger.

---

## 7.23 Amendment — Dependency-Aware Health Contract

`GET /health` is now the deployment and monitoring readiness contract. It
executes a real `SELECT 1` through the configured SQLAlchemy session factory and
a real Redis `PING`; it returns 200 only when both succeed and otherwise returns
503 with the status of each dependency. It exposes no connection strings or
exception details.

`GET /health/live` is the separate cheap process-liveness contract. It returns
200 whenever FastAPI can serve the request and deliberately does not probe
Postgres or Redis. This separation prevents container/process diagnostics from
conflating a dependency outage with a crashed API process while ensuring deploy
gates cannot accept the old liveness-only false positive.

---

## 7.24 Amendment — English/French Locale Contract

Authentication and pre-account notification requests accept `locale: "en" |
"fr"` with a backward-compatible English default. OTP verification persists the
choice and returns it in `user.locale`; OTP recovery updates an existing user's
explicit choice. HTO registration persists the same field on the organization,
and HTO login returns it under `operator.locale`.

Family-contact create/update accepts the recipient's locale and returns it with
the contact. Locale is never inferred from destination or phone country.
First-party clients must continue treating stable `error` codes as the primary
display contract; localized backend `message` fallbacks and outbound templates
are specified separately by the i18n notification amendment.

---

## 7.25 Amendment — Locale-Aware Responses and Outbound Notifications

First-party clients send `Accept-Language: en|fr` on requests where no explicit
body locale is available. The API resolves any `fr-*` preference to `fr`; all
other or missing values fall back to `en`. The response shape and status code
contract do not change: `error` remains the stable machine code, while
`message` and serialized validator descriptions are rendered in the resolved
language. Signup/recovery success messages use the explicit request locale,
and authenticated recipient messages use the persisted locale.

Outbound content is rendered from a domain event, recipient locale, and
structured variables before it reaches Resend, Meta, Termii, Twilio Verify, or
Firebase. Email subjects/bodies, OTP copy, check-in/SOS fallback SMS, and SOS
push copy have English and French variants. Meta template dispatch selects both
an approved template name and language code. Each existing
`WHATSAPP_*_TEMPLATE` setting therefore has an optional `_FR` override; when
the override is empty, the same Meta template name is requested with language
code `fr`. French templates must be approved in Meta before production rollout.

Recipient selection is explicit: organization locale for operator
email/WhatsApp/push, family-contact locale for family WhatsApp/SMS, user locale
for receipts and eSIM-ready messages, and manifest-pilgrim locale for
pre-account activation. Verification and activation links include a
non-authoritative `lang` hint; the client still permits the recipient to change
language.

---

## 7.26 Amendment — Product Reset Supersedes the Hajj API Scope

**Recorded 8 September 2026 by build chunk 01. Registered story: US-27.**
Documentation only — no endpoint, schema or `api-spec.yaml` change here, so the
committed spec and FastAPI's generated OpenAPI output remain in sync and the CI
drift check is unaffected.

`prd.md` §10 resets the product. Read every section above against
[`implementation/SCOPE-DISPOSITION.md`](./implementation/SCOPE-DISPOSITION.md).

- SOS and family-contact endpoints are scheduled for retirement in chunk 04.
  Remaining check-in/welfare endpoints follow the proposed-default disposition in
  `implementation/DECISIONS.md`. Handle old clients/jobs and applicable tests
  explicitly; a spec amendment does not mean an endpoint has already disappeared.
- Verified caller-ID endpoints describe **deferred** scope.
- HTO-shaped organization and manifest endpoints are **generalized** into
  organization, membership, people-import and bulk-allocation contracts by
  chunks 07, 22 and 23.
- NGN-only payment shapes are **generalized** into multi-currency contracts by
  chunks 12 and 13.

Contracts added by later chunks keep the existing convention: the API stays
vendor-agnostic, no processor- or carrier-specific shape leaks into it, and a
new endpoint is added here before it is implemented. New money fields carry an
explicit ISO currency. Payment, provisioning, installation, activation and
connectivity remain distinct states in every response — a paid order may be
pending provisioning, and installation does not prove network attachment.

## 7.27 Amendment — Consistent Token Validation and Atomic Refresh

**Recorded 8 September 2026 during independent chunk 02 review (US-42).**

Consumer access/refresh tokens, organization access tokens and organization
email-verification tokens validate `exp`, and present `iat`/`nbf` claims, against
the application clock. Production uses UTC wall-clock time. Expiry is exclusive:
`exp <= now` is invalid; future `iat`/`nbf` and malformed/nonfinite dates are
authentication errors. Signature, audience and token-purpose checks remain.

`POST /auth/token/refresh` locks the persisted token row in its transaction.
Concurrent requests with the same token may issue only one replacement pair;
the later request sees the revocation and returns `invalid_refresh_token` through
the existing error contract. The stored token's ownership, expiry, hash and
revocation state remain authoritative alongside its signed claims. Request and
response schemas, token lifetimes and the OpenAPI contract are unchanged.

## 7.28 Amendment — Retired Endpoints Answer 410, Not Silence

**Recorded 9 September 2026 by build chunk 04, subchunk 04B (US-30, AC-30.1).**

The check-in, SOS, family-contact and emergency-contact endpoints are withdrawn
under [SCOPE-DISPOSITION.md](implementation/SCOPE-DISPOSITION.md). Their routes
stay registered so the refusal can be explicit:

```
HTTP/1.1 410 Gone
{"error": "feature_retired",
 "message": "<localized>",
 "details": {"feature": "sos", "upgrade_required": true}}
```

`410` rather than `404`: the feature is gone deliberately, and a client must not
read the refusal as a routing fault worth retrying. `410` rather than a success
envelope: the original defect was that a client could be told an SOS alert had
been raised when no operator would ever see it. `details.feature` is one of
`checkins`, `sos`, `family_contacts`, `emergency_contact`, and clients should
key an upgrade prompt on `error`, not on the message text, which is localized.

Retired: `POST /v1/checkins`, `GET /v1/me/checkins`,
`GET|POST /v1/webhooks/meta/whatsapp`, `POST /v1/sos`,
`POST /v1/sos/{alert_id}/cancel`, `GET /v1/hto/sos-alerts`,
`POST /v1/hto/sos-alerts/{alert_id}/resolve`, `POST /v1/hto/push-subscriptions`,
`GET /v1/admin/sos-notifications/failed`,
`POST /v1/admin/sos-notifications/retry-bulk`,
`POST /v1/admin/sos-notifications/{notification_id}/retry`,
`POST|PATCH /v1/me/family-contact` and `GET /v1/me/emergency-contact`.

The retired endpoints no longer require authentication. There is nothing behind
them to protect, and a caller should be told the feature is gone rather than
that their credentials are wrong.

Unchanged and explicitly retained: `DELETE /v1/me/account`,
`PUT /v1/me/device-token`, and every authentication, order, payment, package and
eSIM endpoint. `docs/api-spec.yaml` is regenerated from the application by
`apps/api/scripts/export_api_spec.py`; CI fails on drift.

## 7.29 Amendment — Arrival Geofencing and the Welfare Roster Fields

**Recorded 9 September 2026 by build chunk 04, subchunk 04C (US-30).**

`GET /v1/packages/{package_id}/geofence` joins the retired set from §7.28 and
answers `410` with `details.feature` of `arrival_geofence`. The
`destination_geofences` table and its rows are retained.

`GET /v1/hto/pilgrims` no longer returns `last_checkin_at` or `sos_status`. This
is a **breaking response change** for any operator client reading those fields;
the only such client is the DamDam dashboard, which is updated in the same
change. The removal is required rather than cosmetic — serving the fields is
itself the welfare tracking that
[SCOPE-DISPOSITION.md](implementation/SCOPE-DISPOSITION.md) forbids retaining.
Every other field on the roster is unchanged.

## 7.30 Amendment — App Voice Tokens and CLI Verification Retire

**Recorded 9 September 2026 by build chunk 04, subchunk 04D (US-30).**

`POST /v1/voice/token` answers `410` with `details.feature` of `app_voice`.
WebRTC/SIP credentials are not the launch calling mechanism; the native dialer
on the carrier eSIM is.

`POST /v1/voice/cli/verify`, `POST /v1/voice/cli/{identity_id}/confirm`,
`POST /v1/voice/cli/{identity_id}/consent`, `POST /v1/voice/cli/revoke`,
`POST /v1/voice/cli/lost-sim` and `GET /v1/voice/cli/status` answer `410` with
`details.feature` of `verified_cli`. External verified caller ID is deferred
under D2, with a carrier-assigned number as the outbound identity.

`GET /v1/voice/eligibility` **no longer returns `cli_not_verified`**. That gate
was a launch dependency on a deferred feature: with enrolment retired, nobody
could ever satisfy it, so every user would have been reported permanently
ineligible to call. Remaining-minutes remains the only reason.

Retained: `GET /v1/voice/eligibility`, `POST /v1/webhooks/telnyx/call-events`
and `GET /v1/me/calls`, with the `call_logs`, `voice_credentials`,
`verified_caller_identities` and `caller_id_consents` tables and their rows.
Call history is financial history.

**The call-event pipeline is now unreachable in production and chunk 15 owns
it.** `_handle_initiated` bridges a WebRTC leg to PSTN using a SIP credential
that only `POST /voice/token` ever provisioned and a verified caller identity
nobody can obtain. It is left in place, with its tests, as the raw material for
the carrier-voice model rather than redesigned here.

## 7.31 Amendment — No Pre-Verification Account Enumeration (US-29)

**Recorded 9 September 2026 by build chunk 06**, on the founder decision of the
same date.

### Withdrawn

`POST /v1/auth/otp/request` no longer returns these pre-verification signals:

| Code | Status | Was returned when |
|---|---|---|
| `account_exists` | 409 | the number already had an account |
| `account_not_found` | 404 | PIN recovery was requested for an unknown number |

`account_exists` is removed. `account_not_found` is no longer returned by a
request endpoint; legacy PIN recovery may return it only after a correct OTP has
proved control of the phone number. The old request-time behavior let an
unauthenticated caller determine whether any given phone number had an account.

### Current contract

`POST /v1/auth/otp/request` returns **200** with the same body whether or not the
number is registered, and dispatches a code either way.

`POST /v1/auth/otp/verify` continues to return `is_new_user`, which is where a
client learns whether to route to signup or login. That value is only reachable
by someone who has received and submitted the code, so it is not an oracle.
`POST /v1/auth/pin/recovery/verify` returns `account_not_found` only after the
same proof and never creates a new account through a recovery endpoint.

### Preserved deliberately

Rate limiting, the per-identifier resend cooldown, the hourly cap and provider
failover are unchanged. They are what stops the now-uniform response being used
to flood a phone number the caller does not own. The rate-limit budget stays
scoped per flow; that follows the endpoint the caller selected and reveals
nothing about account state.

### Applies equally to email

The identity endpoints added by chunk 06 follow the same rule: requesting
verification or recovery for an address returns an identical response whether or
not it is known, and a message is only dispatched when the identifier exists and
is verified.

## 7.32 Amendment — Email Identity and Recovery Endpoints (US-29)

**Recorded 9 September 2026 by build chunk 06**, on the founder decision of the
same date: email is the launch account identity and primary recovery channel,
and **recovery must not require access to a SIM**.

| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /v1/auth/email/verify/request` | Bearer | Claim an email for the signed-in account and send proof-of-ownership |
| `POST /v1/auth/email/verify/confirm` | none | Confirm ownership with the emailed token |
| `POST /v1/auth/email/login/request` | none | Send a single-use email code for signup or login |
| `POST /v1/auth/email/login/confirm` | none | Prove control, then create or authenticate the email account |
| `POST /v1/auth/email/recovery/request` | none | Request account recovery for an address |
| `POST /v1/auth/email/recovery/confirm` | none | Consume the token, revoke prior sessions, issue a new one |

### Uniform responses

All request endpoints use a generic **200** response that discloses no account
state. Authentication delivers to both new and existing addresses because
mailbox control is the signup proof. Verification delivers to the address the
authenticated user is attempting to link. Recovery delivers only for an
existing verified identifier. These distinctions do not change the public response
and cannot be used to enumerate accounts.

### Token semantics

Tokens are single-use, expiring and **purpose-bound**. A verification token
cannot complete a recovery and a recovery token cannot verify an identifier;
both mismatches return the same `identity_token_invalid` as an unknown token, so
the response does not reveal what the holder possesses.

Recovery increments the account's durable authentication version and revokes
all refresh rows before issuing the replacement pair. Existing access and
refresh tokens are rejected immediately. Legacy phone/PIN recovery applies the
same rule. Email signup may create a user with null phone and platform fields.

| Code | Status |
|---|---|
| `identity_token_invalid` | 400 |
| `identity_token_expired` | 400 |
| `identifier_already_verified` | 409 |
| `identity_send_throttled` | 429, with `Retry-After` |
| `identity_delivery_unavailable` | 503 for a delivery failure during login or verification |

When delivery fails, the sender rolls back the unsent token. Recovery keeps the
same generic 200 response as an unknown address. Delivering authentication
codes requires a configured Resend sender. Staging only sends when an explicit
`IDENTITY_PILOT_RECIPIENT` is configured with the sending key. The pilot
gateway keeps all identity endpoints private.

### Throttling

Per identifier **and per flow**, applied *before* the existence lookup so the
limit behaves identically for known and unknown addresses. Verification and
recovery hold separate budgets — the flow follows the endpoint the caller chose,
not account state — so linking an address and then recovering with it is not
blocked. Without this, the uniform response would be a way to post mail to a
stranger repeatedly.

### Delivery is not configured

Chunk 06 ships a transport abstraction and a recording test transport. **No
email provider is configured and nothing is sent.** Non-test environments use a
discarding transport so raw tokens are not retained in process memory. Live
delivery remains explicitly gated.
---

## 7.33 Amendment — Outbound calling contract ownership (US-45)

9 September 2026. Governed by the [approved calling expansion](./implementation/VOICE-EXPANSION.md).

V02 introduces newly specified authorization, scoped short-lived grants, call
status/history and stop contracts; V03 adds reconciliation/charging behavior.
Retired routes do not become live through this text. Inventory legacy callers,
old-client compatibility and retained webhook consumers before changing routes.
Server/provider controls bind payer, destination and identity, and reconcile
unknown outcomes without duplicate legs. Update prose and generated OpenAPI when
implementation adds actual routes; do not present planned endpoints as available.

## 7.34 Amendment — Organization Membership, Invitation and MFA Endpoints (US-29)

**Recorded 10 September 2026 by build chunk 07.** Data model:
[data-model.md §6.47](./data-model.md#647-amendment--organization-memberships-invitations-and-second-factors-us-29).

### Endpoints

| Endpoint | Auth | Permission | Purpose |
|---|---|---|---|
| `GET /v1/organizations` | member session | — | Organizations the caller belongs to |
| `GET /v1/organizations/{id}/members` | tenant | `member:read` | List memberships |
| `PATCH /v1/organizations/{id}/members/{user_id}` | tenant | `member:role_change` **+ step-up** | Change a role |
| `DELETE /v1/organizations/{id}/members/{user_id}` | tenant | `member:revoke` **+ step-up** | Revoke a membership |
| `POST /v1/organizations/{id}/invitations` | tenant | `member:invite` **+ step-up** | Invite an address to a role |
| `GET /v1/organizations/{id}/invitations` | tenant | `member:read` | List live invitations |
| `DELETE /v1/organizations/{id}/invitations/{invitation_id}` | tenant | `member:invite` **+ step-up** | Withdraw an invitation |
| `POST /v1/organizations/{id}/step-up` | member session | `org:read` | Prove a second factor for one organization |
| `GET /v1/invitations` | member session | — | Invitations addressed to the caller's **verified** identifiers |
| `POST /v1/invitations/accept` | member session | — | Accept one, by token or by id |
| `POST /v1/auth/mfa/enroll` | member session | — | Begin enrollment; returns the secret **once** |
| `POST /v1/auth/mfa/enroll/confirm` | member session | — | Confirm with a code; returns recovery codes **once** |
| `POST /v1/auth/mfa/disable` | member session | — | Disable, requiring a current code |

### Naming the tenant

A route with `{organization_id}` in the path names its tenant there. The legacy
routes that do not (`/v1/hto/**`) accept **`X-Organization-Id`** from a member
session. A member session that names no organization is refused with
`organization_not_selected` (**400**) rather than defaulted to "their only one",
which would change meaning the day they join a second.

### Authentication and authorization are separate answers

| Situation | Status | Error |
|---|---|---|
| No, malformed or expired bearer token | **401** | `invalid_access_token` |
| Authenticated, but not a member of the named organization | **403** | `not_a_member` |
| Member, but the role does not permit the action | **403** | `permission_denied` |

Collapsing the first two would leave a client unable to tell "sign in again"
from "not your organization", and would report an expired session as a
cross-tenant refusal.

### No cross-tenant oracle (AC-29.4)

An organization that **does not exist** and one that **belongs to somebody
else** return byte-identical responses. The same rule applies to invitations
(`invitation_not_found` for another tenant's id) and, via
`app/organizations/ownership.py`, to orders and order items
(`order_not_found` / `order_item_not_found`).

### The step-up requirement (AC-29.5)

Permissions in `STEP_UP_PERMISSIONS` — every membership change, organization
update, ownership transfer and billing change — require a **current second
factor for that organization**. Reads never do: second factors that gate reads
get shared, written down or turned off.

| Code | Status | Meaning |
|---|---|---|
| `mfa_enrollment_required` | 403 | Privileged role with no active credential — send them to enrollment |
| `mfa_required` | 403 | Enrolled, but no current step-up for this organization |
| `mfa_code_invalid` | 400 | Wrong code, or a spent recovery code |
| `mfa_code_replayed` | 409 | A real code, already used — wait for the next one |
| `mfa_locked` | 423 | Too many wrong codes; `retry_after` in `details` |
| `mfa_not_enrolled` | 409 | Confirm or disable called with nothing to act on |
| `mfa_already_enrolled` | 409 | Replacement refused until the active factor is disabled with a TOTP or recovery code |

A step-up proves one tenant and one account authentication generation. Account
recovery invalidates old access tokens and old elevation rows together. Failed
codes are committed before the error response so the durable lockout applies to
HTTP requests, not only direct service calls. Someone who administers two
organizations proves themselves for the one they are acting in.

### Membership and invitation codes

| Code | Status |
|---|---|
| `not_a_member` | 403 |
| `permission_denied` | 403 |
| `role_change_forbidden` | 403 |
| `shared_credential_forbidden` | 403 |
| `membership_not_found` | 404 |
| `cannot_modify_own_membership` | 409 |
| `last_owner` | 409 |
| `already_a_member` | 409 |
| `organization_not_selected` | 400 |
| `invitation_invalid` | 400 |
| `invitation_expired` | 410 |
| `invitation_not_found` | 404 |
| `invitation_already_pending` | 409 |
| `invitation_recipient_mismatch` | 403 |

### The legacy shared organization credential

`POST /v1/auth/hto/login` and its `hto_dashboard` token still open the manifest
and reporting flows, so the dashboard keeps working while it migrates. They are
refused for **every** step-up permission with `shared_credential_forbidden`
(403). A password several people know cannot be attributed to one of them,
cannot carry a second factor and cannot be revoked for one of them — so the
privileged surface is individual-only from this chunk onward. Retiring the
credential itself belongs to the chunk that retires the dashboard's login.

### Invitation tokens are returned, not sent

`POST /v1/organizations/{id}/invitations` returns the raw token in its response.
No mail provider is configured, so the token is handed to the caller to send
rather than pretending a delivery happened. Non-test identity delivery is a
discarding transport until a provider is configured.

## 7.35 Amendment — Consumer Session, Services and Invitation Preview (US-37)

**Recorded 10 September 2026 by build chunk 18.** No data-model change: every
field is read from tables chunks 05–17 already created.

### Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /v1/me/session` | member session | Everything the app needs before its first authenticated frame: verified identifiers, locale, service state, memberships, pending-invitation count |
| `GET /v1/me/services` | member session | Every service this account holds, personal and organization-provided |
| `POST /v1/invitations/preview` | member session | Read an invitation link **without** accepting it |

### `service_state` is three values, and `pending` is not a spinner

`none`, `pending`, `active`. `pending` means a real service exists and is not
usable yet — paid but unprovisioned, provisioned but uninstalled, installed but
not activated, or suspended. The app branches on it, and the route out of each
is different: `none` offers a purchase, `pending` shows where the order got to.

A **failed or cancelled** item does not make the account `pending`. The customer
is not waiting for it, and telling them to wait for something that already
failed is exactly the dead end AC-37.5 exists to remove. The item stays in
`services` with its own `provisioning_state`, so the failure remains visible and
actionable.

### `delivery` follows the eSIM eligibility rule and observed carrier resources

`carrier_esim` or `internet`. Before provisioning creates any carrier resource,
`device_eligibility_rules.requires_esim` is the discriminator. An existing
installation or carrier line always confirms carrier delivery. The product kind
is not a discriminator: `voice` covers both a native-dialer eSIM plan and an
internet-calling plan. A missing eligibility rule defaults safely to carrier
delivery rather than making an unprovisioned eSIM line look ready. The approved
calling amendment requires that internet calling never depend on an eSIM
installation or a carrier-line foreign key; an
`internet` service therefore reports `requires_installation: false` and returns
`installation_state: null` and `activation_state: null`, because there is no
profile and no line, and `"not_installed"` would be a false negative rather than
a fact.

`ready_to_use` is the one derived boolean:

| Delivery | Ready when |
|---|---|
| `internet` | an entitlement exists and has not expired |
| `carrier_esim` | the **device** reported the profile installed **and** the **carrier** reported the line active, and the entitlement has not expired |

Installation is reported by the device and activation by the carrier. Neither is
inferred from the other, and neither is inferred from payment.

### Invitation preview: POST, and the token is in the body

`POST /v1/invitations/preview` with `{"token": "..."}`. Not `GET
/v1/invitations/{token}`: an invitation token is a bearer credential for a
membership, and a path segment reaches access logs, proxy logs and crash
reports.

It returns `state` (`pending` | `expired` | `accepted` | `revoked`),
`organization_name`, `role`, `expires_at`, `recipient_matches` and
`already_a_member`. An **expired or already-accepted** link previews with a
`200` and that state rather than a 4xx, because AC-37.3 requires those cases to
*behave correctly*, and an error toast cannot explain which link expired or who
to ask for a new one.

`invited_value_masked` is `i•••d@acme.test`, never the address. The preview must
let the invited person recognize their own address without becoming a way for
whoever holds a forwarded link to learn it. `recipient_matches` answers "is this
mine" against the caller's **verified** identifiers only — the same rule
`POST /v1/invitations/accept` enforces, so a preview can never say yes where an
acceptance would say `invitation_recipient_mismatch`.

Unknown tokens answer `invitation_invalid` (**400**) with no further detail.

## 7.36 Amendment — Consumer Catalog, Quotes and Checkout (US-37)

Chunk 19 adds the consumer purchase journey. Chunks 09–14 built catalog,
quoting, orders, payment routing and refunds as services with no HTTP surface;
these are the endpoints the app buys through.

### Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /v1/catalog/markets` | none | Which country/currency pairs are on sale |
| `GET /v1/catalog/products` | none | What can be bought there, and for anything that cannot, why not |
| `POST /v1/quotes` | member session | Price a basket on the server, immutably, with an expiry |
| `GET /v1/quotes/{quote_id}` | member session | Re-read a quote for review, and after an app restart |
| `GET /v1/checkout/methods` | member session | What the customer may pay with here, with a reason for each refusal |
| `POST /v1/checkout` | member session | Buy the basket this quote priced |
| `GET /v1/me/orders` | member session | This payer's orders |
| `GET /v1/me/orders/{order_id}` | member session | One order — the recovery destination |

Browsing is unauthenticated and quoting is not. A quote is a redeemable claim on
a price with an expiry, and issuing them to anonymous callers is issuing that
claim to nobody in particular.

### Every amount is a string

`"12000.00"`, never `12000.0`. A price that crosses JSON as a float can come
back a hundredth different from the one that was shown, and the one thing a
quote must be is exactly what the customer agreed to. Amounts are rendered at
the currency's own scale by `app.money.format_money`, which is the only place
that decides how one looks.

Per-minute call rates are the exception and carry their full stored precision
(`"15.5000"`): a rate rounded to the currency's scale cannot represent a
fraction of a kobo, and a metered charge built from it is wrong by the
difference every minute.

### Device facts are tri-state, and `null` is not `false`

`supports_esim` and `is_unlocked` are optional on `GET /v1/catalog/products` and
on the `device` object of `POST /v1/quotes`.

| Value | Means | Effect on an eSIM plan |
|---|---|---|
| absent / `null` | not checked | `device_not_checked` — listed, unpurchasable, with a reason to go and check |
| `false` | checked and incapable | `device_not_esim_capable` |
| `true` | capable | eligible |

The distinction exists because the chunk forbids implying guaranteed detection.
No platform exposes a carrier lock at all, so a client that never sends
`is_unlocked` is behaving correctly rather than omitting a field; only an
explicit `false` refuses. A plan that does not require an eSIM skips the check
entirely — which is the point of selling internet calling to somebody whose
phone cannot take one.

### An unavailable plan is listed, not hidden

`products[].purchasable` is `false` with an `unavailable_reason` rather than the
product being omitted. A customer who watches a plan disappear learns nothing;
one told `device_not_esim_capable` can act. The reason is the verbatim code from
`CatalogService.assert_fulfillable` — the same check quoting runs — so a browse
screen can never say "available" where quoting would say "no verified supplier".

A product with **no price** from this seller in this currency *is* omitted. That
is not a hidden price; it is a product this market does not sell, and listing it
with no amount would leave nothing to decide from.

Coverage is destination-specific: the selected country must appear in the
product's verified `coverage_countries`. Coverage in a different country never
makes this selection purchasable, and quote creation repeats the same check so
a caller cannot bypass the browse result.

### The quote is the idempotency key

**Personal calling credit (server integration, disabled by default).** A
server-configured `CALLING_CREDIT_PRODUCT_IDS` list can designate a dedicated
internet voice product for a personal credit purchase. No request flag, price
or wallet identifier selects the beneficiary. An eligible quote contains
exactly one unit for its payer, a published internet voice offering, an
internet rate, no eSIM requirement or line allowance, and a face value equal
to the full charge with no separate fees or taxes. Invalid combinations
fail before processor dispatch. This subset establishes no tax policy.
The recipient is fixed at checkout and available funds change only on a
verified, matching server-side capture. A browser redirect cannot add credit.

The list is empty by default. Public plan discovery still requires a line
allowance and does not advertise these credit products. This change adds no
purchase UI or live payment adapter. D3–D5, approved products and provider
confirmation handling remain prerequisites for paid customer use.

`POST /v1/checkout` takes a `quote_id` and no `Idempotency-Key` header. A quote
is issued once, server-priced, expiring, and redeemable exactly once by a
conditional `UPDATE`, so "has this basket already been bought" is a question the
database answers without trusting anything the caller sends. A client-supplied
key would be a second, weaker key layered over a strong one, and the two would
disagree the first time a client generated a fresh key for a retry.

**201 for a new order, 200 for one that already existed.** A retry, a double
tap, and an app cold-started on the way back from the processor all get 200 and
the same order. `resumed` says the same thing in the body.

`outcome` is decided by the server and must not be re-derived from the other
fields:

| `outcome` | Means | `redirect_url` |
|---|---|---|
| `pay` | a processor session is open; send the customer to it | present |
| `already_paid` | this order is paid; go to status, never to a second charge | `null` |
| `awaiting_processor` | placed and unpaid, with no session — D4 is open, or the processor could not be reached | `null` |

`awaiting_processor` is not an error. Both of its causes leave a real, resumable
order, which is strictly better than losing the basket and strictly better than
pretending a session exists.

### A consumer quote belongs to exactly one account

`POST /v1/quotes` writes the authenticated user as every consumer line's
recipient and refuses a different `recipient_user_id` with `quote_not_yours`
(**403**). `GET /v1/quotes/{quote_id}` returns `quote_not_found` (**404**) to a
different account, and `POST /v1/checkout` verifies the payer again before both
initial redemption and an existing-order resume. A quote id is an identifier,
not an authorization capability.

### Orders are scoped to the payer, and absence is the answer

`GET /v1/me/orders/{order_id}` answers `order_not_found` (**404**) for another
account's order rather than `403`. The difference between "does not exist" and
"is not yours" is an oracle for whether a reference is real.

`fulfilment_state` collapses the item states into the one word a status screen
leads with, and is deliberately pessimistic: an order is `provisioned` only when
**every** item is. The per-item `provisioning_state` values stay above it, so a
partially provisioned order never reports success over the lines that failed.

Each order also returns `quote_id` and `payment_attempt_state`. The quote id is
the only safe way to resume the same order after an app reinstall or on another
device. The latest attempt state distinguishes a payment never started from a
processor session that is pending, unknown or definitively failed; clients must
not infer those states from a device-local flag.

### `collection_enabled` is false everywhere today

`GET /v1/checkout/methods` reports `collection_enabled: false` with a
`collection_blocked_reason` unless a **live** merchant account, a matching
configured adapter and exactly one explicit `merchant_payment_methods` route
exist for the seller, currency and rail. D3 (selling entity) and D4 (processor)
are open, so that is the current answer in every deployment — not an outage.
Wallet availability is
reported per wallet with its own reason, because "Apple Pay unavailable" when
the truth is "no processor has been selected" sends the customer to a support
conversation nobody can resolve.

`card_fallback_required` is derived from the configuration rather than
hardcoded: a checkout offering only a wallet, on a device without one, is a
checkout nobody can complete.

### `tax_configuration_reference: null` is not zero tax

It means no tax treatment has been recorded — D3 is open. Clients must render it
as "no tax has been applied" rather than as a `0.00` tax line, which is a claim
about a tax treatment nobody has decided.

### Status codes

Eligibility refusals are **409**, not 400: the request is well formed and the
answer is about the world, not about the request. That covers
`no_verified_supplier`, `supplier_capability_mismatch`, `coverage_unavailable`,
`device_rule_missing`,
`device_not_checked`, `device_not_esim_capable`, `device_locked`,
`price_unavailable`, `tariff_unavailable`, `market_not_verified`,
`quote_already_redeemed`, `quote_void`, `quote_tampered`, `merchant_not_found`,
`already_paid`, `live_collection_disabled`, `payment_method_not_supported`,
`ambiguous_merchant_route`, `attempt_in_progress` and `wrong_processor`.

An **expired quote is 410**, distinct from 409, because the client's route out
is different: re-price, rather than explain. `market_unavailable`,
`product_unavailable` and `quote_not_found` are **404**;
`market_unavailable` is returned for both "no such market" and "not published
yet", so a caller probing which markets are coming next learns nothing from the
difference.

`GET /v1/quotes/{quote_id}` deliberately **does not** re-run redemption's
checks. An expired quote is returned `200` with its `status` and `expires_at`,
so a review screen can say "this price expired, here is a fresh one" instead of
failing blank.

## 7.37 Amendment — My Line and eSIM Installation (US-38)

Chunk 20 adds the holder's view of a provisioned line and the only path by which
installation material leaves the server.

### Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /v1/me/lines` | member session | Every line this account **holds** |
| `GET /v1/me/lines/{entitlement_id}` | member session | The My Line detail |
| `POST /v1/me/lines/{entitlement_id}/installation/grant` | member session | Authorize one delivery of the profile. Returns **no** profile |
| `POST /v1/me/lines/{entitlement_id}/installation/redeem` | member session | Spend the grant and receive the profile, once |
| `POST /v1/me/lines/{entitlement_id}/installation/confirm` | member session | The device reporting what it did |

The line is addressed by **entitlement id**, not order item or carrier line. The
entitlement is what a person holds; the carrier line is a resource that may not
exist yet, and the order item belongs to whoever paid.

### Holder, not payer

Every route resolves `entitlements.holder_user_id`. An organization buying for
its staff is the payer; the holder is the person whose phone the profile goes
on, and My Line is the holder's screen. A payer who could read a holder's line
could read their activation material.

Another account's line answers **`line_not_found` (404)**, never 403. "Does not
exist" and "is not yours" must be indistinguishable, or the id becomes an
oracle for which entitlements are real.

### A read never returns a profile

`GET /v1/me/lines/{id}` is polled by a status screen, a pull-to-refresh and a
push handler. If installation material travelled in it, a one-time-use eSIM
would sit in every proxy log, CDN cache and crash report between the server and
the handset. So delivery is two deliberate calls:

1. `POST …/installation/grant` mints a **single-use, 10-minute, person-bound**
   authorization and returns its token. Safe to call twice; a customer who taps
   "show my eSIM" twice gets two grants and spends one.
2. `POST …/installation/redeem` spends one grant and returns the `lpa`. Not safe
   to call twice, and the second call answers `grant_not_redeemable` (409).

Both responses carry `Cache-Control: no-store`. `no-cache` would be wrong — it
permits storing a copy and revalidating it, and that copy is exactly what must
not exist.

`grant_not_redeemable` is returned identically for expired, already-spent,
issued-to-another-account and never-existed. An attacker learning that a token
*existed* learns something.

### Why a leaked profile has no remedy

Telnyx documents that a downloaded eSIM profile **cannot be re-downloaded**; a
lost or replaced device needs a fresh purchase. The usual reasoning about
secrets — rotate it if it leaks — does not apply, because there is nothing to
rotate. That is why the material is sealed with AES-256-GCM at rest under a key
named by `activation_material_key_reference`, why the plaintext exists only
inside one function call, and why `reinstall_available` is **always false** with
`reinstall_blocked_reason: "one_time_profile"`. An app offering a reinstall
button would be offering something the supplier cannot do.

`delivery_count` is reported on the line detail so a customer who has already
revealed their one-time code is told so, with
`credential_unavailable_reason: "already_delivered"` and
`credential_available: true` — still deliverable, because refusing outright
would strand somebody whose screen locked mid-scan.

### No activation key means no delivery, and it says so

`ACTIVATION_MATERIAL_KEY` is base64 of exactly 32 bytes, supplied per
environment and validated at **startup**. Empty is a supported state and means
no profile can be delivered: the grant and redeem endpoints answer
`installation_material_unavailable` (**503**), and the line detail reports
`credential_unavailable_reason: "material_key_unavailable"`. A built-in default
would seal one-time-use profiles under a key that is not a secret, so there is
none.

### Five states, reported separately, each with when it was observed

`prd.md` and chunk 05's schema keep payment, provisioning, installation,
activation and network attachment apart because they genuinely disagree. The
response never recombines them:

| Field | Written by | Never inferred from |
|---|---|---|
| `installation.state` | the **device** reporting | a QR code being delivered, or the supplier releasing the profile |
| `installation.profile_released_at` | the supplier | installation |
| `line.activation_state` | the carrier | installation |
| `line.network_state` | an actual observed session | activation |
| `line.voice_enabled` | the carrier | the product having voice in it |

`ready_to_use` is the one derived boolean and requires **both** an installed
profile and an active line. Payment is not part of it.

`installation` and `line` are **null** for an internet-calling grant. There is
no profile and no carrier line, so `not_installed` would be a false negative
rather than a fact — the same rule §7.35 states for `installation_state`.

### `number_status` has three values because a blank number means three things

`assigned` (a number is live), `pending` (the plan includes one and the carrier
has not assigned it yet), `not_included` (the plan has no number at all).
Rendering all three as an empty space makes the first two indistinguishable from
a bug.

### Usage freshness, and what `unknown` forbids

`usage.freshness` is `fresh` | `stale` | `unknown`, and `observed_at` is the end
of the latest measurement — not the latest poll. A poll that returned nothing
proves the poller is alive; it does not make an old figure newer.

`unknown` means nobody has ever measured this line, so the grant is all there
is. AC-36.4 forbids presenting that as a measurement, so a client must not draw
a full balance bar against it. `has_provisional: true` means some counted usage
may still be revised, and the UI is required to say so rather than imply a
settled bill.

Only **applied** top-ups are in `usage.*_total`. A customer who has paid but
whose supplier cap has not been raised does not yet have the data; `top_ups`
reports those separately as `pending_count`.

### Restriction reports the request and the confirmation separately

`requested_limit_bytes` is what we asked the supplier for and
`confirmed_limit_bytes` is what it says is in force. They differ for the whole
time a change is in flight, and showing the request as the cap tells a customer
their limit moved when it has not. `enforcement: "none"` is an honest state —
nothing is enforcing a cap — not a missing value, and no prepaid guarantee may
be made on it.

### Native calling and internet calling are distinct

The approved calling amendment is explicit that launching the phone dialer
proves nothing about which SIM was chosen, whether the line attached, or whether
a call happened. So:

- `calling.native_available` is the carrier's observed `voice_enabled` on an
  **active** line, with `native_unavailable_reason` naming which condition
  failed (`no_carrier_line`, `line_not_provisioned`, `voice_not_enabled`,
  `line_not_active`).
- `calling.internet_dialer_enabled` is **false**, with
  `internet_dialer_reason: "v04_not_accepted"`. V04 and V05 own outbound
  internet calling and neither is accepted. `INTERNET_DIALER_ENABLED=true`
  raises at startup rather than enabling a button with nothing behind it.

### Amends §7.35: `services[].entitlement_id`

`GET /v1/me/services` gains `entitlement_id`, so Home's "install now" opens
*that* line rather than a list. It is **null** until provisioning grants an
entitlement — a paid, unprovisioned item has no line to open yet, and an id
invented for it would 404. Clients must branch on the null rather than route to
it.

### Confirming an installation returns the line, not 204

The screen that reports an install is the screen that must then say activation
is a *separate* thing still pending, so the refreshed detail comes back in the
same response. `{"installed": false}` is recorded as not installed rather than
ignored: a failed install on a record still reading `installed` is how a
customer is told their line is ready while nothing is on the phone.

### Chunk 20 independent review clarification — 12 September 2026

My Line tariff destinations are filtered by the service's calling mode:
carrier lines expose `carrier_visited_network` rates and internet entitlements
expose internet rates. Each destination also includes nullable `origin_country`
(`null` means any supported origin). Clients display this origin, destination
kind, setup charge, minimum and increment without rounding metered rates.
Installation redemption explicitly binds the grant to the path's credential
before decrypting; concurrent deliveries lock and refresh the delivery counter.

---

## 7.38 Amendment — Outbound Internet Calling (US-45)

Chunk V02 adds the shared backend for outbound internet calls. These shapes come
from V01's reviewed interface proposal
([GO-NO-GO.md](./implementation/voice/GO-NO-GO.md)), **not** from the retired
`/v1/voice/*` surface — those contracts no longer match anything and chunk 04
left them returning 410.

Nothing here is live. `Settings.calling_live_routes_enabled` defaults to False,
and a deployment that sets it without provider credentials, a named
containment-evidence artifact, an outbound identity and at least one supported
destination country fails at startup.

### Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /v1/calls/eligibility` | member session | What a call would cost and whether it could start. Holds nothing |
| `POST /v1/calls/client-session` | member session | A short provider token for one device |
| `DELETE /v1/calls/client-session` | member session | Revoke this device's credential, or every device's |
| `POST /v1/calls/authorize` | member session | Create one durable grant, with the money already held |
| `POST /v1/calls/{attempt_id}/start` | member session | The dial instruction for one attempt |
| `POST /v1/calls/{attempt_id}/stop` | member session | End a call. Works with calling disabled |
| `GET /v1/calls/{attempt_id}` | member session | One attempt's current state |
| `GET /v1/calls` | member session | This caller's calls in one scope. Optional `balance_currency=NGN` includes personal credit |
| `POST /v1/webhooks/calling/events` | provider signature | Signed provider events, applied at most once |

### Authorization and dialling are two steps, deliberately

A client that holds a grant does not thereby hold the means to place a call, and
a client that holds a provider token cannot choose what to spend it on. Splitting
them is the whole point: V01 found no per-destination scope inside a provider
token, so the destination has to be bound somewhere the token cannot reach.

Personal history accepts an optional uppercase `balance_currency` supported by
the ledger. The response then includes `personal_balance` with `currency` and
`available_amount` (a decimal string after holds). A missing account has zero
available credit. This read creates no account or reservation and needs no
destination. Omitting the query omits the field. Combining it with
`organization_id` or requesting an unsupported currency returns 422.
A balance alone never authorizes a call.

`POST /calls/authorize` returns an attempt and **no provider material**. `POST
/calls/{id}/start` returns the destination and a correlation string and **no
token** — the client already has a device session from `client-session`.

### The client never names an identity, a payer or a rate

There is no request field for the outbound identity: it is chosen by the server
from numbers we own, because own-number presentation is deferred and unproven on
this route. There is no field for a rate or an amount. `organization_id` is the
one field that influences money, and it is a *request* to bill a tenant that the
server verifies against an active membership before anything is held.

### `idempotency_key` is the client's, and scoped to the caller

Replaying it returns the same attempt and the same reservation. Replaying it with
a **different destination** is a 409 rather than a silent return of the first
call: the two requests are not the same request, and answering the second with
the first hides a client bug that eventually dials the wrong number.

Two customers may use the same key. The uniqueness is per user, because a global
key space lets one customer's replay return another customer's call.

### No provider identifier crosses the boundary

No response carries a `call_control_id`, `call_session_id` or connection id. Our
attempt-to-leg mapping is authoritative and the provider's identifiers are
corroboration; a client that learned one would start correlating on it, and V01
is explicit that independently created legs are not documented to share a session
id.

### `route_enabled` is reported, never implied

`GET /calls/eligibility` returns a price *and* whether a route exists. A price
with no route is a quote for something that cannot be bought, and a client that
cannot tell the difference will render a working call button.

It also returns `identity_e164`, the server-selected outbound identity. The
client may display that identity before a hold is taken but cannot nominate or
override it; identity selection remains server authority.

### The cost of a call appears when it has been metered (US-46, V03)

`GET /calls/{id}` and `GET /calls` carry a `charge` object once the call has been
settled, and omit it entirely before that. Three states are distinguishable, and
a client must not collapse them:

| What the client sees | What it means |
|---|---|
| no `charge` | The call is live, or its liability is not final and a human is looking at it. **Not** "it was free". |
| `charge` with `is_final: false` | Metered from provider events and already charged. The supplier's own record could still correct it. |
| `charge` with `is_final: true` | Settled and closed. |

`amount` equals `setup_amount + usage_amount`, always — the database enforces it
— and `billable_seconds` is the duration after the tariff's minimum and increment
have been applied, so a receipt can show the number that was actually charged
rather than the raw one.

A call that nobody answered settles to a **zero** charge rather than to no charge
at all: the distinction between "we measured nothing" and "we have not measured"
is the whole reason the object is absent in the first case.

### Absence is the answer for somebody else's call

`GET /calls/{id}` on an attempt belonging to another account returns **404**, not
403. A distinct answer would confirm the id is real, which is enough to enumerate
other customers' calls. `GET /calls` filters by owner and scope in the query;
personal and work histories are separate lists, because the payer differs and so
does who may read them.

### The webhook says as little as possible

`POST /v1/webhooks/calling/events` returns `202 {"received": true}` for every
event it stores — including a duplicate it did not apply. Telling the provider
which deliveries were novel would tell an attacker probing the endpoint the same
thing. An unverifiable event gets **401** and is not stored.

The raw body is verified before it is parsed. A signature checked against
re-serialized JSON verifies what our parser produced rather than what was sent.

### Status codes

| Code | When |
|---|---|
| `400` | The request is malformed — including `destination_not_e164`, which really is a bad number |
| `401` | No session, or an unverifiable webhook signature |
| `403` | Authenticated, but not this tenant's member and not this device |
| `404` | No such attempt, or not this caller's |
| `409` | Well-formed and refused by the world: insufficient funds, a refused destination, an idempotency conflict, an unresolved session outcome |
| `410` | The authorization expired |
| `429` | Too many client sessions for this device |
| `502` | The provider refused or answered incomprehensibly |
| `503` | Calling is not enabled here. No request the client can make will work while B1–B5 are open |

Destination refusals are `409` rather than `400` on purpose. The request is well
formed and the answer is about the world — an emergency number, a premium range,
an unsold country — and a `4xx` that reads as "fix your request" invites a client
to reformat and retry something that will never be permitted.

---

## 7.39 Amendment — Account, Receipts, Support and Deletion (US-38)

Chunk 21. Eleven new endpoints under `/v1/me`, all requiring a member session,
plus enforcement added to the existing deletion endpoint.

### Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /v1/me/sessions` | Every device signed in, described well enough to recognise |
| `DELETE /v1/me/sessions/{id}` | Sign one device out |
| `POST /v1/me/sessions/revoke-all` | Sign everything out, sparing at most the device named |
| `GET /v1/me/receipts` | This customer's orders as receipts |
| `GET /v1/me/receipts/{order_id}` | One receipt, rendered from history |
| `POST /v1/me/support-requests` | Ask a question, with the order or line attached |
| `GET /v1/me/support-requests` | This customer's tickets |
| `GET /v1/me/notification-preferences` | What has actually been decided |
| `PUT /v1/me/notification-preferences` | Decide one category and channel |
| `GET /v1/me/account/deletion-preflight` | Why deletion cannot proceed yet |
| `POST /v1/me/account/export` | Ask for a copy of your own data |
| `DELETE /v1/me/account` | Request deletion only after the same blockers pass |

### Not-yours and never-existed are the same answer

Every ownership failure is **404** with the same body: `session_not_found`,
`receipt_not_found`, `order_not_found`. A 403 confirms the id is real, and a
confirmed id is all somebody needs to enumerate another customer's sessions,
orders and tickets one guess at a time.

### Signing out everywhere names the device to spare

`keep_session_id` is optional and is **verified against the caller's own device
list** before it spares anything, so naming another customer's session revokes
everything and protects nothing. Omitting it signs out every device including
the one asking — the right default when the reason for pressing it is a phone
somebody else is holding.

New access tokens carry the opaque refresh-session id used to mark the current
device. Older access tokens do not, so the API leaves every `is_current` value
false instead of guessing which device is making the request.

### The deletion preflight returns reasons, not a boolean

`GET /account/deletion-preflight` answers `may_delete` plus a list of blockers,
each carrying a stable `code` the app localizes and an optional `amount` and
`currency`. Blockers cover unfinished payments/refunds, active personal or work
service, an organization this account owns while other members still depend on
it, and active or unsettled internet-call liabilities — *do not erase another
person's service or a financial record still changing*.

**The internal `detail` is deliberately not in the response.** It can name
another member's line, and somebody deleting their own account does not need to
be told what a colleague is using.

The preflight is a **read**. `DELETE /v1/me/account` repeats the assessment and
returns **409 `account_deletion_blocked`** if any blocker exists, because state
can change between viewing the preflight and confirming deletion. When it can
proceed, the endpoint revokes internet-calling credentials before recording the
existing pending-deletion/retention request.

### Support requests verify their references before storing them

`order_id` and `entitlement_id` are checked against the caller. A request naming
somebody else's order is `order_not_found`, not a ticket an agent opens in good
faith against the wrong account. The reference returned (`S-XXXXXXXX`) is random
rather than sequential.

### Notification preferences distinguish "off" from "undecided"

`GET` returns only what has been **decided** — an empty list is the honest answer
for a new account, not a list of defaults pretending to be choices. `PUT` stores
one decision, and an explicit `false` outlives any later change to the default.

Categories are `low_balance`, `expiry` and `order_status`. A request naming
anything else — including a retired safety category — is a **422**.

The preference read/write boundary is implemented here. Runtime delivery for
these three categories is not: low-balance threshold rows are deduplicated by
chunk 17, but no scheduler/dispatcher yet checks these preferences and sends
the resulting commercial notifications.

### Export requests are durable but delivery remains open

`POST /v1/me/account/export` creates or returns one live export job. The domain
builder includes the caller's account, receipts, support history, devices,
preferences and internet-call history without activation secrets or another
member's data. No worker, private-object-store decision, status endpoint or
authenticated download endpoint is wired yet, so this is a preparatory export
request rather than a delivered file.

### Amounts on a receipt are strings

As everywhere since chunk 19. `total_amount: "5000.000000"`, never a float: the
number on a receipt is the one thing that must be exactly what was charged.
---

## 7.40 Amendment — Organization People, Teams and Imports (US-39)

Chunk 22. Eleven endpoints under `/v1/organizations/{organization_id}`, all
requiring a member session with `people:read` or `people:manage`.

### Endpoints

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /people` | `people:read` | This organization's service recipients |
| `GET /people/{person_id}` | `people:read` | One person |
| `POST /people/{person_id}/archive` | `people:manage` | Somebody left |
| `GET /people.csv` | `report:export` | Download, safe to open |
| `GET /teams`, `POST /teams` | `people:read` / `people:manage` | Teams and departments |
| `GET /cost-centres`, `POST /cost-centres` | `people:read` / `people:manage` | Who pays |
| `POST /people/imports` | `people:manage` | Upload a file for **preview** |
| `GET /people/imports` | `people:read` | Past and pending imports |
| `GET /people/imports/{id}/rows` | `people:read` | What happened to each line |
| `POST /people/imports/{id}/apply` | `people:manage` | Turn the preview into people |
| `POST /people/imports/{id}/cancel` | `people:manage` | Discard it |

### Billing and member roles reach none of this

`people:read` and `people:manage` were declared by chunk 07 and granted to
owners and administrators only. That is the whole enforcement: the matrix is
data, read on every request, rather than a check each route remembers to make.
A billing session gets **403** from every endpoint above.

### The organization id in the path is not the one that is used

Every handler reads the organization from the resolved tenant context. The path
segment exists for a readable URL and is discarded, so a caller who edits it
gets their own organization's answer or a refusal — never somebody else's staff
list. The export is included in that, deliberately: a CSV is the easiest place
to leak a whole customer's people, because it is the one response nobody reads
before shipping it.

### An upload previews; it never creates

`POST /people/imports` parses, records and returns what **would** happen —
`valid_count`, `invalid_count`, `created_count`, `updated_count`, a sample of
rows and the columns it ignored. No person exists until `apply`. Preview and
apply use the same parser and all three database identity keys, so an
administrator sees a concrete create/update forecast rather than every valid
row being mislabeled as a creation.

Re-uploading the same bytes returns the import that already exists. A double
click does not produce two previews of the same staff list; concurrent identical
uploads are serialized before the unique digest is inserted.

### Row errors are codes, and a row reports all of them

`error_codes` is a list of stable identifiers — `missing_name`,
`invalid_phone`, `duplicate_in_file`, `identity_collision`, `unknown_team` —
which the dashboard localizes. `identity_collision` means different supplied
keys resolve to different existing people; the service refuses to guess which
identity wins. A row that is wrong four ways carries four codes, because an
administrator fixing a two-thousand-line file one error per upload gives up
around the fourth round trip.

### Apply progress is durable

The import row is locked while one pending row is selected. Each person change,
row outcome and counter update commits together before the next row starts. If
the process dies, an `applying` import can be submitted again and continues at
the first still-valid row; concurrent apply calls serialize on the same record.
The preview counts become committed outcome counts when apply starts.

A file that could not be read *at all* comes back with `state: "rejected"` and a
`rejection_code`, rather than an empty success. "No name column" is an answer
somebody can act on; a preview of zero rows is not.

### Nothing in the import format grants access

There is no role column, and `Role` is deliberately **not** matched as a
synonym for a job title — the word is overloaded in exactly the dangerous
direction. A file carrying `Role,owner` has that column reported in
`ignored_columns` and nothing else happens. Access is an invitation, on a
different endpoint, behind `member:invite`.

### The export is safe to open

Every cell passes through the shared `csv_safe` guard: a value beginning `=`,
`+`, `-` or `@` is prefixed with an apostrophe, and embedded newlines and tabs
are flattened. These values are almost entirely text a customer typed and
uploaded, and the file exists to be opened in a spreadsheet — which is precisely
the combination formula injection needs.

## 7.41 Amendment — Bulk Orders, Assignment and Activation (US-40)

Chunk 23. Nine endpoints, split across two audiences and therefore two kinds of
authority.

### Endpoints

| Endpoint | Permission | Purpose |
|---|---|---|
| `POST /organizations/{id}/bulk-jobs` | `order:place` | Choose recipients and validate them |
| `GET /organizations/{id}/bulk-jobs` | `order:read` | This organization's bulk orders |
| `GET /organizations/{id}/bulk-jobs/{job}` | `order:read` | Counts as they are |
| `GET …/bulk-jobs/{job}/items` | `order:read` | Each recipient's own state |
| `POST …/bulk-jobs/{job}/fund` | `order:place` | One hold per line |
| `POST …/bulk-jobs/{job}/provision` | `order:place` | Order and grant |
| `POST …/bulk-jobs/{job}/resume` | `order:place` | Retry what failed |
| `POST …/items/{item}/cancel` | `order:place` | Withdraw one line |
| `POST …/items/{item}/activation-request` | `order:place` | Invite one recipient |
| `POST /me/activation-requests/redeem` | **member session only** | Claim a line |

### Redeeming is deliberately not an administrator action

Every other endpoint above requires a permission inside the buying
organization. `POST /me/activation-requests/redeem` requires only an ordinary
session, because the person claiming a work line is an employee with a phone,
not a member of the tenant that bought it. Requiring membership to accept a work
SIM would be exactly backwards.

### Plan, fund, provision are three calls because they are three decisions

`POST /bulk-jobs` holds no money and buys nothing. It validates the recipients
and reports how many are unusable — somebody who has left, somebody with no
email or phone, somebody who belongs to another organization — so an
administrator fixes the list before any money moves.

Planning is idempotent per organization and idempotency key. Concurrent requests
are serialized; reusing the key with a different recipient set, product, market,
currency or unit amount returns **409 `idempotency_conflict`** rather than
silently returning an unrelated earlier job.

`fund` takes one reservation per line. Under-funding is **partial, not fatal**:
the lines that fit are funded and the rest are marked `failed` with
`insufficient_funds`, because an organization that can afford forty of fifty
lines would rather have forty than an error message.

`provision` is **idempotent**. A worker that lost the response and retried is
asking a question, not making a second purchase, so a finished job answers with
its progress rather than a 409. Fund, provision, resume and per-item mutations
lock the job row, so concurrent workers cannot create duplicate reservations or
order allocations. This is not a claim of a captured charge: funding creates
ledger reservations and actual payment settlement remains downstream work.

### Progress is reported unrounded

`GET /bulk-jobs/{job}` returns `recipient_count`, `reserved`, `provisioned`,
`failed`, `unknown`, `invalid`, `cancelled` and a derived `outstanding`. A
client must not collapse these: `unknown` in particular is not a failure, it is
a line whose supplier outcome we lost and whose money is still held.

### `resume` never retries an unknown outcome

The two lists are separate by construction. An item whose supplier outcome is
unknown is reconciled first and, if the supplier still cannot say, **stays
unknown and keeps its hold**. No supplier is wired in this chunk, so that is the
behaviour today: unknown items stay visible in the item list for a human rather
than being retried blind.

### A provisioned line is refunded, not cancelled

`POST …/items/{item}/cancel` refuses a provisioned line with **409
`item_already_provisioned`**. The service exists; releasing its hold would be
giving money back for something the customer has. This bulk path has no captured
payment attempt to refund, so unwinding it requires the later settlement and
refund integration with a human and a reason. An `unknown` line is refused
too — **409 `item_outcome_unknown`** — because the supplier may have provisioned
it.

### The activation token crosses the wire exactly once

`POST …/activation-request` returns `token` in its response body and nowhere
else. It is stored as a SHA-256 hash, so this response is the only moment it
exists in a usable form — including for us. Issuing a second request for a line
that already has a live one is **409**: two live tokens for one line is two
people who can claim it.

Redemption locks the request before changing it. Concurrent attempts produce
one successful claim and one **409 `activation_request_spent`**; an expired
request is persisted as expired before returning **410**.

### An activation request is not an installation

The request view carries **no** installation or attachment state, deliberately.
A claimed invitation says nothing about a profile reaching a handset or a
network seeing it; those are separate facts on separate resources, and merging
them here would let a dashboard report staff as connected on the strength of an
email.

## 7.42 Amendment — Enterprise Funding, Reports and Offboarding (US-40)

Chunk 24. Six endpoints under `/v1/organizations/{organization_id}`, and the
permissions are the point: *financial permissions and audited exports.*

### Endpoints

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /funding` | `billing:read` | Credit, holds and any recorded cap |
| `GET /reports/departments` | `report:read` | Spend by team or cost centre |
| `GET /reports/departments.csv` | `report:export` | The same, as an audited file |
| `POST /offboardings` | `member:revoke` **(step-up)** | Somebody left |
| `GET /offboardings` | `people:read` | Past departures |
| `GET /offboardings/{id}` | `people:read` | Every action and its outcome |

### Reading money, reading reports and exporting them are three rights

Billing may read a report and may **not** export one: a download leaves the
building. Offboarding is behind `member:revoke`, which chunk 07 puts behind a
second factor — ending somebody's access is exactly what a stolen session must
not be able to do. *Reading* a departure record is `people:read` instead: it
names who left and why, which is people data, and requiring a second factor to
look at a list nobody can act on trains administrators to step up for
everything.

### Three balances that are not the same number

`GET /funding` returns `balance`, `held` and `available` from the ledger;
`committed_this_period` for authorized or paid orders; and
`spent_this_period` for paid orders only. A reservation is not called settled
spend. `period_cap` and `headroom` come from recorded policy, with headroom
reduced by commitments. `pooling` is **always `false` today** and is present so
a client cannot render a shared bucket by assuming one.

`period_cap: null` means **undecided**, not unlimited. A client that renders a
missing cap as infinity is inventing a commitment nobody made.

### A report says how fresh it is

`observed_through` is the oldest of each work line's latest authoritative usage
observations. **`null` means at least one line has never been observed**, which
is not the same as zero used. One healthy line therefore cannot hide a stalled
line behind a newer organization-wide maximum.

Purchases and usage are reported **side by side, never summed**. An order is
known the moment it is placed; usage is known when a supplier says so. Adding
them produces a number that is neither.

### The export is audited and safe to open

Every cell passes through `csv_safe` — team and cost-centre names are text a
customer typed, and the file exists to be opened in a spreadsheet. The download
writes an audit entry naming who took what. And the freshness line is written
**into the file**, because a CSV outlives the screen it came from and a total
with no "as of" becomes a current figure the moment it is pasted into a deck.

### Offboarding reports what is still pending

`POST /offboardings` returns every action attempted with its own state:
`confirmed` for what we did ourselves, `pending_carrier` for a suspension a
carrier has not answered, `not_applicable` for what there was none of. A run
with an unanswered request is `completed_with_pending` — **not** `completed`,
because an administrator told "done" about a live line finds out from an invoice.
A failed local action yields `completed_with_exceptions` and remains visible in
the action list.

Actions are recorded even when there was nothing to do, so the record answers
"was their line suspended?" with "they had none" rather than with silence.

The call is idempotent: a second request for somebody already offboarded returns
the existing record rather than re-asking a carrier to suspend a line it is
already suspending.

The same transaction preserves the last-owner invariant, revokes MFA elevation,
stops organization-funded internet calls through the shared calling lifecycle,
expires local work entitlements, and cancels only safe requested/reserved
top-ups. Paid top-ups require a refund; supplier-in-flight or unknown line and
top-up outcomes remain held and `pending_carrier` until reconciled.

### Personal service is untouched

Offboarding reaches only what the organization paid for. A line the same person
bought themselves is on an order with no `payer_organization_id`, and every
query here joins through that column — so it is out of scope by construction
rather than by a filter somebody remembered to add.

## 7.43 Amendment — The Internal Operations Surface (US-41)

Chunk 25. Eight endpoints under `/v1/operations`, and the first thing to say
about them is who cannot reach them.

### Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /operations/exceptions` | The queue, filtered by kind and searched by support-reference prefix |
| `GET /operations/actions` | Every operator decision, newest first |
| `POST /operations/supplier-attempts/{attempt_id}/resolution` | Settle a lost supplier outcome, after reconciliation |
| `POST /operations/payment-discrepancies` | Match an unmatched bank receipt to customer service credit |
| `POST /operations/call-charges/{charge_id}/correction` | Replace a call charge through V03's bounded correction path |
| `POST /operations/exceptions/{exception_id}/dismissal` | Close an item that needs nothing, with a reason |
| `POST /operations/lines/lookup` | Confirm a line from a masked identifier |
| `GET /operations/organizations/{organization_id}/lines.csv` | One tenant's lines, masked, audited |

### A separate audience, not a separate permission

Every route verifies a token minted for the `admin` audience. An enterprise
administrator — however senior inside their own organization, holding every
permission §7.34's matrix can grant — holds a token for a different audience and
receives `401`. There is no operations permission an organization could be
granted, because operations privileges are not expressed in the tenant matrix at
all. That is the strongest form the separation can take: not a check somebody
could widen, but an absence of any path to widen.

### Every action carries a reason and an idempotency key

Both are required by the request schema and the reason is required again by a
database check. A default reason is no reason, and a server-generated
idempotency key would make a replay a second action. Replaying a key returns the
decision that already exists — same action id, same `ledger_entry_id`, nothing
posted twice.

### `409 reconciliation_required` is a refusal, not a warning

`POST /supplier-attempts/{id}/resolution` has no `reconciled` checkbox. The
stored attempt must already be `held_for_review`, proving that reconciliation
against the original supplier completed without a definitive answer. Otherwise
the request fails with `409 reconciliation_required` and remains unchanged.
Confirming success additionally requires `provider_reference` and a local
adopted carrier line with that supplier reference. Confirming failure is refused
when a local carrier line already proves that service was adopted.

Related refusals: `409 attempt_already_settled`,
`409 supplier_success_not_adopted`,
`409 supplier_failure_has_adopted_service`, `400 one_identifier_required`.

### The one money path posts, it does not set

`POST /operations/payment-discrepancies` names an open unmatched-bank-transfer
exception and a receiving customer service-credit account. The exception's
immutable bank receipt supplies the amount, currency, value date and
settlement-clearing account; the caller cannot choose them. The response carries
the `ledger_entry_id` of the balanced entry. No endpoint accepts a balance, and
no operations route is a `PUT` or `PATCH`.

`POST /operations/call-charges/{id}/correction` delegates to V03's correction
service. It preserves the original charge, posts only the bounded difference,
requires the exact open call exception and records the replacement charge and
journal entry in the immutable operator action.

Exception dismissal is intentionally narrower than exception visibility.
Unmatched payments, excess payments, refunds, disputes, settlement mismatches
and all call-liability kinds cannot be dismissed; they must use a constrained
resolution path.

### The lookup is a `POST` because it writes

`POST /operations/lines/lookup` records who looked before it returns the view. A
`GET` that writes an audit row is a `GET` that lies about being safe to retry,
and a caching layer would eventually make the record wrong. The response carries
`access_action_id` so the operator can see that looking was recorded.

It takes exactly one identifier — line id, ICCID or E.164 — and returns trailing
digits only. Accepting a whole ICCID is not disclosure: it is what the customer
read out. Returning one they had not is. §6.51's sealed activation material has
no field in any response shape here.

### The export's tenant scope is a join

`GET /operations/organizations/{organization_id}/lines.csv` reaches a line only
through an order whose payer *is* that organization, so there is no filter
parameter an operator could widen. Every cell passes `csv_safe`, and the export
writes its own `view_sensitive_record` row.
## 7.44 Amendment — Correlation, Redaction and Operational Metrics (US-42)

Chunk 26, subchunks A–C. Two new endpoints and one new header on **every**
response.

### The correlation header

Every response carries `X-Correlation-Id`. A client may send its own on the
request and it is kept, so a mobile app's own identifier survives into our logs
and a support ticket can quote one id that means the same thing on both sides.

A supplied id is **validated, not trusted**: it is echoed into a response header
and written into every log line for the request, so an unvalidated one is both a
header-injection vector and a way to write arbitrary text into our logs. Ids
that are not 8–64 characters of `[A-Za-z0-9._-]` are replaced with a generated
one rather than truncated — truncating turns a caller's id into a *different*
id, and then their logs and ours disagree about what the request was called.

The header is in the CORS `expose_headers` list, or a browser would set it and
then hide it, which looks identical to not setting it at all.

### Browser origins are configured, not derived

`CORS` previously allowed exactly `DASHBOARD_BASE_URL`. V05 put a consumer
calling client in a browser, so the allowed set is now
`DASHBOARD_BASE_URL` plus `ADDITIONAL_BROWSER_ORIGINS` (comma-separated). It is
a list rather than a wildcard because `*` with credentials is refused by every
browser anyway and reads, wrongly, as though it works.

In production, an origin that is `http://` or names localhost fails at startup.

### Endpoints

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /v1/admin/metrics` | admin session **or** `METRICS_SCRAPE_TOKEN` | Prometheus text format |
| `GET /v1/admin/metrics.json` | the same | The same observation, for a dashboard |

**Why a second credential.** A scraper is a process, not a person, and has no
way to complete an operator login. Giving it one would put an operator
credential in a scrape config, which is how operator credentials end up in
monitoring repositories. `METRICS_SCRAPE_TOKEN` grants exactly this one read;
unset, the endpoints are admin-only. The comparison is constant-time.

### Null is not zero

Every "oldest" and "lag" field is nullable and **absent means never observed**.
A system that has never recorded usage and one whose usage is perfectly fresh
would report the same number if absence collapsed to zero — one is healthy, the
other has a poller that never started. The Prometheus rendering omits the sample
line entirely rather than exporting `0` or `-1`.

### Carrier and calling failures are separate series

`unknown_supplier_outcomes` and `unknown_call_outcomes` are counted apart, as
the calling amendment requires. They share a supplier and nothing else: a
stalled eSIM issuance and a lost call outcome need different people, different
runbooks and different urgency, and one combined number would read green while
either half was on fire.

`quarantined_events` is likewise kept apart from `unmatched_events`. An
unmatched event arrived early and is ordinary; a quarantined one contradicted
our records and is a security signal.

## 7.45 Amendment — Mobile Outbound Identity Preview (US-47)

V04 adds `identity_e164` to `GET /v1/calls/eligibility`. It is the same
server-selected outbound identity later pinned to an authorized attempt, so the
mobile client can show the recipient-visible number before reserving money.

The field is response-only. The client still cannot nominate an identity, and
the preview remains non-mutating: it writes no attempt and holds no balance.

## 7.46 Public preview website (isolated Worker, outside FastAPI)

Only HTTPS same-origin POSTs on damdam.tel, without query strings. No public reads.

* /early-access accepts up to 4096 bytes of JSON with email, kind
  (personal/team), locale (en/fr), website (empty trap), token (Turnstile).
  Valid requests including repeats return an empty 204. Errors use 400
  for malformed input, 403 for origin or verification failure, 413 for
  oversized bodies, 429 for throttling and 503 for unavailable services.
* /metrics accepts an empty body and an X-DamDam-Event header containing
  en or fr, a dot, and view/access/pilot/contact. Only after opt-in.
  No email, URL, preview digits or device details. Returns 204 on acceptance.
* No messages, accounts, billing or calls are triggered. See data model §6.61.

## 7.47 Amendment — Campaign totals on the public preview

After opt-in, a view sent to `POST /metrics` (§7.46) may include
`X-DamDam-Campaign` with three dot-separated categories in the order
source, medium, campaign. For example, `google.cpc.launch` is valid.
The browser classifies unknown values as `other`, missing values as
`none` and omits the header for untagged views. The Worker validates
each position against its own list. It returns 400 for invalid categories
or a campaign header on a click. Tagged views count toward both the
general view total and the campaign breakdown (§6.62 of the data model).
