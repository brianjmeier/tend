import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { webkit, type Browser, type Page } from '/Users/brianmeier/dev/tend/node_modules/playwright-core/index.mjs';

const root = join(import.meta.dir, '../../../.cache/term-spike-web/public');
const lines = 40_000;
const stream = new TextEncoder().encode(
  Array.from({ length: lines }, (_, i) =>
    `\x1b[${31 + (i % 7)}m[${String(i).padStart(6, '0')}]\x1b[0m compiling crate-${i} \x1b[1mok\x1b[0m in ${i % 900}ms\r\n`,
  ).join(''),
);
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = new URL(req.url).pathname;
      if (path === '/stream.bin') return new Response(stream);
      return new Response(Bun.file(join(root, path === '/' ? 'index.html' : path)));
    },
  });
  browser = await webkit.launch();
  page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  await page.goto(`http://localhost:${server.port}/`);
});

afterAll(async () => {
  await browser.close();
  server.stop();
});

test('drains a 2.6 MB coloured log into the view and shows its tail', async () => {
  await page.locator('#drained').filter({ hasText: /\d/ }).waitFor({ timeout: 60_000 });
  const [bytes, ms] = (await page.locator('#drained').textContent())!.split(' ').map(Number);
  console.log(JSON.stringify({ bytes, ms, mbPerSecond: bytes / 1_048_576 / (ms / 1000) }));
  expect(bytes).toBe(stream.length);
  await expect(page.locator('#term').innerText()).resolves.toContain(`[0${lines - 1}] compiling crate-${lines - 1} ok`);
  expect(bytes / 1_048_576 / (ms / 1000)).toBeGreaterThan(5);
});

test('reports a cell grid sized from its container', async () => {
  const [cols, rows] = (await page.locator('#size').textContent())!.split('x').map(Number);
  expect(cols).toBeGreaterThan(80);
  expect(rows).toBeGreaterThan(20);
});

test('keeps the DOM bounded to the visible rows', async () => {
  const text = await page.locator('#term').innerText();
  expect(text.split('\n').filter((l: string) => l.includes('compiling')).length).toBeLessThan(200);
});

test('double-click selects a word and reports it', async () => {
  const run = page.locator('#term .dxterm-run', { hasText: `crate-${lines - 1}` }).last();
  const box = (await run.boundingBox())!;
  const cells = Number(await run.getAttribute('data-cells'));
  const offset = (await run.innerText()).indexOf('compiling');
  await page.mouse.dblclick(box.x + (offset + 3.5) * (box.width / cells), box.y + box.height / 2);
  await expect(page.locator('#selected').textContent()).resolves.toBe('compiling');
});
