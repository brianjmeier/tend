import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { webkit, type Browser, type Page } from '/Users/brianmeier/dev/tend/node_modules/playwright-core/index.mjs';

// Needs `dx serve --port 8765` running in this directory.
const source = join(import.meta.dir, 'src/main.rs');
const original = readFileSync(source, 'utf8');
let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await webkit.launch();
  page = await browser.newPage();
  await page.goto('http://localhost:8765/');
  await page.getByRole('button', { name: 'Open dialog' }).waitFor({ timeout: 60_000 });
  await page.evaluate(() => ((window as any).loadedOnce = true));
});

afterAll(async () => {
  writeFileSync(source, original);
  await browser.close();
});

const stillSamePage = () => page.evaluate(() => (window as any).loadedOnce === true);

test('markup edits apply without reloading the page', async () => {
  const t = performance.now();
  writeFileSync(source, original.replace('"Open dialog"', '"Open the dialog"'));
  await page.getByRole('button', { name: 'Open the dialog' }).waitFor({ timeout: 60_000 });
  console.log(JSON.stringify({ markupMs: Math.round(performance.now() - t) }));
  expect(await stillSamePage()).toBe(true);
});

test('Rust edits rebuild and reload the page', async () => {
  const t = performance.now();
  writeFileSync(source, original.replace('"Open dialog"', '"Open the dialog"').replace('"Workers"', '"Sprouts"'));
  const input = page.getByRole('combobox', { name: 'Station' });
  for (let i = 0; i < 240; i++) {
    await input.fill('spr').catch(() => {});
    if ((await page.getByRole('option').allTextContents().catch(() => [])).join() === 'Sprouts') break;
    await page.waitForTimeout(500);
  }
  console.log(JSON.stringify({ rustMs: Math.round(performance.now() - t), samePage: await stillSamePage() }));
  expect(await page.getByRole('option').allTextContents()).toEqual(['Sprouts']);
});
