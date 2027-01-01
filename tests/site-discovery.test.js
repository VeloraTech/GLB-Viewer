import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const html = read('docs/index.html');
const heroModule = read('docs/hero.js');
const styles = read('docs/marketing.css');
const script = read('docs/script.js');
const faq = JSON.parse(read('docs/faq.json'));
const product = JSON.parse(read('docs/product.json'));
const sitemap = read('docs/sitemap.xml');
const agentApi = read('docs/agent-api.md');
const agentCapabilities = JSON.parse(read('docs/agent-capabilities.json'));
const analyticsConfig = read('docs/analytics.js');
const agentBridge = read('ui/src/engine/agent.js');
const viewerEngine = read('ui/src/engine/viewer.js');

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

test('marketing homepage routes to the standalone browser viewer without embedding a second viewer', () => {
  const viewerUrl = 'https://veloratech.github.io/GLB-Viewer/web/';
  assert.match(html, new RegExp(viewerUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(html, /demo-section|demo-viewport|id="demo"/);
  assert.doesNotMatch(script, /demoViewport|renderDemoTool|GLTFExporter/);
  assert.match(heroModule, /observer\.observe\(container\)/);
  assert.match(heroModule, /prefers-reduced-motion: reduce/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(html, /class="section product-section"/);
  assert.match(html, /Happy New Year 2027/);
  assert.match(html, /V1 is the stable legacy generation|V1 \/ STABLE GENERATION/);
  assert.match(html, /V2 \/ ACTIVE DEVELOPMENT/);
  assert.match(html, /standalone native application/);
});
test('local agent interface is explicitly local and validates transform values', () => {
  assert.equal(agentCapabilities.status, 'private-local-mcp');
  assert.equal(agentCapabilities.transport.networkListener, false, 'no network listener is enabled by default');
  assert.ok(agentCapabilities.transport.available.includes('optional-local-streamable-http-mcp'));
  assert.equal(agentCapabilities.transport.optionalHttpTransport.enabledByDefault, false);
  assert.equal(agentCapabilities.transport.optionalHttpTransport.publicHostedEndpoint, false);
  assert.ok(agentCapabilities.transport.available.includes('local-stdio-mcp'));
  assert.match(agentApi, /private local MCP integration/);
  assert.match(agentApi, /hard-bound to loopback/);
  assert.match(read('docs/mcp-setup.md'), /Claude Desktop/);
  assert.match(read('mcp-server.mjs'), /tools\/call/);
  assert.doesNotMatch(script, /window\.glbViewerAgent|demo-export-glb/);
  assert.match(read('ui/src/main.tsx'), /startAgentBridge\(viewer\)/);
  assert.match(agentBridge, /export function createAgentTools\(viewer\)/);
  assert.match(agentBridge, /export function startAgentBridge\(viewer\)/);
  assert.match(agentBridge, /set_object_transform/);
  assert.match(agentBridge, /requireApproval/);
  assert.match(viewerEngine, /Number\.isFinite\(n\)/);
  assert.match(viewerEngine, /Transform vectors must be three finite numbers/);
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
  assert.equal(product.agentIntegration.tools.length, 27);
  assert.equal(product.documentation.performanceBenchmarks, 'https://veloratech.github.io/GLB-Viewer/performance-benchmarks.md');
  assert.match(read('docs/llms-full.txt'), /27 tools/);
  assert.doesNotMatch(read('docs/llms-full.txt'), /12 tools/);
  assert.match(read('docs/llms-full.txt'), /Performance diagnostics and large-model validation/);
  assert.match(sitemap, /mcp-setup\.md/);
  assert.match(sitemap, /guides\/open-glb-files-online\.html/);
  assert.match(sitemap, /guides\/open-glb-files-windows\.html/);
  assert.match(sitemap, /guides\/glb-vs-gltf\.html/);
  assert.match(read('docs/llms.txt'), /Browser vs desktop/);
  assert.match(read('docs/llms-full.txt'), /Privacy/);
});
