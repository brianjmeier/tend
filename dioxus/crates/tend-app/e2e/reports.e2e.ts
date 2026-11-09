import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, axe, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

const REPORTS = '[data-own=reports]';

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(5_000);
  await page.locator('[data-tendy-row=upkeep]').getByText('Upkeep', { exact: true }).click();
  await page.locator(REPORTS).waitFor();
});

test("Upkeep's board heads a Reports region beside its log groups", async () => {
  const heads = await page.locator('[data-region] h3').allTextContents();

  expect(heads).toContain('Reports');
  expect(heads).toContain('Log groups');
});

test('each report reads by machine, newest first, with its build and how often it was filed', async () => {
  const rows = page.locator(`${REPORTS} [data-report]`);

  expect(await rows.locator('[data-report-head]').allTextContents()).toEqual(['#12 · Tabs flicker when a pane resizes', '#11 · A far ask did not answer']);
  expect(await rows.first().locator('[data-report-filed]').textContent()).toBe('local · build 0.4.1 · filed 3 times');
  expect(await rows.first().locator('code').textContent()).toBe('ResizeObserver loop completed with undelivered notifications');
  expect(await rows.nth(1).locator('code').count()).toBe(0);
});

test('a machine that did not answer is said once, under the rows', async () => {
  expect(await page.locator(`${REPORTS} [data-report-unread]`).allTextContents()).toEqual(['devbox did not answer: unreachable since 08:40']);
});

test('axe finds nothing wrong in the Reports region', async () => {
  expect(await axe(page, REPORTS)).toEqual([]);
});
