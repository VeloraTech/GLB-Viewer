# GLB Viewer

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/VeloraTech/GLB-Viewer?display_name=tag)](https://github.com/VeloraTech/GLB-Viewer/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-desktop%20Open%20With-0078D6)](PLATFORM_SUPPORT.md)
[![Open source](https://img.shields.io/badge/Open%20source-yes-brightgreen)](https://github.com/VeloraTech/GLB-Viewer)
[![GitHub downloads](https://img.shields.io/github/downloads/VeloraTech/GLB-Viewer/total?label=release%20downloads)](https://github.com/VeloraTech/GLB-Viewer/releases)

**Need to open a 3D model without launching a heavyweight 3D suite? Open it in GLB Viewer.**  
Rotate, zoom, and inspect your GLB in Chrome—without importing it into Blender or uploading your model.

GLB Viewer is a focused, open-source 3D model viewer for quick inspection of **GLB files**. It gives you the controls you need to look around a model, without asking you to open a full 3D production application just to preview one.

## See it in action

![GLB Viewer demo](assets/demo.gif)

<!-- Upload or replace your recording at assets/demo.gif to display it here. -->

## Why use it?

- **Open a model, not a whole 3D suite.** Quickly preview a GLB when you only need to inspect it.
- **Look around naturally.** Rotate, zoom, and pan; switch perspective / orthographic projection; and jump to front, right, or top views.
- **Make quick adjustments.** Select objects, change transforms and lighting, preview base color / metalness / roughness / opacity, and inspect mesh statistics.
- **Export a copy.** Export edited models as a new GLB without overwriting the original file.
- **Keep your files local.** The desktop workflow reads the file on your computer; it does not upload the model to a GLB Viewer server.
- **Connect an AI agent.** Local stdio MCP works with desktop agents; an optional authenticated Streamable HTTP transport lets compatible remote MCP clients connect to the running local viewer through a private authenticated HTTPS tunnel. Model edits and exports require confirmation in the viewer.
- **A focused experience.** No account, no project setup, and no Blender workflow required for basic viewing.
- **Open source.** Inspect the code, report problems, and help shape the next release.

## Getting started on Windows

The Windows desktop workflow registers GLB Viewer as an **Open With** option for `.glb` files.

1. Download the [Windows installer](https://github.com/VeloraTech/GLB-Viewer/releases/latest/download/GLB-Viewer-Setup.exe) from the latest release.
2. Run the installer and approve the Windows installation prompt.
3. Right-click a `.glb` file and choose **Open With → GLB Viewer**. You can also launch GLB Viewer from the Start menu.

The installer includes the Windows launcher, viewer, Three.js runtime files, and sample model. It registers the `.glb` Open With option and includes a standard Windows uninstaller.

The launcher starts a local viewer session and opens it in your default browser. If you open a model through Windows **Open With**, that selected model is served from a loopback-only local HTTP server; it is not uploaded to a remote service. Starting GLB Viewer from the Start menu opens the viewer without requiring a model first. The local server exits after the viewer stops renewing its session heartbeat. Review the [privacy notice](docs/privacy.html) before installing.

### Try the browser viewer

The project website also includes a browser-based preview. Open the [GLB Viewer website](https://veloratech.github.io/GLB-Viewer/), choose a `.glb` or `.gltf` file, and inspect it in the current browser tab. This browser preview also works in Chrome on Android, so you can quickly view a model on your phone without installing a native Android app. The browser demo needs its web rendering resources; it is not the same as the offline-oriented Windows desktop viewer.

## What works today

| Capability | Current state |
|---|---|
| View GLB models | Available |
| Rotate, zoom, and pan | Available |
| Windows right-click **Open With** workflow | Available |
| Browser-based model preview | Available |
| Android Chrome browser preview through the website | Available |
| macOS/Linux browser viewing through `viewer.html` | Available in a modern Chrome/Edge browser |
| Native Android, iOS, macOS, or Linux app / **Open With** integration | Not available |
| Scene tools (object selection, visibility, transforms, lighting, shading, material appearance) | Available; early editor capabilities |
| Export edited GLB copy | Available |
| Undo/redo history, diagnostics, command search, and advanced extension workflows | Desktop viewer capabilities; browser demo does not mirror every advanced workflow |

See [Platform support](PLATFORM_SUPPORT.md) for the distinction between browser viewing and native desktop file-opening integration.

## Browser viewer vs Windows desktop workflow

The browser viewer is the quickest way to preview a model on supported browsers and exposes a focused subset of scene tools. The Windows desktop workflow installs a launcher, adds `.glb` to Windows Open With, runs the fuller editor locally, and bundles the runtime assets for offline-oriented use after installation. The browser demo requires web resources; it is not a native Android, macOS or Linux app. See [Platform support](PLATFORM_SUPPORT.md).

## Roadmap

The current release combines focused viewing with an initial set of scene-adjustment tools. The next major version is being explored around deeper workflows people repeatedly need—not an attempt to recreate all of Blender.

V1.0.15 ships the first usable scene-editing layer: object selection, transforms, lighting, viewport shading, material appearance controls, and GLB copy export. V2 remains in progress: deeper animation, physics, modeling, plugin/runtime, ecosystem, and workflow capabilities are still being researched and validated. The current tools are not evidence that the V2 roadmap is complete.

See [ROADMAP.md](ROADMAP.md) for the current direction. V2 is **not complete**; its remaining scope is still being validated. We are also investigating a genuinely lightweight native runtime in [issue #42](https://github.com/VeloraTech/GLB-Viewer/issues/42) and welcome architecture feedback and collaborators.

## Privacy

The desktop viewer is designed to read the file you explicitly open on your computer. The browser demo renders a file selected in your browser tab and does not provide a model-upload endpoint. The website itself still loads web resources, and its privacy notice explains those requests and the current analytics configuration.

Read the full [Privacy Notice](docs/privacy.html). See [Analytics setup](docs/ANALYTICS_SETUP.md) for privacy-conscious aggregate measurement and [MCP integration](docs/mcp-setup.md) to connect an AI client to the Windows desktop viewer.

See [Performance measurement and large-model validation](docs/performance-benchmarks.md) for local diagnostics and a repeatable large-GLB test protocol.

## Project details

- **Rendering:** Three.js
- **Application:** HTML, CSS, and JavaScript
- **Windows launcher:** Rust launcher and Windows file association
- **License:** MIT
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
- **Performance research:** [Lightweight runtime exploration](docs/LIGHTWEIGHT_RUNTIME_RESEARCH.md)
- **Current research issue:** [Native runtime and resource-efficiency discussion #42](https://github.com/VeloraTech/GLB-Viewer/issues/42)
- **Repository:** [VeloraTech/GLB-Viewer](https://github.com/VeloraTech/GLB-Viewer)

## Contributing

Bug reports, platform testing, documentation improvements, and focused pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), check the open [issues](https://github.com/VeloraTech/GLB-Viewer/issues), and include clear reproduction steps when reporting a problem. We especially welcome Rust, graphics, glTF, Windows, profiling, and performance-engineering collaborators for [the lightweight runtime research](https://github.com/VeloraTech/GLB-Viewer/issues/42).

## License

GLB Viewer is released under the [MIT License](LICENSE).
