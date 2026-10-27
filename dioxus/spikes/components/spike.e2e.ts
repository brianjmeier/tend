import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { webkit, type Browser, type Page } from '/Users/brianmeier/dev/tend/node_modules/playwright-core/index.mjs';

const root = join(import.meta.dir, '../../../.cache/rust-ui-spike-web/public');
let server: ReturnType<typeof Bun.serve>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = new URL(req.url).pathname;
      return new Response(Bun.file(join(root, path === '/' ? 'index.html' : path)));
    },
  });
  browser = await webkit.launch();
  page = await browser.newPage();
  await page.goto(`http://localhost:${server.port}/`);
  await page.getByRole('button', { name: 'Open dialog' }).waitFor();
});

afterAll(async () => {
  await browser.close();
  server.stop();
});

test('dialog takes focus, closes on Escape and gives focus back', async () => {
  const opener = page.getByRole('button', { name: 'Open dialog' });
  await opener.focus();
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Spike dialog' });
  await dialog.waitFor();
  expect(await dialog.evaluate((el: Element) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  expect(await opener.evaluate((el: Element) => el === document.activeElement)).toBe(true);
});

test('dialog keeps Tab inside while open', async () => {
  await page.getByRole('button', { name: 'Open dialog' }).click();
  const dialog = page.getByRole('dialog', { name: 'Spike dialog' });
  await dialog.waitFor();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el: Element) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
});

test('combobox filters, moves with arrows and picks with Enter', async () => {
  const input = page.getByRole('combobox', { name: 'Station' });
  await input.click();
  await input.fill('pa');
  const options = page.getByRole('option');
  await expect(options.allTextContents()).resolves.toEqual(['Pantry']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#picked').textContent()).resolves.toBe('Pantry');
});

test('combobox exposes its listbox relationship', async () => {
  const input = page.getByRole('combobox', { name: 'Station' });
  await input.fill('');
  await input.click();
  const controls = await input.getAttribute('aria-controls');
  expect(controls).toBeTruthy();
  await expect(page.locator(`#${controls}`).getAttribute('role')).resolves.toBe('listbox');
  expect(await input.getAttribute('aria-expanded')).toBe('true');
});
