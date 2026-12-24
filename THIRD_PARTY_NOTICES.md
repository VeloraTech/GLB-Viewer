# Third-party notices

The locally packaged Three.js loader, exporter, and utility modules are sourced from Three.js r170 (https://github.com/mrdoob/three.js/tree/r170/examples/jsm).

- Three.js loader, exporter, and utility modules: MIT License (Three.js project).
- Draco glTF decoder: Apache License 2.0 (Google Draco; https://github.com/google/draco).
- Basis Universal transcoder: Apache License 2.0 (Binomial/Basis Universal; https://github.com/BinomialLLC/basis_universal).
- meshoptimizer v0.18 encoder and decoder: MIT License (https://github.com/zeux/meshoptimizer).

These modules are vendored locally so supported model formats can be imported/exported and compressed models can be opened without downloading code at runtime.

### meshoptimizer v0.18 — MIT License

Copyright (c) 2016-2022 Arseny Kapoulkine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


## Khronos glTF Validator

The offline validation engine is the official Khronos Group `gltf-validator` npm package, pinned to `2.0.0-dev.3.10` and bundled into `app/`. It is distributed under the Apache License 2.0; its license and notices are shipped as `app/gltf_validator.LICENSE.txt` and `app/gltf_validator.NOTICES.txt`.

- Project: https://github.com/KhronosGroup/glTF-Validator
- Package: https://www.npmjs.com/package/gltf-validator
- Package version: 2.0.0-dev.3.10

## Interface libraries (bundled into app/)

- React and React DOM, Radix UI, shadcn/ui components, cmdk, Sonner, tailwind-merge, clsx, Tailwind CSS, tw-animate-css: MIT License.
- class-variance-authority: Apache License 2.0.
- Lucide icons: ISC License.
