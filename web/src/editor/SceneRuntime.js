/**
 * SceneRuntime — explicit lifecycle boundary for a Three.js scene session.
 * The viewer may keep its existing renderer and controls while this class
 * owns scene registration, current model and deterministic teardown.
 */
export class SceneRuntime {
  constructor({ scene, sceneStore, disposeResources, onDisposeError = () => {} }) {
    if (!scene || !sceneStore || typeof disposeResources !== "function") {
      throw new TypeError("SceneRuntime requires scene, sceneStore and disposeResources.");
    }
    if (typeof onDisposeError !== "function") throw new TypeError("onDisposeError must be a function.");
    Object.assign(this, { scene, sceneStore, disposeResources, onDisposeError });
    this.model = null;
    this.disposed = false;
  }

  disposeModelResources(model) {
    try {
      this.disposeResources(model);
    } catch (error) {
      // The scene transition is already committed. A cleanup failure must not
      // make callers believe the replacement rolled back when it did not.
      try { this.onDisposeError(error, model); } catch (_) {}
    }
  }

  replaceModel(nextModel, { beforeRemove = null } = {}) {
    this.assertActive();
    if (!nextModel) throw new TypeError("A model is required.");
    if (beforeRemove !== null && typeof beforeRemove !== "function") {
      throw new TypeError("beforeRemove must be a function when provided.");
    }

    const previous = this.model;
    // Register first. If registration or the pre-removal hook fails, the
    // previous model remains attached and the candidate is rolled back.
    this.sceneStore.addObject(nextModel, this.scene);
    try {
      beforeRemove?.(previous, nextModel);
      if (previous) this.sceneStore.removeObject(previous.uuid);
    } catch (error) {
      try { this.sceneStore.removeObject(nextModel.uuid); } catch (_) {}
      throw error;
    }

    this.model = nextModel;
    if (previous) this.disposeModelResources(previous);
    return previous;
  }

  clearModel() {
    this.assertActive();
    if (!this.model) return null;
    const previous = this.model;
    this.sceneStore.removeObject(previous.uuid);
    this.model = null;
    this.disposeModelResources(previous);
    return previous;
  }

  assertActive() {
    if (this.disposed) throw new Error("SceneRuntime has been disposed.");
  }

  dispose({ disposeModel = true } = {}) {
    if (this.disposed) return;
    if (disposeModel) this.clearModel();
    this.sceneStore.dispose();
    this.disposed = true;
  }
}
