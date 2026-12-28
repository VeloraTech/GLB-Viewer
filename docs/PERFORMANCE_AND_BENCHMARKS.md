# GLB Viewer — Performance, Benchmarks and V2 Runtime

**Status:** This document describes the current testing method and the approved V2 direction. It is a plan and reference, not a claim that every benchmark has been completed or every target has been met.

## 1. Why this document exists

This is the single reference for testing GLB Viewer performance, checking large models, collecting local diagnostics and comparing the current V1 workflow with the future V2 native application.

A benchmark is a repeatable test. Performance measurements are the evidence collected from that test. A result is useful only when the machine, software version, settings and model are recorded. Results from one computer must not be presented as a guarantee for every device.

## 2. Product principles

- Keep ordinary model viewing usable on modest computers, not only powerful workstations.
- Prefer stable interaction and predictable resource use over effects that make editing unreliable.
- Do not silently discard model content during editing or export.
- Keep model files and diagnostics local unless the user explicitly chooses to share them.
- Compare the same model, machine, operating system, display settings and visual quality when evaluating changes.
- Do not claim that a runtime, programming language or graphics API is faster without repeatable measurements.

## 3. Test computers

Record the actual hardware for every run. Do not assign a profile based only on a computer's product name.

| Profile | Example hardware | Purpose |
|---|---|---|
| Minimum / constrained | Older dual-core CPU, 8 GB RAM, integrated graphics, HDD | Check whether the viewer remains usable on modest hardware |
| Recommended | Modern quad-core CPU, 16 GB RAM, integrated or entry-level GPU, SSD | Normal development and user experience |
| Higher capacity | Dedicated GPU and 16 GB RAM or more | Check scaling and higher-complexity workloads |

The minimum profile is a compatibility target. It does not guarantee that every very large or unusually complex model will run smoothly.

For each computer, record CPU, RAM, GPU, graphics driver, storage type, operating system and build, power mode and display resolution. Record browser and browser version for V1 browser-based runs.

## 4. Test models

Keep the exact model files used for each benchmark. Record the filename, source, file size, mesh count, vertex count, triangle count, material count, texture count, animation count and approximate texture dimensions where available.

| Group | Suggested characteristics | What it helps test |
|---|---|---|
| Small | Under 5 MB, simple geometry and few materials | Startup and basic viewing |
| Medium | 5–30 MB, several meshes/materials and some textures | Typical inspection and editing |
| Large | 30–100 MB or high geometry/texture complexity | Resource use and stability |
| Stress | Above 100 MB or unusually dense/texture-heavy | Limits and failure handling |

These are useful groupings, not strict file-size definitions. Geometry and decoded texture memory can matter more than the compressed file size.

## 5. What to test

### Loading and model replacement

- Time from choosing a file until the model is visible and usable.
- Whether progress and the rest of the interface remain responsive.
- Whether a failed load leaves the previously loaded model usable.
- Whether replacing models repeatedly causes resource counts or memory use to grow unexpectedly.
- Whether unsupported or malformed files fail safely and clearly.

### Viewport and editing

- Frame time while orbiting, panning and zooming.
- Selection and object-list response.
- Transform response for one object and multiple objects.
- Whether locked objects remain unchanged.
- Whether undo and redo restore the exact previous state.
- Whether hierarchy, visibility, material, lighting and viewport edits remain consistent.

### Export and content preservation

- Time from export action to completed output.
- Output file size and whether the file opens again.
- Whether hierarchy, transforms, materials, textures, visibility expectations and supported animations are preserved.
- Any unsupported source features or known exporter limitations.

Never describe an export as fully preserving content if the format or exporter does not support that content.

### Stability and cleanup

- WebGL context loss, application crashes and out-of-memory symptoms.
- Resource use after repeated model replacement.
- Whether closing the viewer releases its processes and resources.
- Whether a failed or cancelled operation leaves the viewer in a usable state.

## 6. Local diagnostics

The installed Windows desktop viewer can export a diagnostics snapshot:

1. Open the installed desktop viewer.
2. Load a representative GLB and allow the scene to settle.
3. Select **Diagnostics**.
4. Keep the generated `glb-viewer-diagnostics.json` with the test notes.

The public browser demo does not currently expose this desktop diagnostics export. Use browser developer tools for separate browser startup and loading measurements.

The diagnostics snapshot can include:

- Browser navigation timings such as DOM interactive, DOM content loaded, load event and first contentful paint. These are document timings, not necessarily the full application startup time.
- Recent model-load history, including local filename, byte size, elapsed time and success/failure. The elapsed time includes the GLTFLoader request and parse callback; it is not pure network speed.
- A bounded rolling frame-time sample, average frame time and p95 frame time.
- Scene complexity such as triangle, vertex and mesh counts.
- Three.js renderer resource counters, including geometry and texture counts.
- NativeRelay availability, adaptive-quality recommendation, applied quality and renderer pixel ratio.

### Understand the memory numbers

Three.js values such as `renderer.info.memory.geometries` and `renderer.info.memory.textures` are counts of live WebGL resources. They are not total application RAM, JavaScript heap size, decoded texture bytes or exact GPU memory use.

Browser memory APIs are inconsistent and may not be available. Do not convert renderer counters into an invented RAM or VRAM figure. Record operating-system process memory separately when it can be measured reliably.

Diagnostics are generated locally when requested. The viewer does not upload the JSON report or model data.

## 7. Repeatable test procedure

Use the same computer, OS build, power mode, browser/runtime version, viewport dimensions, display resolution, quality settings and model files when comparing two builds.

For each model:

1. Record the viewer version/commit, machine, OS, driver, display and model details.
2. Start a fresh viewer process or browser tab. Record cold startup.
3. Open the model. Record time to first visible/usable model, success or failure, scene complexity and renderer resource counts.
4. Wait 30 seconds without interacting. Record average and p95 frame time.
5. Orbit, pan and zoom for 30 seconds. Record average and p95 frame time and note interaction problems.
6. Replace the model with another file. Repeat the measurements and check whether old resources are released.
7. Close and reopen the viewer before the next cold-start run.

Test at least one small model, one medium production-like model and the largest relevant real model available for the target computer. Run each scenario at least three times where practical. Keep individual results, report the median and range, and keep cold and warm results separate.

For editing tests, use a model with multiple selectable meshes and at least one textured material where possible. Inspect metadata, select objects, perform transforms, test axis constraints and coordinate space, edit supported material properties, change lighting, use undo/redo, export an edited GLB and reopen it to compare the result.

## 8. V1 versus V2 native runtime

V1 is the browser-based viewer. The Windows launcher starts the user's browser and serves the viewer through a loopback-only local HTTP server; the launcher itself is not a native 3D rendering application. The complete browser process tree is part of the V1 runtime cost.

**V2 starts with a genuinely standalone native desktop application.** Windows, Linux and macOS are initial desktop targets from the beginning. Share model, scene, rendering and editor logic where practical, while keeping OS-specific windowing, input, filesystem integration, packaging, updates and file associations behind platform boundaries.

Android and iOS are future possibilities, not part of the initial desktop commitment. Mobile support needs separate touch, graphics, packaging, power and real-device validation.

At each meaningful V2 milestone, compare the native build with the V1 baseline using the same test fixtures and comparable visual settings. Record:

- Cold start to first interactive frame.
- Complete process tree, process count and process roles.
- Total resident memory across the process tree.
- Idle and peak CPU use.
- GPU use and GPU memory where reliable.
- Time to read/parse a GLB and show the first usable model.
- Frame-time p50, p95 and significant spikes during orbit, pan and zoom.
- Editor responsiveness as features are added.
- Shutdown time and resource cleanup.
- Correctness of geometry, hierarchy, transforms, materials, textures, animations and exports.

Measure the whole process tree, including browser or WebView child processes. Test Windows, Linux and macOS independently; a successful build on one OS does not establish support on the others.

### Runtime architecture decisions

Evaluate native Rust, a hybrid native shell and a lighter browser-based runtime against measured startup, process count, memory, rendering performance, feature fidelity and maintenance cost.

Rust is a candidate implementation language, not proof of low memory use or high performance. A WebView still includes browser-engine processes and must be measured as part of the application. The current Linux Rust/X11 CPU-rendering prototype is an experimental technical spike; it is not representative of the final GPU renderer or proof of cross-platform readiness.

Do not lock the graphics/windowing stack before checking Windows, Linux and macOS. Measure transfer, synchronization and dispatch overhead before claiming GPU-compute benefits. Keep optional systems isolated or lazy-loaded so basic viewing does not pay unnecessary startup or memory costs.

### V2 development order and guardrails

1. Establish a trustworthy V1 baseline.
2. Build and validate the standalone native runtime and basic GLB/glTF rendering.
3. Compare native and V1 performance and visual correctness on all desktop targets.
4. Stabilize the core workspace, scene editing, undo/redo, diagnostics and export.
5. Add animation authoring and timelines.
6. Add practical modelling and quick adjustments.
7. Explore physics and simulation.
8. Add a secure, versioned plugin/extension boundary.
9. Expand ecosystem workflows only when the core runtime and APIs are stable.

Keep V1 stable while V2 is developed. Do not treat the Linux prototype as production-ready. Do not add heavy editor systems before runtime and core workspace validation. Keep local-first file handling. Do not make Android/iOS a desktop V2 release blocker.

## 9. Results, targets and acceptance

Use this template for each machine/model combination:

- Date:
- Viewer version and commit:
- Build type and configuration:
- OS/build and browser/runtime version:
- CPU:
- RAM:
- GPU/driver:
- Storage:
- Display resolution and device pixel ratio:
- Power mode:
- Model filename/source/profile:
- File size:
- Meshes/vertices/triangles:
- Materials/textures/animations:
- Cold startup:
- Warm startup:
- Time to first visible/interactive model:
- Average and p95 frame time:
- Process count and total process-tree memory:
- Idle/peak CPU and GPU observations:
- Editing and interaction observations:
- Export duration/output size:
- Reopen and content-preservation observations:
- Shutdown/resource cleanup:
- Errors, failures and limitations:

Keep three things separate:

- **Observed result:** what a recorded test actually measured.
- **Target:** what the project aims to achieve.
- **Acceptance criterion:** the evidence required before a feature or release is considered ready.

Do not invent numerical performance thresholds. Set them only after repeatable V1 baseline measurements on constrained and recommended hardware. Publish the environment, exact model fixtures, individual runs, median/range, failures and limitations. Automated tests can validate calculations and code behavior, but they do not replace physical-device rendering tests.

## 10. Existing benchmark evidence

The initial WSL2 comparison is recorded separately in [native/BENCHMARKS.md](../native/BENCHMARKS.md). It used Chromium with SwiftShader software rendering and a Linux native prototype, on one system and one model. Its CPU readings were inconclusive, the rendering paths were not equivalent, and interactive FPS was not measured. Treat it as an early observation only—not a general V1-versus-V2 performance claim.

The automated `PerformanceMonitor` tests cover bounded frame sampling, average/p95 calculations, bounded model-load history and file-size metadata. They do not simulate physical GPU rendering or prove that a large model runs successfully on a user's device. Record CI results and physical-device validation separately.

## Related references

- [Product roadmap](../ROADMAP.md)
- [Native runtime and architecture discussion](https://github.com/VeloraTech/GLB-Viewer/issues/42)
- [Native prototype benchmark notes](../native/BENCHMARKS.md)
- [NativeRelay hardware integration](integrations/native-relay/README.md)
