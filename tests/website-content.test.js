import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../docs/index.html');
const faq = JSON.parse(read('../docs/faq.json'));
const product = JSON.parse(read('../docs/product.json'));
const sitemap = read('../docs/sitemap.xml');
const analyticsConfig = read('../docs/analytics-config.js');
const ldMatch = html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);

test('visible FAQ and FAQPage structured data stay in sync', () => {
  assert.ok(ldMatch, 'JSON-LD block exists');
  const graph = JSON.parse(ldMatch[1]);
  const faqNode = graph['@graph'].find((node) => node['@type'] === 'FAQPage');
  assert.ok(faqNode, 'FAQPage schema exists');
  assert.equal(faqNode.mainEntity.length, faq.length);
  assert.equal((html.match(/<details class="faq-item"/g) || []).length, faq.length);
  faq.forEach((item, index) => {
    assert.equal(faqNode.mainEntity[index].name, item.question);
    assert.equal(faqNode.mainEntity[index].acceptedAnswer.text, item.answer);
    assert.ok(html.includes(item.question), 'visible question: ' + item.question);
    assert.ok(html.includes(item.answer), 'visible answer: ' + item.question);
  });
});

test('platform distinction is present in visible FAQ and product facts', () => {
  assert.ok(faq.some((item) => /difference between the browser viewer and the Windows desktop viewer/i.test(item.question)));
  assert.equal(product.platforms.windows.desktopInstaller, true);
  assert.equal(product.platforms.windows.fileAssociation, true);
  assert.equal(product.platforms.macos.nativeApp, false);
  assert.equal(product.platforms.linux.nativeApp, false);
});

test('analytics is disabled until a real owner endpoint is configured', () => {
  assert.match(html, /analytics-config\.js/);
  assert.match(analyticsConfig, /const endpoint = '';?/);
  assert.doesNotMatch(html, /plausible\.io/);
  assert.doesNotMatch(html, /glb-viewer\.pages\.dev/);
});

test('social preview and search guide URLs resolve inside the published docs folder', () => {
  assert.ok(existsSync(new URL('../docs/social-preview.svg', import.meta.url)));
  for (const path of [
    '../docs/guides/open-glb-online.html',
    '../docs/guides/open-glb-windows.html',
    '../docs/guides/glb-vs-gltf.html'
  ]) assert.ok(existsSync(new URL(path, import.meta.url)));
  assert.match(sitemap, /guides\/open-glb-online\.html/);
  assert.match(sitemap, /guides\/open-glb-windows\.html/);
  assert.match(sitemap, /guides\/glb-vs-gltf\.html/);
});
