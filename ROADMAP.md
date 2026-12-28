# GLB Viewer Roadmap

Roadmap items are plans, not completed capabilities, until implemented, tested on target platforms and released.

## V1 — Browser-based viewer and focused editing

**Current stable release: [v1.1.5](https://github.com/VeloraTech/GLB-Viewer/releases/tag/v1.1.5) (19 December 2026).**

V1 remains the supported browser-based product and Windows desktop launcher workflow. It provides GLB/glTF viewing and inspection, camera controls, material preview/editing, OBJ/STL import and geometry-only export in the full local viewer, undoable scene operations, animation clip inspection/playback, optional lossless Meshopt compression, a private local MCP server with 20 tools, Windows installer/Open With integration, and browser viewing on supported platforms.

V1 remains available while V2 is developed. V2 architecture work must not destabilize the released V1 workflow.

## Legacy browser viewer — preservation and offline continuity

The native desktop application is the primary product direction. The existing browser viewer remains available for people who already use it, but it becomes a **legacy experience**: no new browser-only feature development. Work on this path is limited to preservation, compatibility, reliability and critical maintenance.

### Product website and permanent viewer URL

- Redesign the GitHub Pages root as the official GLB Viewer product homepage; the root URL must no longer open or embed the browser demo.
- Remove the live-demo section from the new homepage.
- Relocate the existing browser viewer implementation into a dedicated directory such as `legacy-web/`.
- Preserve **[https://veloratech.github.io/GLB-Viewer/viewer.html](https://veloratech.github.io/GLB-Viewer/viewer.html)** as the permanent compatibility entry point. Existing bookmarks and direct links must continue to reach the legacy viewer after relocation. Preserve relevant query strings and URL fragments where applicable.
- Clearly label the browser viewer as legacy/unsupported for new features, while keeping its existing functionality available.

### First-visit offline-caching experience

Offline caching is opt-in and must be explained before any bulk download begins.

1. On the first visit, show a modal explaining that the viewer's required files can be stored on the device for later offline use.
2. Offer **“Cache for offline use”** and **“Not now”**. Do not start caching without consent. If the user declines, open the viewer normally; online use must not be blocked.
3. After consent, show a visible loader with genuine progress, including completed/total files, percentage where meaningful, and the current asset where practical. Progress must reflect actual fetch and cache completion, not a simulated timer.
4. Generate an explicit required-asset manifest from the production build. Include the application shell and every script, style, module, font and runtime dependency needed for the existing viewer to work offline. Do not include user-imported models, exports or arbitrary user files in the application cache.
5. Do not declare setup complete until every required asset has been fetched successfully and verified in Cache Storage.

### Network failure, retry and cache integrity

- If a download fails or connectivity is lost, pause cleanly and communicate the state without falsely reporting completion. Suggested message: **“Caching paused. Your internet connection is unstable or disconnected. We’ll retry the remaining files when a connection becomes available.”**
- Retry only failed or missing assets, using bounded retries and backoff rather than a tight request loop. Resume when connectivity returns and provide a manual **“Retry caching”** action.
- Check required cache entries on subsequent visits. If entries are missing, attempt to retrieve and cache them again; if offline, use the available cached resources and explain any limitation without blocking unrelated functionality.
- Never replace a valid cached response with a failed, incomplete or invalid response.
- Use versioned caches and stage/verify a new cache before activating it. A failed update must not destroy the last known-good cache.
- Use a service worker for offline request handling and Cache Storage for assets. Persist setup/version/status metadata where useful (for example, IndexedDB), but do not rely on a completion flag as proof that files still exist.
- Browsers may evict site storage. Revalidate the cache rather than promising permanent retention.

### Offline acceptance criteria

The preserved browser viewer must pass all of the following before offline availability is described as ready:

- First visit presents the opt-in prompt; declining leaves normal online use available.
- Accepted caching displays accurate, real progress and reports completion only after verification.
- Disconnecting mid-download pauses with the agreed network message; reconnecting resumes/retries the missing assets.
- Failed and missing files can be retried without redownloading valid cached files unnecessarily.
- A fully cached viewer reloads and operates without a network connection.
- Existing local model import, inspection and export workflows continue to work offline.
- Missing/evicted cache entries are detected and recovered when online.
- Cache version updates preserve the previous working version if the new version cannot be completed.
- The permanent `/viewer.html` URL continues to work after the viewer implementation is moved.

### Native application and file associations

Continue the native Windows, Linux and macOS application as the primary supported product. Installers/packages should register `.glb` and `.gltf` file associations so users can select **“Open with GLB Viewer”** and, where supported by the OS and user settings, open files directly in the installed application. Validate registration and launch behaviour separately on each target OS.

## V2 — Standalone native application first

**V2 starts with the standalone native application.** The native runtime is the first V2 deliverable and the foundation for heavier editor capabilities. It is not a side experiment or a later packaging exercise.

Animation timelines, modeling, physics/simulation and plugins can increase CPU, memory, GPU and startup costs. Establish a lightweight application architecture and measure its resource footprint before adding those systems.

### V2.0 — Native runtime, multi-OS foundation and benchmarks

Build a genuinely standalone desktop application that opens and renders local GLB/glTF files without requiring a browser process or WebView as its core runtime.

**First-class desktop targets from the beginning: Windows, Linux and macOS.** Share model loading, scene, rendering and application logic where practical; isolate OS-specific windowing, input, filesystem integration, packaging, updates and file associations behind clear platform boundaries.

The existing Linux Rust/X11 renderer is an experimental starting point only. It is not the final architecture, does not establish feature parity and does not make Linux a completed V2 platform. Evaluate windowing and rendering dependencies against all three desktop OSes before committing deeply to a platform-specific implementation.

**Benchmark while building, not after.** V1's browser-based desktop workflow is the reference baseline. At each meaningful native milestone:
1. Establish repeatable performance baselines for the existing viewer.
2. Improve the native prototype's GLB/glTF rendering capabilities.
3. Benchmark native rendering against the browser-based V1 application.
4. Measure cold startup, first interactive frame, process count, total process-tree RAM, idle/peak CPU, GPU use where measurable, model load time, frame-time distribution and shutdown/resource cleanup.
5. Test identical models, machines, display settings and comparable visual quality, including modest hardware.
6. Use evidence to decide whether to continue with native Rust, a hybrid architecture or a lighter alternative runtime.

Do not claim native is faster or lighter based on language choice or a single prototype measurement. Publish repeatable results with environment, model fixtures, medians, ranges and limitations. See [Performance, Benchmarks and V2 Runtime](docs/PERFORMANCE_AND_BENCHMARKS.md) for the complete test protocol and comparison plan.

**V2.0 acceptance direction:** standalone application shell and native rendering path on Windows/Linux/macOS; local model opening and essential viewport interaction; predictable resource cleanup; shared architecture with isolated platform integrations; automated build/test coverage for all three desktop targets plus real-platform smoke tests; repeatable V1-versus-native benchmark reports on constrained and recommended hardware; documented support and installation/file-opening experience per OS.

Set numerical performance thresholds only after collecting a trustworthy V1 baseline.

### V2.1 — Core workspace validation

After the native runtime is stable, validate and port the core workspace: scene hierarchy and selection; transforms, visibility, rename, duplicate, delete and reparent; undo/redo and resource lifecycle; material inspection and supported PBR editing; diagnostics and export. Existing V1 foundations are references, not proof that the native workspace is complete.

### V2.2 — Animation and timeline authoring

Build clip/track inspection, timeline, playhead, scrubbing, playback, keyframe creation/edit/delete and interpolation workflows on the native runtime. Ensure edits and exports preserve supported glTF animation data. Existing V1 playback controls are a starting point; timeline authoring remains future work.

### V2.3 — Modeling and quick adjustments

Add practical model-adjustment workflows for common GLB tasks without recreating a full DCC suite. Prioritize non-destructive, undoable operations and content-preserving export. Advanced sculpting and deep topology editing are not assumed to be in scope.

### V2.4 — Physics and simulation

Explore lightweight physics/simulation after the native runtime and core workspace are stable. Scope must be driven by concrete user tasks, performance budgets and format interoperability; this is not a commitment to a full simulation suite.

### V2.5 — Plugin and extension architecture

Design a secure, versioned extension boundary after core APIs stabilize. Consider permissions, isolation, compatibility, resource limits, startup cost and user control. Extensions must not burden the default viewer when not needed.

### V2.6 — Ecosystem and workflow

Evaluate reusable workflows, presets, asset interchange, automation and integrations. Keep the core application useful without accounts, hosted services or mandatory cloud dependencies.

### Future mobile direction

Android APK and iOS IPA are longer-term possibilities, not part of the initial V2 desktop commitment. Keep shared core logic and rendering abstractions portable where this does not compromise Windows/Linux/macOS. Mobile requires separate interaction, performance, packaging, touch and real-device validation. Do not promise APK/IPA availability until feasibility tests are complete.

## Current experimental native prototype

The Rust prototype in [native/glb-viewer-rs](native/glb-viewer-rs/README.md) currently demonstrates a minimal Linux/X11 CPU-rendered viewer. It lacks important rendering features and broad platform support. Treat it as a technical spike and benchmark subject, not a production V2 implementation.

See [Performance, Benchmarks and V2 Runtime](docs/PERFORMANCE_AND_BENCHMARKS.md) and [issue #42](https://github.com/VeloraTech/GLB-Viewer/issues/42).

## V1 capabilities to reuse or deliberately reimplement

V1 already includes OBJ/STL import and geometry-only export in the full local viewer; opt-in lossless Meshopt compression for eligible GLB export streams; and a private local MCP surface of 20 tools for inspection, animation playback, material edits, hierarchy operations, undo/redo and approved GLB copy export. Draco and KTX2/Basis remain import/decode paths; compressed Draco/KTX2 export is not claimed.

These are delivered V1 capabilities, not unfinished V2 prerequisites. Reuse or deliberately reimplement them in V2 where appropriate.

**Guiding principle:** build the lightweight native foundation first, measure continuously, then add editor power without sacrificing responsiveness or broad hardware support.
