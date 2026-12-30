import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { attempt } from "@/components/Rail";
import { VIEWS } from "@/components/ViewportOverlays";
import { useViewer, useViewerState } from "@/lib/viewer-context";

type Command = { label: string; run: () => unknown; keys?: string; words?: string; disabled?: boolean };

export function CommandMenu({ open, onOpenChange, onOpenFile, onPanel, onWorkspace, onValidate, onShortcuts }:
  { open: boolean; onOpenChange: (open: boolean) => void; onOpenFile: () => void; onPanel: (name: string) => void; onWorkspace: (tab: "timeline" | "nodes") => void; onValidate: () => void; onShortcuts: () => void }) {
  const viewer = useViewer();
  const state = useViewerState(snapshot => snapshot);
  const none = !state.model;
  const groups: [string, Command[]][] = [
    ["File", [
      { label: "Open model", run: onOpenFile, keys: "Ctrl O", words: "load glb gltf" },
      { label: "Reload file", run: () => viewer.reload(), disabled: none },
      { label: "Export GLB", run: () => viewer.exportModel("glb"), disabled: none },
      { label: "Export GLB with Meshopt", run: () => viewer.exportModel("glb", "meshopt"), disabled: none, words: "compress" },
      { label: "Export OBJ", run: () => viewer.exportModel("obj"), disabled: none },
      { label: "Export STL", run: () => viewer.exportModel("stl"), disabled: none },
      { label: "Save screenshot", run: () => viewer.screenshot("file"), disabled: none, words: "png capture" },
      { label: "Validate model", run: onValidate, disabled: !state.model?.canValidate, words: "khronos" },
    ]],
    ["Create", [
      { label: "Add box", run: () => viewer.createPrimitive("box"), words: "cube mesh geometry" },
      { label: "Add sphere", run: () => viewer.createPrimitive("sphere"), words: "mesh geometry" },
      { label: "Add cylinder", run: () => viewer.createPrimitive("cylinder"), words: "mesh geometry" },
      { label: "Add plane", run: () => viewer.createPrimitive("plane"), words: "mesh geometry" },
      { label: "Add torus", run: () => viewer.createPrimitive("torus"), words: "donut mesh geometry" },
    ]],
    ["View", [
      { label: "Frame selection or all", run: () => viewer.frame(), keys: "F", disabled: none },
      { label: "Reset view", run: () => viewer.resetView(), keys: "Home", disabled: none },
      ...VIEWS.map(([name, label, keys]) => ({ label: `${label} view`, keys, run: () => viewer.setView(name), disabled: none })),
      { label: "Toggle projection", run: () => viewer.setProjection(state.projection === "perspective" ? "orthographic" : "perspective"), keys: "5", words: "orthographic perspective" },
      { label: "Zoom in", run: () => viewer.stepZoom(1), disabled: none },
      { label: "Zoom out", run: () => viewer.stepZoom(-1), disabled: none },
      { label: state.orbit.active ? "Stop turntable preview" : "Start turntable preview", run: () => (state.orbit.active ? viewer.stopOrbit() : viewer.startOrbit()), disabled: none, words: "orbit" },
      { label: "Toggle grid", run: () => viewer.setViewOption("grid", !state.grid), keys: "G" },
      { label: "Toggle axes", run: () => viewer.setViewOption("axes", !state.axes) },
      { label: state.dark ? "Light theme" : "Dark theme", run: () => viewer.setTheme(state.dark ? "light" : "dark"), words: "background" },
    ]],
    ["Animation", [
      { label: state.animation.playing ? "Pause animation" : "Play animation", run: () => viewer.togglePlay(), keys: "Space", disabled: !state.animation.clips.length },
      ...(state.animation.clips.length ? [{ label: state.timeline ? "Hide animation bar" : "Show animation bar", run: () => viewer.setViewOption("timeline", !state.timeline), keys: "T", words: "timeline" }] : []),
      ...state.animation.clips.map((clip, index) => ({ label: `Play clip ${clip.name}`, run: () => { viewer.selectClip(index); viewer.play(); } })),
    ]],
    ["Workspace", [
      { label: "Open node editor", run: () => onWorkspace("nodes"), words: "graph procedural geometry" },
      { label: "Open timeline editor", run: () => onWorkspace("timeline"), words: "animation keyframes" },
    ]],
    ["Panels", [
      ...[["scene", "Scene and objects"], ["object", "Transform and material"], ["lighting", "Lighting"], ["inspect", "Inspect model"]]
        .map(([name, label]) => ({ label, run: () => onPanel(name) })),
      { label: "Reset lighting", run: () => viewer.resetLighting() },
      { label: "Keyboard shortcuts", run: onShortcuts, keys: "?" },
    ]],
  ];
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Command search" description="Search viewer commands">
      <CommandInput placeholder="Type a command" />
      <CommandList>
        <CommandEmpty>No matching command.</CommandEmpty>
        {groups.map(([heading, commands]) => (
          <CommandGroup key={heading} heading={heading}>
            {commands.map(command => (
              <CommandItem key={command.label} value={`${command.label} ${command.words ?? ""}`} disabled={command.disabled}
                onSelect={() => { onOpenChange(false); attempt(command.run); }}>
                {command.label}
                {command.keys && <CommandShortcut>{command.keys}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
