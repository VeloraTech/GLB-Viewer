import { useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Repeat, Repeat1, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IconButton } from "@/components/controls";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import { attempt } from "@/components/Rail";

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];
const FPS = 30;

export function TimelineEditor() {
  const viewer = useViewer();
  const animation = useViewerState(state => state.animation);
  const { time, duration } = useSyncExternalStore(viewer.time.subscribe, viewer.time.get);
  const clip = animation.clips[animation.index];
  const frameCount = Math.max(1, Math.ceil((duration || clip?.duration || 0) * FPS));
  const currentFrame = Math.min(frameCount, Math.round(time * FPS));
  const seekFrame = (frame: number) => { viewer.pause(); viewer.seek(Math.min(duration, Math.max(0, frame / FPS))); };
  if (!animation.clips.length) return <p className="p-3 text-xs text-muted-foreground">Open an animated glTF/GLB model to use the timeline.</p>;
  return (
    <section className="flex min-h-0 flex-col gap-3" aria-label="Animation timeline editor">
      <header className="flex flex-wrap items-center gap-2">
        <IconButton side="top" label={animation.playing ? "Pause" : "Play"} className="bg-primary text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground" onClick={() => viewer.togglePlay()}>{animation.playing ? <Pause /> : <Play />}</IconButton>
        <IconButton side="top" label="Stop and rewind" onClick={() => viewer.stop()}><Square /></IconButton>
        <IconButton side="top" label="Previous frame" onClick={() => seekFrame(currentFrame - 1)}><ChevronLeft /></IconButton>
        <IconButton side="top" label="Next frame" onClick={() => seekFrame(currentFrame + 1)}><ChevronRight /></IconButton>
        <Select value={String(animation.index)} onValueChange={value => attempt(() => viewer.selectClip(Number(value)))}>
          <SelectTrigger size="sm" className="min-w-40 max-w-56" aria-label="Animation clip"><SelectValue /></SelectTrigger>
          <SelectContent>{animation.clips.map((item, index) => <SelectItem key={index} value={String(index)}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={String(animation.speed)} onValueChange={value => viewer.setSpeed(Number(value))}>
          <SelectTrigger size="sm" className="w-20" aria-label="Playback speed"><SelectValue>{animation.speed}×</SelectValue></SelectTrigger>
          <SelectContent>{SPEEDS.map(speed => <SelectItem key={speed} value={String(speed)}>{speed}×</SelectItem>)}</SelectContent>
        </Select>
        <IconButton side="top" label={animation.loop === "repeat" ? "Looping; click to play once" : "Play once; click to loop"} onClick={() => viewer.setLoop(animation.loop === "repeat" ? "once" : "repeat")}>{animation.loop === "repeat" ? <Repeat /> : <Repeat1 />}</IconButton>
        <output className="ml-auto text-xs tabular-nums text-muted-foreground">{time.toFixed(2)}s · frame {currentFrame}/{frameCount}</output>
      </header>
      <div className="min-h-0 overflow-auto rounded-lg border">
        <div className="min-w-[680px]">
          <div className="sticky top-0 z-10 grid grid-cols-[180px_1fr] border-b bg-card">
            <div className="border-r px-3 py-2 text-xs font-medium">Animation / tracks</div>
            <div className="relative flex justify-between px-2 py-2 text-[10px] tabular-nums text-muted-foreground">
              {Array.from({ length: 6 }, (_, i) => <span key={i}>{((duration || 0) * i / 5).toFixed(1)}s</span>)}
            </div>
          </div>
          {animation.clips.map((item, index) => <button key={index} type="button" onClick={() => attempt(() => viewer.selectClip(index))}
            className={`grid w-full grid-cols-[180px_1fr] border-b text-left ${index === animation.index ? "bg-primary/10" : "hover:bg-accent/50"}`}>
            <span className="truncate border-r px-3 py-3 text-xs">{item.name}<span className="mt-1 block text-[10px] text-muted-foreground">{item.duration.toFixed(2)}s · glTF clip</span></span>
            <span className="relative flex items-center px-2 py-3"><span className="h-5 w-full rounded-sm border border-primary/30 bg-primary/15" /><span className="absolute left-2 right-2 top-1/2 h-px bg-primary/40" /></span>
          </button>)}
          <div className="grid grid-cols-[180px_1fr]">
            <div className="border-r px-3 py-2 text-[10px] text-muted-foreground">Playhead</div>
            <div className="relative px-2 py-2">
              <Slider min={0} max={duration || 1} step={1 / FPS} value={[Math.min(time, duration || 1)]} onValueChange={([next]) => { viewer.pause(); viewer.seek(next); }} thumbLabel="Animation playhead" />
            </div>
          </div>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">This editor currently controls glTF clip playback and frame seeking. Animation channels and keyframes are embedded in the imported clips and are read-only here; direct keyframe editing is not implemented yet.</p>
    </section>
  );
}
