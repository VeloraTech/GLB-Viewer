# Connect an AI client to GLB Viewer

GLB Viewer provides a local Model Context Protocol (MCP) server for its Windows desktop application. The server uses stdio and connects to a running viewer session on loopback. It does not expose a remote endpoint.

## Requirements

- GLB Viewer for Windows installed.
- Node.js 18.17 or newer available on PATH.
- An MCP-compatible client running as the same Windows user as GLB Viewer.

The MCP server uses only Node.js built-ins; no npm package installation is required.

## Claude Desktop

Open Claude Desktop's developer configuration file. On Windows this is commonly:

%APPDATA%\Claude\claude_desktop_config.json

Add the following entry under mcpServers, preserving any existing servers:

~~~json
{
  "mcpServers": {
    "glb-viewer": {
      "command": "node",
      "args": [
        "C:\\Program Files\\GLB Viewer\\mcp-server.mjs"
      ]
    }
  }
}
~~~

If GLB Viewer was installed to a different folder, update the path. Restart Claude Desktop after saving the file.

## Visual Studio Code

In your workspace .vscode/mcp.json, add:

~~~json
{
  "servers": {
    "glb-viewer": {
      "type": "stdio",
      "command": "node",
      "args": [
        "C:\\Program Files\\GLB Viewer\\mcp-server.mjs"
      ]
    }
  }
}
~~~

Adjust the path if you chose a custom installation directory. Other MCP clients can use the same command and argument as a stdio server.

## Use it

1. Launch GLB Viewer from the Start menu or open a .glb file with it.
2. Load the model you want the agent to work with.
3. Start/reconnect the MCP server from your AI client.
4. Ask the agent to inspect the scene, retrieve object details or capture a viewport screenshot. These read-only operations do not require a viewer prompt.
5. Inspection, screenshots, object selection, camera presets and viewport shading do not require approval. When the agent wants to change model state (transforms, visibility, rename), undo/redo, or export, GLB Viewer displays an approval prompt. Approve or reject it in the viewer.

## Available tools

- get_viewer_status
- get_scene_summary
- list_scene_objects
- get_object_details
- capture_screenshot
- select_scene_object
- set_camera_preset
- set_shading_mode
- set_object_transform
- set_object_visibility
- rename_scene_object
- undo_last_change
- redo_last_change
- export_glb_copy

## Troubleshooting

- No active session: start GLB Viewer and keep its viewer tab open before calling a tool.
- Node not found: install Node.js 18.17+ and make sure node is available on PATH for the MCP host.
- Server not discovered: confirm the MCP client is running as the same Windows user that launched GLB Viewer, then restart the MCP client.
- A request times out: check that the viewer tab is open and respond to its approval prompt.
- Export did not download: check the browser's download permissions and download location.

The MCP process only communicates with the local viewer. It does not upload models, expose an HTTP MCP endpoint, run arbitrary shell commands, or read arbitrary local files.
