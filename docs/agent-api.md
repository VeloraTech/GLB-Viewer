# GLB Viewer local agent interface

Status: Experimental local JavaScript API. No MCP server or remote agent transport is shipped yet.

## Design goals
- Let an AI agent inspect and operate a viewer session only when the user explicitly connects/authorizes that local agent.
- Keep model bytes, file paths, filenames, thumbnails and scene data on the user's device.
- Make read-only inspection the default. Mutations and export require a clear user action/confirmation in any future MCP client.
- Use a local stdio MCP adapter in a future release rather than exposing a network listener or public remote endpoint.

## Browser demo API
The website demo exposes `window.glbViewerAgent` after its browser module initializes. It is intended for local automation/integration prototypes in the same page context. It is not a stable public API, not an authentication boundary, and must not be exposed to arbitrary remote websites or scripts.

### Methods
- `getCapabilities()`: API version and supported method names.
- `getStatus()`: reports whether the demo runtime and a model are ready.
- `getSceneSummary()`: aggregate object, mesh, vertex and triangle counts.
- `listObjects()`: transient in-memory object identifiers, labels and node types.
- `selectObject(identifier)`: selects a scene node by transient id or exact name.
- `setCameraPreset(preset)`: accepts `front`, `right`, or `top`.
- `setShading(mode)`: accepts `material`, `wireframe`, or `normal`.
- `setTransform(identifier, transform)`: applies finite position, rotation (radians) and scale values to a selected node. Changes only the in-memory preview.
- `exportGlb()`: invokes the local GLB export and browser download flow.

## Security and privacy constraints
- Same-page JavaScript only. No HTTP server, WebSocket, browser extension or MCP endpoint.
- Do not send file bytes, paths, model names, thumbnails or geometry buffers to analytics.
- Do not automatically open arbitrary local paths. Keep browser file-picker restrictions.
- Never allow a remote page to call this API through `postMessage` without a separately reviewed origin allowlist, explicit consent UI, request validation and permission model.
- Do not add a public unauthenticated network port to the Windows launcher.

## Future MCP tool mapping
1. `get_viewer_status` — read-only.
2. `get_scene_summary` — read-only aggregate counts.
3. `list_scene_objects` — read-only labels and transient IDs, after explicit connection.
4. `select_scene_object` — visible UI change.
5. `set_camera` / `set_shading` — reversible viewport changes.
6. `set_object_transform` — mutating scene operation; approval and undo support required.
7. `export_glb_copy` — file creation; explicit confirmation required.

## Next engineering work
- Stabilize and version the API contract.
- Add tests for invalid identifiers, malformed transforms, non-finite values, no-model state and export errors.
- Add an explicit local connection/consent panel.
- Implement a local stdio MCP server using a narrowly scoped local IPC channel.
- Ensure local transport cannot be reached by websites or other devices on the network.
