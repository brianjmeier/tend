import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, axe, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(5_000);
});

const newGarden = () => page.locator('[data-garden-new]').getByRole('button', { name: 'New garden' });
const gardenDialog = () => page.getByRole('dialog', { name: 'New garden' });
const deleteGarden = () => page.locator('[data-own=goal]').getByRole('button', { name: 'Delete garden' });
const deleteDialog = () => page.getByRole('alertdialog', { name: 'Delete Payments?' });
const holds = (press: () => ReturnType<Page['locator']>) => press().evaluate((element) => element === document.activeElement);

test('New garden opens a dialog with the focus on its name, and axe finds nothing', async () => {
  await newGarden().click();
  await gardenDialog().waitFor({ state: 'visible' });

  expect(await gardenDialog().getByRole('textbox').first().evaluate((field) => field === document.activeElement)).toBe(true);
  expect(await axe(page, '[data-modal=dialog]')).toEqual([]);
});

test('Tab and Shift+Tab stay inside the New garden dialog', async () => {
  for (let at = 0; at < 20; at += 1) await page.keyboard.press('Tab');
  expect(await gardenDialog().evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  for (let at = 0; at < 20; at += 1) await page.keyboard.press('Shift+Tab');

  expect(await gardenDialog().evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
});

test('Esc closes it and the focus goes back to New garden', async () => {
  await page.keyboard.press('Escape');
  await gardenDialog().waitFor({ state: 'detached' });

  expect(await holds(newGarden)).toBe(true);
});

test('a click on the scrim closes it, and so does Cancel', async () => {
  await newGarden().click();
  await gardenDialog().waitFor({ state: 'visible' });
  await page.mouse.click(8, 8);
  await gardenDialog().waitFor({ state: 'detached' });

  await newGarden().click();
  await gardenDialog().getByRole('button', { name: 'Cancel' }).click();
  await gardenDialog().waitFor({ state: 'detached' });
  expect(await holds(newGarden)).toBe(true);
});

test('Delete garden asks first, saying what goes, with the focus on Keep it, and a click outside does not answer it', async () => {
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).click();
  await deleteGarden().click();
  await deleteDialog().waitFor({ state: 'visible' });

  expect(await deleteDialog().getByRole('button', { name: 'Keep it' }).evaluate((press) => press === document.activeElement)).toBe(true);
  const said = await deleteDialog().evaluate((dialog) => document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent);
  expect(said).toBe('Its plan and notes go. Its PRs stay on the code host.');
  expect(await axe(page, '[data-modal=dialog]')).toEqual([]);
  await page.mouse.click(8, 8);
  await page.waitForTimeout(200);
  expect(await deleteDialog().isVisible()).toBe(true);
});

test('Esc keeps the garden and the focus goes back to Delete garden', async () => {
  await page.keyboard.press('Escape');
  await deleteDialog().waitFor({ state: 'detached' });

  expect(await holds(deleteGarden)).toBe(true);
  expect(await page.locator('[data-own=goal]').isVisible()).toBe(true);
});
