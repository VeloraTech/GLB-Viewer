/**
 * Applies coarse renderer quality recommendations with hysteresis.
 * Only the drawing-buffer resolution is adjusted; model data and scene state
 * are never changed. Unknown recommendations leave the current setting alone.
 */
export class AdaptiveRendererController {
  constructor(renderer, {
    getDevicePixelRatio = () => globalThis.devicePixelRatio || 1,
    balancedPixelRatioCap = 2,
    conservativePixelRatioCap = 1.25,
    degradeConfirmations = 2,
    recoveryConfirmations = 4
  } = {}) {
    if (!renderer || typeof renderer.setPixelRatio !== 'function') {
      throw new TypeError('A renderer with setPixelRatio() is required.');
    }
    this.renderer = renderer;
    this.getDevicePixelRatio = getDevicePixelRatio;
    this.balancedPixelRatioCap = balancedPixelRatioCap;
    this.conservativePixelRatioCap = conservativePixelRatioCap;
    this.degradeConfirmations = Math.max(1, Math.floor(degradeConfirmations));
    this.recoveryConfirmations = Math.max(1, Math.floor(recoveryConfirmations));
    this.appliedLevel = null;
    this.candidateLevel = null;
    this.candidateCount = 0;
  }

  update(recommendation, { immediate = false } = {}) {
    const requestedLevel = recommendation?.level;
    if (requestedLevel !== 'balanced' && requestedLevel !== 'conservative') {
      return this.snapshot(false);
    }

    if (requestedLevel === this.appliedLevel) {
      this.candidateLevel = null;
      this.candidateCount = 0;
      return this.snapshot(false);
    }

    if (immediate || this.appliedLevel === null) {
      return this.apply(requestedLevel);
    }

    if (this.candidateLevel === requestedLevel) {
      this.candidateCount += 1;
    } else {
      this.candidateLevel = requestedLevel;
      this.candidateCount = 1;
    }

    const required = requestedLevel === 'conservative'
      ? this.degradeConfirmations
      : this.recoveryConfirmations;
    if (this.candidateCount < required) return this.snapshot(false);
    return this.apply(requestedLevel);
  }

  apply(level) {
    const cap = level === 'conservative'
      ? this.conservativePixelRatioCap
      : this.balancedPixelRatioCap;
    const deviceRatio = Number(this.getDevicePixelRatio());
    const safeDeviceRatio = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
    const targetPixelRatio = Math.max(0.5, Math.min(safeDeviceRatio, cap));
    const currentPixelRatio = typeof this.renderer.getPixelRatio === 'function'
      ? this.renderer.getPixelRatio()
      : null;

    if (!Number.isFinite(currentPixelRatio) || Math.abs(currentPixelRatio - targetPixelRatio) > 0.01) {
      this.renderer.setPixelRatio(targetPixelRatio);
    }

    this.appliedLevel = level;
    this.candidateLevel = null;
    this.candidateCount = 0;
    return this.snapshot(true);
  }

  snapshot(changed) {
    return {
      level: this.appliedLevel,
      pixelRatio: typeof this.renderer.getPixelRatio === 'function'
        ? this.renderer.getPixelRatio()
        : null,
      changed
    };
  }
}
