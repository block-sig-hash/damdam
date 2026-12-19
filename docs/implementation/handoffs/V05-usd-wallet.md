# V05 follow-up for US-48 — personal wallet and call rehearsal

19 December 2026 · Base `1199401772bff558b8ff351231943966c98ac309` · Local branch `feat/us-48-v05-usd-wallet`

## Scope

The signed-in browser dialer starts in USD and can display NGN using the existing personal balance query. Switching currency invalidates the current quote and balance. The chosen currency follows authorization and retries. A mismatched server hold is stopped before dialing. History retains its original currencies. No currency conversion occurs.

Top-up amounts of 10, 20, 50 and 100 USD are local previews. No payment details are collected, no purchase is submitted and no balance is credited. The existing backend ledger, live route blocks and public preview are unchanged.

## Local evidence

- Dashboard test suite passed 174 tests. Lint, TypeScript and the production build passed.
- Chromium with a simulated session and intercepted API responses verified keyboard selection, USD to NGN switching, zero writes and viewport width at 1360 and 390 pixels in English and 320 pixels in French.
- 334 tests passed across the calling, PostgreSQL checkout and refund suites in an isolated PostgreSQL 16 database. The test client reported one upstream deprecation warning.
- The simulated USD journey used a 90 cent hold, an artificial 30 cent rate per started minute and a three-minute authorization to exercise release of unused funds. After 80 seconds of ringing and 30 seconds of conversation, repeated provider notifications produced one 30 cent charge and 60 cents available. The alternate currency retained its original balance. A separate pilot test checks the 30 second server cap.

## Release boundaries

Independent review is pending. This follow-up was implemented by Codex after the designated implementation tool could not authenticate. The previous V05 acceptance covers its original scope only.

The [Telnyx Dial contract](https://developers.telnyx.com/api-reference/call-commands/dial) reviewed on 19 December 2026 describes distinct answer and leg duration limits. The adapter requests 90 seconds for pickup with route retries off. A real call still needs the account controls in [the voice review](../voice/GO-NO-GO.md), including credential containment, caller ID and route approval, reliable termination and billable components for both legs. The pilot gateway and API still block live origination. No external telephone call, live payment, merchant approval, vendor message, deployment or release is evidenced by these tests.
