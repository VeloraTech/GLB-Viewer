# NativeRelay hardware integration

## Purpose and scope

GLB Viewer can optionally read a local, static hardware profile from [NativeRelay](https://github.com/VeloraTech/NativeRelay). The integration informs an adaptive-quality recommendation and automatically applies a bounded render-resolution cap. It does **not** change model data or scene contents. NativeRelay is optional. Browser WebGL detection and measured frame times remain independent fallback signals.

NativeRelay is the owner of the hardware contract. GLB Viewer consumes the platform-neutral `nativerelay.hardware-profile` contract rather than defining a GLB Viewer-specific hardware API.

## Data flow

1. The Windows launcher starts an HTTP server bound only to `127.0.0.1`.
2. The viewer requests `GET /__hardware/profile` from that same local origin.
3. The launcher invokes `nativerelay hardware --json` as a child process and returns the static profile JSON.
4. The browser provider independently reads WebGL limits and context attributes.
5. `AdaptiveQualityPolicy` combines available signals into a `balanced` or `conservative` recommendation with reason codes.

The launcher bounds NativeRelay execution to four seconds and stdout to one MiB. The browser request has a separate short timeout. The launcher starts the executable directly, without shell interpolation.

## Required NativeRelay build

**Important version boundary:** the current NativeRelay repository `main` branch contains the hardware API and `hardware` CLI command, but the published `v0.4.0` tag / PyPI package does not. I checked both CLI versions: `v0.4.0` has no `hardware` subcommand; current `main` does. Installing the PyPI `nativerelay==0.4.0` package alone therefore will not enable this GLB Viewer integration.

Until NativeRelay publishes a release containing the hardware API, build/install the current repository source (Python 3.11+):

```powershell
git clone https://github.com/VeloraTech/NativeRelay.git
cd NativeRelay
python -m pip install --no-build-isolation --force-reinstall .
nativerelay hardware --json
```

The final command should print a JSON object whose metadata contract ID is `nativerelay.hardware-profile`. If it reports an invalid command, the installed executable is still the older build. The GLB Viewer launcher degrades cleanly to browser WebGL and measured frame-time signals when NativeRelay is absent or incompatible.

## Install and configure

After installing a source build that includes the hardware command, make its executable available on the launcher's `PATH`. The default executable name is `nativerelay`.

If it is not on `PATH`, set `NATIVERELAY_EXE` to the full executable path in the environment inherited by GLB Viewer. For example, in PowerShell before launching:

```powershell
$env:NATIVERELAY_EXE = 'C:\Tools\NativeRelay\nativerelay.exe'
```

NativeRelay is not required for ordinary viewing.

## Contract and readiness behavior

The canonical contract ID is `nativerelay.hardware-profile` (contract version `1.0.0`). GLB Viewer also accepts the former `glb-viewer.hardware-profile` ID as a compatibility path for older installed NativeRelay builds. New NativeRelay integrations must use the canonical, consumer-neutral ID.

The current GLB Viewer integration requests **only the static hardware profile** through `get_hardware_profile()` / `nativerelay hardware --json`. Static profile collection does not use interval-counter baselines, so the first-sample readiness state introduced for resource snapshots does not apply to this endpoint.

NativeRelay's dynamic `ResourceSnapshot` is a separate API. Its CPU utilization, disk throughput and network throughput readings may initially be marked `initializing`. The normal `get_resource_snapshot()` call waits up to three seconds for those interval-based metrics to become ready, then raises `TimeoutError` if they remain initializing. Consumers that explicitly request an immediate partial snapshot with `wait_until_ready=False` must inspect both `ready` and each field in `metric_availability`. A `null` with state `initializing` must never be treated as zero, as a weak-device signal, or as evidence that a capability is unavailable.

GLB Viewer does not poll or consume the dynamic resource-watch stream. Its adaptive-quality policy uses static CPU/GPU/memory/power facts, browser WebGL capabilities, and GLB Viewer's own measured frame times. The renderer applies the resulting recommendation to drawing-buffer resolution: `balanced` allows a device-pixel-ratio cap of 2, while `conservative` caps it at 1.25. Degrading requires two consecutive conservative evaluations; recovering requires four consecutive balanced evaluations to avoid quality oscillation. This changes render resolution only; it does not alter model data, scene state, materials or shadow settings. Adding dynamic NativeRelay telemetry later must be a separately tested change with explicit timeout, freshness and per-metric availability handling; it must not block ordinary model viewing.

Unavailable static measurements remain unavailable (for example, `null`), never fabricated as zero. Missing memory or battery readings are neutral. Browser WebGL detection is guarded against context loss and individual parameter-query failures. NativeRelay failure does not disable browser/frame-time signals; browser failure does not disable a valid NativeRelay profile. If all sources are unavailable, the recommendation defaults to conservative.

## Local security and privacy

- The launcher binds to IPv4 loopback (`127.0.0.1`), not a LAN interface.
- The hardware endpoint requires the exact loopback Host and same-origin Origin for the active port.
- The endpoint does not enable CORS and responses use `Cache-Control: no-store`.
- NativeRelay runs as a child process without shell interpolation; stdin and stderr are not exposed to the viewer.
- Hardware data is read locally. This integration does not upload hardware data, model files, project files, or source code to a remote service.
- The endpoint exists only during the desktop launcher's local session. Browser-only hosting does not provide NativeRelay hardware access.

## Platform support and limitations

NativeRelay integration currently belongs to the Windows launcher workflow. Other browser environments use browser-detectable WebGL capabilities and measured frame times, without OS-level memory or battery information from this endpoint.

This phase automatically applies a bounded render-resolution recommendation. Continuous NativeRelay hardware polling and the dynamic resource-watch stream remain out of scope.
