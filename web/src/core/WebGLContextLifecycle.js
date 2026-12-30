/**
 * Tracks WebGL context loss/restoration without owning the renderer itself.
 * The renderer's own context event handlers remain responsible for GPU state.
 */
export class WebGLContextLifecycle {
  constructor({ canvas, onLost = () => {}, onRestored = () => {} } = {}) {
    if (!canvas?.addEventListener || !canvas?.removeEventListener) {
      throw new TypeError('A canvas-like event target is required.');
    }
    this.canvas = canvas;
    this.onLost = onLost;
    this.onRestored = onRestored;
    this.lost = false;
    this.disposed = false;
    this.handleLost = this.handleLost.bind(this);
    this.handleRestored = this.handleRestored.bind(this);
    canvas.addEventListener('webglcontextlost', this.handleLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleRestored, false);
  }

  handleLost(event) {
    if (this.disposed || this.lost) return;
    event?.preventDefault?.();
    this.lost = true;
    this.onLost(event);
  }

  handleRestored(event) {
    if (this.disposed || !this.lost) return;
    this.lost = false;
    this.onRestored(event);
  }

  dispose() {
    if (this.disposed) return;
    this.canvas.removeEventListener('webglcontextlost', this.handleLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored, false);
    this.disposed = true;
  }
}
