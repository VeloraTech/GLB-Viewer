/**
 * ViewportWorkspace — lightweight viewport presentation and navigation controls.
 * The grid is camera-following but world-anchored: its axes remain at the origin and
 * its line spacing adapts to camera distance, so it reads as an effectively infinite grid.
 */
export class ViewportWorkspace {
  constructor({ THREE, scene, camera, controls, renderer, getModel, getSelection }) {
    Object.assign(this, { THREE, scene, camera, controls, renderer, getModel, getSelection });

    const uniforms = {
      uMinorSpacing: { value: 1 },
      uMajorSpacing: { value: 10 },
      uMinorColor: { value: new THREE.Color(0x343a43) },
      uMajorColor: { value: new THREE.Color(0x59616d) },
      uAxisXColor: { value: new THREE.Color(0xd45b5b) },
      uAxisZColor: { value: new THREE.Color(0x5c91d6) },
    };
    const vertexShader = `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `;
    const fragmentShader = `
      uniform float uMinorSpacing;
      uniform float uMajorSpacing;
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform vec3 uAxisXColor;
      uniform vec3 uAxisZColor;
      varying vec3 vWorldPosition;

      float gridLine(vec2 point, float spacing) {
        vec2 coordinate = point / spacing;
        vec2 derivative = max(fwidth(coordinate), vec2(0.0001));
        vec2 distanceToLine = abs(fract(coordinate - 0.5) - 0.5) / derivative;
        return 1.0 - min(min(distanceToLine.x, distanceToLine.y), 1.0);
      }

      void main() {
        vec2 point = vWorldPosition.xz;
        float minor = gridLine(point, uMinorSpacing);
        float major = gridLine(point, uMajorSpacing);
        float axisWidthX = max(fwidth(point.y) * 1.5, 0.0001);
        float axisWidthZ = max(fwidth(point.x) * 1.5, 0.0001);
        float axisX = 1.0 - smoothstep(0.0, axisWidthX, abs(point.y));
        float axisZ = 1.0 - smoothstep(0.0, axisWidthZ, abs(point.x));

        vec3 color = mix(uMinorColor, uMajorColor, major);
        color = mix(color, uAxisXColor, axisX);
        color = mix(color, uAxisZColor, axisZ);
        float alpha = max(max(minor * 0.24, major * 0.52), max(axisX, axisZ) * 0.9);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(color, alpha);
      }
    `;

    this.grid = new THREE.Mesh(
      new THREE.PlaneGeometry(20000, 20000),
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        extensions: { derivatives: true },
      }),
    );
    this.grid.name = "__editor_grid";
    this.grid.userData.editorHelper = true;
    this.grid.rotation.x = -Math.PI / 2;
    this.grid.position.y = 0;
    this.grid.frustumCulled = false;
    this.grid.renderOrder = -1;

    this.axes = new THREE.AxesHelper(1);
    this.axes.name = "__editor_axes";
    this.axes.userData.editorHelper = true;
    // Keep the axis lines just above the grid plane to avoid depth-buffer fighting.
    this.axes.position.set(0, 0.002, 0);
    scene.add(this.grid, this.axes);

    this.originalMaterials = new Map();
    this.mode = "material";
    this.savedCamera = { position: camera.position.clone(), target: controls.target.clone() };
    this.selectionHelper = null;
    this.lastSpacing = 1;
    this.update(camera);
  }

  update(camera = this.camera) {
    if (!camera) return;
    const distance = Math.max(camera.position.distanceTo(this.controls.target), 0.01);
    const visibleHeight = camera.isOrthographicCamera
      ? Math.max((camera.top - camera.bottom) / Math.max(camera.zoom, 0.0001), 0.001)
      : Math.max(2 * distance * Math.tan(this.THREE.MathUtils.degToRad(camera.fov || 45) / 2), 0.001);
    const spacing = THREE_SAFE_POWER_OF_TEN(visibleHeight / 12);
    if (spacing !== this.lastSpacing) {
      this.lastSpacing = spacing;
      this.grid.material.uniforms.uMinorSpacing.value = spacing;
      this.grid.material.uniforms.uMajorSpacing.value = spacing * 10;
    }
    // Move the large plane with the camera so its edges never enter the view.
    // Shader coordinates use world position, keeping every grid line anchored to the origin.
    // Snap the camera-following plane to grid cells instead of moving it by
    // sub-pixel amounts every frame. World-space shader coordinates keep the
    // lines anchored while the smaller geometry avoids large-coordinate precision loss.
    this.grid.position.set(
      Math.round(camera.position.x / spacing) * spacing,
      0,
      Math.round(camera.position.z / spacing) * spacing,
    );
    // Keep axes above the grid plane; update() runs every frame.
    this.axes.position.set(0, 0.002, 0);
    this.axes.scale.setScalar(Math.max(1, visibleHeight * 0.25));
  }

  setGrid(visible) { this.grid.visible = Boolean(visible); }
  setAxes(visible) { this.axes.visible = Boolean(visible); }

  setShading(mode) {
    if (!["material", "wireframe", "normal"].includes(mode)) throw new TypeError("Unsupported viewport shading mode.");
    const model = this.getModel();
    if (!model) return;
    if (this.mode !== "material") this.restoreMaterials(model);
    this.mode = mode;
    if (mode === "material") return;
    model.traverse(object => {
      if (!object.isMesh || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      if (!this.originalMaterials.has(object)) this.originalMaterials.set(object, object.material);
      const replacement = materials.map(material => {
        const next = mode === "wireframe"
          ? new this.THREE.MeshBasicMaterial({ color: 0xc4cbd4, wireframe: true })
          : new this.THREE.MeshNormalMaterial();
        next.side = material.side;
        return next;
      });
      object.material = Array.isArray(object.material) ? replacement : replacement[0];
    });
  }

  restoreMaterials(model = this.getModel()) {
    if (!model) return;
    for (const [object, original] of this.originalMaterials) {
      const temporary = object.material;
      const temporaryMaterials = Array.isArray(temporary) ? temporary : [temporary];
      const originalMaterials = Array.isArray(original) ? original : [original];
      temporaryMaterials.forEach(material => {
        if (material && !originalMaterials.includes(material)) material.dispose?.();
      });
      if (object.parent || object === model || model.getObjectById?.(object.id)) object.material = original;
    }
    this.originalMaterials.clear();
  }

  frame(object = this.getSelection() || this.getModel()) {
    if (!object) return false;
    object.updateWorldMatrix?.(true, true);
    const box = new this.THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return false;
    const center = box.getCenter(new this.THREE.Vector3());
    const size = box.getSize(new this.THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z, 0.01);
    const distance = radius / (2 * Math.tan(this.THREE.MathUtils.degToRad(this.camera.fov || 45) / 2)) * 1.5;
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (direction.lengthSq() < 1e-8) direction.set(0, 0, 1);
    direction.normalize();
    this.camera.position.copy(center).addScaledVector(direction, distance);
    this.controls.target.copy(center);
    this.controls.update();
    this.camera.near = Math.max(distance / 1000, 0.001);
    this.camera.far = Math.max(distance * 100, 1000);
    this.camera.updateProjectionMatrix();
    this.update(this.camera);
    return true;
  }

  preset(name) {
    const model = this.getModel();
    if (!model) return false;
    model.updateWorldMatrix?.(true, true);
    const box = new this.THREE.Box3().setFromObject(model);
    if (box.isEmpty()) return false;
    const center = box.getCenter(new this.THREE.Vector3());
    const size = box.getSize(new this.THREE.Vector3());
    const distance = Math.max(size.x, size.y, size.z, 1) * 2.2;
    const directions = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0] };
    const direction = directions[name];
    if (!direction) throw new TypeError("Unknown camera preset.");
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new this.THREE.Vector3(...direction).multiplyScalar(distance));
    this.camera.up.set(0, 1, 0);
    if (name === "top") this.camera.up.set(0, 0, -1);
    if (name === "bottom") this.camera.up.set(0, 0, 1);
    this.camera.lookAt(center);
    this.controls.update();
    this.update(this.camera);
    return true;
  }

  resetView() {
    const model = this.getModel();
    if (!model) return false;
    return this.frame(model);
  }

  dispose() {
    this.restoreMaterials();
    this.scene.remove(this.grid, this.axes);
    const disposeHelper = helper => {
      if (!helper) return;
      helper.geometry?.dispose?.();
      const materials = Array.isArray(helper.material) ? helper.material : [helper.material];
      materials.forEach(material => material?.dispose?.());
      this.scene.remove(helper);
    };
    disposeHelper(this.grid);
    disposeHelper(this.axes);
    disposeHelper(this.selectionHelper);
    this.selectionHelper = null;
  }
}

function THREE_SAFE_POWER_OF_TEN(value) {
  const safe = Math.max(0.001, Math.min(10000, Number(value) || 1));
  return 10 ** Math.floor(Math.log10(safe));
}
