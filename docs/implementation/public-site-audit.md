# DamDam public website audit

14 December 2026 • [damdam.tel](https://damdam.tel/) • [Français](https://damdam.tel/fr)

The site collects requests for early access. Calling, sales, accounts and payments remain closed. The live site matched the audited release across 20 public paths and both localised error pages. This baseline predates the shared keypad and local flag sheet.

## Handset update

On 14 December the deployed preview passed checks for local number entry, keyboard activation, the handset dialog, early-access navigation and horizontal overflow at 320, 390, 768 and 1360 pixels. With analytics rejected, no POST was observed. The detailed performance and accessibility figures below are from the 13 December audit.

## Two items to verify

1. Confirm the operator's legal name, business contact address and international processing arrangements. The published notices use DamDam and hello@damdam.tel. Have counsel check them before selling services. The policies cover the current preview only.
2. Complete one [early access request](https://damdam.tel/#access) in a normal browser. The automated browser reached the production human check but did not finish it. The local test used [Cloudflare's test widget](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) and Siteverify with fixture hostname and action, saved one synthetic signup in memory and showed confirmation. Production rejected malformed input and invalid tokens. The form sends no automatic email.

## Checklist

| Check | Live implementation and evidence |
| --- | --- |
| Privacy policy | [English](https://damdam.tel/privacy) and [French](https://damdam.tel/fr/privacy) describe collection, purposes, providers, retention, withdrawal and rights. Operator review pending. |
| Terms and conditions | [English](https://damdam.tel/terms) and [French](https://damdam.tel/fr/terms) cover the free preview, limits, acceptable use and rights. |
| Frontend secrets | Public build uses an allowlist. No credentials found in public assets. The public Turnstile site key is expected. Its secret is bound server-side. Logs redact query strings and invocation logs and tracing are off. |
| HTTPS | HTTP and www returned 308 to the HTTPS apex. One-year HSTS, framing restrictions, no-referrer, CSP and disabled microphone, camera, payment and geolocation verified. |
| Cookie consent | Equal choices at the bottom. The footer reopens settings. Optional counts are off by default and the preference lasts 180 days. Rejection, withdrawal, Do Not Track and Global Privacy Control tested. No automatic analytics script in the live HTML. |
| Metadata | Six distinct titles and descriptions, canonical URLs and English, French and default language links. |
| Social preview | [English](https://damdam.tel/share-en.jpg) and [French](https://damdam.tel/share-fr.jpg) 1200 × 630 JPEGs. Open Graph and X card metadata include alternatives. |
| Favicon | SVG icon, PNG touch icon and legacy favicon redirect resolved. |
| Search discovery | [Sitemap](https://damdam.tel/sitemap.xml) has six pages. [Robots](https://damdam.tel/robots.txt) links to it. |
| Alternative text | Decorative SVGs are hidden from assistive technology. No unlabelled content images found. |
| Compression | JPEG cards are 55,763 and 65,845 bytes. They are excluded from the initial page load. Styles and scripts were served compressed. |
| Speed | Live Chromium spot checks below. |
| Contrast | Stronger key outlines, focus states and text. Automated axe checks against selected [WCAG 2.2](https://www.w3.org/TR/wcag/) rules found no violations in 32 checks covering eight page states at 390 and 1360 px in light and dark mode. This is a partial automated check. |
| Responsive layout | No horizontal document overflow detected at 320, 390, 768, 960 and 1360 px. The consent panel reserves its own space. |
| Custom errors | Unknown paths return localised 404 pages with noindex and a home link. Private routes return 404. |
| Links | 246 local references checked in the export. All 27 live checks passed, including both external policy links. |
| Form validation | Email, interest, language, input size, content, origin and challenge checks. Repeat emails leave existing entries unchanged and get the same response. |
| Spam protection | Managed Turnstile on submit, server verification, trap field and rate limiting. Live positive test pending. |
| Analytics | Opt-in aggregate counts in a separate private D1 database. No email, dialled digits, page URL or visitor ID in the analytics table. Counts for 13 December include test traffic. |
| Single CTA | Both audiences use one invitation form. Team links preselect the team option. |

## Dialling and navigation

* The [dialler](https://damdam.tel/#dial) searches 245 countries and territories by name, alias or dialling code. Checks included UK versus Ukraine, shared +1 destinations, pasting numbers, removing a national prefix and copying an international number. Clearing the whole number requires confirmation. The preview keeps digits in the browser and requests no microphone access.
* Site search covers the six public pages in the selected language. Search runs locally. Links to individual FAQ answers open their sections. The sticky header includes mobile navigation and a reading progress indicator. A skip link, visible focus, hover feedback and a back-to-top control support navigation.
* The theme switch persists the display setting. The floating contact control provides email and copy actions. The pages include update dates and print styling. The French print check retained expanded answers and the contact address.
* The signup flow includes a progress indicator and error, retry and success states. Live checks returned 400 for malformed input and 403 for a rejected challenge. The success test used a fixture. Password visibility controls were tested on the private dashboard sign-in and registration pages. The public form only asks for contact details and interest.

## Speed measurements before the keypad redesign

| Chromium viewport and page | Median largest contentful paint (range) | Median load event | Layout shift | Encoded resources |
| --- | ---: | ---: | ---: | ---: |
| Mobile 390 × 844, French | 1.40 s (1.12–4.96 s) | 1.66 s | 0 | 60.5 KB |
| Desktop 1360 × 860, English | 1.50 s (1.32–6.24 s) | 1.62 s | 0 | 59.9 KB |

Three cold, unthrottled Chromium loads per page before consent. These are lab measurements. No asset requests failed. Slow runs included first-byte delays of 3.55 s on mobile and 2.98 s on desktop. Repeat from another network before attributing the delays to a specific cause.

## Campaign reporting

For example, use [the launch link](https://damdam.tel/?utm_source=google&utm_medium=cpc&utm_campaign=launch). Only opted-in views with campaign tags contribute to campaign reports. The browser maps source, medium and campaign to the categories in [the Worker](../../apps/dashboard/scripts/public-worker.mjs). Unknown categories become `other` and missing values become `none`. The server rejects unrecognised header values. No raw query strings, individual histories or signup links are stored in these reports.

## Private reporting

Use Cloudflare D1 console with authorised access. Run [site-stats.sql](../../apps/dashboard/scripts/site-stats.sql) in **damdam-site-stats** for the last 90 days. These counters measure consented page views and clicks. Use the following in **damdam-waitlist** to count actual requests without exporting email addresses.

```sql
SELECT date(requested_at) AS day, kind, locale, COUNT(*) AS requests
FROM early_access
GROUP BY day, kind, locale
ORDER BY day DESC;
```

Both D1 databases were created with EU jurisdiction. Daily cleanup is scheduled at 03:17 UTC for 180-day signup retention and 90-day counters. Confirm the first scheduled run in Cloudflare. All 132 dashboard tests and three Worker checks passed. These include simulated failures and cleanup after a failed call start.
