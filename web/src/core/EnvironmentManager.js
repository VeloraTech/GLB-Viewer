/**
 * Owns the viewer's filtered environment map and its source texture.
 * Uploaded Radiance HDR bytes are kept in memory so the environment can be
 * regenerated after WebGL context restoration without another file selection.
 */
export class EnvironmentManager {
  constructor({ THREE, renderer, scene, RoomEnvironment, RGBELoader } = {}) {
    if (!THREE?.PMREMGenerator || !renderer || !scene || !RoomEnvironment || !RGBELoader) {
      throw new TypeError('Three.js, renderer, scene and environment loaders are required.');
    }
    this.THREE = THREE;
    this.renderer = renderer;
    this.scene = scene;
    this.RoomEnvironment = RoomEnvironment;
    this.RGBELoader = RGBELoader;
    this.defaultBackground = scene.background;
    this.target = null;
    this.sourceTexture = null;
    this.hdriBytes = null;
    this.environmentName = 'Room';
    this.showHDRIBackground = true;
  }

  setDefaultBackground(background) {
    this.defaultBackground = background;
    if (!this.hdriBytes || !this.showHDRIBackground) this.scene.background = background;
  }

  setBackgroundVisible(visible) {
    this.showHDRIBackground = Boolean(visible);
    this.scene.background = this.hdriBytes && this.showHDRIBackground
      ? this.sourceTexture
      : this.defaultBackground;
    return this.showHDRIBackground;
  }

  rebuild() {
    const pmrem = new this.THREE.PMREMGenerator(this.renderer);
    let room = null;
    let sourceTexture = null;
    let nextTarget = null;
    try {
      if (this.hdriBytes) {
        sourceTexture = new this.RGBELoader().parse(this.hdriBytes.slice(0));
        if (!sourceTexture) throw new Error('The HDR loader did not return a texture.');
        sourceTexture.mapping = this.THREE.EquirectangularReflectionMapping;
        sourceTexture.needsUpdate = true;
        nextTarget = pmrem.fromEquirectangular(sourceTexture);
      } else {
        room = new this.RoomEnvironment();
        nextTarget = pmrem.fromScene(room);
      }
      if (!nextTarget?.texture) throw new Error('PMREM did not produce an environment texture.');

      const previousTarget = this.target;
      const previousSource = this.sourceTexture;
      this.target = nextTarget;
      this.sourceTexture = sourceTexture;
      sourceTexture = null;
      this.scene.environment = nextTarget.texture;
      this.scene.background = this.hdriBytes && this.showHDRIBackground ? this.sourceTexture : this.defaultBackground;
      previousTarget?.dispose();
      if (previousSource && previousSource !== this.sourceTexture) previousSource.dispose();
      this.environmentName = this.hdriBytes ? (this.pendingName || 'Custom HDRI') : 'Room';
      return nextTarget;
    } catch (error) {
      nextTarget?.dispose();
      throw error;
    } finally {
      sourceTexture?.dispose();
      room?.dispose();
      pmrem.dispose();
    }
  }

  loadHDRI(bytes, name = 'Custom HDRI') {
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) {
      throw new TypeError('HDRI data must be an ArrayBuffer or typed array.');
    }
    const data = bytes instanceof ArrayBuffer
      ? bytes.slice(0)
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    if (!data.byteLength) throw new TypeError('The HDRI file is empty.');
    const previousBytes = this.hdriBytes;
    const previousName = this.pendingName;
    this.hdriBytes = data;
    this.pendingName = String(name || 'Custom HDRI');
    try {
      return this.rebuild();
    } catch (error) {
      this.hdriBytes = previousBytes;
      this.pendingName = previousName;
      throw error;
    }
  }

  reset() {
    const previousBytes = this.hdriBytes;
    const previousName = this.pendingName;
    this.hdriBytes = null;
    this.pendingName = null;
    try {
      return this.rebuild();
    } catch (error) {
      this.hdriBytes = previousBytes;
      this.pendingName = previousName;
      throw error;
    }
  }

  dispose() {
    const target = this.target;
    const source = this.sourceTexture;
    this.target = null;
    this.sourceTexture = null;
    if (this.scene.environment === target?.texture) this.scene.environment = null;
    if (this.scene.background === source) this.scene.background = this.defaultBackground;
    target?.dispose();
    source?.dispose();
  }
}
