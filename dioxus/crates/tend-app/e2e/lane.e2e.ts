import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
});

const titles = () => page.locator('[data-region-head] h3').allTextContents();

test('Home draws its regions under their titles', async () => {
  expect(await titles()).toEqual(['Stand-up', 'Code Tendies', 'Gardens', 'Asks']);
});

test.failing('a spec that expects the wrong thing fails', async () => {
  expect(await titles()).toEqual(['Stand-up', 'Code Tendies', 'Gardens', 'Questions']);
});

test("pressing a garden's name opens its board", async () => {
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).click();

  await page.locator('[data-region=plan]').waitFor();
  expect(await page.locator('[aria-current=page]').first().textContent()).toBe('Payments');
});
