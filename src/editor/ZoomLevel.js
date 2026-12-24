/** Zoom is unbounded, so buttons multiply the view instead of adding fixed percentage points. */
export const ZOOM_STEP_FACTOR = 1.25;
/** Closest the camera gets to its orbit point; keeps the math finite, far below visible detail. */
export const MIN_ORBIT_DISTANCE = 1e-7;

export function nextZoomPercent(current, direction) {
  const value = Number(current);
  if (!Number.isFinite(value) || value <= 0) throw new TypeError("Current zoom must be a positive number.");
  if (direction !== 1 && direction !== -1) throw new TypeError("Zoom direction must be 1 or -1.");
  return direction === 1 ? value * ZOOM_STEP_FACTOR : value / ZOOM_STEP_FACTOR;
}

/**
 * Scale the camera and its orbit target about a world point, so that point stays under the cursor.
 * A factor below 1 zooms in: every step covers part of the remaining gap, so the surface is never crossed.
 */
export function zoomAbout(position, target, pivot, factor) {
  const scale = Math.max(factor, MIN_ORBIT_DISTANCE / position.distanceTo(target));
  position.sub(pivot).multiplyScalar(scale).add(pivot);
  target.sub(pivot).multiplyScalar(scale).add(pivot);
  return scale;
}

export function formatZoom(percent) {
  if (percent < 10) return `${percent.toPrecision(2)}%`;
  if (percent < 10000) return `${Math.round(percent)}%`;
  return `${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(percent)}%`;
}
