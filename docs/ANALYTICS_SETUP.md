# Privacy-first website analytics setup

## Current state
Analytics is deliberately **off**. The old Plausible script pointed to `glb-viewer.pages.dev`, an unconfigured domain, and has been removed. No visitor analytics are being sent by the site right now.

## Suggested provider: GoatCounter
For this static GitHub Pages site, GoatCounter is a lightweight, privacy-oriented option. It can report aggregate page views, referring sites, country-level summaries, browser/device categories and custom events without requiring session replay or heatmaps. Review its current data policy and terms before enabling it: https://www.goatcounter.com/help/privacy

The project has not created a GoatCounter account or site code. Do not invent one or enable the placeholder until the owner has registered and chosen the site code.

## Enable it
1. Create a GoatCounter site at https://www.goatcounter.com/ and choose a site code/hostname.
2. In `docs/index.html`, uncomment the optional script immediately before `</body>`.
3. Replace `YOUR-SITE` with the exact site code provided by GoatCounter.
4. Publish the GitHub Pages update and verify page views in the GoatCounter dashboard.
5. Add the same script to `docs/privacy.html` only if you intend to measure privacy-page views too; update the privacy notice before enabling it.

The current event adapter in `docs/script.js` reports only generic events: download click, demo open, file-picker interaction, GLB export click and FAQ interactions. It does not include the selected file name, path, file size, model content, thumbnail, scene data, a persistent visitor identifier or a fingerprint.

## Heatmaps and session replay
Do not add heatmaps or session replay. They can record user-specific cursor behaviour, text and interface state. That is not necessary to answer the project's growth questions and is difficult to reconcile with the product's privacy-first promise.

## What to monitor
- Page views and unique visitors (provider-defined, aggregate estimates).
- Referring domains and landing pages.
- Download CTA clicks and outbound GitHub release clicks.
- Demo opens, file-picker use and export-button clicks (not whether a model was successfully parsed).
- FAQ searches, topic filters and opened questions.
- GitHub release asset download counters and repository clone/visitor stats remain separate public GitHub metrics.

## What not to claim
- A click on Download is not a confirmed installation.
- GitHub clones are not unique people or successful installs.
- Analytics unique visitors are provider estimates, not verified identities.
- Heatmaps, session replay, fingerprinting and individual visitor tracking are intentionally excluded.
