import { useEffect, useRef, useState } from "react";
import { FileUp, GripHorizontal, Layers, Lightbulb, Loader2, PanelBottom, Redo2, ScanSearch, SlidersHorizontal, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CommandMenu } from "@/components/CommandMenu";
import { ConfirmDialog, ShortcutsDialog, ValidationDialog } from "@/components/Dialogs";
import { attempt, Rail } from "@/components/Rail";
import { InspectPanel } from "@/components/panels/InspectPanel";
import { LightingPanel } from "@/components/panels/LightingPanel";
import { MaterialSection, TransformSection } from "@/components/panels/ObjectPanel";
import { ScenePanel } from "@/components/panels/ScenePanel";
import { OrbitBar, ToolRail, ZoomAndStats } from "@/components/ViewportOverlays";
import { NodeEditor } from "@/components/NodeEditor";
import { TimelineEditor } from "@/components/TimelineEditor";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import { getSetting, saveSetting } from "@/engine/settings.js";

const TABS = [["scene", "Scene", Layers], ["object", "Object", SlidersHorizontal], ["lighting", "Light", Lightbulb], ["inspect", "Inspect", ScanSearch]] as const;

const NEXT_SHADING = { material: "wireframe", wireframe: "normal", normal: "material" } as const;

function StatusOverlays({ onOpenFile }: { onOpenFile: () => void }) {
  const viewer = useViewer();
  const loading = useViewerState(state => state.loading);
  const error = useViewerState(state => state.error);
  return (
    <>
      {loading && (
        <div role="status" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
          <Loader2 className="size-7 animate-spin text-primary" aria-hidden />
          <p>{loading.text}{loading.progress != null && ` ${loading.progress}%`}</p>
          {loading.progress != null && (
            <div className="h-1 w-56 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary" style={{ width: `${loading.progress}%` }} />
            </div>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="glass absolute top-1/2 left-1/2 w-[min(26rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl p-4 text-center">
          <h2 className="text-sm font-medium">This file could not be loaded</h2>
          <p className="mt-1 break-words text-muted-foreground">{error}</p>
          <div className="mt-3 flex justify-center gap-2">
            <Button size="sm" onClick={onOpenFile}>Open another file</Button>
            <Button size="sm" variant="outline" onClick={() => attempt(() => viewer.loadSample())}>Try the sample</Button>
          </div>
        </div>
      )}
    </>
  );
}

export function App() {
  const viewer = useViewer();
  const ready = useViewerState(state => state.ready);
  const panMode = useViewerState(state => state.panMode);
  const model = useViewerState(state => state.model);
  const dirty = useViewerState(state => state.dirty);
  const modelHistory = useViewerState(state => state.history);
  const host = useRef<HTMLDivElement>(null);
  const browse = useRef<(() => void) | null>(null);
  const [sidebar, setSidebar] = useState(true);
  const [tab, setTab] = useState("scene");
  const [commands, setCommands] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [validating, setValidating] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceHeight, setWorkspaceHeight] = useState(40);
  const [workspaceTab, setWorkspaceTab] = useState<"timeline" | "nodes">("timeline");

  useEffect(() => { viewer.attach(host.current!); }, [viewer]);
  // Panel layout comes from the saved settings once they have been read.
  useEffect(() => {
    if (!ready) return;
    setSidebar(getSetting("ui.sidebar", window.innerWidth > 760));
    setTab(getSetting("ui.tab", "scene"));
  }, [ready]);

  const openFile = () => browse.current?.();
  const showSidebar = (open: boolean) => { setSidebar(open); saveSetting("ui.sidebar", open); };
  const showTab = (name: string) => {
    setTab(name);
    saveSetting("ui.tab", name);
    if (name === "object") viewer.ensureMaterialSelection();
  };
  const showPanel = (name: string) => { showSidebar(true); showTab(name); };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = viewer.store.get();
      const target = event.target as HTMLElement;
      const key = event.key.toLowerCase();
      if (event.key === "F3" || ((event.ctrlKey || event.metaKey) && key === "k")) {
        event.preventDefault();
        setCommands(open => !open);
        return;
      }
      // Leave typing, open menus and dialogs, and widget keyboard handling alone.
      if (state.confirm || target.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu], [role=listbox], [role=slider]")) return;
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey) return;
        const action = key === "o" ? openFile : key === "y" || (key === "z" && event.shiftKey) ? () => viewer.redo() : key === "z" ? () => viewer.undo() : null;
        if (!action) return;
        event.preventDefault();
        action();
        return;
      }
      if (event.altKey) return;
      // Space and Enter keep activating whatever control has focus.
      if (key === " " && target.closest("button, a, summary, [role=tab], [role=switch], [role=checkbox]")) return;
      const actions: Record<string, () => unknown> = {
        " ": () => viewer.togglePlay(),
        f: () => viewer.frame(),
        home: () => viewer.resetView(),
        "1": () => viewer.setView("front"),
        "3": () => viewer.setView("right"),
        "7": () => viewer.setView("top"),
        "5": () => viewer.setProjection(state.projection === "perspective" ? "orthographic" : "perspective"),
        w: () => viewer.setGizmo({ mode: "translate" }),
        e: () => viewer.setGizmo({ mode: "rotate" }),
        r: () => viewer.setGizmo({ mode: "scale" }),
        g: () => viewer.setViewOption("grid", !state.grid),
        z: () => viewer.setShading(NEXT_SHADING[state.shading]),
        n: () => showSidebar(!sidebar),
        t: () => state.animation.clips.length && viewer.setViewOption("timeline", !state.timeline),
        "?": () => setShortcuts(true),
        delete: () => state.selection.activeId && viewer.deleteWithConfirm(state.selection.activeId),
        escape: () => viewer.selectById(null),
      };
      const action = actions[key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (viewer.store.get().dirty) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [viewer, sidebar]);

  useEffect(() => {
    // Internal outliner drags carry their own type; only react to real files.
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    let depth = 0;
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth++; setDragging(true); } };
    const leave = (event: DragEvent) => { if (hasFiles(event) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(event.dataTransfer!.files);
      attempt(() => viewer.openFiles(files));
    };
    const listeners = [["dragenter", enter], ["dragleave", leave], ["dragover", over], ["drop", drop]] as const;
    listeners.forEach(([type, handler]) => window.addEventListener(type, handler));
    return () => listeners.forEach(([type, handler]) => window.removeEventListener(type, handler));
  }, [viewer]);

  return (
    <div className="flex h-full">
      {/* First in the DOM so keyboard order matches the old top bar; drawn on the far right. */}
      <Rail sidebarOpen={sidebar} onToggleSidebar={() => showSidebar(!sidebar)} onCommands={() => setCommands(true)}
        onShortcuts={() => setShortcuts(true)} browseRef={browse} />
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <main className="relative min-w-0 flex-1">
          <div ref={host} className={`absolute inset-0 overflow-hidden [&>canvas]:block [&>canvas]:touch-none ${panMode ? "[&>canvas]:cursor-grab [&>canvas]:active:cursor-grabbing" : ""}`} />
          <ToolRail />
          <ZoomAndStats />
          <OrbitBar />
          {workspaceOpen ? (
            <section aria-label="Bottom workspace" className="absolute inset-x-0 bottom-0 z-20 flex flex-col border-t bg-card/95 shadow-2xl backdrop-blur-sm" style={{ height: `${workspaceHeight}vh` }}>
              <div role="separator" aria-label="Resize bottom workspace" aria-orientation="horizontal" aria-valuemin={24} aria-valuemax={70} aria-valuenow={Math.round(workspaceHeight)} tabIndex={0}
                className="relative z-10 flex h-2 shrink-0 touch-none cursor-ns-resize select-none items-center justify-center border-b bg-muted/60 text-muted-foreground hover:bg-accent hover:text-foreground"
                onPointerDown={event => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={event => {
                  if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                  const bounds = event.currentTarget.closest("main")?.getBoundingClientRect();
                  if (!bounds || bounds.height <= 0) return;
                  const nextHeight = ((bounds.bottom - event.clientY) / bounds.height) * 100;
                  setWorkspaceHeight(Math.min(70, Math.max(24, nextHeight)));
                }}
                onKeyDown={event => {
                  if (event.key === "ArrowUp") { event.preventDefault(); setWorkspaceHeight(value => Math.min(70, value + 3)); }
                  if (event.key === "ArrowDown") { event.preventDefault(); setWorkspaceHeight(value => Math.max(24, value - 3)); }
                  if (event.key === "Home") { event.preventDefault(); setWorkspaceHeight(40); }
                }}>
                <GripHorizontal className="size-3" aria-hidden />
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <header className="flex h-9 shrink-0 items-center justify-between border-b px-3">
                  <div className="flex items-center gap-2 text-xs font-medium"><PanelBottom className="size-3.5" />Workspace <div role="tablist" aria-label="Workspace editor" className="ml-2 flex items-center gap-1">
                    <button type="button" role="tab" aria-selected={workspaceTab === "timeline"} onClick={() => setWorkspaceTab("timeline")} className={`rounded px-2 py-1 ${workspaceTab === "timeline" ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60"}`}>Timeline</button>
                    <button type="button" role="tab" aria-selected={workspaceTab === "nodes"} onClick={() => setWorkspaceTab("nodes")} className={`rounded px-2 py-1 ${workspaceTab === "nodes" ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60"}`}>Nodes</button>
                  </div></div>
                  <div className="flex items-center gap-1">
                    <Button size="xs" variant="outline" disabled={!modelHistory.undo} onClick={() => viewer.undo()}><Undo2 />Model undo</Button>
                    <Button size="xs" variant="outline" disabled={!modelHistory.redo} onClick={() => viewer.redo()}><Redo2 />Redo</Button>
                    <Button size="icon-xs" variant="ghost" aria-label="Close workspace" onClick={() => setWorkspaceOpen(false)}><X /></Button>
                  </div>
                </header>
                <div className="min-h-0 flex-1 overflow-hidden px-3 py-2">
                  <div className={workspaceTab === "timeline" ? "h-full min-h-0" : "hidden"}><TimelineEditor /></div>
                  <div className={workspaceTab === "nodes" ? "h-full min-h-0" : "hidden"}><NodeEditor /></div>
                </div>
              </div>
            </section>
          ) : (
            <Button size="sm" variant="outline" className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 shadow-lg" onClick={() => setWorkspaceOpen(true)}><PanelBottom />Workspace</Button>
          )}
          <StatusOverlays onOpenFile={openFile} />
          {dragging && (
            <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary bg-background/80">
              <FileUp className="size-8 text-primary" aria-hidden />
              <p className="font-medium">Drop to open</p>
              <p className="text-muted-foreground">GLB, glTF, OBJ or STL, with their textures and buffers</p>
            </div>
          )}
        </main>
        {sidebar && (
          <aside aria-label="Editor panel" className="flex w-80 shrink-0 flex-col border-l bg-card max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-10 max-md:w-72">
            <h1 className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-1 font-medium" title={model?.path || model?.name}>
              <span className="truncate">{model?.name ?? "No model"}</span>
              {dirty && <span className="size-2 shrink-0 rounded-full bg-primary" role="status" aria-label="Unsaved edits" />}
            </h1>
            <Tabs value={tab} onValueChange={showTab} className="min-h-0 flex-1 gap-0">
              <div className="border-b p-2">
                <TabsList className="w-full">
                  {TABS.map(([value, label, Icon]) => <TabsTrigger key={value} value={value}><Icon />{label}</TabsTrigger>)}
                </TabsList>
              </div>
              <ScrollArea className="min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]>div]:!block">
                <TabsContent value="scene"><ScenePanel /></TabsContent>
                <TabsContent value="object"><TransformSection /><MaterialSection /></TabsContent>
                <TabsContent value="lighting"><LightingPanel /></TabsContent>
                <TabsContent value="inspect"><InspectPanel onValidate={() => setValidating(true)} /></TabsContent>
              </ScrollArea>
            </Tabs>
          </aside>
        )}
      </div>
      <ConfirmDialog />
      <ValidationDialog open={validating} onClose={() => setValidating(false)} />
      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      <CommandMenu open={commands} onOpenChange={setCommands} onOpenFile={openFile} onPanel={showPanel}
        onWorkspace={editor => { setWorkspaceTab(editor); setWorkspaceOpen(true); }} onValidate={() => setValidating(true)} onShortcuts={() => setShortcuts(true)} />
    </div>
  );
}
