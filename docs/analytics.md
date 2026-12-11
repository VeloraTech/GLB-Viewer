# Website analytics setup

## Recommended direction
Remove the unused Plausible placeholder and use a privacy-conscious, opt-in analytics provider. A good low-cost starting option is the hosted GoatCounter service: its aggregate mode does not store IP addresses, full User-Agent strings or browser identifiers, and does not use cookies or localStorage. It can record aggregate pageviews, referrers, browser/OS categories and custom events. Its hosted dashboard requires an owner email address; this is separate from visitor tracking.

Official privacy details: https://www.goatcounter.com/help/privacy
Event API: https://www.goatcounter.com/help/events

## What we should measure
- Aggregate page views and approximate unique visitors.
- Referrer domains and campaign source where available.
- Browser, operating-system and screen-width aggregates.
- Download button clicks, outbound GitHub clicks and platform-guide clicks.
- FAQ opens, FAQ search usage and category selection.
- Browser demo started, local file picker opened, sample loaded, export clicked, and high-level tool categories used.

## What we should never collect
- Model contents, filenames, file paths, thumbnails, screenshots or model dimensions.
- Full query strings, user-entered text, form contents or arbitrary DOM text.
- Persistent visitor identifiers, fingerprints, session replay or heatmap recordings.
- Diagnostic reports, browser console output or detailed per-user click trails.

Event names should be fixed labels such as `download_windows`, `faq_open_privacy`, `demo_started`, `demo_export_clicked` and `outbound_github`. Do not attach filenames, model names, file sizes or user-provided values.

## Heatmaps
Do not add session replay or conventional per-user heatmaps. They collect more detailed interaction data than this product needs and conflict with the privacy-first position. Aggregate FAQ-open counts, section visibility and click totals provide actionable evidence without reconstructing individual visitor journeys.

## Setup required
The project does not yet have an active GoatCounter site code. Create a GoatCounter site for the exact published hostname `veloratech.github.io` (or the precise site URL accepted by the provider), then add its endpoint to the website's analytics configuration. Until that owner-side setup is completed, analytics should remain disabled rather than sending data to an invalid endpoint.

## Public metrics
GitHub release download counts can be shown as Shields badges because GitHub exposes those as public release metadata. Do not publish website analytics dashboards or visitor counts by default. Keep the owner analytics dashboard private.
