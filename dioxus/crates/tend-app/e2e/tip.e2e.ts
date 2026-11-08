import { beforeAll, expect, test } from 'bun:test';
import type { Page } from 'playwright-core';
import { DESKTOP, DRAWN, axe, lane, open } from './lane';

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(5_000);
});

const split = () => page.locator('[data-tab-bar] button[aria-label="Split this pane"]');
const home = () => page.locator('[data-tab-bar] [role=tab]', { hasText: 'Home' });
const tip = () => page.getByRole('tooltip');
const away = async () => {
  await page.mouse.move(640, 600);
  await tip().waitFor({ state: 'detached' });
};

test("a press's tip shows its name and keys under it after a rest, and goes when the pointer leaves", async () => {
  await split().hover();
  await tip().waitFor({ state: 'visible' });

  expect(await tip().textContent()).toBe('Split this pane⌘\\');
  const [under, press] = [await tip().boundingBox(), await split().boundingBox()];
  expect(under!.y).toBeGreaterThanOrEqual(press!.y + press!.height);
  expect(under!.x + under!.width).toBeLessThanOrEqual(DESKTOP);
  expect(await split().getAttribute('aria-describedby')).toBe(await tip().getAttribute('id'));
  expect(await axe(page, '[data-tab-bar]')).toEqual([]);

  await away();
});

test('a press shows its tip on focus, Esc hides it and the focus stays on the press', async () => {
  await split().focus();
  await tip().waitFor({ state: 'visible' });

  await page.keyboard.press('Escape');
  await tip().waitFor({ state: 'detached' });
  expect(await split().evaluate((press) => press === document.activeElement)).toBe(true);

  await split().blur();
});

test('focus moving on takes the tip with it', async () => {
  await split().focus();
  await tip().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  await page.waitForFunction(() => document.querySelector('[role=tooltip]')?.textContent !== 'Split this pane⌘\\');
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
});

test('pressing hides the tip', async () => {
  await split().hover();
  await tip().waitFor({ state: 'visible' });

  await split().dispatchEvent('pointerdown');
  await tip().waitFor({ state: 'detached' });
  await page.mouse.move(640, 600);
});

test('a press whose words already say its name has no tip', async () => {
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).first().hover();
  await page.waitForTimeout(700);

  expect(await tip().count()).toBe(0);
  await page.mouse.move(640, 600);
});

test("a face inside a press shows one tip, its own, outside the press's box", async () => {
  const face = page.locator('[data-float-face]').first();
  await face.hover();
  await tip().waitFor({ state: 'visible' });

  expect(await tip().count()).toBe(1);
  const [shown, press] = [await tip().boundingBox(), await face.boundingBox()];
  expect(shown!.width).toBeGreaterThan(press!.width);
  await away();
});

test('a tap shows no tip', async () => {
  const phone = await browser().newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto(url('/'));
  await phone.locator(DRAWN).first().waitFor({ timeout: 120_000 });
  await phone.locator('[data-face]:visible').first().tap();
  await phone.waitForTimeout(900);

  expect(await phone.getByRole('tooltip').count()).toBe(0);
  await phone.close();
});

test("a split pane's head keeps room for its close press", async () => {
  await split().click();
  await page.locator('[data-pane-close]').first().waitFor();

  const room = await page.locator('[data-pane-head]').first().evaluate((head) => getComputedStyle(head).paddingRight);
  expect(room).toBe('28px');
  await page.locator('[data-pane-close]').last().click();
  await page.mouse.move(640, 600);
});

test('a tab shows its name as its tip only once the name is cut', async () => {
  await home().hover();
  await page.waitForTimeout(700);
  expect(await tip().count()).toBe(0);
  await page.mouse.move(640, 600);

  await page.addStyleTag({ content: '[data-tab] [role=tab] { max-width: 30px !important }' });
  await home().hover();
  await tip().waitFor({ state: 'visible' });
  expect(await tip().textContent()).toBe('Home');
  await away();
});
