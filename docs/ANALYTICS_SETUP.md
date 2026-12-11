# Privacy-first website analytics setup

## Current state
Analytics is deliberately **off**. The old Plausible script pointed to an unconfigured domain and has been removed. No visitor analytics are being sent by the site right now.

## Suggested provider: GoatCounter
GoatCounter is open source and offers a free, donation-supported hosted service for reasonable public-site usage. It reports aggregate visits, referrers, browser/system categories and custom events. Its published design does not store IP addresses or full User-Agent strings in the database. To estimate unique visits, it temporarily uses the site ID, IP address and User-Agent in memory for up to eight hours; this mapping is not persisted. Individual pageview collection is disabled by default. Review its current documentation and policy before enabling it:
- https://www.goatcounter.com/
- https://www.goatcounter.com/help/sessions
- https://www.goatcounter.com/help/privacy
- https://www.goatcounter.com/help/js

The project has not created a GoatCounter account or site code. A hosted account requires an email address. Do not invent a site code or enable the placeholder until the owner has registered and chosen the settings.

## Recommended collection settings
- Keep individual pageview/session-level storage disabled.
- Disable screen-width collection if it is not needed.
- Disable country/location collection if it is not needed.
- Retain aggregate visit counts and referring domains.
- Do not enable any feature that stores raw per-visit records.
- Keep custom events limited to broad interaction names and fixed FAQ categories.

## Enable it
1. Create a GoatCounter site at https://www.goatcounter.com/ and choose a site code/hostname.
2. Review the data collection settings above.
3. In `docs/index.html`, uncomment the optional script immediately before `</body>`.
4. Replace `YOUR-SITE` with the exact site code provided by GoatCounter.
5. Publish the GitHub Pages update and verify page views in the GoatCounter dashboard.
6. If analytics is also desired on `privacy.html`, add the same script there and keep the privacy notice accurate.

The event adapter in `docs/script.js` reports generic events: direct Windows download clicks, platform-option clicks, demo opens, file-picker interactions, export-button clicks, FAQ search/filter/open interactions and GitHub outbound clicks. It does not include the selected file name, path, file size, model content, thumbnail, scene data, query text, persistent visitor identifier or fingerprint. Event counts are sent as events without session deduplication.

## Heatmaps and session replay
Do not add heatmaps or session replay. They can record user-specific cursor behaviour, text and interface state. That is unnecessary for the project's growth questions and conflicts with a strict privacy-first promise. GoatCounter does not provide heatmaps or session replay.

## What to monitor
- Aggregate visits/unique visits and page views.
- Referring domains and landing pages.
- Windows installer download clicks and platform-option clicks.
- Demo opens, file-picker use and export-button clicks (not whether a model parsed successfully).
- FAQ searches, topic filters and opened questions.
- GitHub release asset download counters and repository clone/visitor stats remain separate public GitHub metrics.

## What not to claim
- A click on Download is not a confirmed installation.
- GitHub clones are not unique people or successful installs.
- Analytics unique visits are provider-defined estimates, not verified identities.
- Heatmaps, session replay, fingerprinting and individual visitor tracking are intentionally excluded.
