import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const container = document.getElementById('hero-3d');
const loading = document.getElementById('hero-loading');
const errorEl = document.getElementById('hero-error');
const motionButton = document.getElementById('animation-toggle');
const motionLabel = document.getElementById('animation-name');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const modelUrl = 'https://screenrove.com/assets/files/quaternius-animated-mechs/leela-mech-animated-mechs-quaternius.glb';

let renderer, scene, camera, modelRoot, mixer, activeAction, actions = [];
let frame = 0, lastTime = 0, visible = true, initialized = false;
let scrollRotation = 0, pointerX = 0, pointerY = 0;
const clock = new THREE.Clock();
const animationLabels = ['Idle', 'Walk', 'Dance', 'Hello', 'Jump', 'SwordSlash'];
let animationIndex = 0;

function setAnimation(index) {
  if (!actions.length || !mixer) return;
  animationIndex = (index + actions.length) % actions.length;
  const next = actions[animationIndex];
  if (activeAction && activeAction !== next) activeAction.fadeOut(0.35);
  next.reset().fadeIn(0.35).play();
  activeAction = next;
  if (motionLabel) motionLabel.textContent = animationLabels[animationIndex] || 'Animation';
  if (reducedMotion) renderOnce();
}
function renderOnce() {
  if (renderer && scene && camera) renderer.render(scene, camera);
}
function resize() {
  if (!renderer || !camera || !container) return;
  const width = Math.max(container.clientWidth, 1);
  const height = Math.max(container.clientHeight, 1);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  renderOnce();
}
function stop() {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  lastTime = 0;
}
function tick(now) {
  frame = 0;
  if (!initialized || !visible || document.hidden || reducedMotion) return;
  frame = requestAnimationFrame(tick);
  const delta = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0;
  lastTime = now;
  mixer?.update(delta);
  if (modelRoot) {
    modelRoot.rotation.y += ((scrollRotation + pointerX * 0.16) - modelRoot.rotation.y) * 0.035;
    modelRoot.rotation.x += (pointerY * 0.045 - modelRoot.rotation.x) * 0.035;
  }
  renderOnce();
}
function start() {
  if (!initialized || !visible || document.hidden || reducedMotion || frame) return;
  frame = requestAnimationFrame(tick);
}
async function init() {
  if (initialized || !container) return;
  try {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(35, container.clientWidth / Math.max(container.clientHeight, 1), 0.1, 100);
    camera.position.set(0, 0.2, 7.2);
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xdcebd2, 0x263b2a, 2.1));
    const key = new THREE.DirectionalLight(0xffe2a5, 3.2);
    key.position.set(4, 6, 5);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9bdc8c, 2.1);
    fill.position.set(-5, 2, -3);
    scene.add(fill);
    const rim = new THREE.PointLight(0xe6a45e, 38, 15);
    rim.position.set(2, 1, -3);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.2, 64),
      new THREE.MeshBasicMaterial({ color: 0x6f9e59, transparent: true, opacity: 0.1, side: THREE.DoubleSide })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.55;
    scene.add(floor);

    const loader = new GLTFLoader();
    const gltf = await new Promise((resolve, reject) => loader.load(modelUrl, resolve, undefined, reject));
    modelRoot = gltf.scene;
    const bounds = new THREE.Box3().setFromObject(modelRoot);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    modelRoot.position.sub(center);
    modelRoot.scale.setScalar(3.7 / Math.max(size.x, size.y, size.z));
    modelRoot.position.y -= 0.05;
    modelRoot.traverse(object => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = false;
      if (object.material) {
        object.material.envMapIntensity = 1.1;
        object.material.needsUpdate = true;
      }
    });
    scene.add(modelRoot);
    mixer = new THREE.AnimationMixer(modelRoot);
    const wanted = ['Idle', 'Walk', 'Dance', 'Hello', 'Jump', 'SwordSlash'];
    actions = wanted.map(name => {
      const clip = gltf.animations.find(animation => animation.name.toLowerCase().includes(name.toLowerCase()));
      return clip ? mixer.clipAction(clip) : null;
    }).filter(Boolean);
    if (!actions.length && gltf.animations.length) actions = [mixer.clipAction(gltf.animations[0])];
    animationLabels.splice(0, animationLabels.length, ...actions.map(action => action.getClip().name.replace(/^.*[|_]/, '').replace(/([a-z])([A-Z])/g, '$1 $2')));
    if (actions.length) setAnimation(0);

    const orbit = new THREE.Group();
    const orbitMaterial = new THREE.MeshBasicMaterial({ color: 0xc6d99e, transparent: true, opacity: 0.22 });
    const orbitLine = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.006, 6, 180), orbitMaterial);
    orbitLine.rotation.x = Math.PI / 2.6;
    orbitLine.rotation.z = -0.35;
    orbit.add(orbitLine);
    scene.add(orbit);
    initialized = true;
    if (loading) loading.hidden = true;
    if (motionButton) motionButton.disabled = actions.length < 2;
    resize();
    if (reducedMotion) renderOnce();
    else start();
  } catch (error) {
    console.warn('GLB Viewer marketing model could not load:', error);
    if (loading) loading.hidden = true;
    if (errorEl) errorEl.hidden = false;
    if (motionButton) motionButton.disabled = true;
  }
}

motionButton?.addEventListener('click', () => setAnimation(animationIndex + 1));
container?.addEventListener('pointermove', event => {
  const rect = container.getBoundingClientRect();
  pointerX = ((event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 2;
  pointerY = ((event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 2;
});
container?.addEventListener('pointerleave', () => { pointerX = 0; pointerY = 0; });
window.addEventListener('scroll', () => {
  const progress = Math.min(window.scrollY / Math.max(document.documentElement.scrollHeight - innerHeight, 1), 1);
  scrollRotation = Math.sin(progress * Math.PI * 2) * 0.22;
}, { passive: true });
window.addEventListener('resize', resize, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
  else start();
});
if ('IntersectionObserver' in window && container) {
  const observer = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting);
    if (visible) { if (!initialized) void init(); else start(); }
    else stop();
  }, { rootMargin: '120px' });
  observer.observe(container);
} else void init();

// A small New Year particle field. It is decorative, low-cost and disabled for reduced motion.
const particleCanvas = document.getElementById('seasonal-particles');
if (particleCanvas && !reducedMotion) {
  const context = particleCanvas.getContext('2d');
  const particles = [];
  const palette = ['#a7d68c', '#edc779', '#e78a59'];
  let particleFrame = 0;
  let width = 0, height = 0;
  function seedParticles() {
    const rect = particleCanvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = rect.width; height = rect.height;
    particleCanvas.width = Math.max(1, Math.round(width * ratio));
    particleCanvas.height = Math.max(1, Math.round(height * ratio));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    particles.length = 0;
    const count = Math.min(42, Math.max(18, Math.round(width / 26)));
    for (let i = 0; i < count; i++) particles.push({
      x: Math.random() * width, y: Math.random() * height,
      radius: Math.random() * 1.6 + 0.4, speed: Math.random() * 0.22 + 0.06,
      drift: Math.random() * 0.32 - 0.16, phase: Math.random() * Math.PI * 2,
      color: palette[i % palette.length], alpha: Math.random() * 0.5 + 0.18
    });
  }
  function drawParticles(time) {
    context.clearRect(0, 0, width, height);
    for (const particle of particles) {
      particle.y -= particle.speed;
      particle.x += particle.drift + Math.sin(time * 0.0005 + particle.phase) * 0.14;
      if (particle.y < -6) { particle.y = height + 6; particle.x = Math.random() * width; }
      if (particle.x < -6) particle.x = width + 6;
      if (particle.x > width + 6) particle.x = -6;
      context.globalAlpha = particle.alpha * (0.72 + Math.sin(time * 0.001 + particle.phase) * 0.28);
      context.fillStyle = particle.color;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    particleFrame = requestAnimationFrame(drawParticles);
  }
  seedParticles();
  particleFrame = requestAnimationFrame(drawParticles);
  window.addEventListener('resize', seedParticles, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && particleFrame) { cancelAnimationFrame(particleFrame); particleFrame = 0; }
    else if (!document.hidden && !particleFrame) particleFrame = requestAnimationFrame(drawParticles);
  });
}