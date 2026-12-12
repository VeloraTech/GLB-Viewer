/**
 * Owns the viewer animation-frame lifecycle.
 * Stops scheduling frames while the document is hidden and restarts with a
 * fresh clock delta when visible again.
 */
export class RenderLoopLifecycle {
  constructor({
    clock,
    render,
    requestFrame = callback => requestAnimationFrame(callback),
    cancelFrame = frameId => cancelAnimationFrame(frameId),
    isHidden = () => false
  } = {}) {
    if (!clock || typeof clock.start !== 'function' || typeof clock.stop !== 'function' ||
        typeof clock.getDelta !== 'function') {
      throw new TypeError('A clock with start(), stop() and getDelta() is required.');
    }
    if (typeof render !== 'function') throw new TypeError('A render callback is required.');
    this.clock = clock;
    this.render = render;
    this.requestFrame = requestFrame;
    this.cancelFrame = cancelFrame;
    this.isHidden = isHidden;
    this.frameId = null;
    this.disposed = false;
    this.tick = this.tick.bind(this);
  }

  start() {
    if (this.disposed || this.frameId !== null || this.isHidden()) return false;
    this.clock.start();
    this.frameId = this.requestFrame(this.tick);
    return true;
  }

  stop() {
    if (this.frameId !== null) {
      this.cancelFrame(this.frameId);
      this.frameId = null;
    }
    this.clock.stop();
  }

  dispose() {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
  }

  tick() {
    this.frameId = null;
    if (this.disposed || this.isHidden()) {
      this.clock.stop();
      return;
    }
    this.render(this.clock.getDelta());
    if (!this.disposed && !this.isHidden()) {
      this.frameId = this.requestFrame(this.tick);
    }
  }
}
