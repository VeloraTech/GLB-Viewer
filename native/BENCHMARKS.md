# Native Viewer Benchmark Notes

## Initial WSL2 benchmark — 2026-12-28

This is an initial benchmark snapshot, not a final performance comparison or a release claim.

### Environment and test

- Environment: Ubuntu 24.04.3 running under WSL2.
- Browser: Linux Chromium using SwiftShader software WebGL.
- Native build: Linux Rust viewer.
- Test model: `sample/ring.glb`.
- Browser viewer was served locally from the repository over HTTP.
- CPU and memory were sampled over a 60-second interaction period.

### Results

| Measurement | Browser (Chromium + SwiftShader) | Native viewer |
|---|---:|---:|
| Time to ready | 55.32 s | 9.74 s |
| Average RAM | 1,175.27 MB | 15.27 MB |
| Peak RAM | 1,323.67 MB | 15.27 MB |
| Average CPU | 0.0%* | 0.0%* |
| Peak CPU | 0.0%* | 0.0%* |

Native headless screenshot rendering: **22.2 ms** for one frame.

\* CPU sampling reported 0.0% for both applications. These readings are inconclusive and should not be used to compare CPU usage until the benchmark sampler is corrected.

### Interaction observations

During the test, orbiting, rotating and panning in the Chromium viewer felt noticeably poor and difficult to control. The browser process tree also showed a substantial memory footprint during the test. The native viewer was much easier to interact with.

The browser was running WebGL through SwiftShader, so this observation applies to this WSL2 software-rendering test. It does not establish how the browser viewer performs with working hardware acceleration or on other systems.

### Limitations

- This was one test on one WSL2 system using one model.
- SwiftShader software rendering was used to get WebGL working in the Linux browser.
- The browser and native viewer do not have equivalent rendering features or rendering paths.
- Interactive FPS and frame times were not measured.
- The native headless render time is a separate single-frame measurement, not an interactive FPS result.
- The reported CPU values are not valid comparison data.

### Ongoing benchmarking

Benchmarking will continue across different systems, operating systems, hardware configurations and models. Future runs should use consistent test conditions where possible and record startup/readiness time, memory, CPU, interactive frame times/FPS, rendering behaviour and interaction responsiveness.

Results should be recorded with their environment and rendering configuration. WSL2, software-rendered browser tests and native desktop tests must be identified separately rather than treated as directly equivalent.
