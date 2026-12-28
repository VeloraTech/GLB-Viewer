import { useRef } from "react";
import { Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ColorRow, IconButton, NumberField, Section, SliderRow, SwitchRow } from "@/components/controls";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import { LIGHTING_RANGES } from "@/engine/lighting.js";

const PRESETS = [["dramatic", "Dramatic"], ["studio", "Studio"], ["soft", "Soft"], ["neutral", "Neutral"]] as const;

function ExtraLights() {
  const viewer = useViewer();
  const lights = useViewerState(state => state.lights);
  const lightId = useViewerState(state => state.lightId);
  const light = lights.find(item => item.id === lightId);
  return (
    <Section title="Additional lights">
      <div className="grid grid-cols-3 gap-1.5">
        {["point", "spot", "directional"].map(type => (
          <Button key={type} variant="outline" size="xs" className="capitalize" onClick={() => viewer.addLight(type)}><Plus />{type}</Button>
        ))}
      </div>
      {light && (
        <>
          <div className="flex items-center gap-1.5">
            <Select value={light.id} onValueChange={id => viewer.selectLight(id)}>
              <SelectTrigger size="sm" className="flex-1" aria-label="Selected light"><SelectValue /></SelectTrigger>
              <SelectContent>{lights.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
            <IconButton label="Remove light" onClick={() => viewer.removeLight(light.id)}><Trash2 /></IconButton>
          </div>
          <ColorRow label="Light color" value={light.color} onChange={color => viewer.updateLight(light.id, { color })} />
          <SliderRow label="Intensity" min={0} max={10} step={0.05} value={light.intensity} onChange={intensity => viewer.updateLight(light.id, { intensity })} />
          <fieldset>
            <legend className="mb-1">Offset from model center</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {["x", "y", "z"].map((axis, index) => (
                <NumberField key={axis} label={`Light offset ${axis}`} value={light.offset[index]}
                  onCommit={value => { const offset = [...light.offset]; offset[index] = value; viewer.updateLight(light.id, { offset }); }} />
              ))}
            </div>
          </fieldset>
        </>
      )}
    </Section>
  );
}

function Environment() {
  const viewer = useViewer();
  const environment = useViewerState(state => state.environment);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Section title="Environment map">
      <p className="truncate text-muted-foreground" aria-live="polite">{environment.status ?? environment.name}</p>
      <input ref={input} type="file" accept=".hdr,image/vnd.radiance" className="hidden" aria-hidden tabIndex={-1}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void viewer.loadEnvironment(file);
        }} />
      <div className="grid grid-cols-2 gap-1.5">
        <Button variant="outline" size="sm" onClick={() => input.current?.click()}>Load .hdr</Button>
        <Button variant="outline" size="sm" disabled={!environment.custom} onClick={() => viewer.resetEnvironment()}>Studio room</Button>
      </div>
      <SwitchRow label="Show HDRI as background" checked={environment.background} disabled={!environment.custom} onChange={value => viewer.setEnvironmentBackground(value)} />
    </Section>
  );
}

export function LightingPanel() {
  const viewer = useViewer();
  const lighting = useViewerState(state => state.lighting);
  const hasDefault = useViewerState(state => Boolean(state.lightingDefault));
  const slider = (key: keyof typeof LIGHTING_RANGES) => {
    const [min, max, step, label] = LIGHTING_RANGES[key] as [number, number, number, string];
    return <SliderRow key={key} label={label} min={min} max={max} step={step} value={lighting[key]} onChange={value => viewer.setLighting({ [key]: value })} />;
  };
  return (
    <>
      <Section title="Lighting">
        <div className="flex items-center justify-between gap-3">
          <span>Preset</span>
          <Select value={lighting.preset} onValueChange={preset => viewer.setLighting({ preset })}>
            <SelectTrigger size="sm" className="w-36" aria-label="Lighting preset"><SelectValue /></SelectTrigger>
            <SelectContent>
              {PRESETS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              {lighting.preset === "custom" && <SelectItem value="custom">Custom</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        {slider("exposure")}
        {slider("ambient")}
      </Section>
      <Section title="Key light">
        {slider("key")}
        {slider("azimuth")}
        {slider("elevation")}
        {slider("keyDistance")}
        <ColorRow label="Key color" value={lighting.keyColor} onChange={keyColor => viewer.setLighting({ keyColor })} />
      </Section>
      <Section title="Fill, rim and shadow">
        {slider("fill")}
        <ColorRow label="Fill color" value={lighting.fillColor} onChange={fillColor => viewer.setLighting({ fillColor })} />
        {slider("rim")}
        <SwitchRow label="Ground shadow" checked={lighting.groundShadow} onChange={groundShadow => viewer.setLighting({ groundShadow })} />
        {slider("shadowStrength")}
      </Section>
      <Section title="Defaults">
        <p className="text-muted-foreground">Changes are saved automatically. Reset returns to {hasDefault ? "your saved default." : "the built-in default."}</p>
        <div className="grid grid-cols-2 gap-1.5">
          <Button variant="outline" size="sm" onClick={() => { const before = viewer.resetLighting(); toast("Lighting reset.", { action: { label: "Undo", onClick: () => viewer.setLighting(before) } }); }}>
            <RotateCcw />Reset lighting
          </Button>
          <Button variant="outline" size="sm" onClick={() => { viewer.saveLightingDefault(); toast.success("Saved as your default lighting."); }}>
            <Save />Save as default
          </Button>
        </div>
        {hasDefault && (
          <Button variant="ghost" size="sm" onClick={() => { viewer.clearLightingDefault(); toast("Reset now uses the built-in default."); }}>Forget saved default</Button>
        )}
      </Section>
      <ExtraLights />
      <Environment />
    </>
  );
}
