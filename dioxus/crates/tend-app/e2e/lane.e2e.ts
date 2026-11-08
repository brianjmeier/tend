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

test("a code Tendy's ask shows its context whole under its question, line breaks kept", async () => {
  const card = page.locator('[data-region=asks] [data-ask-shape=code]').first();
  const context = card.locator('[data-context]');

  expect(await context.innerText()).toBe("The refund webhook's checks never finished at its last three heads.\nIts builder rested since.");
  expect(await context.evaluate((p) => getComputedStyle(p).whiteSpace)).toBe('pre-line');
  const [question, shown] = await Promise.all([card.locator('[data-question-title]').boundingBox(), context.boundingBox()]);
  expect(shown!.y).toBeGreaterThan(question!.y);
});

test("pressing a garden's name opens its board", async () => {
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).click();

  await page.locator('[data-region=plan]').waitFor();
  expect(await page.locator('[aria-current=page]').first().textContent()).toBe('Payments');
});
