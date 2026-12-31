import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ColorRow, NumberField, Section, SliderRow } from "@/components/controls";
import { useViewer, useViewerState } from "@/lib/viewer-context";

const AXES = ["x", "y", "z"] as const;
const FIELDS = [["position", "Position", 0.01], ["rotation", "Rotation °", 1], ["scale", "Scale", 0.05]] as const;

export function TransformSection() {
  const viewer = useViewer();
  const selection = useViewerState(state => state.selection);
  const gizmo = useViewerState(state => state.gizmo);
  const transform = selection.transform;
  return (
    <Section title={selection.name ? `Transform: ${selection.name}` : "Transform"}>
      {!transform && <p className="text-muted-foreground">Select an object to edit its transform.</p>}
      {transform && FIELDS.map(([key, label, step]) => (
        <fieldset key={key}>
          <legend className="mb-1">{label}</legend>
          <div className="grid grid-cols-3 gap-1.5">
            {AXES.map((axis, index) => (
              <NumberField key={axis} label={`${label} ${axis}`} step={step} value={transform[key][index]}
                onCommit={value => {
                  const next = structuredClone(transform);
                  next[key][index] = value;
                  viewer.applyTransform(next);
                }} />
            ))}
          </div>
        </fieldset>
      ))}
      <div className="flex items-center justify-between gap-2">
        <span>Gizmo space</span>
        <ToggleGroup type="single" variant="outline" size="sm" value={gizmo.space} aria-label="Gizmo space"
          onValueChange={space => { if (space === "local" || space === "world") viewer.setGizmo({ space }); }}>
          <ToggleGroupItem value="local">Local</ToggleGroupItem>
          <ToggleGroupItem value="world">World</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span>Lock axes</span>
        <span className="flex gap-3">
          {AXES.map(axis => (
            <Label key={axis} className="gap-1.5 font-normal uppercase">
              <Checkbox checked={gizmo.locks[axis]} onCheckedChange={value => viewer.setGizmo({ locks: { ...gizmo.locks, [axis]: value === true } })} />
              {axis}
            </Label>
          ))}
        </span>
      </div>
      <Button variant="outline" size="sm" disabled={!transform} onClick={() => viewer.resetTransform()}>Reset transform</Button>
    </Section>
  );
}

export function MaterialSection() {
  const viewer = useViewer();
  const material = useViewerState(state => state.material);
  const shading = useViewerState(state => state.shading);
  const files = useRef<HTMLInputElement>(null);
  const channel = useRef<string>("");
  if (!material) return <Section title="Material"><p className="text-muted-foreground">Select a mesh with a material to edit it.</p></Section>;
  const sliders = [["metalness", "Metalness"], ["roughness", "Roughness"], ["opacity", "Opacity"]] as const;
  return (
    <>
      <Section title={`Material: ${material.objectName}`}>
        {shading !== "material" && <p className="text-muted-foreground">Switch shading to Material to preview changes.</p>}
        {material.slots.length > 1 && (
          <Select value={String(material.slot)} onValueChange={value => viewer.selectMaterialSlot(Number(value))}>
            <SelectTrigger size="sm" className="w-full" aria-label="Material slot"><SelectValue /></SelectTrigger>
            <SelectContent>{material.slots.map((name, index) => <SelectItem key={index} value={String(index)}>{name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {material.color && (
          <ColorRow label="Base color" value={material.color} onChange={value => viewer.previewMaterial("color", value)}
            onCommit={value => viewer.commitMaterial("color", value)} />
        )}
        {sliders.map(([key, label]) => (
          <SliderRow key={key} label={label} min={0} max={1} step={0.01} value={material[key]}
            onChange={value => viewer.previewMaterial(key, value)} onCommit={value => viewer.commitMaterial(key, value)} />
        ))}
      </Section>
      <Section title="Textures">
        <input ref={files} type="file" accept="image/*" className="hidden" aria-hidden tabIndex={-1}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) viewer.setTexture(channel.current, file);
          }} />
        {material.textures.map(texture => (
          <div key={texture.property} className="flex items-center gap-2">
            <span className="flex-1">{texture.label}</span>
            <Button variant="outline" size="xs" aria-label={`Choose ${texture.label} texture`}
              onClick={() => { channel.current = texture.property; files.current?.click(); }}>
              {texture.set ? "Replace" : "Add"}
            </Button>
            <Button variant="ghost" size="xs" disabled={!texture.set} aria-label={`Clear ${texture.label} texture`} onClick={() => viewer.clearTexture(texture.property)}>Clear</Button>
          </div>
        ))}
      </Section>
    </>
  );
}
