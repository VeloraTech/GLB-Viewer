# AI agent interaction for GLB Viewer

## Goal
Let a user ask a local AI agent to inspect and make controlled changes to a model that is already open in GLB Viewer. The model remains on the user's machine. The agent should receive structured scene facts and explicit tool results, not an automatic copy of the GLB file.

## Two separate interfaces
1. **Discovery interface:** `llms.txt`, `llms-full.txt`, `product.json` and `faq.json` explain the product to search engines and answer engines. This improves machine-readable discovery; it does not let an agent operate the viewer.
2. **Control interface:** a local MCP server exposes a narrow set of tools to a user-configured MCP client. MCP is a separate implementation project and must not be implied to exist until it has been built and tested.

## Proposed architecture
```text
User
  |
Local AI client (MCP over stdio)
  |
GLB Viewer MCP server (local process)
  | authenticated loopback bridge
Windows launcher / viewer session
  |
Viewer runtime (Three.js + SceneStore + CommandHistory)
  |
Model file on user's device
```

The MCP server should be a separate optional package and must not add a cloud dependency to the viewer. The browser demo should remain usable without MCP installed.

## Initial tool surface

### Read-only tools first
- `get_viewer_status`: whether a model is loaded, active file format (not its local path), dirty state, selected object and viewer version.
- `inspect_model`: object/group/mesh/material/texture counts, bounds and warnings.
- `list_scene_objects`: stable session-local object IDs, names, types, parent IDs, visibility and child counts.
- `get_object_details`: transforms, visibility, material summary and geometry statistics for one selected object.
- `get_viewport_state`: camera projection, viewport shading, camera preset and zoom.

### Explicitly enabled mutation tools
- `select_object`
- `set_object_visibility`
- `set_object_transform`
- `set_material_properties` (allowlisted properties only; never accept arbitrary JavaScript or arbitrary Three.js object paths)
- `set_lighting`
- `set_viewport`
- `undo` and `redo`
- `export_glb_copy` (always writes a new copy; never overwrites the source)

Do not initially expose arbitrary code execution, filesystem browsing, arbitrary URL loading, arbitrary plugin installation, model deletion, or unconstrained scene-graph mutation.

## Safety and privacy requirements
- Local-only transport bound to 127.0.0.1; never listen on 0.0.0.0.
- Generate a cryptographically random session token per viewer session. Do not place it in a public URL, query string, page HTML, logs, analytics or browser storage.
- Validate request origin/host and authenticate every bridge operation. Reject cross-origin browser requests and requests without the current session token.
- Use an explicit allowlist of tool names and JSON schemas. Reject unknown properties, non-finite numbers, oversized payloads and stale object IDs.
- Read-only tools are the default. Mutations must be individually exposed and surfaced in the viewer's activity UI. Export requires an explicit user action/approval.
- No model bytes, thumbnails, local file paths, filenames, diagnostic dumps or scene contents are sent to a remote analytics service.
- No telemetry is sent by the MCP bridge. The user chooses which local MCP client is connected.
- The bridge must stop when the viewer session ends, and stale tokens must stop working.
- MCP clients must not be able to access the model's local filesystem path unless a future explicit file-access permission is granted.

## Implementation sequence
1. Define and test a serializable viewer command/query API around the existing SceneStore, CommandHistory, ModelInspector and ToolRegistry.
2. Add an authenticated local bridge to the Windows launcher with bounded request sizes, origin checks, timeouts and session lifecycle.
3. Build a separate MCP stdio server that translates MCP tool calls into the bridge's allowlisted JSON requests.
4. Add a visible connection indicator, tool activity log and disconnect control in the viewer.
5. Add integration tests for unauthorized requests, stale tokens, invalid object IDs, read-only inspection, reversible edits, export-copy behavior and session shutdown.
6. Consider browser-demo agent control only after the desktop bridge is stable. Browser-based remote agents should not receive an unrestricted localhost bridge.

## Current status
This document is an architecture proposal. The MCP server, authenticated bridge and in-viewer approval UI are **not implemented yet**. The existing viewer has useful foundations—SceneStore, CommandHistory, ModelInspector and ToolRegistry—but those modules alone do not constitute a working MCP integration.
