import { useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Circle, Pause, Play, Redo2, Repeat, Repeat1, Square, Trash2, Undo2 } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IconButton } from "@/components/controls";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import { attempt } from "@/components/Rail";

const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2];
const FPS = 30;
type TimelineSnapshot = { clip: number; time: number; speed: number; loop: "repeat" | "once" };
export function TimelineEditor() {
  const viewer = useViewer();
  const animation = useViewerState(state => state.animation);
  const model = useViewerState(state => state.model);
  const selection = useViewerState(state => state.selection);
  const keyframes = viewer.getKeyframes();
  const { time, duration } = useSyncExternalStore(viewer.time.subscribe, viewer.time.get);
  const [undoCount,setUndoCount]=useState(0),[redoCount,setRedoCount]=useState(0);
  const history=useRef<TimelineSnapshot[]>([]),future=useRef<TimelineSnapshot[]>([]);
  const snapshot=():TimelineSnapshot=>({clip:animation.index,time,speed:animation.speed,loop:animation.loop});
  const push=()=>{history.current.push(snapshot());if(history.current.length>100)history.current.shift();future.current=[];setUndoCount(history.current.length);setRedoCount(0);};
  const restore=(entry:TimelineSnapshot)=>{if(entry.clip>=0&&entry.clip<animation.clips.length)attempt(()=>viewer.selectClip(entry.clip));if(animation.clips.length)attempt(()=>viewer.seek(entry.time));attempt(()=>viewer.setSpeed(entry.speed));attempt(()=>viewer.setLoop(entry.loop));};
  const undo=()=>{const entry=history.current.pop();if(!entry)return;future.current.push(snapshot());restore(entry);setUndoCount(history.current.length);setRedoCount(future.current.length);};
  const redo=()=>{const entry=future.current.pop();if(!entry)return;history.current.push(snapshot());restore(entry);setUndoCount(history.current.length);setRedoCount(future.current.length);};
  const frameCount=Math.max(1,Math.ceil((duration||animation.clips[animation.index]?.duration||0)*FPS));
  const currentFrame=Math.min(frameCount,Math.round(time*FPS));
  const seekFrame=(frame:number)=>{push();viewer.pause();viewer.seek(Math.min(duration,Math.max(0,frame/FPS)));};
  if(!model)return <p className="p-3 text-xs text-muted-foreground">Open a glTF/GLB model to author animation.</p>;
  return <section className="flex min-h-0 flex-col gap-3" aria-label="Animation timeline editor" onKeyDown={event=>{if((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]"))return;if((event.ctrlKey||event.metaKey)&&(event.key.toLowerCase()==="z"||event.key.toLowerCase()==="y")){event.preventDefault();event.stopPropagation();event.key.toLowerCase()==="y"||event.shiftKey?redo():undo();}}}>
    <header className="flex flex-wrap items-center gap-2">
      <IconButton side="top" label={animation.playing?"Pause":"Play"} disabled={!animation.clips.length} className="bg-primary text-primary-foreground hover:bg-primary/85 hover:text-primary-foreground" onClick={()=>viewer.togglePlay()}>{animation.playing?<Pause/>:<Play/>}</IconButton>
      <IconButton side="top" label="Stop and rewind" disabled={!animation.clips.length} onClick={()=>{push();viewer.stop();}}><Square/></IconButton>
      <IconButton side="top" label="Previous frame" disabled={!animation.clips.length} onClick={()=>seekFrame(currentFrame-1)}><ChevronLeft/></IconButton>
      <IconButton side="top" label="Next frame" disabled={!animation.clips.length} onClick={()=>seekFrame(currentFrame+1)}><ChevronRight/></IconButton>
      <Select disabled={!animation.clips.length} value={String(animation.index)} onValueChange={value=>{push();attempt(()=>viewer.selectClip(Number(value)));}}><SelectTrigger size="sm" className="min-w-40 max-w-56" aria-label="Animation clip"><SelectValue/></SelectTrigger><SelectContent>{animation.clips.map((item,index)=><SelectItem key={index} value={String(index)}>{item.name}</SelectItem>)}</SelectContent></Select>
      <Select disabled={!animation.clips.length} value={String(animation.speed)} onValueChange={value=>{push();viewer.setSpeed(Number(value));}}><SelectTrigger size="sm" className="w-20" aria-label="Playback speed"><SelectValue>{animation.speed}×</SelectValue></SelectTrigger><SelectContent>{SPEEDS.map(speed=><SelectItem key={speed} value={String(speed)}>{speed}×</SelectItem>)}</SelectContent></Select>
      <IconButton side="top" label={animation.loop==="repeat"?"Looping; click to play once":"Play once; click to loop"} disabled={!animation.clips.length} onClick={()=>{push();viewer.setLoop(animation.loop==="repeat"?"once":"repeat");}}>{animation.loop==="repeat"?<Repeat/>:<Repeat1/>}</IconButton>
      <IconButton side="top" label="Record or update keyframe for selected object" disabled={!selection.activeId} onClick={()=>{attempt(()=>{viewer.recordKeyframe(time);const index=viewer.store.get().animation.clips.findIndex(item=>item.authored);if(index>=0)viewer.selectClip(index);});}}><Circle/></IconButton>
      <IconButton side="top" label="Delete keyframe at playhead" disabled={!selection.activeId||!keyframes.some(value=>Math.abs(value-time)<1/FPS/2)} onClick={()=>attempt(()=>viewer.deleteKeyframe(time))}><Trash2/></IconButton>
      <IconButton side="top" label="Undo keyframe edit" disabled={!animation.keyframeUndo} onClick={()=>attempt(()=>viewer.undoKeyframe())}><Undo2/></IconButton>
      <IconButton side="top" label="Redo keyframe edit" disabled={!animation.keyframeRedo} onClick={()=>attempt(()=>viewer.redoKeyframe())}><Redo2/></IconButton>
      <IconButton side="top" label="Undo timeline edit" disabled={!undoCount} onClick={undo}><Undo2/></IconButton>
      <IconButton side="top" label="Redo timeline edit" disabled={!redoCount} onClick={redo}><Redo2/></IconButton>
      <output className="ml-auto text-xs tabular-nums text-muted-foreground">{time.toFixed(2)}s · frame {currentFrame}/{frameCount}</output>
    </header>
    <div className="min-h-0 overflow-auto rounded-lg border"><div className="min-w-[680px]">
      <div className="sticky top-0 z-10 grid grid-cols-[180px_1fr] border-b bg-card"><div className="border-r px-3 py-2 text-xs font-medium">Animation / tracks</div><div className="flex justify-between px-2 py-2 text-[10px] tabular-nums text-muted-foreground">{Array.from({length:6},(_,i)=><span key={i}>{((duration||0)*i/5).toFixed(1)}s</span>)}</div></div>
      {animation.clips.map((item,index)=><button key={index} type="button" onClick={()=>{push();attempt(()=>viewer.selectClip(index));}} className={`grid w-full grid-cols-[180px_1fr] border-b text-left ${index===animation.index?"bg-primary/10":"hover:bg-accent/50"}`}><span className="truncate border-r px-3 py-3 text-xs">{item.name}<span className="mt-1 block text-[10px] text-muted-foreground">{item.duration.toFixed(2)}s · {item.authored?"authored animation":"imported glTF clip"}</span></span><span className="relative flex items-center px-2 py-3"><span className="h-5 w-full rounded-sm border border-primary/30 bg-primary/15"/><span className="absolute left-2 right-2 top-1/2 h-px bg-primary/40"/></span></button>)}
      <div className="grid grid-cols-[180px_1fr] border-b"><div className="border-r px-3 py-2 text-[10px] text-muted-foreground">{selection.name||"Selected object"} · transform keys</div><div className="relative flex min-h-10 items-center px-2">{keyframes.length?keyframes.map(frame=><button key={frame} type="button" title={`Keyframe at ${frame.toFixed(2)} seconds`} onClick={()=>{const index=animation.clips.findIndex(item=>item.authored);if(index>=0)viewer.selectClip(index);viewer.pause();viewer.seek(frame);}} className="absolute top-1/2 size-3 -translate-y-1/2 rotate-45 border border-primary bg-primary" style={{left:`calc(8px + (100% - 16px) * ${Math.min(1,frame/(duration||1))})`}}/>):<span className="text-[10px] text-muted-foreground">No keyframes yet. Select an object and record one.</span>}</div></div>
      <div className="grid grid-cols-[180px_1fr]"><div className="border-r px-3 py-2 text-[10px] text-muted-foreground">Playhead</div><div className="px-2 py-2"><Slider disabled={!animation.clips.length} min={0} max={duration||1} step={1/FPS} value={[Math.min(time,duration||1)]} onPointerDown={()=>push()} onValueChange={([next])=>{viewer.pause();viewer.seek(next);}} thumbLabel="Animation playhead"/></div></div>
    </div></div>
    <p className="text-[11px] text-muted-foreground">Record captures the selected object’s position, rotation and scale at the playhead. Recording again at the same frame replaces that key; authored animation is included in GLB export.</p>
  </section>;
}
