import { useEffect, useState, type ReactNode } from "react";
import { Download, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, SliderRow, SwitchRow } from "@/components/controls";
import { formatBytes, useViewer, useViewerState } from "@/lib/viewer-context";

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="break-words tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Diagnostics() {
  const viewer = useViewer();
  const [sample, setSample] = useState(() => viewer.renderDiagnostics());
  useEffect(() => {
    const timer = setInterval(() => setSample(viewer.renderDiagnostics()), 1000);
    return () => clearInterval(timer);
  }, [viewer]);
  return (
    <Section title="Viewport diagnostics">
      <Rows rows={[
        ["Average FPS", sample.fps?.toFixed(1) ?? "–"],
        ["P95 frame time", sample.p95 == null ? "–" : `${sample.p95.toFixed(2)} ms`],
        ["Draw calls", sample.calls.toLocaleString()],
        ["Triangles drawn", sample.triangles.toLocaleString()],
        ["Geometries", sample.geometries],
        ["Textures", sample.textures],
        ["WebGL context", sample.context],
      ]} />
      <Button variant="outline" size="sm" onClick={() => viewer.downloadDiagnostics()}><Download />Download diagnostics</Button>
    </Section>
  );
}

export function InspectPanel({ onValidate }: { onValidate: () => void }) {
  const viewer = useViewer();
  const model = useViewerState(state => state.model);
  const inspection = useViewerState(state => state.inspection);
  const helpers = useViewerState(state => state.helpers);
  if (!inspection || !model) return <Section title="Model"><p className="text-muted-foreground">Open a model to inspect it.</p></Section>;
  return (
    <>
      <Section title="Model">
        <Rows rows={[
          ["File", model.name],
          ["File size", formatBytes(model.size)],
          ["Meshes", inspection.meshes],
          ["Triangles", inspection.triangles.toLocaleString()],
          ["Vertices", inspection.vertices.toLocaleString()],
          ["Groups", inspection.groups],
          ["Materials", inspection.materials],
          ["Textures", inspection.textures],
          ["Dimensions", inspection.size.toArray().map(v => (Number.isFinite(v) ? v.toFixed(3) : "–")).join(" × ")],
          ["Skinned meshes", inspection.skinnedMeshes],
          ["Bones", inspection.bones.length],
          ["Morph targets", inspection.morphTargets.length],
          ["UV channels", inspection.uvSets.join(", ") || "None"],
          ["Notes", inspection.warnings.join(" ") || "No geometry warnings."],
        ]} />
        <SwitchRow label="Bounding box" checked={helpers.bounds} onChange={() => viewer.toggleHelper("bounds")} />
        <SwitchRow label="Skeleton" checked={helpers.skeleton} disabled={!inspection.skinnedMeshes} onChange={() => viewer.toggleHelper("skeleton")} />
        <Button variant="outline" size="sm" disabled={!model.canValidate} onClick={onValidate}><ShieldCheck />Validate with Khronos</Button>
      </Section>
      {inspection.morphTargets.length > 0 && (
        <Section title="Morph targets">
          {inspection.morphTargets.map((target, index) => (
            <SliderRow key={index} label={`${target.meshName} · ${target.name}`} min={-1} max={1} step={0.01} value={target.influence} onChange={value => viewer.setMorph(index, value)} />
          ))}
        </Section>
      )}
      <Section title="Geometry">
        {inspection.geometryDetails.slice(0, 200).map((detail, index) => (
          <details key={index} className="rounded-md border px-2 py-1">
            <summary className="cursor-pointer truncate">{detail.name}</summary>
            <div className="pt-1.5 pb-1">
              <Rows rows={[
                ["Geometry type", detail.geometryType],
                ["Vertices", detail.vertices.toLocaleString()],
                ["Triangles", detail.triangles.toLocaleString()],
                ["Attributes", [detail.indexed ? "Indexed" : "Non-indexed", detail.hasNormals ? "Normals" : "No normals", detail.hasTangents && "Tangents",
                  detail.hasVertexColors && "Vertex colors", detail.uvChannels.join(", ") || "No UVs", detail.skinned && "Skinned"].filter(Boolean).join(" · ")],
                ["Groups", detail.groups],
              ]} />
            </div>
          </details>
        ))}
      </Section>
      <Diagnostics />
    </>
  );
}
