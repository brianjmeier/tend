import { beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { AxeResults } from 'axe-core';
import type { Page } from 'playwright-core';
import { DESKTOP, lane, open } from './lane';

const VIEWS: unknown[] = await Bun.file(join(import.meta.dir, '../../tend-wire/fixtures/next/view.json')).json();
const CATALOG = '[data-catalog]';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/catalog'), DESKTOP, CATALOG);
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
});

test('the catalog draws every entry of the view fixtures', async () => {
  const drawn = await page.locator('[data-region=catalog] [data-view=stack]').first().locator(':scope > *').count();

  expect(drawn).toBe(VIEWS.length);
});

// traces: A3 test "axe runs in the WebKit lane over every Show arm rendered from its fixture"
test('axe finds nothing wrong in any catalog entry', async () => {
  const { violations }: AxeResults = await page.evaluate((scope) => (window as unknown as { axe: typeof import('axe-core') }).axe.run(scope), CATALOG);

  expect(violations.map((v) => ({ rule: v.id, help: v.help, on: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
});
