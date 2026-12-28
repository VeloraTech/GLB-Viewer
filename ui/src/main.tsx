import { createRoot } from "react-dom/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/Toaster";
import { App } from "@/App";
import { ViewerContext } from "@/lib/viewer-context";
import type { Viewer as EngineViewer } from "@/lib/viewer-types";
import { Viewer } from "@/engine/viewer.js";
import { startAgentBridge } from "@/engine/agent.js";
import "./index.css";

declare global {
  interface Window {
    __GLB_VIEWER_BOOTED__?: boolean;
    __GLB_VIEWER__?: unknown;
  }
}

const viewer = new Viewer();
const engine = viewer as unknown as EngineViewer; // the engine is untyped JavaScript
createRoot(document.getElementById("root")!).render(
  <ViewerContext.Provider value={engine}>
    <TooltipProvider delayDuration={350}>
      <App />
      <Toaster />
    </TooltipProvider>
  </ViewerContext.Provider>,
);
// Automation and debugging handle, only with ?test in the address.
if (new URLSearchParams(location.search).has("test")) window.__GLB_VIEWER__ = viewer;

viewer.start().then(() => {
  window.__GLB_VIEWER_BOOTED__ = true;
  startAgentBridge(viewer);
});
