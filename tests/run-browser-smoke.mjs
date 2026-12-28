import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.wasm', 'application/wasm'],
  ['.glb', 'model/gltf-binary'], ['.png', 'image/png'], ['.svg', 'image/svg+xml']
]);

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    // The real desktop launcher owns this heartbeat route. The static browser
    // harness has no launcher process, so answer it locally instead of logging
    // an expected 404 as a viewer console failure.
    if (url.pathname === '/__heartbeat') {
      response.writeHead(204);
      response.end();
      return;
    }
    const pathname = decodeURIComponent(url.pathname === '/' ? '/viewer.html' : url.pathname);
    const file = path.resolve(root, '.' + pathname);
    if (file !== root && !file.startsWith(root + path.sep)) {
      response.writeHead(403); response.end('Forbidden'); return;
    }
    const bytes = await fs.readFile(file);
    response.writeHead(200, {
      'Content-Type': mime.get(path.extname(file).toLowerCase()) || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(bytes);
  } catch {
    response.writeHead(404); response.end('Not found');
  }
});

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox']
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', async message => {
    if (message.type() === 'error') {
      const frameUrl = message.location()?.url || 'unknown frame';
      pageErrors.push('console error in ' + frameUrl + ': ' + message.text());
    }
    if (message.text().includes('Meshopt export:')) {
      try { console.log('Meshopt export stats:', await message.args()[1].jsonValue()); } catch {}
    }
  });
  await page.goto(`http://127.0.0.1:${address.port}/tests/browser/scene-editor-smoke.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => ['passed', 'failed'].includes(document.body.dataset.testStatus),
    null,
    { timeout: 120000 }
  );
  const results = await page.locator('#results li').allTextContents();
  const failures = results.filter(result => result.includes('FAIL'));
  console.log(results.join('\n'));
  if (pageErrors.length) throw new Error('Browser page errors: ' + pageErrors.join(' | '));
  if (failures.length) throw new Error('Browser smoke failures: ' + failures.join(' | '));
  console.log('Browser scene-editor smoke tests passed.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
