import { useSyncExternalStore } from "react";
import {
  Frame, Hand, Minus, Move, Pause, Play, Plus, Repeat, Repeat1, Rotate3d, RotateCcw, Scaling, Square,
  SquareMousePointer, Video, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { IconButton } from "@/components/controls";
import { formatZoom } from "../../../src/editor/ZoomLevel.js";
import { attempt } from "@/components/Rail";
import { formatBytes, useViewer, useViewerState } from "@/lib/viewer-context";

export const VIEWS = [["front", "Front", "1"], ["right", "Right", "3"], ["top", "Top", "7"], ["back", "Back", ""], ["left", "Left", ""], ["bottom", "Bottom", ""]] as const;

export function ToolRail() {
  const viewer = useViewer();
  const hasModel = useViewerState(state => Boolean(state.model));
  const panMode = useViewerState(state => state.panMode);
  const gizmo = useViewerState(state => state.gizmo);
  const projection = useViewerState(state => state.projection);
  const orbiting = useViewerState(state => state.orbit.active);
  const tools = [["translate", "Move gizmo", "W", Move], ["rotate", "Rotate gizmo", "E", Rotate3d], ["scale", "Scale gizmo", "R", Scaling]] as const;
  return (
    <div role="toolbar" aria-label="Viewport tools" aria-orientation="vertical" className="glass absolute top-3 left-3 flex max-h-[calc(100%-6rem)] flex-col gap-0.5 overflow-y-auto rounded-lg p-1 text-foreground">
      {tools.map(([mode, label, key, Icon]) => (
        <IconButton key={mode} side="right" label={label} shortcut={key} active={gizmo.mode === mode} onClick={() => viewer.setGizmo({ mode })}><Icon /></IconButton>
      ))}
      <IconButton side="right" label="Drag the model" active={panMode} disabled={!hasModel} onClick={() => viewer.setPanMode(!panMode)}><Hand /></IconButton>
      <IconButton side="right" label="Reset model position" disabled={!hasModel} onClick={() => viewer.resetModelPosition()}><RotateCcw /></IconButton>
      <Separator className="my-0.5" />
      <IconButton side="right" label="Frame selection or all" shortcut="F" disabled={!hasModel} onClick={() => viewer.frame()}><Frame /></IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Views and projection" disabled={!hasModel}><SquareMousePointer /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-44">
          {VIEWS.map(([name, label, key]) => (
            <DropdownMenuItem key={name} onSelect={() => viewer.setView(name)}>{label}<span className="ml-auto text-xs text-muted-foreground">{key}</span></DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => viewer.resetView()}>Reset view<span className="ml-auto text-xs text-muted-foreground">Home</span></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => viewer.setProjection(projection === "perspective" ? "orthographic" : "perspective")}>
            {projection === "perspective" ? "Orthographic" : "Perspective"}<span className="ml-auto text-xs text-muted-foreground">5</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton side="right" label="Turntable preview" active={orbiting} disabled={!hasModel} onClick={() => (orbiting ? viewer.stopOrbit() : viewer.startOrbit())}><Video /></IconButton>
    </div>
  );
}

export function ZoomAndStats() {
  const viewer = useViewer();
  const zoom = useViewerState(state => state.zoom);
  const stats = useViewerState(state => state.stats);
  const model = useViewerState(state => state.model);
  return (
    <>
      <div role="group" aria-label="Viewport zoom" className="glass absolute top-3 right-3 flex items-center gap-0.5 rounded-lg p-0.5 text-foreground">
        <IconButton label="Zoom out" disabled={!model} onClick={() => viewer.stepZoom(-1)}><Minus /></IconButton>
        <output aria-live="polite" className="min-w-11 px-1 text-center text-xs tabular-nums">{formatZoom(zoom)}</output>
        <IconButton label="Zoom in" disabled={!model} onClick={() => viewer.stepZoom(1)}><Plus /></IconButton>
      </div>
      {stats && model && (
        <p className="pointer-events-none absolute right-3 bottom-2 hidden text-xs text-muted-foreground tabular-nums lg:block">
          {formatBytes(model.size)} · {stats.triangles.toLocaleString()} triangles · {stats.vertices.toLocaleString()} vertices · {stats.meshes} {stats.meshes === 1 ? "mesh" : "meshes"}
        </p>
      )}
    </>
  );
}

export function OrbitBar() {
  const viewer = useViewer();
  const orbit = useViewerState(state => state.orbit);
  if (!orbit.active) return null;
  return (
    <div role="group" aria-label="Turntable preview" className="glass absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-lg p-1 pl-3">
      <span role="status" className="text-xs">{orbit.paused ? "Paused" : "Rotating"}</span>
      <Slider className="w-28" thumbLabel="Turntable speed" min={0.1} max={1.5} step={0.05} value={[orbit.speed]} onValueChange={([speed]) => viewer.setOrbitSpeed(speed)} />
      <IconButton label={orbit.paused ? "Resume" : "Pause"} onClick={() => viewer.toggleOrbitPause()}>{orbit.paused ? <Play /> : <Pause />}</IconButton>
      <IconButton label="Exit preview" onClick={() => viewer.stopOrbit()}><X /></IconButton>
    </div>
  );
}

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];

function Scrubber() {
  const viewer = useViewer();
  const { time, duration } = useSyncExternalStore(viewer.time.subscribe, viewer.time.get);
  return (
    <>
      <Slider className="min-w-24 flex-1" thumbLabel="Animation time in seconds" min={0} max={duration || 1} step={(duration || 1) / 1000} value={[time]}
        onValueChange={([next]) => { viewer.pause(); viewer.seek(next); }} />
      <output className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{time.toFixed(2)} / {duration.toFixed(2)} s</output>
    </>
  );
}

export function Timeline() {
  const viewer = useViewer();
  const animation = useViewerState(state => state.animation);
  const dragPose = useViewerState(state => state.dragPose);
  const shown = useViewerState(state => state.timeline);
  // Only hidden, never stopped: playback belongs to the engine.
  if (!animation.clips.length || !shown) return null;
  return (
    <div role="group" aria-label="Animation timeline" className="glass absolute right-3 bottom-8 left-3 mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-xl p-2 text-foreground">
      <IconButton side="top" label={animation.playing ? "Pause" : "Play"} shortcut="Space" className="bg-primary text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground"
        onClick={() => viewer.togglePlay()}>{animation.playing ? <Pause /> : <Play />}</IconButton>
      <IconButton side="top" label="Stop and rewind" onClick={() => viewer.stop()}><Square /></IconButton>
      <Select value={String(animation.index)} onValueChange={value => attempt(() => viewer.selectClip(Number(value)))}>
        <SelectTrigger size="sm" className="max-w-44" aria-label="Animation clip"><SelectValue /></SelectTrigger>
        <SelectContent>
          {animation.clips.map((clip, index) => <SelectItem key={index} value={String(index)}>{clip.name}</SelectItem>)}
        </SelectContent>
      </Select>
      <Scrubber />
      <Select value={String(animation.speed)} onValueChange={value => viewer.setSpeed(Number(value))}>
        <SelectTrigger size="sm" className="w-20" aria-label="Playback speed"><SelectValue>{animation.speed}×</SelectValue></SelectTrigger>
        <SelectContent>{SPEEDS.map(speed => <SelectItem key={speed} value={String(speed)}>{speed}×</SelectItem>)}</SelectContent>
      </Select>
      <IconButton side="top" label={animation.loop === "repeat" ? "Looping (click to play once)" : "Playing once (click to loop)"}
        onClick={() => viewer.setLoop(animation.loop === "repeat" ? "once" : "repeat")}>
        {animation.loop === "repeat" ? <Repeat /> : <Repeat1 />}
      </IconButton>
      {animation.posable && (
        <IconButton side="top" label="Drag animated parts to pose them" active={dragPose} onClick={() => viewer.setViewOption("dragPose", !dragPose)}><Hand /></IconButton>
      )}
    </div>
  );
}
