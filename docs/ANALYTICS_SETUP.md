# Privacy-first website analytics

## Current configuration
The site is connected to the project's GoatCounter instance:

- Counting endpoint: https://coachlogic.goatcounter.com/count
- Script: https://gc.zgo.at/count.js
- Loader: `docs/analytics.js`

The loader is included by the homepage, privacy notice and guide pages. It sends page views through GoatCounter and the site adapter in `docs/script.js` sends a limited set of generic interaction events.

## Collection boundaries
- Keep individual pageview/session-level storage disabled in GoatCounter.
- Disable screen-width collection if it is not needed.
- Disable country/location collection if it is not needed.
- Do not enable features that store raw per-visit records.
- Do not add heatmaps or session replay.
- Do not send model names, model contents, file sizes, thumbnails, local file paths, persistent identifiers, fingerprints or FAQ search text.

GoatCounter's documented unique-visit calculation temporarily uses the site ID, IP address and User-Agent in memory for up to eight hours; raw IP and User-Agent values are not stored in its database. This is the tradeoff behind its unique-visit estimates. If you require zero transient IP/User-Agent processing, disable session-based unique-visit calculation and rely on aggregate page counts instead.

## Events currently sent
The active event adapter reports generic counts for direct Windows download clicks, platform-option clicks, demo opens, file-picker interactions, export-button clicks, FAQ search/filter/open interactions and GitHub outbound clicks. It does not include selected file names, paths, file sizes, model content, thumbnails, scene data, query text, persistent visitor identifiers or fingerprints. Events are sent as events without session deduplication.

## What to monitor
- Aggregate visits and unique-visit estimates.
- Referring domains and landing pages.
- Windows installer download clicks and platform-option clicks.
- Demo opens, file-picker use and export-button clicks (not whether a model parsed successfully).
- FAQ searches, topic filters and opened questions.
- GitHub release asset downloads and repository clone/visitor stats as separate GitHub metrics.

## Interpretation limits
- A click on Download is not a confirmed installation.
- GitHub clones are not unique people or successful installs.
- GoatCounter unique visits are provider-defined estimates, not verified identities.
- Heatmaps, session replay, fingerprinting and individual visitor tracking remain excluded.

Review GoatCounter's current documentation and privacy policy:
- https://www.goatcounter.com/help/sessions
- https://www.goatcounter.com/help/privacy
- https://www.goatcounter.com/help/js
