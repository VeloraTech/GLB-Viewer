const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'docs', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'docs', 'script.js'), 'utf8');
const hero = fs.readFileSync(path.join(root, 'docs', 'hero.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'docs', 'style.css'), 'utf8');
const webConfig = fs.readFileSync(path.join(root, 'vite.web.config.mjs'), 'utf8');
const uiHtml = fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8');
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

new vm.Script(script, { filename: 'docs/script.js' });

const viewerUrl = 'https://veloratech.github.io/GLB-Viewer/web/';
if (html.includes('id="demo"') || html.includes('demo-section') || html.includes('demo-viewport')) {
  throw new Error('The marketing homepage still contains the retired embedded demo viewer.');
}
if (html.includes('glb-viewer-web.vercel.app')) {
  throw new Error('The marketing homepage still points to the temporary Vercel viewer URL.');
}
const viewerLinks = [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)]
  .map(match => match[1])
  .filter(href => href === viewerUrl);
if (viewerLinks.length < 2) {
  throw new Error('The marketing navigation and hero must both link to the GitHub Pages /web/ viewer.');
}
if (script.includes('demoViewport') || script.includes('renderDemoTool') || html.includes('id="demo"')) {
  throw new Error('The retired embedded-demo runtime is still present in the marketing JavaScript.');
}
if (!html.includes('Happy New Year 2027') || !html.includes('V2 / ACTIVE DEVELOPMENT') || !html.includes('V1 / STABLE GENERATION')) {
  throw new Error('The marketing homepage must explain the New Year transition from stable V1 to active V2 development.');
}
if (!hero.includes('GLTFLoader') || !hero.includes('AnimationMixer') || !hero.includes('models/leela-mech.glb') || !fs.existsSync(path.join(root, 'docs', 'models', 'leela-mech.glb'))) {
  throw new Error('The homepage must feature the selected animated CC0 model.');
}
if (!styles.includes('--green:') || !styles.includes('--gold:') || !/animation-timeline:\s*view\(\)/.test(styles)) {
  throw new Error('The redesign must preserve the green/gold visual system and scroll-driven motion.');
}
if (!webConfig.includes('at("./docs/web")') || !webConfig.includes('base: "./"')) {
  throw new Error('The browser viewer must build to docs/web with portable relative asset paths.');
}
if (!webConfig.includes('offline-asset-manifest') || !fs.existsSync(path.join(root, 'web-public', 'service-worker.js'))) {
  throw new Error('The browser build must retain its offline manifest and service worker asset.');
}
if (vercel.outputDirectory !== 'docs/web') {
  throw new Error('The retained Vercel deployment must use the same docs/web build output.');
}
if (!uiHtml.includes('Free Online GLB Viewer') || !uiHtml.includes('description')) {
  throw new Error('The standalone browser viewer is missing its search description metadata.');
}
console.log('PASS: marketing viewer routing, retired demo removal, GitHub Pages build path, and retained Vercel output');
