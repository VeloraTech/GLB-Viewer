import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GitBranch, MousePointer2, Play, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import type { TransformValues } from "@/lib/viewer-types";

type NodeKind = "object" | "primitive" | "vector" | "math" | "transform" | "output";
type GraphNode = { id: string; kind: NodeKind; x: number; y: number; primitive: "box" | "sphere" | "cylinder" | "plane" | "torus"; vector: [number, number, number]; operation: "add" | "multiply"; amount: number };
type Edge = { from: string; to: string };
type GraphState = { nodes: GraphNode[]; edges: Edge[]; values: TransformValues };
const makeNode = (kind: NodeKind, index: number): GraphNode => ({ id: kind + "-" + Date.now().toString(36) + "-" + index, kind, x: 90 + index * 34, y: 100 + (index % 3) * 155, primitive: "box", vector: [0, 0, 0], operation: "add", amount: 1 });
const initial: GraphState = {
  nodes: [
    { ...makeNode("object", 0), id: "object-1", x: 70, y: 130 },
    { ...makeNode("transform", 1), id: "transform-1", x: 390, y: 130 },
    { ...makeNode("output", 2), id: "output-1", x: 720, y: 130 },
  ],
  edges: [{ from: "object-1", to: "transform-1" }, { from: "transform-1", to: "output-1" }],
  values: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
};
const clone = (state: GraphState): GraphState => JSON.parse(JSON.stringify(state)) as GraphState;

export function NodeEditor() {
  const viewer = useViewer();
  const selection = useViewerState(state => state.selection);
  const [graph, setGraph] = useState<GraphState>(initial);
  const [selected, setSelected] = useState("transform-1");
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [message, setMessage] = useState("Connect Object or Primitive → Transform → Output, then run.");
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const history = useRef<GraphState[]>([]);
  const future = useRef<GraphState[]>([]);
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointer: number; dx: number; dy: number } | null>(null);
  const pan = useRef<{ pointer: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (selection.transform) setGraph(current => ({ ...current, values: { position: selection.transform!.position, rotation: selection.transform!.rotation, scale: selection.transform!.scale } }));
  }, [selection.activeId]);

  const update = (mutate: (state: GraphState) => GraphState) => {
    history.current.push(clone(graph));
    if (history.current.length > 100) history.current.shift();
    future.current = [];
    setUndoCount(history.current.length); setRedoCount(0);
    setGraph(mutate(clone(graph)));
  };
  const undo = () => {
    const previous = history.current.pop(); if (!previous) return;
    future.current.push(clone(graph)); setGraph(previous);
    setUndoCount(history.current.length); setRedoCount(future.current.length);
  };
  const redo = () => {
    const next = future.current.pop(); if (!next) return;
    history.current.push(clone(graph)); setGraph(next);
    setUndoCount(history.current.length); setRedoCount(future.current.length);
  };
  const nodeById = (id: string) => graph.nodes.find(node => node.id === id);
  const hasPath = useMemo(() => {
    const links = new Map(graph.edges.map(edge => [edge.from, edge.to]));
    const source = graph.nodes.find(node => node.kind === "object" || node.kind === "primitive");
    const transform = graph.nodes.find(node => node.kind === "transform");
    const output = graph.nodes.find(node => node.kind === "output");
    return Boolean(source && transform && output && links.get(source.id) === transform.id && links.get(transform.id) === output.id);
  }, [graph]);
  const addNode = (kind: NodeKind) => {
    const node = makeNode(kind, graph.nodes.length);
    update(state => ({ ...state, nodes: [...state.nodes, node] }));
    setSelected(node.id);
  };
  const connect = (id: string) => {
    if (!connectFrom) { setConnectFrom(id); return; }
    if (connectFrom !== id) update(state => ({ ...state, edges: [...state.edges.filter(edge => edge.from !== connectFrom), { from: connectFrom, to: id }] }));
    setConnectFrom(null);
  };
  const startNodeDrag = (event: ReactPointerEvent<HTMLElement>, node: GraphNode) => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    history.current.push(clone(graph)); if(history.current.length>100)history.current.shift(); future.current=[]; setUndoCount(history.current.length); setRedoCount(0);
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { id: node.id, pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    setSelected(node.id);
  };
  const moveNode = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return;
    const bounds = canvas.current?.getBoundingClientRect(); if (!bounds) return;
    const x = event.clientX - bounds.left - offset.x - drag.current.dx;
    const y = event.clientY - bounds.top - offset.y - drag.current.dy;
    setGraph(current => ({ ...current, nodes: current.nodes.map(node => node.id === drag.current?.id ? { ...node, x: Math.max(8, x), y: Math.max(8, y) } : node) }));
  };
  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 2) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    pan.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, originX: offset.x, originY: offset.y };
  };
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pan.current || pan.current.pointer !== event.pointerId) return;
    setOffset({ x: pan.current.originX + event.clientX - pan.current.x, y: pan.current.originY + event.clientY - pan.current.y });
  };
  const finish = (event: ReactPointerEvent<HTMLElement>) => {
    if (pan.current?.pointer === event.pointerId) pan.current = null;
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };
  const run = () => {
    if (!hasPath) { setMessage("Connect a source to Transform and then Output."); return; }
    const source = graph.nodes.find(node => node.kind === "object" || node.kind === "primitive")!;
    try {
      if (source.kind === "primitive") viewer.createPrimitive(source.primitive);
      else if (!selection.activeId) throw new Error("Select an object in the Scene panel first.");
      const computed = { ...graph.values };
      const transform = graph.nodes.find(node => node.kind === "transform")!;
      const math = graph.nodes.find(node => node.kind === "math" && graph.edges.some(edge => edge.from === node.id && edge.to === transform.id));
      const vector = math ? graph.nodes.find(node => node.kind === "vector" && graph.edges.some(edge => edge.from === node.id && edge.to === math.id)) : graph.nodes.find(node => node.kind === "vector" && graph.edges.some(edge => edge.from === node.id && edge.to === transform.id));
      if (vector) computed.position = math ? vector.vector.map(value => math.operation === "add" ? value + math.amount : value * math.amount) as [number,number,number] : vector.vector;
      viewer.applyTransform(computed);
      setMessage("Graph executed. Model changes are in Model Undo, separate from graph Undo.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "The graph could not run."); }
  };
  const editNode = (id: string, patch: Partial<GraphNode>) => update(state => ({ ...state, nodes: state.nodes.map(node => node.id === id ? { ...node, ...patch } : node) }));
  const editVector = (key: keyof TransformValues, axis: number, value: number) => update(state => ({ ...state, values: { ...state.values, [key]: state.values[key].map((v, i) => i === axis ? value : v) as [number, number, number] } }));

  return (
    <section className="flex h-full min-h-0 flex-col gap-2" aria-label="Node editor" onKeyDown={event=>{if((event.target as HTMLElement).closest("input, textarea, select, [contenteditable]"))return;if((event.ctrlKey||event.metaKey)&&(event.key.toLowerCase()==="z"||event.key.toLowerCase()==="y")){event.preventDefault();event.stopPropagation();event.key.toLowerCase()==="y"||event.shiftKey?redo():undo();}}}>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><GitBranch className="size-4" /> Geometry & transform graph <span className="rounded bg-muted px-1.5 py-0.5">{graph.nodes.length} nodes · {graph.edges.length} links</span></div>
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant="outline" onClick={undo} disabled={!undoCount}><Undo2 />Undo graph</Button>
          <Button size="sm" variant="outline" onClick={redo} disabled={!redoCount}><Redo2 />Redo</Button>
          <Select value="" onValueChange={value => addNode(value as NodeKind)}>
            <SelectTrigger size="sm" className="w-32" aria-label="Add node"><Plus className="size-3" /><SelectValue placeholder="Add node" /></SelectTrigger>
            <SelectContent>{(["object", "primitive", "vector", "math", "transform", "output"] as NodeKind[]).map(kind => <SelectItem key={kind} value={kind}>{kind[0].toUpperCase()+kind.slice(1)} node</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" onClick={run} disabled={!hasPath}><Play />Run graph</Button>
        </div>
      </header>
      <div ref={canvas} className="relative min-h-0 flex-1 overflow-hidden rounded-lg border bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:18px_18px] touch-none"
        onPointerDown={startPan} onPointerMove={movePan} onPointerUp={finish} onPointerCancel={finish} onContextMenu={event => event.preventDefault()}
        aria-label="Node canvas. Right-click and drag to pan.">
        <div className="absolute inset-0" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}>
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="2200" height="1400" aria-hidden>
            {graph.edges.map((edge, index) => { const a=nodeById(edge.from), b=nodeById(edge.to); if(!a||!b)return null; return <path key={index} d={`M ${a.x+224} ${a.y+70} C ${a.x+280} ${a.y+70}, ${b.x-60} ${b.y+70}, ${b.x} ${b.y+70}`} fill="none" stroke="currentColor" strokeWidth="2" opacity=".6" />; })}
          </svg>
          {graph.nodes.map(node => (
            <article key={node.id} className={`absolute w-56 select-none rounded-lg border bg-card shadow-lg ${selected===node.id?"ring-2 ring-primary":""}`} style={{left:node.x,top:node.y}}
              onPointerMove={moveNode} onPointerUp={finish} onPointerCancel={finish}>
              <div onPointerDown={event=>startNodeDrag(event,node)} className="flex cursor-grab items-center justify-between rounded-t-lg border-b bg-muted/70 px-3 py-2 active:cursor-grabbing">
                <span className="text-xs font-semibold">{node.kind[0].toUpperCase()+node.kind.slice(1)} {node.kind==="primitive"?"Geometry":node.kind==="output"?"Output":""}</span>
                <button type="button" className="rounded p-1 text-muted-foreground hover:bg-accent" aria-label="Remove node" onPointerDown={event=>event.stopPropagation()}
                  onClick={()=>{update(state=>({ ...state,nodes:state.nodes.filter(item=>item.id!==node.id),edges:state.edges.filter(edge=>edge.from!==node.id&&edge.to!==node.id)}));if(selected===node.id)setSelected("");}}><Trash2 className="size-3"/></button>
              </div>
              <div className="space-y-2 p-3 text-xs">
                {node.kind==="object"&&<><p className="text-muted-foreground">Reads active scene selection.</p><p className="truncate font-medium">{selection.name||"No object selected"}</p></>}
                {node.kind==="primitive"&&<Select value={node.primitive} onValueChange={value=>editNode(node.id,{primitive:value as GraphNode["primitive"]})}><SelectTrigger size="sm"><SelectValue/></SelectTrigger><SelectContent>{(["box","sphere","cylinder","plane","torus"] as const).map(value=><SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select>}
                {node.kind==="vector"&&<div className="grid grid-cols-3 gap-1">{node.vector.map((value,i)=><input key={i} aria-label={`Vector ${"XYZ"[i]}`} type="number" value={value} className="h-7 min-w-0 rounded border bg-background px-1 text-center" onPointerDown={e=>e.stopPropagation()} onChange={e=>editNode(node.id,{vector:node.vector.map((v,j)=>j===i?Number(e.target.value):v) as [number,number,number]})}/>)}</div>}
                {node.kind==="math"&&<div className="flex gap-1"><Select value={node.operation} onValueChange={value=>editNode(node.id,{operation:value as GraphNode["operation"]})}><SelectTrigger size="sm"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="add">Add</SelectItem><SelectItem value="multiply">Multiply</SelectItem></SelectContent></Select><input aria-label="Math amount" type="number" value={node.amount} className="h-8 w-20 rounded border bg-background px-2" onPointerDown={e=>e.stopPropagation()} onChange={e=>editNode(node.id,{amount:Number(e.target.value)})}/></div>}
                {node.kind==="transform"&&(["position","rotation","scale"] as const).map(key=><div key={key}><p className="mb-1 capitalize text-muted-foreground">{key}</p><div className="grid grid-cols-3 gap-1">{graph.values[key].map((value,axis)=><input key={axis} aria-label={key+" "+"XYZ"[axis]} type="number" step={key==="rotation"?1:0.1} value={value} className="h-7 min-w-0 rounded border bg-background px-1 text-center tabular-nums" onPointerDown={e=>e.stopPropagation()} onChange={e=>editVector(key,axis,Number(e.target.value))}/>)}</div></div>)}
                {node.kind==="output"&&<p className="text-muted-foreground">Commits generated geometry and transforms to the active scene.</p>}
                <div className="flex items-center justify-between border-t pt-2"><button type="button" className="rounded border px-2 py-1 hover:bg-accent" onClick={()=>connect(node.id)}>{connectFrom===node.id?"Choose target…":connectFrom?"Connect here":"Start link"}</button><span className="text-[10px] text-muted-foreground">{graph.edges.filter(e=>e.to===node.id).length} in · {graph.edges.filter(e=>e.from===node.id).length} out</span></div>
              </div>
            </article>
          ))}
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-background/85 px-2 py-1 text-[10px] text-muted-foreground"><MousePointer2 className="mr-1 inline size-3"/>Right-drag to pan · drag node headers to move</div>
      </div>
      <p role="status" className="shrink-0 text-xs text-muted-foreground">{message}</p>
    </section>
  );
}
