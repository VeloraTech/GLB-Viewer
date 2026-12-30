import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GitBranch, MousePointer2, Play, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import type { TransformValues } from "@/lib/viewer-types";

type NodeKind = "object" | "transform" | "output";
type GraphNode = { id: string; kind: NodeKind; x: number; y: number };
type Edge = { from: string; to: string };
const INITIAL: GraphNode[] = [
  { id: "object-1", kind: "object", x: 80, y: 120 },
  { id: "transform-1", kind: "transform", x: 390, y: 120 },
  { id: "output-1", kind: "output", x: 720, y: 120 },
];

export function NodeEditor() {
  const viewer = useViewer();
  const selection = useViewerState(state => state.selection);
  const [nodes, setNodes] = useState<GraphNode[]>(INITIAL);
  const [edges, setEdges] = useState<Edge[]>([{ from: "object-1", to: "transform-1" }, { from: "transform-1", to: "output-1" }]);
  const [values, setValues] = useState<TransformValues>({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
  const [selected, setSelected] = useState("transform-1");
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [message, setMessage] = useState("Connect Object → Transform → Output, then run the graph.");
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointer: number; dx: number; dy: number } | null>(null);
  const pan = useRef<{ pointer: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (selection.transform) setValues({ position: selection.transform.position, rotation: selection.transform.rotation, scale: selection.transform.scale });
  }, [selection.activeId]);

  const hasPath = useMemo(() => {
    const next = new Map<string, string>();
    edges.forEach(edge => next.set(edge.from, edge.to));
    const object = nodes.find(node => node.kind === "object");
    const transform = nodes.find(node => node.kind === "transform");
    const output = nodes.find(node => node.kind === "output");
    return Boolean(object && transform && output && next.get(object.id) === transform.id && next.get(transform.id) === output.id);
  }, [nodes, edges]);

  const addNode = (kind: NodeKind) => {
    const id = kind + "-" + (nodes.filter(node => node.kind === kind).length + 1) + "-" + Date.now().toString(36);
    setNodes(current => [...current, { id, kind, x: 120 + current.length * 42, y: 300 + current.length * 28 }]);
    setSelected(id);
  };
  const connect = (id: string) => {
    if (!connectFrom) { setConnectFrom(id); return; }
    if (connectFrom !== id) setEdges(current => [...current.filter(edge => edge.from !== connectFrom), { from: connectFrom, to: id }]);
    setConnectFrom(null);
  };
  const startNodeDrag = (event: ReactPointerEvent<HTMLElement>, node: GraphNode) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { id: node.id, pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    setSelected(node.id);
  };
  const moveNode = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return;
    const bounds = canvas.current?.getBoundingClientRect();
    if (!bounds) return;
    const x = event.clientX - bounds.left - offset.x - drag.current.dx;
    const y = event.clientY - bounds.top - offset.y - drag.current.dy;
    setNodes(current => current.map(node => node.id === drag.current?.id ? { ...node, x: Math.max(8, x), y: Math.max(8, y) } : node));
  };
  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 2) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pan.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, originX: offset.x, originY: offset.y };
  };
  const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pan.current || pan.current.pointer !== event.pointerId) return;
    setOffset({ x: pan.current.originX + event.clientX - pan.current.x, y: pan.current.originY + event.clientY - pan.current.y });
  };
  const finishPan = (event: ReactPointerEvent<HTMLElement>) => {
    if (pan.current?.pointer === event.pointerId) pan.current = null;
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };
  const run = () => {
    if (!selection.activeId || !selection.transform) { setMessage("Select an object in the Scene panel before running this graph."); return; }
    if (!hasPath) { setMessage("The graph needs a connected Object → Transform → Output path."); return; }
    try {
      viewer.applyTransform(values);
      setMessage("Transform applied to " + (selection.name || "the selected object") + ". Use Undo to revert it.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "The graph could not run."); }
  };

  const nodeById = (id: string) => nodes.find(node => node.id === id);
  return (
    <section className="flex h-full min-h-0 flex-col gap-2" aria-label="Node editor">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><GitBranch className="size-4" /> Scene transform graph <span className="rounded bg-muted px-1.5 py-0.5">{nodes.length} nodes · {edges.length} links</span></div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => addNode("object")}><Plus />Object</Button>
          <Button size="sm" variant="outline" onClick={() => addNode("transform")}><Plus />Transform</Button>
          <Button size="sm" variant="outline" onClick={() => addNode("output")}><Plus />Output</Button>
          <Button size="sm" onClick={run} disabled={!hasPath}><Play />Run</Button>
        </div>
      </header>
      <div ref={canvas} className="relative min-h-0 flex-1 overflow-hidden rounded-lg border bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:18px_18px] touch-none"
        onPointerDown={startPan} onPointerMove={movePan} onPointerUp={finishPan} onPointerCancel={finishPan}
        onContextMenu={event => event.preventDefault()} aria-label="Node canvas. Right-click and drag to pan.">
        <div className="absolute inset-0" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}>
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1800" height="1000" aria-hidden>
            {edges.map((edge, index) => {
              const a = nodeById(edge.from); const b = nodeById(edge.to);
              if (!a || !b) return null;
              return <path key={index} d={`M ${a.x + 220} ${a.y + 70} C ${a.x + 280} ${a.y + 70}, ${b.x - 60} ${b.y + 70}, ${b.x} ${b.y + 70}`} fill="none" stroke="currentColor" strokeWidth="2" opacity=".55" />;
            })}
          </svg>
          {nodes.map(node => (
            <article key={node.id} className={`absolute w-56 select-none rounded-lg border bg-card shadow-lg ${selected === node.id ? "ring-2 ring-primary" : ""}`}
              style={{ left: node.x, top: node.y }} onPointerMove={moveNode} onPointerUp={finishPan} onPointerCancel={finishPan}>
              <div onPointerDown={event => startNodeDrag(event, node)} className="flex cursor-grab items-center justify-between rounded-t-lg border-b bg-muted/70 px-3 py-2 active:cursor-grabbing">
                <span className="text-xs font-semibold">{node.kind === "object" ? "Object Input" : node.kind === "transform" ? "Transform" : "Apply Output"}</span>
                <button type="button" className="rounded p-1 text-muted-foreground hover:bg-accent" aria-label={"Remove " + node.kind + " node"}
                  onPointerDown={event => event.stopPropagation()} onClick={() => { setNodes(current => current.filter(item => item.id !== node.id)); setEdges(current => current.filter(edge => edge.from !== node.id && edge.to !== node.id)); if (selected === node.id) setSelected(""); }}> <Trash2 className="size-3" /></button>
              </div>
              <div className="space-y-2 p-3 text-xs">
                {node.kind === "object" && <><p className="text-muted-foreground">Uses the active scene selection.</p><p className="truncate font-medium">{selection.name || "No object selected"}</p></>}
                {node.kind === "transform" && (
                  <>
                    {(["position", "rotation", "scale"] as const).map(key => <div key={key}><p className="mb-1 capitalize text-muted-foreground">{key}</p><div className="grid grid-cols-3 gap-1">
                      {values[key].map((value, axis) => <input key={axis} aria-label={key + " " + ["X", "Y", "Z"][axis]} type="number" step={key === "rotation" ? 1 : 0.1} value={value}
                        className="h-7 min-w-0 rounded border bg-background px-1 text-center tabular-nums" onPointerDown={event => event.stopPropagation()}
                        onChange={event => setValues(current => ({ ...current, [key]: current[key].map((v, i) => i === axis ? Number(event.target.value) : v) as [number, number, number] }))} />
                      )}
                    </div></div>)}
                  </>
                )}
                {node.kind === "output" && <p className="text-muted-foreground">Applies the transform to the selected scene object when the graph is connected.</p>}
                <div className="flex items-center justify-between border-t pt-2">
                  <button type="button" className="rounded border px-2 py-1 hover:bg-accent" onClick={() => connect(node.id)}>{connectFrom === node.id ? "Choose target…" : connectFrom ? "Connect here" : "Start link"}</button>
                  <span className="text-[10px] text-muted-foreground">{edges.filter(edge => edge.to === node.id).length} in · {edges.filter(edge => edge.from === node.id).length} out</span>
                </div>
              </div>
            </article>
          ))}
        </div>
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 rounded bg-background/85 px-2 py-1 text-[10px] text-muted-foreground"><MousePointer2 className="size-3" /> Right-drag to pan · drag node headers to move · Start link to connect</div>
      </div>
      <p role="status" className="shrink-0 text-xs text-muted-foreground">{message}</p>
    </section>
  );
}
