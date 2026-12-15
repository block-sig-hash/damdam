# External decision register — D1–D6

Opened by [chunk 01](chunks/01-scope-and-specifications.md) on 8 September 2026.
This is the repository's authoritative record for the six external gates named
in [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) §5.

**All six start OPEN.** Nothing here is closed by a passing test, a mock, a
vendor marketing page or a prior conversation. A decision closes only when this
file records the owner, the decision, the supporting artifact and its date.

Two rules apply to every row:

- **A proposed default is not an approval.** Where the plan proposes a default,
  it is recorded below as *proposed*, attributed to the plan, and it stays
  proposed until the named owner records a decision here. Chunk 01 did not
  obtain founder approval for anything and does not claim to have.
- **A gate blocks acceptance of dependent scope, not all progress.** Claude
  finishes the independent preparatory work, names the exact missing input, and
  leaves the remainder explicitly open. Codex may accept a named preparatory
  subchunk while the gate stays open.

## Register

### D1 — Telnyx carrier capability and commercial terms

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder + Telnyx commercial/technical team |
| Blocks | Live carrier implementation acceptance; saleable catalog; any public coverage claim |
| Chunks gated | 03 (feasibility), 15 (line lifecycle), 16 (usage/charging), 17 (controls), 29 (physical pilot) |
| Chunks that may still progress | 05, 09, 10, 11 with generic contracts, fixtures and recovery logic |

Required evidence, all in writing from Telnyx:

1. Consumer-handset and resale eligibility for the branded eSIM product.
2. Whether the *same* eSIM profile carries data and native-dialer voice
   (incoming and outgoing) in each proposed market.
3. Mobile Voice production-access terms — including any account-, market- or
   use-case-specific beta/preview restriction, support commitment, API
   stability and SLA despite the current public page no longer showing the
   earlier beta warning.
4. A capability matrix by profile/IMSI, visited network, device and service.
   The "650+ networks / 180+ countries" figure is a data claim and is not
   evidence for voice, inbound calls, local numbers or permanent roaming.
5. Assigned-number countries, first-activation requirements and voice-roaming
   requirements.
6. All-in rates for calls to Nigeria: mobile and landline, connection fees,
   billing increments, inbound charges, roaming, minimum commitments, taxes.
7. How caps, usage records and corrections are exposed, and whether hard
   spending enforcement works supplier-side while the app is closed.
8. A test account and rate deck.

Recorded so far: the documentation review dated 8 September 2026 in
[IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) §5. That is a reading of public
documentation, not commercial confirmation, and it does not move D1.

#### Evidence rechecked — 2026-09-27 — carrier/mobile-voice track

- Gathered by: Codex from current public Telnyx product, pricing and developer
  pages. **Not a decision. D1 stays OPEN.** No account was opened, no supplier
  contact was made, no API call was authenticated and no paid action occurred.
- Material change: the public Mobile Voice page no longer carries the earlier
  beta/API-coming-soon language, and a Mobile Voice Connections API reference
  now exists. Telnyx markets number assignment, policies, CDR visibility and
  enterprise SLAs.
- Still missing: written consumer resale eligibility, account-specific terms,
  voice coverage by market/network/profile, certified handset matrix, number
  availability, roaming/permanent-roaming position, Nigeria rate deck, hard
  data/voice spending bounds, WDR/CDR correction behavior and test access.
- Pricing remains insufficient for an offer: the general page says "from $5
  per SIM per month" while the detailed Mobile Voice page says custom and
  carrier fee plus SIP-trunking fee. Neither supplies an all-in Nigeria route.
- Artifacts: refreshed
  [telnyx/CAPABILITY-MATRIX.md](telnyx/CAPABILITY-MATRIX.md) and
  [telnyx/ENQUIRY-DRAFT.md](telnyx/ENQUIRY-DRAFT.md), plus the staged
  [D1 closure checklist](telnyx/D1-CLOSURE-CHECKLIST.md). The draft remains
  unsent.
- Founder input recorded 27 September 2026: Ibrahim Adamu, Tech Lead,
  authorized sending the carrier/mobile-voice and internet-calling enquiries
  to `sales@telnyx.com`; Nigeria is the initial candidate market; no Telnyx
  account exists. The business contact is retained outside this public
  repository. The founder subsequently confirmed projected first-year annual
  customer revenue of USD 50,000 and a November 2026 launch target. Outreach
  now waits only on the approved mail connection. This authorization does not
  permit account creation, acceptance of terms, payment details, provisioning,
  calls or spend, and it does not close D1.

#### Evidence gathered — 2026-09-09 (chunk V01, US-44) — internet track

- Gathered by: Claude, chunk V01. **Not a decision. D1 stays OPEN.**
- Method: independent reading of current official Telnyx documentation.
  No account, no API call, no SDK installed, no contact with Telnyx.
- Scope: **internet calling only.** This adds an internet track to D1 and
  changes nothing about the carrier evidence recorded on 2026-09-08.
- Artifacts: [voice/CAPABILITY-MATRIX.md](voice/CAPABILITY-MATRIX.md),
  [voice/API-CONTRACTS.md](voice/API-CONTRACTS.md),
  [voice/COST-MODEL.md](voice/COST-MODEL.md),
  [voice/LEGACY-REUSE.md](voice/LEGACY-REUSE.md),
  [voice/GO-NO-GO.md](voice/GO-NO-GO.md),
  [voice/ENQUIRY-DRAFT.md](voice/ENQUIRY-DRAFT.md) (**unsent**).

Additional evidence D1 now requires for the internet track, none of it
obtainable without an account:

9.  Whether a WebRTC telephony credential can register and create ordinary
    parked calls while being unable to connect directly to PSTN or emergency
    routing; and which signed event fields bind the parked leg to one device
    credential. **No per-destination token scope is documented**, and emergency
    calls are documented to bypass parking.
10. The provider-enforced lifetime of a client-created parked leg, the reaction
    time of the Daily Spend Limit, hangup delay, and whether these establish any
    finite hard-prepaid bound.
11. Nigeria outbound rates, billing increment, minimum duration and connection
    fee. Not published; `GET /v2/public/pricing` returns HTTP 404
    unauthenticated.
12. Whether Nigeria requires Level 2 destination verification.
13. Native proof for the current SDK on React Native 0.86 / React 19 and browser
    support. The published peer ranges include these versions, but installation,
    native builds and calls have not been tested.

Two published unit inputs are recorded: WebRTC and Voice API usage are each
listed at **$0.002/min**. The number and duration of billed components, CDR
correlation and Nigeria termination price for the chosen topology remain
unknown. No comparison with carrier calling is possible until item 11 and live
CDR evidence are available.

#### Evidence gathered — 2026-09-08 (chunk 03, US-35)

- Gathered by: Claude, chunk 03. **Not a decision. D1 stays OPEN.**
- Method: independent re-verification against current official Telnyx pages.
  No account, no API call, no contact with Telnyx.
- Artifacts: [telnyx/CAPABILITY-MATRIX.md](telnyx/CAPABILITY-MATRIX.md),
  [telnyx/API-CONTRACTS.md](telnyx/API-CONTRACTS.md),
  [telnyx/GO-NO-GO.md](telnyx/GO-NO-GO.md),
  [telnyx/ENQUIRY-DRAFT.md](telnyx/ENQUIRY-DRAFT.md) (**unsent**).

Confirmed against current documentation:

- VoLTE is **still beta**, verbatim: "VoLTE is in beta. API reference and
  detailed configuration docs coming soon." The API reference itself does not
  yet exist.
- Branded eSIM resale is supported, including `product: "whitelabel"` and
  `whitelabel_name`, the service name shown on the handset.
- Data, voice and the assigned number sit on one SIM Card resource; the assigned
  number is the documented outbound caller ID and inbound rings natively.

Newly established, and material to the plan:

- **Voice coverage is entirely undocumented.** The 650+ networks / 180+ countries
  figures appear only on data pages, qualified as "5G & 4G (LTE) networks". The
  VoLTE pages carry no coverage figure, country list or roaming statement.
- **No mobile-voice per-minute rate is published at all**, for Nigeria or any
  destination. A rate deck via sales is a hard prerequisite.
- **No voice spending cap is documented.** Data has a supplier-side `data_limit`
  with unquantified enforcement latency; voice has no documented equivalent.
  This is in direct tension with the prepaid promise under D5.
- **eSIM activation codes are one-time use** — a lost profile requires a new
  purchase. This reshapes device replacement and account recovery.
- **The product is framed as IoT**; every device guide is a router or dev board.
  No consumer-handset VoLTE matrix is published.
- Messaging on cellular numbers is documented as **"coming soon"**.
- `POST /actions/purchase/esims` has **no idempotency key**. `tags` plus
  `GET /sim_cards?filter[tags][]=` is the only documented reconciliation path,
  and its post-purchase consistency is itself undocumented.

Questions 1–8 above all remain unanswered. The enquiry draft is prepared and
**has not been sent**; sending it is the founder's decision.

**Explicitly not assumed:** that Telnyx can present a third-party verified +234
caller ID on the cellular line. External CLI is deferred (see D2) and is not a
launch disqualifier.

### D2 — Market, coverage, device and number policy

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder / product |
| Blocks | Public claims, launch eligibility rules, catalog contents |
| Chunks gated | 09 (catalog), 19 (plans UI), 20 (installation guidance) |
| Chunks that may still progress | Eligibility engine and a clearly test-only catalog |

Required decisions, keeping the four kinds of coverage distinct: selling
markets (where a customer may buy), visited countries (where the eSIM works),
calling destinations (who can be called), and supported devices.

**Proposed default recorded in the plan, not approved:** a new carrier-assigned
number is the launch identity, with **no promise of +234 retention or porting**.
External verified caller ID and app/browser VoIP are deferred. This is the
plan's proposal; the founder owns confirming it before any plan is published.

### D3 — Legal seller entity

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder + cross-border tax/legal advisers |
| Blocks | Merchant onboarding, seller identity on receipts, tax configuration |
| Chunks gated | 12, 13, 14 for live mode; 30 for launch disclosures |
| Chunks that may still progress | A configurable seller/money model with no hardcoded structure |

US LLC (Atlas), UK operating company and Isle of Man were all evaluated and
**none was selected**. Nigerian treatment must be assessed alongside. The
existing UAE-parent recommendation in `docs/corporate-structure.md` is a prior
recommendation, not a decision, and the product reset does not confirm it.

`data-model.md`, `api-spec.md` and receipts must carry the selling legal entity
as data. No chunk may hardcode an entity or a tax treatment.

### D4 — Payment processors and merchant approval

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder + payment providers |
| Blocks | Live payments of any kind |
| Chunks gated | 12, 13, 14 for live mode; 24 for enterprise funding |
| Chunks that may still progress | Payment abstractions plus a selected provider's sandbox |

Required in writing: telecom-category approval, merchant and settlement
eligibility for the D3 entity, fees, FX, reserve terms, refund and dispute
handling, and renewal support if subscriptions are ever promoted into scope.

Paystack is retained **conditionally** for approved local NGN business through a
matching merchant entity. The global processor is undecided; Stripe is a
candidate only. **Stripe-specific code requires a recorded selection here
first** — a generic payment boundary does not.

### D5 — Charging, refund and funding policy

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder / product + finance |
| Blocks | Final checkout and billing behavior, published plan terms |
| Chunks gated | 13, 14, 16, 17, 24 |
| Chunks that may still progress | Prepaid mechanics recorded as proposed, with no pricing guarantee |

**Proposed default recorded in the plan, not approved:** prepaid plans and
top-ups for consumers, and prepaid organization service balances for
enterprises. Recurring subscriptions are separately gated; the data model
should be able to support them without shipping them.

Also open: SKU margins, refund policy, enterprise funding/credit policy, and
whether the promised hard spending cap is achievable given D1's answer on
supplier-side enforcement. If it is not, the offered contract changes before
launch — an app-side balance computed from delayed usage records must not be
presented as a guaranteed hard cap.

### D6 — Release, hosting and device access

| Field | Value |
|---|---|
| Status | **OPEN** |
| Owner | Founder + release owner |
| Blocks | Signed staging builds, store submission, production release |
| Chunks gated | 26, 27, 29, 30 |
| Chunks that may still progress | Automation, local checks and written procedures |

Required: Apple and Google developer account access, signing material, domains,
hosting, secrets ownership, support ownership, and physical test devices for the
supported matrix. No fabricated signed-build, device or live-payment result may
be recorded anywhere in this repository.

## Product defaults and existing decisions

Family contacts and offline SOS removal are already authorized by the user
(plan §1); do not ask for that approval again. The four defaults below remain
proposals, not founder approvals. Use them for reversible preparatory work while
recording unresolved choices; do not invent approval for irreversible removal or
public service promises. Record any subsequent session decision here.

| Proposed default | Source | Owner | Consequence if reversed |
|---|---|---|---|
| Remove the remaining check-in / welfare workflow | Plan §1, "recommended scope interpretation" | Founder / product | Chunk 04 retirement scope changes; enterprise dashboard scope changes |
| ~~Email-based account identity and recovery, independent of SMS~~ **ADOPTED 2026-09-09 — see below** | Plan §1 | Founder / product | — |
| A new carrier-assigned number, no +234 retention promise | Plan §1, D2 | Founder / product | Chunk 15 number lifecycle and all plan copy change |
| Prepaid charging; recurring billing separately gated | Plan §1, D5 | Founder / product + finance | Chunks 13, 16, 17, 24 change materially |

Chunk 01 records these as proposed defaults exactly as the plan does. It did not
invent founder approval for any of them.

The welfare and identity defaults are product choices, not hidden additions to
D2's carrier-market gate. The assigned-number policy is under D2 and charging
is under D5. Each affected chunk must name its remaining choice explicitly.

## Product decisions recorded

#### Decision — 2026-09-09

- Decided by: Founder (Ibrahim Adamu).
- Decision: **Email is the launch account identity and the primary recovery
  channel.** Phone numbers remain *optional* verified identifiers, used for
  service-specific purposes — calling, provisioning and notifications — and not
  as the account identity. **Account recovery must not require access to a
  SIM.**
- Evidence: founder instruction given directly during the chunk 06
  implementation session on 2026-09-09. Not a supplier or contractual document.
- Chunks unblocked: **06** may implement email login and recovery rather than
  only the channel-agnostic core.
- Chunks still blocked and why: none by this decision. Live email *delivery*
  remains separately gated — chunk 06 ships a transport abstraction and a test
  transport, and no email provider is configured or authorised here.

#### Decision — 2026-09-09 (account enumeration and AC-01.7)

- Decided by: Founder (Ibrahim Adamu).
- Decision: **The pre-verification enumeration signal is removed.**
  `POST /auth/otp/request` returns the same public response regardless of
  account existence. Only *after* successful OTP verification may the response
  indicate whether the verified identifier belongs to an existing account and
  route the user accordingly. **Equivalent enumeration resistance applies to the
  email identity endpoints.**
- Explicit constraint: rate limiting, OTP-send throttling, **per-identifier
  cooldowns** and abuse controls must be preserved, so that the now-uniform
  response cannot be used to flood a victim's phone or mailbox.
- Evidence: founder instruction during the chunk 06 session, 2026-09-09.
- Chunks unblocked: 06.
- Consequence: `prd.md` AC-01.7 and `api-spec.md` are amended rather than
  contradicted; the `account_exists` and `account_not_found` pre-authentication
  responses are withdrawn.

## Recording a decision

Append a dated entry under the relevant gate:

```
#### Decision — <YYYY-MM-DD>
- Decided by: <name/role>
- Decision: <what was decided>
- Evidence: <contract, email, dashboard export, dated document>
- Chunks unblocked: <list>
- Chunks still blocked and why: <list>
```

Then update [STATUS.md](STATUS.md) for every chunk whose gate changed. Do not
delete a superseded decision; append the replacement.

## Approved product change — 9 September 2026: three calling interfaces

- Decided by: founder, in this session: “ok go ahead with what you recommend”,
  following the recommendation for outbound mobile/browser calling alongside
  independently verified carrier voice.
- Decision: implement [VOICE-EXPANSION.md](VOICE-EXPANSION.md). Internet-only service
  is allowed; inbound app/browser ringing and third-party verified CLI remain
  deferred. Assigned identity per mode must be authorized by the provider;
  common-number reuse is a target, not a promise.
- This supersedes D2's blanket app/browser deferral above. It does not settle
  markets, rates, D3 entity, D4 processors or the unresolved D5 commercial policy.
- D1 now has **separate carrier and internet-voice evidence tracks**. Both remain
  OPEN for live offers. V01 owns internet authorization, billable legs, rate deck,
  caller identity, resale eligibility, termination bounds and unsent enquiries.
  V02–V05 may implement documented/simulated scope, naming every live gap.
- D2 adds internet selling origins/destinations and supported browsers/OS; D3/D4
  must cover the expanded service; D5 adds mode-specific tariffs and bounded
  cross-mode exposure; D6 adds browser and outbound-mobile device evidence.
- This is a scope approval, not acceptance of any new implementation or evidence
  of external approval. Preserve the carrier proof requirements in chunk 03.

## Browser calling pilot — 11–14 December 2026

The first milestone is outbound browser calling through Telnyx. The public
website uses damdam.tel. Country codes identify numbering plans only.
Enable destinations individually after confirming supplier permissions,
pricing, billing increments and applicable approvals. See the
[browser margin pilot](browser-margin-pilot.md) for the pricing model.
Payment acceptance and release gates remain open.

### Public preview and signup update — 13 December 2026

The damdam-public Worker now serves six indexable routes on damdam.tel.
The English and French homepages link to localised /privacy and /terms pages.
The production marketing layer in apps/dashboard/scripts/build-public.mjs
replaces the source dashboard’s email CTAs with a single early-access flow.
The Next.js development server alone does not show the published flow.
Registration, calling, payment, dashboard and product API routes remain closed.

The separate prelaunch databases are documented in data-model §6.61 and the
two POST handlers in api-spec §7.46. The website uses the trading name and
hello@damdam.tel for now. Confirm the operator’s legal name, business address,
transfer arrangements and terms before offering calls or accepting payments.
The early-access form requests an invitation only. Do not email the list for
other purposes.

#### Build and release

From apps/dashboard use Node 22.13+ with project dependencies installed. Run
npm run build and npm run start -- -H 127.0.0.1 -p 3197. In a second terminal
run node --test scripts/public-worker.check.mjs then
node scripts/build-public.mjs > /tmp/damdam-public.mjs.
Review only the generated files map for public assets. Do not publish the
Next.js server or upload credentials from the development environment.

Keep the production Worker module named worker.mjs and preserve its bindings.
The public site key belongs in the build. The matching Turnstile secret must
remain a secret_text binding named TURNSTILE_SECRET. Use the managed DamDam
early access widget with action early_access and hostname damdam.tel.
Bind SIGNUPS to damdam-waitlist and STATS to damdam-site-stats. Bind LIMITER
to the Workers rate limiter at 15 requests per 60 seconds per path and IP.
Keep the 03:17 UTC daily cleanup schedule. Preserve no-transform on HTML,
disable invocation logging and traces, and keep query string redaction on.
Check both languages in a browser after any deployment. Confirm zero analytics
before opt-in and after rejection, withdrawal and recognised privacy signals.

#### Operations

Read aggregate counts with scripts/site-stats.sql in damdam-site-stats.
Clicks are intent, never confirmed signups. In damdam-waitlist, use
SELECT kind, locale, count(*) FROM early_access GROUP BY kind, locale
for aggregate requests. Restrict addresses to authorised staff handling
invitations or verified deletion requests. No public list or export route
exists. No email is sent automatically. Check the Cloudflare scheduled events
for failures. The schema file is divided into two separate database blocks.

### Private identity pilot — 13 December 2026

Resend delivery uses a domain-scoped sending key and a single allowlisted
staging recipient. Open and click tracking are disabled. Check email quotas
and off-host backups before enabling customer accounts.

A separate Chromium harness using @telnyx/webrtc 2.29.0 registered the parked
browser connection with no outbound profile. It was disabled again. Two local
browser contexts exchanged synthetic audio over WebRTC. This did not exercise
the customer dialer, a telephone destination, carrier billing or emergency
restrictions. The live routes and the Voice API application remain disabled.
The dashboard still needs its live SDK adapter and server-side call controls
must be verified before an outbound trial.

### Bilingual dialler and free browser tests — 13 December 2026

The [website audit](public-site-audit.md) records the public deployment.
The public preview formats numbers locally. Campaign reports count only
opted-in views with recognised category buckets in the separate analytics
database. Keep campaign data separate from early-access addresses.

From apps/dashboard, with the production Next preview listening on loopback
port 3208, reproduce the export and check its links and public assets with

```sh
DAMDAM_EXPORT_PORT=3208 node scripts/build-public.mjs > /tmp/damdam-release.mjs
node scripts/audit-public.mjs /tmp/damdam-release.mjs
node --test scripts/public-worker.check.mjs
```

The private dashboard now has a Telnyx browser adapter behind
`NEXT_PUBLIC_TELNYX_PILOT`. Leave this flag off. The adapter was tested
with simulated events and is excluded from the public release. If the
start instruction fails, disconnect the registered browser and stop the
server attempt. No number purchase, paid test or route activation was
authorised. Verify carrier call correlation, outbound identity, permitted
destinations and cost controls before enabling telephone calls.

### Private browser call limits and wallet recovery — 13 December 2026

The 13 December build requested ten minutes by default. The caller could select
1, 3, 5, 10, 15, 30 or 60 minutes. The API still bounds the duration and
calculates the maximum at the published tariff. Device setup precedes
reservation. If the destination, currency, time limit or maximum differs
from the preview, the browser stops the attempt before dialling. A pending
stop retains the attempt for reconciliation. No new payment or API contract
is required.

The existing deadline worker checks up to 50 unused grants per run after
processing active deadlines. It skips locked attempts, consumed grants and
attempts with provider work. For an unused grant that expired, it releases
the hold without posting a charge. For an answered call, the renewal check
also asks both legs to stop after the approved interval. This check depends
on worker timing. The carrier duration limit remains essential. Once a call
has reached the provider, the supplier reconciliation rules continue to
apply to any remaining hold.

The browser checks used simulated balances. The API journey in
`tests/test_calling_api.py::TestBrowserWalletJourney` used real PostgreSQL
and synthetic provider events. From 90 NGN at a fixture rate of 30 NGN
per started minute, a ten-minute preview was unfundable. A three-minute
approval reserved 90 NGN. After 61 seconds of talk time and a repeated
hangup event there was one 60 NGN charge. When the reconciliation window
elapsed, the returning test customer had 30 NGN available. This is a test
fixture only. No customer funds, commercial tariff, Telnyx traffic or
payment settlement is involved. The live pilot remains disabled.

### Dialler preview and rate checks — 14 December 2026

The public
handset below the keypad opens a local preview. The private build asks
for confirmation before calling. The [pricing and pilot handoff](browser-margin-pilot.md)
documents the supplier import, the 33% approval checks and the pending Paris
deployment. No carrier route or customer payment was enabled.

### Shared phone keypad — 14 December 2026

The homepage preview and private calls page share one keypad and country
picker. Preview digits and searches stay in the browser. Run
`node scripts/build-flags.mjs` from apps/dashboard when updating flag-icons
or libphonenumber-js. Commit the generated image, licence, CSS and codes.
The static flag sheet avoids per-country requests. Ascension Island and
Tristan da Cunha use initials.

### Browser pickup and talk time — 15 December 2026

The private dialler defaults to 30 seconds and retains the longer options.
It rejects a quoted duration above the selection or below 30 seconds. The
[duration controls](voice/API-CONTRACTS.md#6-duration-and-spend-bounds) use
the destination answer for the talk clock and a separate unanswered timeout.
The carrier request allows 90 seconds for pickup. The browser allows a further
15 seconds for setup and status delivery. Voicemail or a carrier can answer
or end the attempt earlier. The talk allowance stays separate.
A simulated eight-second ring followed by a 30-second allowance stops at
38 seconds from dial, including when answer confirmation arrives two seconds
late. This result covers simulated provider events.

Before an owner-only test, set `CALLING_MAX_CALL_SECONDS=30` for the API and
worker and verify the returned quote, grant and start instruction. An isolated
PostgreSQL test confirmed the cap for a 600-second request. The browser default
alone is insufficient. Keep live routes disabled pending the carrier evidence
and independent review recorded in the [live gates](voice/GO-NO-GO.md).
