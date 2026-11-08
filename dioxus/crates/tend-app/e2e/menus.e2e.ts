import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, axe, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(5_000);
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).click();
  await page.locator('[data-region=plan]').waitFor();
});

const rowMore = () => page.locator('[data-region=plan]').getByRole('button', { name: 'More for Refund webhook' });
const rowMenu = () => page.getByRole('menu', { name: 'More for Refund webhook' });
const agentMore = () => page.locator('[data-agent-header]').getByRole('button', { name: 'More for bold-finch' });
const agentMenu = () => page.getByRole('menu', { name: 'More for bold-finch' });
const holds = (press: () => ReturnType<Page['locator']>) => press().evaluate((element) => element === document.activeElement);
const crumb = () => page.locator('[aria-current=page]').first().textContent();
const gridStop = () => page.locator('[role=gridcell][tabindex="0"]').evaluate((cell) => [...document.querySelectorAll('[role=gridcell]')].indexOf(cell));

test("a plan row's ⋯ is a menu button, and a press opens its menu of menu items", async () => {
  expect(await rowMore().getAttribute('aria-haspopup')).toBe('menu');
  expect(await rowMore().getAttribute('aria-expanded')).toBe('false');
  await rowMore().click();
  await rowMenu().waitFor({ state: 'visible' });

  expect(await rowMore().getAttribute('aria-expanded')).toBe('true');
  expect(await rowMenu().getByRole('menuitem').allTextContents()).toEqual(['Auto merge on acme/pay#418']);
  expect(await axe(page, '[data-row-menu]')).toEqual([]);
});

test('the arrows walk the row menu and nothing under it, and Esc closes it with the focus back on its ⋯ and the board open', async () => {
  const stop = await gridStop();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  expect(await rowMenu().getByRole('menuitem').first().evaluate((item) => item === document.activeElement)).toBe(true);
  await page.keyboard.press('Escape');
  await rowMenu().waitFor({ state: 'detached' });

  expect(await holds(rowMore)).toBe(true);
  expect(await crumb()).toBe('Payments');
  expect(await gridStop()).toBe(stop);
});

test('ArrowDown on the closed ⋯ opens its menu', async () => {
  await page.keyboard.press('ArrowDown');

  await rowMenu().waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await rowMenu().waitFor({ state: 'detached' });
});

test('Esc closes the row menu while the focus is still on its ⋯', async () => {
  await rowMore().click();
  await rowMenu().waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await rowMenu().waitFor({ state: 'detached' });

  expect(await holds(rowMore)).toBe(true);
  expect(await crumb()).toBe('Payments');
});

test('a click outside closes the row menu', async () => {
  await rowMore().click();
  await rowMenu().waitFor({ state: 'visible' });
  await page.mouse.click(8, 400);

  await rowMenu().waitFor({ state: 'detached' });
});

test("Enter on a row menu's item runs its press, which answers in the daemon's words under the row, and the focus goes back to the ⋯", async () => {
  await rowMore().focus();
  const before = await rowMore().boundingBox();
  await page.keyboard.press('Enter');
  await rowMenu().waitFor({ state: 'visible' });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await rowMenu().waitFor({ state: 'detached' });

  expect(await page.locator('[data-region=plan]').getByRole('alert').textContent()).toBe('This board is the fixture; no daemon runs behind it.');
  expect(await holds(rowMore)).toBe(true);
  const after = await rowMore().boundingBox();
  expect(after?.x).toBe(before?.x);
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2);
});

test("an agent's ⋯ opens its menu: its life, Rename, its scarf and its pin as choices, and End", async () => {
  await page.locator('[data-region=plan]').locator('[data-holder]').first().click();
  await agentMore().waitFor();
  expect(await agentMore().getAttribute('aria-haspopup')).toBe('menu');
  await agentMore().click();
  await agentMenu().waitFor({ state: 'visible' });

  expect(await agentMenu().getByRole('menuitem').allTextContents()).toEqual(['Rest', 'Restart now', 'Rename', 'End']);
  const pins = agentMenu().getByRole('group', { name: 'Pin' }).getByRole('menuitemradio');
  expect(await pins.evaluateAll((items) => items.map((item) => [item.textContent, item.getAttribute('aria-checked')]))).toEqual([
    ['Not pinned', 'true'],
    ['claude-code', 'false'],
  ]);
  expect(await axe(page, '[data-agent-presses]')).toEqual([]);
});

test('arrows walk the agent menu, and Esc closes it without leaving the board', async () => {
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await agentMenu().getByRole('menuitem', { name: 'Restart now' }).evaluate((item) => item === document.activeElement)).toBe(true);
  await page.keyboard.press('ArrowUp');
  expect(await agentMenu().getByRole('menuitem', { name: 'Rest', exact: true }).evaluate((item) => item === document.activeElement)).toBe(true);
  await page.keyboard.press('Escape');
  await agentMenu().waitFor({ state: 'detached' });

  expect(await holds(agentMore)).toBe(true);
  expect(await crumb()).toBe('bold-finch');
});

test('Rename from the agent menu opens the name field', async () => {
  await agentMore().click();
  await agentMenu().getByRole('menuitem', { name: 'Rename' }).click();

  const name = page.locator('[data-rename]').getByRole('textbox', { name: 'Name' });
  await name.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Name');
  expect(await agentMenu().count()).toBe(0);
});
