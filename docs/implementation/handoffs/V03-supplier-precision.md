# V03 follow-up · US-46 · Supplier precision

19 December 2026 · Local branch `fix/us-46-v03-supplier-precision`, base `4c090be599722ca93e223d4cdcb95508dee2e51d`

## Findings

A supplier can invoice multiple fractional-cent charges for a single connected minute. Rounding the lines before storage lost the smaller component, and amounts with distinct sub-cent costs could pass the replay comparison. Supplier observations now retain their exact values within the existing numeric(20,6) column. A value outside that precision fails explicitly. The currency total still rounds once to the minor unit for reporting. No change to customer charging, wallet postings, database schema or active call routes.

## Verification

A new PostgreSQL regression first reproduced the discrepancy. With decimal inputs of 0.193 and 0.002 USD, the persisted components sum to 0.195 and the cents report is 0.20. Replay of an identical amount produces no second cost. A differing fractional amount raises a conflict. The wallet balance is unchanged. All 273 calling tests passed with a single upstream deprecation warning. Ruff on the changed files and mypy on the API passed.

## Remaining work

The patch is local and awaits independent review. No historical amounts were rewritten. Reconcile any previously rounded carrier records against original provider evidence before replay. The signed call.cost payload still needs a reviewed mapping to the supplier records for linked attempts. Do not attach standalone carrier probes to customer accounts. Keep the deployed live route closed until the project’s independent evidence requirements are met.
