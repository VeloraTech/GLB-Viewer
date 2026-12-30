import { createContext, useContext, useSyncExternalStore } from "react";
import type { Viewer, ViewerState } from "@/lib/viewer-types";

export type LightingKey =
  | "exposure" | "keyDistance" | "ambient" | "key" | "fill" | "azimuth" | "elevation"
  | "keyColor" | "fillColor" | "rim" | "shadowStrength" | "groundShadow" | "preset";

export const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error("ViewerContext is missing.");
  return viewer;
}

/** Subscribe to one field of the viewer state. */
export function useViewerState<T>(select: (state: ViewerState) => T): T {
  const viewer = useViewer();
  return useSyncExternalStore(viewer.store.subscribe, () => select(viewer.store.get()));
}

export function formatBytes(bytes: number | null | undefined) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${Number((bytes / 1024 ** index).toFixed(1))} ${units[index]}`;
}
