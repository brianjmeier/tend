import { join } from 'node:path';
import { webkit } from 'playwright-core';
import { DESKTOP, PHONE, open } from './lane';

const [url, out = join(import.meta.dir, '../../../../.cache/look')] = process.argv.slice(2);
if (!url) throw new Error('Usage: bun look.ts <url of dx serve> [shot path prefix]');

const browser = await webkit.launch();
const page = await open(browser, url, DESKTOP, '[data-region], [data-catalog]');
for (const width of [DESKTOP, PHONE]) {
  await page.setViewportSize({ width, height: 900 });
  const path = `${out}-${width}.png`;
  await page.screenshot({ path, fullPage: true });
  console.log(path);
}
await browser.close();
