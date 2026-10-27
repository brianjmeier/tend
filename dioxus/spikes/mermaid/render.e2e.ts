import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { webkit, type Browser, type Page } from '/Users/brianmeier/dev/tend/node_modules/playwright-core/index.mjs';

const root = join(import.meta.dir, '../../../.cache/mermaid-spike');
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;

const html = `<!doctype html><body><script type="module">
import init, { mermaid_svg } from './mermaid_spike.js';
await init();
window.mermaidSvg = mermaid_svg;
window.ready = true;
</script></body>`;

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = new URL(req.url).pathname;
      if (path === '/') return new Response(html, { headers: { 'content-type': 'text/html' } });
      const type = path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return new Response(Bun.file(join(root, path)), { headers: { 'content-type': type } });
    },
  });
  browser = await webkit.launch();
  page = await browser.newPage();
  await page.goto(`http://localhost:${server.port}/`);
  await page.waitForFunction(() => (window as any).ready === true);
});

afterAll(async () => {
  await browser.close();
  server.stop();
});

test('renders a flowchart to SVG in WebKit wasm and the browser lays it out', async () => {
  const result = await page.evaluate(() => {
    const source = 'flowchart LR\n  ask[Ask] --> build[Build] --> review{Review}\n  review -->|ok| land[Land]';
    const t = performance.now();
    const svg = (window as any).mermaidSvg(source);
    const ms = performance.now() - t;
    document.body.innerHTML = svg;
    const box = document.querySelector('svg')!.getBoundingClientRect();
    return { ms, width: box.width, height: box.height, text: document.body.textContent };
  });
  console.log(JSON.stringify({ ms: result.ms, width: result.width, height: result.height }));
  expect(result.text).toContain('Review');
  expect(result.width).toBeGreaterThan(100);
  expect(result.ms).toBeLessThan(100);
});
