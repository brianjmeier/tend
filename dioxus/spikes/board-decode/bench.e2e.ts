import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { webkit, type Browser, type Page } from '/Users/brianmeier/dev/tend/node_modules/playwright-core/index.mjs';

const root = join(import.meta.dir, '../../../.cache/board-decode-spike');
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;

const page_html = `<!doctype html><script type="module">
import init, { decode_shape_count, decode_value, decode_ignored, cross_only, decode_bytes_ignored } from './board_decode_spike.js';
await init();
window.decodeShapeCount = decode_shape_count;
window.decodeValue = decode_value;
window.decodeIgnored = decode_ignored;
window.crossOnly = cross_only;
window.decodeBytesIgnored = decode_bytes_ignored;
window.ready = true;
</script>`;

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = new URL(req.url).pathname;
      if (path === '/') return new Response(page_html, { headers: { 'content-type': 'text/html' } });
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

test('decodes a snapshot holding a full 500-shape board within one frame', async () => {
  const result = await page.evaluate(() => {
    const kinds = ['rect', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'path', 'html', 'mermaid'];
    const shape = (i: number) => {
      const kind = kinds[i % kinds.length];
      const at = { x: i * 3, y: i * 5, w: 160, h: 90 };
      switch (kind) {
        case 'text': return { id: `s${i}`, kind, x: at.x, y: at.y, text: 'a label '.repeat(8) };
        case 'arrow': return { id: `s${i}`, kind, from: { shape: `s${i - 1}` }, to: { x: 4, y: 9 }, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], text: 'next' };
        case 'line': return { id: `s${i}`, kind, from: { x: 1, y: 2 }, to: { shape: `s${i - 2}` } };
        case 'path': return { id: `s${i}`, kind, points: Array.from({ length: 40 }, (_, p) => ({ x: p, y: p * 2 })) };
        case 'html': return { id: `s${i}`, kind, ...at, html: '<p>page body</p>'.repeat(80) };
        case 'mermaid': return { id: `s${i}`, kind, ...at, source: 'flowchart LR\n  A --> B\n'.repeat(10) };
        default: return { id: `s${i}`, kind, ...at, text: 'card text '.repeat(6) };
      }
    };
    const board = (n: number) => ({ shapes: Array.from({ length: n }, (_, i) => shape(i)) });
    const sessions = Array.from({ length: 12 }, (_, i) => ({
      id: `session-${i}`, callsign: `calm-otter-${i}`, displayName: `Session ${i}`,
      boards: i === 0 ? { main: board(500) } : { main: board(40) },
    }));
    const frame = JSON.stringify({ sessions });
    const bytes = new TextEncoder().encode(frame);
    const timed = (f: () => unknown) => {
      const runs: number[] = [];
      for (let r = 0; r < 40; r++) { const t = performance.now(); f(); runs.push(performance.now() - t); }
      runs.sort((a, b) => a - b);
      return { median: runs[20], p95: runs[38] };
    };
    const coldCross = timed(() => (window as any).crossOnly(frame));
    const count = (window as any).decodeShapeCount(bytes);
    return {
      coldCross,
      bytes: frame.length,
      count,
      wasm: timed(() => (window as any).decodeShapeCount(bytes)),
      wasmValue: timed(() => (window as any).decodeValue(frame)),
      wasmIgnored: timed(() => (window as any).decodeIgnored(frame)),
      crossOnly: timed(() => (window as any).crossOnly(frame)),
      bytesIgnored: timed(() => (window as any).decodeBytesIgnored(bytes)),
      jsonParse: timed(() => JSON.parse(frame)),
    };
  });
  console.log(JSON.stringify(result));
  expect(result.count).toBe(500 + 11 * 40);
  expect(result.wasm.median).toBeLessThan(16);
});
