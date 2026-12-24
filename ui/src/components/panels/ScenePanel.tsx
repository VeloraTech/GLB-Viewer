import { useState, type DragEvent } from "react";
import { ChevronDown, ChevronRight, Clapperboard, Copy, Eye, EyeOff, Lock, LockOpen, Pencil, Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IconButton, Section, SwitchRow } from "@/components/controls";
import { attempt } from "@/components/Rail";
import { formatBytes, useViewer, useViewerState } from "@/lib/viewer-context";
import type { Shading, TreeRow } from "@/lib/viewer-types";
import { LAUNCHED } from "@/engine/settings.js";
import { cn } from "@/lib/utils";

const DRAG_TYPE = "application/x-glb-object";

function Outliner() {
  const viewer = useViewer();
  const tree = useViewerState(state => state.tree);
  const selected = useViewerState(state => state.selection.ids);
  const activeId = useViewerState(state => state.selection.activeId);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const search = query.trim().toLowerCase();
  const rows: TreeRow[] = [];
  let hiddenBelow = Infinity;
  for (const row of tree) {
    if (search) {
      if (row.name.toLowerCase().includes(search)) rows.push(row);
      continue;
    }
    if (row.depth > hiddenBelow) continue;
    hiddenBelow = collapsed.has(row.id) ? row.depth : Infinity;
    rows.push(row);
  }

  const dragProps = (targetId: string | null) => ({
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
      event.preventDefault();
      event.stopPropagation();
      setDropTarget(targetId ?? "root");
    },
    onDrop(event: DragEvent) {
      const source = event.dataTransfer.getData(DRAG_TYPE);
      if (!source) return;
      event.preventDefault();
      event.stopPropagation();
      setDropTarget(null);
      attempt(() => viewer.reparent(source, targetId));
    },
  });

  const commitRename = (id: string, value: string) => {
    setRenaming(null);
    if (value.trim()) attempt(() => viewer.rename(id, value));
  };

  if (!tree.length) return <p className="text-muted-foreground">Open a model to see its objects.</p>;
  return (
    <>
      <Input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter objects" aria-label="Filter objects" className="h-8" />
      <ul aria-label="Scene objects" {...dragProps(null)} onDragLeave={() => setDropTarget(null)}
        className={cn("-mx-1 max-h-[45vh] min-h-24 overflow-auto rounded-md px-1 pb-4", dropTarget === "root" && "ring-2 ring-ring")}>
        {rows.map(row => (
          <li key={row.id} draggable={!row.locked && renaming !== row.id}
            onDragStart={event => { event.dataTransfer.setData(DRAG_TYPE, row.id); event.dataTransfer.effectAllowed = "move"; }}
            {...dragProps(row.id)}
            title="Drag onto another object to nest it, or onto empty space to move it to the root."
            className={cn("group flex h-7 items-center gap-0.5 rounded-md pr-0.5 hover:bg-accent",
              selected.includes(row.id) && "bg-primary/15 hover:bg-primary/20", dropTarget === row.id && "ring-2 ring-ring", !row.visible && "opacity-60")}
            style={{ paddingLeft: search ? 4 : 2 + row.depth * 12 }}>
            {row.children && !search ? (
              <button type="button" aria-label={(collapsed.has(row.id) ? "Expand " : "Collapse ") + row.name} aria-expanded={!collapsed.has(row.id)}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground"
                onClick={() => setCollapsed(current => { const next = new Set(current); if (!next.delete(row.id)) next.add(row.id); return next; })}>
                {collapsed.has(row.id) ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              </button>
            ) : <span className="size-5 shrink-0" />}
            {renaming === row.id ? (
              <input autoFocus defaultValue={row.name} aria-label="New object name" maxLength={160}
                className="h-6 min-w-0 flex-1 rounded border bg-background px-1 outline-none focus-visible:ring-2"
                onFocus={event => event.target.select()}
                onBlur={event => commitRename(row.id, event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setRenaming(null);
                }} />
            ) : (
              <button type="button" aria-current={activeId === row.id}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                onClick={event => viewer.selectById(row.id, event.ctrlKey || event.metaKey || event.shiftKey)}
                onDoubleClick={() => setRenaming(row.id)}
                onKeyDown={event => { if (event.key === "F2") setRenaming(row.id); }}>
                <span className="truncate">{row.name}</span>
                {row.animated && <Clapperboard className="size-3 shrink-0 text-primary" aria-label="Animated" />}
              </button>
            )}
            <span className="hidden shrink-0 group-focus-within:flex group-hover:flex">
              <IconButton side="top" className="size-6" label={"Rename " + row.name} onClick={() => setRenaming(row.id)}><Pencil className="size-3.5" /></IconButton>
              <IconButton side="top" className="size-6" label={"Duplicate " + row.name} onClick={() => attempt(() => viewer.duplicate(row.id))}><Copy className="size-3.5" /></IconButton>
              <IconButton side="top" className="size-6" label={"Delete " + row.name} onClick={() => attempt(() => viewer.deleteWithConfirm(row.id))}><Trash2 className="size-3.5" /></IconButton>
            </span>
            <IconButton side="left" className={cn("size-6", !row.locked && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100")}
              label={(row.locked ? "Unlock " : "Lock ") + row.name} onClick={() => viewer.toggleLock(row.id)}>
              {row.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
            </IconButton>
            <IconButton side="left" className="size-6" label={(row.visible ? "Hide " : "Show ") + row.name} onClick={() => attempt(() => viewer.setVisibility(row.id, !row.visible))}>
              {row.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            </IconButton>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ScenePanel() {
  const viewer = useViewer();
  const history = useViewerState(state => state.history);
  const grid = useViewerState(state => state.grid);
  const axes = useViewerState(state => state.axes);
  const shading = useViewerState(state => state.shading);
  const savedBytes = useViewerState(state => state.savedModelBytes);
  return (
    <>
      <Section title="Objects" action={
        <span className="flex">
          <IconButton className="size-6" label="Undo" shortcut="Ctrl Z" disabled={!history.undo} onClick={() => viewer.undo()}><Undo2 className="size-3.5" /></IconButton>
          <IconButton className="size-6" label="Redo" shortcut="Ctrl Y" disabled={!history.redo} onClick={() => viewer.redo()}><Redo2 className="size-3.5" /></IconButton>
        </span>
      }>
        <Outliner />
      </Section>
      <Section title="Viewport">
        <SwitchRow label="Grid" checked={grid} onChange={value => viewer.setViewOption("grid", value)} />
        <SwitchRow label="XYZ axes" checked={axes} onChange={value => viewer.setViewOption("axes", value)} />
        <div className="flex items-center justify-between gap-3">
          <span>Shading</span>
          <Select value={shading} onValueChange={value => viewer.setShading(value as Shading)}>
            <SelectTrigger size="sm" className="w-36" aria-label="Shading"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="material">Material</SelectItem>
              <SelectItem value="wireframe">Wireframe</SelectItem>
              <SelectItem value="normal">Normals</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>
      {!LAUNCHED && (
        <Section title="Saved model">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Browser storage used: {formatBytes(savedBytes)}</span>
            <Button variant="outline" size="sm" disabled={!savedBytes} onClick={() => attempt(() => viewer.clearSavedModel())}>Clear</Button>
          </div>
        </Section>
      )}
    </>
  );
}
