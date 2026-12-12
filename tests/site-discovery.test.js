import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const html = read('docs/index.html');
const script = read('docs/script.js');
const faq = JSON.parse(read('docs/faq.json'));
const product = JSON.parse(read('docs/product.json'));
const sitemap = read('docs/sitemap.xml');
const agentApi = read('docs/agent-api.md');
const agentCapabilities = JSON.parse(read('docs/agent-capabilities.json'));
const analyticsConfig = read('docs/analytics.js');

function faqSchema() {
  const match = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(match, 'JSON-LD block exists');
  const graph = JSON.parse(match[1])['@graph'];
  return graph.find(item => item['@type'] === 'FAQPage').mainEntity;
}

test('visible FAQ, machine-readable FAQ and FAQPage schema stay aligned', () => {
  const schema = faqSchema();
  const visibleCount = (html.match(/class="faq-item" data-faq-category=/g) || []).length;
  assert.equal(visibleCount, faq.questions.length);
  assert.equal(schema.length, faq.questions.length);
  for (const item of faq.questions) {
    assert.ok(html.includes(item.question), 'visible FAQ contains ' + item.question);
    assert.ok(html.includes(item.answer), 'visible answer contains ' + item.question);
    assert.ok(schema.some(entry =>
      entry.name === item.question && entry.acceptedAnswer.text === item.answer
    ), 'FAQ schema contains the same answer for ' + item.question);
  }
});

test('GoatCounter is configured with privacy-limited generic events', () => {
  const activeHtml = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.match(activeHtml, /<script src="analytics\.js" defer><\/script>/);
  assert.match(analyticsConfig, /https:\/\/coachlogic\.goatcounter\.com\/count/);
  assert.match(analyticsConfig, /gc\.zgo\.at\/count\.js/);
  assert.doesNotMatch(analyticsConfig, /siteCode = ''/);
  assert.match(read('docs/privacy.html'), /uses GoatCounter at/);
  assert.match(script, /window\.goatcounter\?\.count/);
  assert.doesNotMatch(script, /console\.log\('\[analytics\]/);
});

test('browser demo lazily imports 3D dependencies and decorative hero resumes safely', () => {
  assert.doesNotMatch(script.split('\n').slice(0,8).join('\n'), /^import .*three/m, 'homepage must not eagerly import Three.js');
  assert.match(script, /import\('three'\)/);
  assert.match(script, /import\('three\/addons\/loaders\/GLTFLoader\.js'\)/);
  assert.match(script, /import\('three\/addons\/controls\/OrbitControls\.js'\)/);
  assert.match(script, /import\('three\/addons\/exporters\/GLTFExporter\.js'\)/);
  assert.match(script, /observer\.observe\(demoViewport\)/);
  assert.match(script, /!\s*demoIsVisible \|\| document\.hidden/);
  assert.match(script, /demoVisibilityObserver\?\.disconnect\(\)/);
  assert.match(html, /heroObserver\.observe\(container\)/);
  assert.match(html, /heroFrame = requestAnimationFrame\(animate\)/);
  assert.match(html, /!heroVisible \|\| heroFrame/);
  assert.match(html, /prefers-reduced-motion: reduce/);
  const heroInit = html.match(/async function init\(\) \{([\s\S]*?)\n    function updateScrollTarget/);
  assert.ok(heroInit);
  assert.doesNotMatch(heroInit[1], /\banimate\(\)/, 'hero init must not start a duplicate animation loop');
  assert.equal((html.match(/function animate\(/g) || []).length, 1);
  assert.match(html, /class="demo-poster"/);
});

test('local agent interface is explicitly local and validates transform values', () => {
  assert.equal(agentCapabilities.status, 'local-stdio-mcp');
  assert.equal(agentCapabilities.transport.networkListener, false, 'no network listener is enabled by default');
  assert.ok(agentCapabilities.transport.available.includes('optional-streamable-http-mcp'));
  assert.equal(agentCapabilities.transport.optionalNetworkListener.enabledByDefault, false);
  assert.equal(agentCapabilities.transport.optionalNetworkListener.publicHostedEndpoint, false);
  assert.ok(agentCapabilities.transport.available.includes('local-stdio-mcp'));
  assert.match(agentApi, /local stdio MCP server plus an optional authenticated Streamable HTTP adapter implemented/);
  assert.match(agentApi, /private authenticated HTTPS tunnel/);
  assert.match(read('docs/mcp-setup.md'), /Claude Desktop/);
  assert.match(read('mcp-server.mjs'), /tools\/call/);
  const api = script.match(/window\.glbViewerAgent = Object\.freeze\(\{([\s\S]*?)\n    \}\);/);
  assert.ok(api, 'same-page agent interface exists');
  for (const method of ['getStatus','getSceneSummary','listObjects','selectObject','setCameraPreset','setShading','setTransform','exportGlb']) {
    assert.match(api[1], new RegExp(method + '\\('));
  }
  assert.match(api[1], /Number\.isFinite/);
  assert.match(api[1], /demo-export-glb/);
});

test('NativeRelay readiness stays separate from adaptive renderer updates', () => {
  assert.equal(product.adaptiveRendering.dynamicNativeRelayResourcePolling, false);
  assert.equal(product.adaptiveRendering.balancedPixelRatioCap, 2);
  assert.equal(product.adaptiveRendering.conservativePixelRatioCap, 1.25);
  assert.equal(product.adaptiveRendering.degradeConfirmations, 2);
  assert.equal(product.adaptiveRendering.recoveryConfirmations, 4);
  const integration = read('docs/integrations/native-relay/README.md');
  assert.match(integration, /metric_availability/);
  assert.match(integration, /initializing/);
  assert.match(integration, /does not poll or consume the dynamic resource-watch stream/);
  assert.match(integration, /published `v0\.4\.0` tag \/ PyPI package does not/);
  assert.match(read('docs/llms-full.txt'), /published PyPI `v0\.4\.0` package does not include the hardware CLI\/API/);
  assert.equal(product.adaptiveRendering.nativeRelayBuildRequirement.includes('PyPI v0.4.0 does not include'), true);
  assert.match(integration, /PyPI/);
  assert.match(integration, /v0\.4\.0/);
  assert.match(integration, /source build/);
  assert.match(integration, /drawing-buffer resolution/);
  assert.match(read('docs/performance-benchmarks.md'), /actual renderer pixel ratio/);
  assert.match(read('docs/llms-full.txt'), /NativeRelay's optional static/);
});

test('favicon is reused as the social preview', () => {
  assert.match(html, /og:image" content="https:\/\/veloratech\.github\.io\/GLB-Viewer\/favicon\.svg"/);
  assert.match(html, /twitter:image" content="https:\/\/veloratech\.github\.io\/GLB-Viewer\/favicon\.svg"/);
  assert.match(html, /rel="icon" type="image\/svg\+xml" href="favicon\.svg"/);
  assert.match(read('docs/favicon.svg'), /<svg[\s\S]*viewBox="0 0 24 24"/);
});

test('search landing pages and machine-readable product references are published', () => {
  assert.equal(product.name, 'GLB Viewer');
  assert.equal(product.license, 'MIT');
  assert.equal(product.platforms.windows.openWith, true);
  assert.equal(product.platforms.macos.nativeApp, false);
  assert.equal(product.agentIntegration.transport, 'local stdio MCP with optional Streamable HTTP');
  assert.equal(product.agentIntegration.optionalHttpTransport.enabledByDefault, false);
  assert.equal(product.agentIntegration.optionalHttpTransport.publicHostedEndpoint, false);
  assert.equal(product.agentIntegration.networkListener, false);
  assert.equal(product.agentIntegration.tools.length, 14);
  assert.equal(product.documentation.performanceBenchmarks, 'https://veloratech.github.io/GLB-Viewer/performance-benchmarks.md');
  assert.match(read('docs/llms-full.txt'), /14 tools/);
  assert.doesNotMatch(read('docs/llms-full.txt'), /12 tools/);
  assert.match(read('docs/llms-full.txt'), /Performance diagnostics and large-model validation/);
  assert.match(sitemap, /mcp-setup\.md/);
  assert.match(sitemap, /guides\/open-glb-files-online\.html/);
  assert.match(sitemap, /guides\/open-glb-files-windows\.html/);
  assert.match(sitemap, /guides\/glb-vs-gltf\.html/);
  assert.match(read('docs/llms.txt'), /Browser vs desktop/);
  assert.match(read('docs/llms-full.txt'), /Privacy/);
});
