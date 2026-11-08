import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, axe, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(5_000);
});

const jump = () => page.locator('[data-jump]');
const palette = () => page.getByRole('dialog', { name: 'Search' });
const search = () => palette().getByRole('combobox');
const focused = () => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) ?? '');
const opened = async () => {
  await jump().click();
  await palette().waitFor({ state: 'visible' });
};

test('the jump press opens the palette with the focus in its search', async () => {
  await opened();

  expect(await search().evaluate((field) => field === document.activeElement)).toBe(true);
  expect(await search().getAttribute('aria-expanded')).toBe('true');
  expect(await search().getAttribute('aria-controls')).toBe(await palette().getByRole('listbox').getAttribute('id'));
  expect(await axe(page, '[data-modal=palette]')).toEqual([]);
});

test('Tab stays inside the palette', async () => {
  for (let at = 0; at < 12; at += 1) await page.keyboard.press('Tab');

  expect(await palette().evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  await search().focus();
});

test('Esc closes the palette and the focus goes back to the jump press', async () => {
  await page.keyboard.press('Escape');
  await palette().waitFor({ state: 'detached' });

  expect(await jump().evaluate((press) => press === document.activeElement), await focused()).toBe(true);
});

test('a click outside closes the palette', async () => {
  await opened();
  await page.mouse.click(8, 880);

  await palette().waitFor({ state: 'detached' });
});

test('Enter on the jump press opens the palette and chooses nothing in it', async () => {
  const before = await page.locator('[aria-current=page]').first().textContent();
  await jump().focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(120);
  await page.keyboard.up('Enter');
  await palette().waitFor({ state: 'visible' });
  await page.waitForTimeout(120);

  expect(await palette().isVisible()).toBe(true);
  expect(await page.locator('[aria-current=page]').first().textContent()).toBe(before);
});

test('until the arrows move, the first result shows as the one Enter does', async () => {
  const shade = (at: number) => palette().getByRole('option').nth(at).evaluate((option) => getComputedStyle(option).backgroundColor);
  const plain = await shade(1);

  expect(await shade(0)).not.toBe(plain);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await shade(0)).toBe(plain);
  expect(await shade(1)).not.toBe(plain);
});

test('the jump press, pressed while the palette is open, leaves it open', async () => {
  await jump().click();
  await page.waitForTimeout(200);

  expect(await palette().isVisible()).toBe(true);
  await page.keyboard.press('Escape');
  await palette().waitFor({ state: 'detached' });
});

test('typing narrows the results, arrows move the highlight and Enter opens it', async () => {
  await opened();
  await page.keyboard.type('Payments');
  const first = palette().getByRole('option').first();
  await page.keyboard.press('ArrowDown');

  expect(await search().getAttribute('aria-activedescendant')).toBe(await first.getAttribute('id'));
  expect(await first.getAttribute('data-highlighted')).toBe('true');
  expect(await first.textContent()).toContain('Payments');

  await page.keyboard.press('Enter');
  await palette().waitFor({ state: 'detached' });
  await page.locator('[data-region=plan]').waitFor();
  expect(await page.locator('[aria-current=page]').first().textContent()).toBe('Payments');
});
