# DamDam private call pricing and pilot handoff

14 December 2026

The public Cloudflare site has an interactive preview. Entering a number and
tapping the handset opens a local dialog. It cannot place a call. The private
dashboard has a confirmation step with the destination, maximum charge and
duration. The live calling switches remain off. The Paris VM still runs the
previous pilot until owner sign-in and deployment.

## Supplier refresh

Run from apps/api with the project environment and a private working directory.
Keep both outputs outside the public export and source control.

```sh
umask 077
python -m app.calling.telnyx_catalog --key-file "$HOME/.config/damdam/telnyx.key" "$HOME/.config/damdam/telnyx-outbound-pricing.json"
python -m app.calling.margin "$HOME/.config/damdam/telnyx-outbound-pricing.json" "$HOME/DamDam-supplier-floors.csv" --fee-fraction 0.06
```

The [Telnyx SIP product](https://api.telnyx.com/v2/pricing/products/elastic-sip-outbound)
has carrier and origination variants. Preserve all rows, including variants
that share descriptions. The export assumes matching 60-second billing increments.
It adds $0.002 for a browser minute and $0.002 for Voice API control per SIP minute
using [Telnyx list prices](https://telnyx.com/pricing/voice-api). The worksheet
treats a listed per-call cost as an additional setup cost. The fee assumption of
6% covers payment costs in this scenario only. Confirm billable components, FX,
fraud costs, taxes, payment mix and prefix mappings against the contract and
observed records before approving any amount.

Each USD candidate divides its cost by 0.61 and rounds up to $0.001.
Use the higher of the price floor and the reviewed competitive benchmark.
See the pricing decision in DECISIONS.md. No rows are published by the importer.

## New-call guard

The API and worker take a private, read-only JSON file via
`CALLING_REVIEWED_COSTS_FILE`. An empty review is `{"routes":[]}`. Each
reviewed prefix needs a currency, evidence, an expiry with UTC offset,
fee_fraction, minute_cost and setup_cost. The last two are conservative
all-in upper bounds in the selling currency for every applicable origin and
network under that prefix. Effective payment fees must include the fixed fees
at the smallest permitted top-up. Confirm approvals independently. The data
model validates the presence of an evidence reference, not its authenticity.

Load reviews consistently and restart the API and worker together when changing
the file. Outside fixture tests, missing, invalid or expired costs close new
pricing. The longest matching prefix in that currency wins. The guard requires
60-second increments with a zero or 60-second minimum. Both retail components
must be representable in the selling currency, and each must leave 33% after
costs. The check runs before preview and reservation, at start and before grant
consumption. Existing settlement and termination remain independent. No new
ledger schema, customer endpoint or payment processor selection is involved.

## Deployment boundary

The local source archive includes API and dashboard build inputs. It excludes
credentials, rate sheets, environment files, caches and compiled dependencies.
On the VM, check the current Compose configuration and image tags, create a
rollback point and build for Arm from source. Keep the API, worker and beat on
the same candidate version. Keep the dashboard owner-only and preserve the
two existing public ingress paths. Leave provider access, outbound routing and
payment collection disabled. Verify health, migrations, worker ping, the
private owner session and blocked public access before promotion. No message
or telephone test is included in this release.
