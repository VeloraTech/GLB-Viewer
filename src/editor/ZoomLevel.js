/** Stable button zoom increments, expressed as a percentage of the baseline view. */
export const MIN_ZOOM_PERCENT = 25;
export const MAX_ZOOM_PERCENT = 300;
export const ZOOM_STEP_PERCENT = 15;

export function nextZoomPercent(current, direction) {
  const value = Number(current);
  if (!Number.isFinite(value)) throw new TypeError("Current zoom must be a finite number.");
  if (direction !== 1 && direction !== -1) throw new TypeError("Zoom direction must be 1 or -1.");
  return Math.max(MIN_ZOOM_PERCENT, Math.min(MAX_ZOOM_PERCENT, value + direction * ZOOM_STEP_PERCENT));
}
