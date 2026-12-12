// Heavy 3D dependencies are loaded only when the demo approaches the viewport.
let THREE = null;
let GLTFLoader = null;
let OrbitControls = null;
let demoLoader = null;

(function () {
  // GitHub Releases remains the source of truth for the current Windows installer.
  const releasePage = 'https://github.com/VeloraTech/GLB-Viewer/releases/latest/download/GLB-Viewer-Setup.exe';
  const platformGuide = 'https://github.com/VeloraTech/GLB-Viewer/blob/main/PLATFORM_SUPPORT.md';
  const releases = {
    windows: releasePage,
    mac: platformGuide,
    linux: platformGuide,
  };

  const labelMap = {
    windows: 'Download for Windows',
    mac: 'View Mac browser support',
    linux: 'View Linux browser support',
    android: 'View desktop downloads',
    ios: 'View desktop downloads',
  };

  // Check mobile user-agent tokens before platform hints: Android browsers may
  // expose a Linux-like platform value through userAgentData.
  function detectOS() {
    const ua = navigator.userAgent || '';
    const uaLower = ua.toLowerCase();

    if (/android/i.test(ua)) return 'android';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return 'ios';

    const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
    if (platform.includes('windows') || uaLower.includes('windows')) return 'windows';
    if (platform.includes('mac') || uaLower.includes('macintosh')) return 'mac';
    if (platform.includes('linux') || uaLower.includes('linux')) return 'linux';
    return 'unknown';
  }

  function applyOS(osKey) {
    const navCta = document.querySelector('.nav-cta');
    const heroBtn = document.querySelector('.hero-actions .btn-primary');
    const osLabel = document.getElementById('os-detected');
    const downloadBtn = document.getElementById('dl-btn');
    const dlOsSelect = document.getElementById('dl-os');
    const isMobile = osKey === 'android' || osKey === 'ios';
    const isSupported = Object.prototype.hasOwnProperty.call(releases, osKey);
    const label = labelMap[osKey] || 'Choose a desktop download';
    const url = isSupported ? releases[osKey] : '#download';

    if (navCta) {
      navCta.textContent = isMobile ? 'View desktop options' : (osKey === 'windows' ? 'Download for Windows' : label);
      navCta.href = isMobile ? '#download' : url;
    }
    if (heroBtn) {
      heroBtn.textContent = isMobile ? 'View desktop downloads' : (osKey === 'windows' ? 'Download for Windows' : label);
      heroBtn.href = isMobile ? '#download' : url;
    }
    if (downloadBtn) {
      downloadBtn.textContent = isMobile ? 'Choose a desktop platform' : (osKey === 'windows' ? 'Download for Windows' : label);
      downloadBtn.href = isMobile ? '#dl-other' : url;
      if (!downloadBtn.querySelector('span')) downloadBtn.insertAdjacentHTML('beforeend', ' <span aria-hidden="true">↗</span>');
    }
    if (osLabel) {
      osLabel.textContent = isMobile
        ? 'No installation package is currently available for ' + (osKey === 'ios' ? 'iOS' : 'Android') + '. You can still choose a Windows, macOS, or Linux download below.'
        : (osKey === 'unknown'
          ? 'Could not identify your operating system. Choose a desktop download below.'
          : 'Detected OS: ' + osKey.charAt(0).toUpperCase() + osKey.slice(1));
    }
    if (dlOsSelect && isSupported) dlOsSelect.value = osKey;
  }

  const detected = detectOS();
  applyOS(detected);

  // Dropdown handler for "choose another OS"
  const dlCustom = document.getElementById('dl-custom');
  const dlOsSelect = document.getElementById('dl-os');
  if (dlCustom && dlOsSelect) {
    dlCustom.addEventListener('click', () => {
      applyOS(dlOsSelect.value);
    });
  }

  // Optional GoatCounter adapter. Inert until the owner adds the documented
  // site-specific script tag. Never send model metadata, filenames, paths,
  // persistent IDs, precise location or fingerprints.
  function track(eventName, props = {}) {
    const safeEvents = new Set(['download_clicked','platform_options_clicked','demo_opened','demo_file_selected','demo_export_clicked','faq_search','faq_filter','faq_opened','outbound_click']);
    if (!safeEvents.has(eventName) || !window.goatcounter?.count) return;
    const category = props.category ? '/' + String(props.category).toLowerCase().replace(/[^a-z0-9-]/g,'-') : '';
    try { window.goatcounter.count({ path: 'event/' + eventName + category, title: eventName, event: true, no_session: true }); }
    catch (_) { /* Analytics must never affect the viewer. */ }
  }

  document.querySelectorAll('#dl-btn, .nav-cta, .hero-actions .btn-primary').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isDirectDownload = btn.href.includes('/releases/latest/download/');
      track(isDirectDownload ? 'download_clicked' : 'platform_options_clicked', { os: detected });
    });
  });
  document.querySelectorAll('a[href*="github.com"]').forEach(link => link.addEventListener('click', () => track('outbound_click')));

  const faqSearch = document.getElementById('faq-search');
  const faqItems = [...document.querySelectorAll('.faq-item[data-faq-category]')];
  const faqFilters = [...document.querySelectorAll('[data-faq-filter]')];
  const faqCount = document.getElementById('faq-count');
  const faqEmpty = document.querySelector('.faq-empty');
  let activeFaqCategory = 'all';
  let faqSearchTracked = false;
  function filterFaq() {
    const query = (faqSearch?.value || '').trim().toLowerCase();
    let visible = 0;
    faqItems.forEach(item => {
      const matchesCategory = activeFaqCategory === 'all' || item.dataset.faqCategory === activeFaqCategory;
      const matchesText = !query || item.textContent.toLowerCase().includes(query);
      const show = matchesCategory && matchesText;
      item.hidden = !show;
      if (show) visible++;
    });
    if (faqCount) faqCount.textContent = visible + (visible === 1 ? ' answer' : ' answers');
    if (faqEmpty) faqEmpty.hidden = visible !== 0;
  }
  faqSearch?.addEventListener('input', () => { filterFaq(); if (faqSearch.value.trim() && !faqSearchTracked) { faqSearchTracked = true; track('faq_search'); } });
  faqFilters.forEach(button => button.addEventListener('click', () => {
    activeFaqCategory = button.dataset.faqFilter;
    faqFilters.forEach(item => { const active = item === button; item.classList.toggle('is-active', active); item.setAttribute('aria-pressed', String(active)); });
    filterFaq(); track('faq_filter', { category: activeFaqCategory });
  }));
  faqItems.forEach(item => item.addEventListener('toggle', () => { if (item.open) track('faq_opened', { category: item.dataset.faqCategory }); }));

  const demoSection = document.getElementById('demo');
  if (demoSection && 'IntersectionObserver' in window) {
    const demoOpenObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { track('demo_opened'); demoOpenObserver.disconnect(); }
    }, { threshold: 0.1 });
    demoOpenObserver.observe(demoSection);
  }
  document.getElementById('demo-file-input')?.addEventListener('change', () => track('demo_file_selected'));
  document.getElementById('demo-export-glb')?.addEventListener('click', () => track('demo_export_clicked'));

    // Browser demo: show a lightweight bundled sample first, then replace it with local user files.
    const demoViewport = document.getElementById('demo-viewport');
    const demoStatus = document.getElementById('demo-preview-status');
    let demoRenderer = null;
    let demoScene = null;
    let demoCamera = null;
    let demoOrthoCamera = null;
    let activeDemoCamera = null;
    let demoUseOrthographic = false;
    let demoZoomPercent = 100;
    let demoZoomReferenceDistance = 4;
    let demoControls = null;
    let demoModel = null;
    let demoSelectedMesh = null;
    let demoOriginalMaterials = new Map();
    let demoTemporaryMaterials = new Set();
    let demoModelName = 'ring.glb';
    let demoAmbient = null;
    let demoKeyLight = null;
    let demoGrid = null;
    let demoAxes = null;
    const demoToolPanel = document.getElementById('demo-tool-panel');
    const demoToolPanelTitle = document.getElementById('demo-tool-panel-title');
    const demoToolPanelContent = document.getElementById('demo-tool-panel-content');
    const demoToolButtons = [...document.querySelectorAll('[data-demo-tool]')];
    let demoFrame = 0;
    let demoResizeObserver = null;
    let demoVisibilityObserver = null;
    let demoIsVisible = false;
    let demoInitialized = false;
    let demoInitPromise = null;
    let demoLoadRequestId = 0;

    function setDemoStatus(message, hidden = false, busy = true) {
      if (!demoStatus) return;
      demoStatus.querySelector('span:last-child').textContent = message;
      demoStatus.hidden = hidden;
      if (demoViewport) demoViewport.setAttribute('aria-busy', String(busy));
    }

    function disposeDemoTree(root, originalMaterials = null) {
      if (!root) return;
      const geometries = new Set(), materials = new Set(), textures = new Set();
      root.traverse((node) => {
        if (node.geometry) geometries.add(node.geometry);
        const current = Array.isArray(node.material) ? node.material : [node.material];
        const original = originalMaterials?.get(node);
        const source = original ? (Array.isArray(original) ? original : [original]) : [];
        for (const material of [...current, ...source]) {
          if (!material) continue;
          materials.add(material);
          for (const value of Object.values(material)) {
            if (value && value.isTexture) textures.add(value);
          }
        }
      });
      textures.forEach((item) => item.dispose());
      materials.forEach((item) => item.dispose());
      geometries.forEach((item) => item.dispose());
    }

    async function initDemo() {
      if (!demoViewport) return false;
      if (demoInitialized) return true;
      if (demoInitPromise) return demoInitPromise;
      demoInitPromise = (async () => {
        try {
          const [threeModule, loaderModule, controlsModule] = await Promise.all([
            import('three'),
            import('three/addons/loaders/GLTFLoader.js'),
            import('three/addons/controls/OrbitControls.js')
          ]);
          THREE = threeModule;
          GLTFLoader = loaderModule.GLTFLoader;
          OrbitControls = controlsModule.OrbitControls;
          demoLoader = new GLTFLoader();
          demoScene = new THREE.Scene();
          demoScene.background = new THREE.Color(0x111318);
          demoCamera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
          demoCamera.position.set(0, 0, 4);
          activeDemoCamera = demoCamera;
          demoRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
          demoRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
          demoRenderer.outputColorSpace = THREE.SRGBColorSpace;
          demoViewport.appendChild(demoRenderer.domElement);
          demoAmbient = new THREE.HemisphereLight(0xffffff, 0x555566, 1.6);
          demoScene.add(demoAmbient);
          demoKeyLight = new THREE.DirectionalLight(0xffffff, 2);
          demoKeyLight.position.set(3, 5, 4);
          demoScene.add(demoKeyLight);
          demoGrid = new THREE.GridHelper(10, 20, 0x667080, 0x343b46);
          demoGrid.visible = false;
          demoScene.add(demoGrid);
          demoAxes = new THREE.AxesHelper(1.5);
          demoAxes.visible = false;
          demoScene.add(demoAxes);
          demoControls = new OrbitControls(activeDemoCamera, demoRenderer.domElement);
          demoControls.addEventListener('change', syncDemoZoomFromControls);
          demoControls.enableDamping = true;
          demoControls.dampingFactor = 0.06;
          demoControls.minDistance = 0.2;
          demoControls.maxDistance = 100;
          const resize = () => {
            if (!demoRenderer || !demoCamera) return;
            const width = Math.max(demoViewport.clientWidth, 1);
            const height = Math.max(demoViewport.clientHeight, 1);
            demoCamera.aspect = width / height;
            demoCamera.updateProjectionMatrix();
            if (demoOrthoCamera) syncDemoOrthoFrustum();
            demoRenderer.setSize(width, height, false);
          };
          if ('ResizeObserver' in window) {
            demoResizeObserver = new ResizeObserver(resize);
            demoResizeObserver.observe(demoViewport);
          } else {
            window.addEventListener('resize', resize, { passive: true });
          }
          resize();
          const render = () => {
            if (!demoIsVisible || document.hidden) { demoFrame = 0; return; }
            demoFrame = requestAnimationFrame(render);
            demoControls.update();
            demoRenderer.render(demoScene, activeDemoCamera);
          };
          const startRender = () => {
            if (demoIsVisible && !document.hidden && !demoFrame) demoFrame = requestAnimationFrame(render);
          };
          if ('IntersectionObserver' in window) {
            demoVisibilityObserver = new IntersectionObserver(entries => {
              demoIsVisible = entries.some(entry => entry.isIntersecting);
              if (demoIsVisible) startRender();
              else if (demoFrame) { cancelAnimationFrame(demoFrame); demoFrame = 0; }
            });
            demoVisibilityObserver.observe(demoViewport);
          } else { demoIsVisible = true; startRender(); }
          document.addEventListener('visibilitychange', () => {
            if (document.hidden && demoFrame) { cancelAnimationFrame(demoFrame); demoFrame = 0; }
            else startRender();
          });
          demoInitialized = true;
          void loadDemoSource('https://raw.githubusercontent.com/VeloraTech/GLB-Viewer/main/sample/ring.glb', 'Loading sample ring…');
          return true;
        } catch (error) {
          demoInitialized = false;
          console.error('Could not initialize the 3D preview:', error);
          setDemoStatus('Interactive preview unavailable. You can still choose a GLB or glTF file.', false, false);
          return false;
        }
      })();
      try { return await demoInitPromise; }
      finally { demoInitPromise = null; }
    }

    function fitDemoModel(model) {
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      model.position.sub(center);
      const distance = (maxDim / (2 * Math.tan(THREE.MathUtils.degToRad(demoCamera.fov) / 2))) * 1.7;
      demoCamera.position.set(0, 0, distance);
      demoCamera.near = Math.max(distance / 1000, 0.001);
      demoCamera.far = Math.max(distance * 100, 100);
      demoCamera.updateProjectionMatrix();
      demoControls.target.set(0, 0, 0);
      demoControls.minDistance = Math.max(maxDim * 0.15, 0.05);
      demoControls.maxDistance = maxDim * 30;
      demoZoomReferenceDistance = distance;
      if (demoUseOrthographic && demoOrthoCamera) {
        demoOrthoCamera.position.copy(demoCamera.position);
        demoOrthoCamera.quaternion.copy(demoCamera.quaternion);
        demoOrthoCamera.up.copy(demoCamera.up);
        demoOrthoCamera.lookAt(demoControls.target);
        demoOrthoCamera.zoom = 1;
        syncDemoOrthoFrustum();
      }
      resetDemoZoom();
      demoControls.update();
    }

    async function loadDemoSource(source, loadingText = 'Loading your model…') {
      if (!demoScene && !(await initDemo())) return;
      if (!demoScene) return;
      const requestId = ++demoLoadRequestId;
      setDemoStatus(loadingText);
      demoLoader.load(source, (gltf) => {
        const nextModel = gltf.scene;
        if (requestId !== demoLoadRequestId) { disposeDemoTree(nextModel); return; }
        demoScene.add(nextModel);
        fitDemoModel(nextModel);
        const previous = demoModel;
        const previousMaterials = demoOriginalMaterials;
        demoModel = nextModel;
        demoSelectedMesh = null;
        demoOriginalMaterials = new Map();
        demoModel.traverse(node => {
          if (node.isMesh && node.material) {
            demoOriginalMaterials.set(node, node.material);
            if (!demoSelectedMesh) demoSelectedMesh = node;
          }
        });
        demoModelName = source.split('/').pop() || 'model.glb';
        document.getElementById('demo-shading-mode').value = 'material';
        if (previous) {
          demoScene.remove(previous);
          disposeDemoTree(previous, previousMaterials);
        }
        demoViewport.classList.add('is-ready');
        setDemoStatus('', true);
        if (demoToolPanel && !demoToolPanel.hidden) renderDemoTool(demoToolPanel.dataset.tool || 'scene');
      }, undefined, (error) => {
        if (requestId !== demoLoadRequestId) return;
        console.error('Demo model load failed:', error);
        setDemoStatus('Sample preview could not load. Choose a GLB or glTF file to try the viewer.', false, false);
      });
    }

    async function loadDemoModel(file) {
      if (!demoScene && !(await initDemo())) return;
      if (!demoScene) return;
      const requestId = ++demoLoadRequestId;
      const url = URL.createObjectURL(file);
      setDemoStatus('Loading ' + file.name + '…');
      demoLoader.load(url, (gltf) => {
        URL.revokeObjectURL(url);
        const nextModel = gltf.scene;
        if (requestId !== demoLoadRequestId) { disposeDemoTree(nextModel); return; }
        demoScene.add(nextModel);
        fitDemoModel(nextModel);
        const previous = demoModel;
        const previousMaterials = demoOriginalMaterials;
        demoModel = nextModel;
        demoSelectedMesh = null;
        demoOriginalMaterials = new Map();
        demoModel.traverse(node => {
          if (node.isMesh && node.material) {
            demoOriginalMaterials.set(node, node.material);
            if (!demoSelectedMesh) demoSelectedMesh = node;
          }
        });
        demoModelName = file.name;
        demoViewport.classList.add('is-ready');
        document.getElementById('demo-shading-mode').value = 'material';
        if (previous) {
          demoScene.remove(previous);
          disposeDemoTree(previous, previousMaterials);
        }
        setDemoStatus('', true);
        if (demoToolPanel && !demoToolPanel.hidden) renderDemoTool(demoToolPanel.dataset.tool || 'scene');
      }, undefined, (error) => {
        URL.revokeObjectURL(url);
        if (requestId !== demoLoadRequestId) return;
        console.error('Demo model load failed:', error);
        setDemoStatus('Could not load this model. Check that it is a valid GLB or glTF file.', false, false);
      });
    }


    function demoNode(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function demoRange(parent, label, value, min, max, step, onInput) {
      const wrap = demoNode('label', 'demo-tool-field');
      const top = demoNode('span', 'demo-tool-field-label', label);
      const output = demoNode('output', '', String(value));
      const input = demoNode('input');
      input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = value;
      input.addEventListener('input', () => { output.value = input.value; onInput(Number(input.value)); });
      top.append(output); wrap.append(top, input); parent.append(wrap);
    }
    function demoMaterials() {
      const source = demoSelectedMesh && demoOriginalMaterials.get(demoSelectedMesh);
      if (source) return Array.isArray(source) ? source : [source];
      const materials = new Set();
      demoModel?.traverse(node => {
        if (!node.isMesh || !node.material) return;
        const original = demoOriginalMaterials.get(node) || node.material;
        (Array.isArray(original) ? original : [original]).forEach(material => materials.add(material));
      });
      return [...materials];
    }
    function syncDemoOrthoFrustum() {
      if (!demoOrthoCamera) return;
      const aspect = Math.max(demoViewport.clientWidth,1) / Math.max(demoViewport.clientHeight,1);
      const halfHeight = demoZoomReferenceDistance * Math.tan(THREE.MathUtils.degToRad(demoCamera.fov) / 2);
      demoOrthoCamera.left = -halfHeight * aspect;
      demoOrthoCamera.right = halfHeight * aspect;
      demoOrthoCamera.top = halfHeight;
      demoOrthoCamera.bottom = -halfHeight;
      demoOrthoCamera.updateProjectionMatrix();
    }
    function updateDemoZoomUi() {
      const output = document.getElementById('demo-zoom-level');
      const minus = document.getElementById('demo-zoom-out');
      const plus = document.getElementById('demo-zoom-in');
      if (output) output.value = output.textContent = demoZoomPercent + '%';
      if (minus) minus.disabled = demoZoomPercent <= 25;
      if (plus) plus.disabled = demoZoomPercent >= 300;
    }
    function resetDemoZoom() {
      demoZoomPercent = 100;
      demoZoomReferenceDistance = Math.max(activeDemoCamera.position.distanceTo(demoControls.target), 0.001);
      if (demoUseOrthographic) {
        demoOrthoCamera.zoom = 1;
        syncDemoOrthoFrustum();
      } else {
        demoControls.minDistance = demoZoomReferenceDistance / 3;
        demoControls.maxDistance = demoZoomReferenceDistance / 0.25;
      }
      updateDemoZoomUi();
    }
    function syncDemoZoomFromControls() {
      const raw = demoUseOrthographic
        ? demoOrthoCamera.zoom * 100
        : demoZoomReferenceDistance / Math.max(activeDemoCamera.position.distanceTo(demoControls.target),0.001) * 100;
      const next = Math.max(25,Math.min(300,Math.round(raw)));
      if (next !== demoZoomPercent) { demoZoomPercent = next; updateDemoZoomUi(); }
    }
    function stepDemoZoom(direction) {
      const next = Math.max(25,Math.min(300,demoZoomPercent + direction * 15));
      if (next === demoZoomPercent) return;
      const ratio = next / demoZoomPercent;
      if (demoUseOrthographic) {
        demoOrthoCamera.zoom = next / 100;
        demoOrthoCamera.updateProjectionMatrix();
      } else {
        const offset = activeDemoCamera.position.clone().sub(demoControls.target);
        if (offset.length()) {
          const distance = offset.length() / ratio;
          offset.setLength(distance);
          activeDemoCamera.position.copy(demoControls.target).add(offset);
        }
      }
      demoZoomPercent = next;
      demoControls.update();
      updateDemoZoomUi();
    }
    function setDemoProjection(orthographic) {
      orthographic = Boolean(orthographic);
      if (orthographic === demoUseOrthographic) return;
      if (!demoUseOrthographic) syncDemoZoomFromControls();
      const old = activeDemoCamera;
      if (!demoOrthoCamera) demoOrthoCamera = new THREE.OrthographicCamera(-1,1,1,-1,0.01,10000);
      const next = orthographic ? demoOrthoCamera : demoCamera;
      next.position.copy(old.position);
      next.quaternion.copy(old.quaternion);
      next.up.copy(old.up);
      next.lookAt(demoControls.target);
      if (orthographic) {
        const currentDistance = Math.max(next.position.distanceTo(demoControls.target),0.001);
        demoZoomReferenceDistance = currentDistance * (demoZoomPercent / 100);
        next.zoom = demoZoomPercent / 100;
        syncDemoOrthoFrustum();
      } else {
        const distance = demoZoomReferenceDistance / Math.max(old.zoom,0.001);
        const direction = old.position.clone().sub(demoControls.target);
        if (direction.length()) { direction.setLength(distance); next.position.copy(demoControls.target).add(direction); }
        next.updateProjectionMatrix();
        demoZoomPercent = Math.max(25,Math.min(300,Math.round(old.zoom * 100)));
        demoControls.minDistance = demoZoomReferenceDistance / 3;
        demoControls.maxDistance = demoZoomReferenceDistance / 0.25;
      }
      demoControls.object = next;
      activeDemoCamera = next;
      demoUseOrthographic = orthographic;
      document.getElementById('demo-projection-toggle').textContent = orthographic ? 'Orthographic' : 'Perspective';
      demoControls.update();
      updateDemoZoomUi();
    }
    function setDemoShading(mode) {
      demoModel?.traverse(node => {
        if (!node.isMesh) return;
        const original = demoOriginalMaterials.get(node);
        if (!original) return;
        const originals = Array.isArray(original) ? original : [original];
        const current = Array.isArray(node.material) ? node.material : [node.material];
        current.forEach(material => {
          if (demoTemporaryMaterials.has(material)) { material.dispose(); demoTemporaryMaterials.delete(material); }
        });
        if (mode === 'material') {
          node.material = original;
        } else if (mode === 'wireframe') {
          const temporary = originals.map(material => {
            const clone = material.clone();
            clone.wireframe = true;
            demoTemporaryMaterials.add(clone);
            return clone;
          });
          node.material = Array.isArray(original) ? temporary : temporary[0];
        } else {
          const temporary = originals.map(() => {
            const material = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
            demoTemporaryMaterials.add(material);
            return material;
          });
          node.material = Array.isArray(original) ? temporary : temporary[0];
        }
      });
    }
    function demoCameraPreset(axis) {
      if (!demoModel) return;
      const bounds = new THREE.Box3().setFromObject(demoModel);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const distance = Math.max(size.x,size.y,size.z,0.1) * 2.2;
      const positions = {
        front: new THREE.Vector3(0,0,distance),
        right: new THREE.Vector3(distance,0,0),
        top: new THREE.Vector3(0,distance,0)
      };
      const up = axis === 'top' ? new THREE.Vector3(0,0,-1) : new THREE.Vector3(0,1,0);
      activeDemoCamera.position.copy(center).add(positions[axis]);
      activeDemoCamera.up.copy(up);
      activeDemoCamera.lookAt(center);
      demoControls.target.copy(center);
      resetDemoZoom();
      demoControls.update();
    }
    function demoStats() {
      const stats = { objects: 0, meshes: 0, vertices: 0, triangles: 0 };
      demoModel?.traverse(node => {
        if (node.userData?.editorHelper) return;
        stats.objects++;
        if (node.isMesh && node.geometry) {
          stats.meshes++;
          const geometry = node.geometry;
          stats.vertices += geometry.attributes.position?.count || 0;
          stats.triangles += geometry.index ? geometry.index.count / 3 : (geometry.attributes.position?.count || 0) / 3;
        }
      });
      return stats;
    }

    // Experimental, same-page local agent interface. No network transport is opened.
    // Keep the public surface narrow; never expose file bytes, local paths or thumbnails.
    window.glbViewerAgent = Object.freeze({
      getCapabilities() { return { apiVersion:'0.1.0', transport:'same-page', methods:['getStatus','getSceneSummary','listObjects','selectObject','setCameraPreset','setShading','setTransform','exportGlb'] }; },
      getStatus() { return { ready:demoInitialized, modelLoaded:Boolean(demoModel) }; },
      getSceneSummary() { return demoModel ? { ...demoStats() } : null; },
      listObjects() {
        if (!demoModel) return [];
        const items=[];
        demoModel.traverse(node=>{ if(node===demoModel||node.userData?.editorHelper)return; items.push({id:node.uuid,name:node.name||node.type||'Object',type:node.type,visible:node.visible}); });
        return items;
      },
      selectObject(identifier) {
        if(!demoModel||typeof identifier!=='string')return false;
        let match=null; demoModel.traverse(node=>{if(!match&&(node.uuid===identifier||node.name===identifier))match=node;});
        if(!match)return false; demoSelectedMesh=match;
        if(demoToolPanel&&!demoToolPanel.hidden)renderDemoTool(demoToolPanel.dataset.tool||'objects');
        return true;
      },
      setCameraPreset(preset) { if(!demoModel||!['front','right','top'].includes(preset))return false; demoCameraPreset(preset);return true; },
      setShading(mode) { if(!demoModel||!['material','wireframe','normal'].includes(mode))return false;setDemoShading(mode);return true; },
      setTransform(identifier,transform) {
        if(!demoModel||typeof identifier!=='string'||!transform||typeof transform!=='object')return false;
        let target=null;demoModel.traverse(node=>{if(!target&&(node.uuid===identifier||node.name===identifier))target=node;});
        if(!target)return false;
        for(const field of ['position','rotation','scale'])if(transform[field]!==undefined){
          const v=transform[field];if(!v||!['x','y','z'].every(k=>Number.isFinite(v[k])&&Math.abs(v[k])<=100000))return false;
        }
        if(transform.position)target.position.set(transform.position.x,transform.position.y,transform.position.z);
        if(transform.rotation)target.rotation.set(transform.rotation.x,transform.rotation.y,transform.rotation.z);
        if(transform.scale)target.scale.set(transform.scale.x,transform.scale.y,transform.scale.z);
        target.updateMatrixWorld(true);return true;
      },
      exportGlb() { if(!demoModel)return false;document.getElementById('demo-export-glb')?.click();return true; }
    });

    function renderDemoTool(name) {
      if (!demoToolPanel || !demoToolPanelContent) return;
      const labels = { scene:'Scene', objects:'Objects / Outliner', transform:'Transform', lighting:'Lighting', materials:'Materials', inspect:'Inspect', plugins:'Plugins' };
      demoToolPanel.dataset.tool = name;
      demoToolPanelTitle.textContent = labels[name] || 'Viewer tools';
      demoToolPanelContent.replaceChildren();
      const note = text => demoToolPanelContent.append(demoNode('p','demo-tool-note',text));
      if (!demoModel) { note('Load a GLB or glTF model to use these tools.'); return; }
      if (name === 'scene') {
        demoToolPanelContent.append(demoNode('div','demo-tool-model-name',demoModelName));
        note('The model stays on your device. Nothing is uploaded.');
        const reset = demoNode('button','demo-tool-action','Reset view');
        reset.addEventListener('click',()=>fitDemoModel(demoModel));
        demoToolPanelContent.append(reset);
      } else if (name === 'objects') {
        demoModel.traverse(node => {
          if (node === demoModel || node.userData?.editorHelper) return;
          const row = demoNode('div','demo-object-row');
          const label = demoNode('button','demo-object-select',node.name || node.type || 'Object');
          label.type = 'button';
          label.classList.toggle('selected',node===demoSelectedMesh);
          label.addEventListener('click',()=>{
            if (node.isMesh) demoSelectedMesh = node;
            else {
              let firstMesh = null;
              node.traverse?.(child=>{if(!firstMesh&&child.isMesh)firstMesh=child;});
              if (firstMesh) demoSelectedMesh = firstMesh;
            }
            renderDemoTool('objects');
          });
          const toggle = demoNode('button','demo-object-toggle',node.visible ? 'Hide' : 'Show');
          toggle.addEventListener('click',()=>{node.visible=!node.visible;toggle.textContent=node.visible?'Hide':'Show';});
          row.append(label,toggle); demoToolPanelContent.append(row);
        });
        if (!demoToolPanelContent.childElementCount) note('This model has no child objects to list.');
      } else if (name === 'transform') {
        const target = demoSelectedMesh || demoModel;
        note('Editing: ' + (target.name || target.type || 'Model'));
        ['x','y','z'].forEach(axis => demoRange(demoToolPanelContent,'Move '+axis.toUpperCase(),Number(target.position[axis].toFixed(2)),-5,5,0.01,value=>{target.position[axis]=value;}));
        ['x','y','z'].forEach(axis => demoRange(demoToolPanelContent,'Rotate '+axis.toUpperCase(),Math.round(THREE.MathUtils.radToDeg(target.rotation[axis])),-180,180,1,value=>{target.rotation[axis]=THREE.MathUtils.degToRad(value);}));
        demoRange(demoToolPanelContent,'Scale',Number(target.scale.x.toFixed(2)),0.1,3,0.05,value=>target.scale.setScalar(value));
        const reset=demoNode('button','demo-tool-action','Reset transform');
        reset.addEventListener('click',()=>{target.rotation.set(0,0,0);target.scale.set(1,1,1);renderDemoTool('transform');});
        demoToolPanelContent.append(reset);
      } else if (name === 'lighting') {
        demoRange(demoToolPanelContent,'Environment light',demoAmbient.intensity,0,3,0.05,value=>{demoAmbient.intensity=value;});
        demoRange(demoToolPanelContent,'Key light',demoKeyLight.intensity,0,5,0.05,value=>{demoKeyLight.intensity=value;});
      } else if (name === 'materials') {
        const materials=demoMaterials();
        if (!materials.length) { note('Select a mesh with a material to edit it.'); return; }
        const slotLabel=demoNode('label','demo-tool-field');
        slotLabel.append(demoNode('span','demo-tool-field-label','Material slot'));
        const slotSelect=demoNode('select','demo-tool-select');
        materials.forEach((material,index)=>{const option=demoNode('option','',material.name||'Material '+(index+1));option.value=String(index);slotSelect.append(option);});
        slotLabel.append(slotSelect);demoToolPanelContent.append(slotLabel);
        let material=materials[0];
        const inputs=demoNode('div','demo-material-inputs');
        demoToolPanelContent.append(inputs);
        function renderDemoMaterialInputs(activeMaterial) {
          inputs.replaceChildren();
          const colorLabel=demoNode('label','demo-tool-field');
          colorLabel.append(demoNode('span','demo-tool-field-label','Base color'));
          const color=demoNode('input');color.type='color';color.value='#'+(activeMaterial.color?.getHexString?.()||'cccccc');
          color.addEventListener('input',()=>{if(activeMaterial.color){activeMaterial.color.set(color.value);activeMaterial.needsUpdate=true;}});
          colorLabel.append(color);inputs.append(colorLabel);
          demoRange(inputs,'Metalness',activeMaterial.metalness??0,0,1,0.01,value=>{if('metalness' in activeMaterial){activeMaterial.metalness=value;activeMaterial.needsUpdate=true;}});
          demoRange(inputs,'Roughness',activeMaterial.roughness??1,0,1,0.01,value=>{if('roughness' in activeMaterial){activeMaterial.roughness=value;activeMaterial.needsUpdate=true;}});
          demoRange(inputs,'Opacity',activeMaterial.opacity??1,0,1,0.01,value=>{activeMaterial.opacity=value;activeMaterial.transparent=value<1;activeMaterial.needsUpdate=true;});
          const transparent=demoNode('label','demo-tool-check'),checkbox=demoNode('input');
          checkbox.type='checkbox';checkbox.checked=Boolean(activeMaterial.transparent);
          checkbox.addEventListener('change',()=>{activeMaterial.transparent=checkbox.checked;activeMaterial.needsUpdate=true;});
          transparent.append(checkbox,document.createTextNode('Enable transparency'));inputs.append(transparent);
        }
        slotSelect.addEventListener('change',()=>{material=materials[Number(slotSelect.value)]||materials[0];renderDemoMaterialInputs(material);});
        renderDemoMaterialInputs(material);
        note('Edit the selected mesh material even while Wireframe or Normals shading is active. Changes affect this browser preview only; they do not overwrite your original file.');
      } else if (name === 'inspect') {
        const stats=demoStats();
        [['Objects',stats.objects],['Meshes',stats.meshes],['Vertices',stats.vertices.toLocaleString()],['Triangles',Math.round(stats.triangles).toLocaleString()]].forEach(([label,value])=>{
          const row=demoNode('div','demo-inspect-row'); row.append(demoNode('span','',label),demoNode('strong','',String(value))); demoToolPanelContent.append(row);
        });
      } else if (name === 'plugins') {
        note('Preview extensions');
        [['Grid overlay',demoGrid],['Axis helper',demoAxes]].forEach(([label,helper])=>{
          const wrap=demoNode('label','demo-tool-check'), input=demoNode('input');
          input.type='checkbox'; input.checked=helper.visible; input.addEventListener('change',()=>{helper.visible=input.checked;});
          wrap.append(input,document.createTextNode(label)); demoToolPanelContent.append(wrap);
        });
        note('Grid and axis helpers are available here. The Windows desktop viewer additionally includes diagnostics, command search, undo/redo, GLB export, and the full editor workflow.');
      }
    }
    document.getElementById('demo-projection-toggle')?.addEventListener('click',()=>setDemoProjection(!demoUseOrthographic));
    document.getElementById('demo-zoom-in')?.addEventListener('click',()=>stepDemoZoom(1));
    document.getElementById('demo-zoom-out')?.addEventListener('click',()=>stepDemoZoom(-1));
    document.getElementById('demo-frame-all')?.addEventListener('click',()=>{if(demoModel)fitDemoModel(demoModel);});
    document.getElementById('demo-view-front')?.addEventListener('click',()=>demoCameraPreset('front'));
    document.getElementById('demo-view-right')?.addEventListener('click',()=>demoCameraPreset('right'));
    document.getElementById('demo-view-top')?.addEventListener('click',()=>demoCameraPreset('top'));
    document.getElementById('demo-shading-mode')?.addEventListener('change',event=>setDemoShading(event.target.value));
    document.getElementById('demo-export-glb')?.addEventListener('click',async()=>{
      if (!demoModel) return;
      let GLTFExporter;
      try {
        ({ GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'));
      } catch (error) {
        console.error('Could not load the GLB exporter:', error);
        setDemoStatus('Export is unavailable. Check your connection and try again.', false, false);
        return;
      }
      const exporter = new GLTFExporter();
      const shading = document.getElementById('demo-shading-mode').value;
      setDemoShading('material');
      exporter.parse(demoModel, result=>{
        const blob = new Blob([result],{type:'model/gltf-binary'});
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = (demoModelName.replace(/\.(glb|gltf)$/i,'')||'model') + '-edited.glb';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        setDemoShading(shading);
      },error=>{
        setDemoShading(shading);
        console.error('Could not export demo model:',error);
        setDemoStatus('Could not export this model as GLB.',false,false);
      },{binary:true});
    });
    updateDemoZoomUi();
    demoToolButtons.forEach(button=>button.addEventListener('click',()=>{
      const name=button.dataset.demoTool;
      const close=!demoToolPanel.hidden && demoToolPanel.dataset.tool===name;
      demoToolButtons.forEach(item=>{item.classList.toggle('active',!close&&item===button);item.setAttribute('aria-expanded',String(!close&&item===button));});
      demoToolPanel.hidden=close;
      if(!close)renderDemoTool(name);
    }));
    document.getElementById('demo-tool-panel-close')?.addEventListener('click',()=>{
      demoToolPanel.hidden=true;
      demoToolButtons.forEach(button=>{button.classList.remove('active');button.setAttribute('aria-expanded','false');});
    });

    if (demoViewport) {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((name) => {
        demoViewport.addEventListener(name, (event) => { event.preventDefault(); event.stopPropagation(); });
      });
      demoViewport.addEventListener('dragenter', () => demoViewport.classList.add('drag-over'));
      demoViewport.addEventListener('dragleave', () => demoViewport.classList.remove('drag-over'));
      demoViewport.addEventListener('drop', (event) => {
        demoViewport.classList.remove('drag-over');
        const file = event.dataTransfer?.files?.[0];
        if (file && /\.(glb|gltf)$/i.test(file.name)) loadDemoModel(file);
      });
      const fileInput = document.getElementById('demo-file-input');
      fileInput?.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (!/\.(glb|gltf)$/i.test(file.name)) setDemoStatus('Please choose a .glb or .gltf file.', true);
        else loadDemoModel(file);
        fileInput.value = '';
      });
      if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer.disconnect();
            void initDemo();
          }
        }, { rootMargin: '250px 0px' });
        observer.observe(demoViewport);
      } else {
        void initDemo();
      }
      window.addEventListener('pagehide', () => {
        if (demoFrame) cancelAnimationFrame(demoFrame);
        demoResizeObserver?.disconnect();
        demoVisibilityObserver?.disconnect();
        demoControls?.dispose();
        if (demoModel) disposeDemoTree(demoModel, demoOriginalMaterials);
        demoTemporaryMaterials.forEach(material=>material.dispose());
        demoTemporaryMaterials.clear();
        demoRenderer?.dispose();
      }, { once: true });
    }

  // Compact mobile navigation with keyboard and touch support.
  const menuButton = document.querySelector('.mobile-menu-btn');
  const primaryNavigation = document.getElementById('primary-navigation');
  if (menuButton && primaryNavigation) {
    const closeMenu = () => {
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.setAttribute('aria-label', 'Open navigation');
      primaryNavigation.classList.remove('is-open');
    };

    menuButton.addEventListener('click', () => {
      const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
      menuButton.setAttribute('aria-expanded', String(!isOpen));
      menuButton.setAttribute('aria-label', isOpen ? 'Open navigation' : 'Close navigation');
      primaryNavigation.classList.toggle('is-open', !isOpen);
    });

    primaryNavigation.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });

    document.addEventListener('click', (event) => {
      if (!primaryNavigation.contains(event.target) && !menuButton.contains(event.target)) closeMenu();
    });
  }

  // Reveal content as it enters the viewport. Keep all content visible when
  // IntersectionObserver is unavailable or reduced motion is requested.
  const navWrap = document.querySelector('.nav-wrap');
  const revealItems = document.querySelectorAll('[data-reveal]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (navWrap) {
    const updateNav = () => navWrap.classList.toggle('is-scrolled', window.scrollY > 12);
    updateNav();
    window.addEventListener('scroll', updateNav, { passive: true });
  }

  if (!reduceMotion && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js-motion');
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -7% 0px' });

    revealItems.forEach((item, index) => {
      item.style.setProperty('--reveal-delay', (index % 4) * 75 + 'ms');
      revealObserver.observe(item);
    });
  }

  })();
