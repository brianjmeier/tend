import { beforeAll, expect, test } from 'bun:test';
import type { Locator, Page } from 'playwright-core';
import { DESKTOP, DRAWN, lane, open } from './lane';

// Every overlay the app draws, closed by Esc and by a click outside (row 4 of 12-first-try-feedback).
// Esc gives the focus back to what opened it, and neither leaves the board it is on. Each widget's
// own spec checks the rest of it.

const { browser, url } = lane();
let page: Page;

beforeAll(async () => {
  page = await open(browser(), url('/'), DESKTOP, DRAWN);
  page.setDefaultTimeout(3_000);
});

const crumb = () => page.locator('[aria-current=page]').first().textContent();
const holds = (press: Locator) => press.evaluate((element) => element === document.activeElement);
/** The empty end of the breadcrumb strip: outside every overlay, and no press. */
const outside = () => page.mouse.click(1100, 57);

const home = async () => {
  await page.goto(url('/'));
  await page.locator('[data-region=gardens]').waitFor({ timeout: 60_000 });
};
const payments = async () => {
  await home();
  await page.locator('[data-region=gardens]').getByText('Payments', { exact: true }).click();
  await page.locator('[data-region=plan]').waitFor();
};
const settings = async () => {
  await home();
  await page.locator('[data-own=foot]').click();
  await page.locator('[data-pair-another]').waitFor();
};
const boldFinch = async () => {
  await payments();
  await page.locator('[data-region=plan]').locator('[data-holder]').first().click();
  await page.locator('[data-agent-header]').waitFor();
};

/** One overlay: the board it is on, how to reach that board, what opens it and what it is. */
type Overlay = { on: string; reach: () => Promise<void>; press: () => Locator; overlay: () => Locator; opens: () => Promise<void> };

const jump = () => page.locator('[data-jump]');
const newGarden = () => page.locator('[data-garden-new]').getByRole('button', { name: 'New garden' });
const rowMore = () => page.getByRole('button', { name: 'More for Refund webhook' });
const agentMore = () => page.getByRole('button', { name: 'More for bold-finch' });
const face = () => page.locator('[data-float-face]');
const pairAnother = () => page.locator('[data-pair-another]');
const message = () => page.locator('[data-composer]').getByRole('textbox', { name: 'Message' });

const overlays: Record<string, Overlay> = {
  'the ⌘K palette': { on: 'Home', reach: home, press: jump, overlay: () => page.getByRole('dialog', { name: 'Search' }), opens: () => jump().click() },
  'New garden': { on: 'Home', reach: home, press: newGarden, overlay: () => page.getByRole('dialog', { name: 'New garden' }), opens: () => newGarden().click() },
  "a plan row's menu": { on: 'Payments', reach: payments, press: rowMore, overlay: () => page.getByRole('menu', { name: 'More for Refund webhook' }), opens: () => rowMore().click() },
  "an agent's menu": { on: 'bold-finch', reach: boldFinch, press: agentMore, overlay: () => page.getByRole('menu', { name: 'More for bold-finch' }), opens: () => agentMore().click() },
  'Pair another phone': { on: 'Settings', reach: settings, press: pairAnother, overlay: () => page.getByRole('dialog', { name: 'Pair another phone' }), opens: () => pairAnother().click() },
  'the floating Tendy chat': { on: 'Payments', reach: payments, press: face, overlay: () => page.locator('[data-float-chat][data-open=true]'), opens: () => face().click() },
  "the composer's / menu": { on: 'bold-finch', reach: boldFinch, press: message, overlay: () => page.locator('[data-composer-menu]'), opens: () => message().fill('/') },
  "the composer's @ menu, opened with no key": { on: 'bold-finch', reach: boldFinch, press: message, overlay: () => page.locator('[data-composer-menu]'), opens: () => message().fill('hello @') },
};

/** Closed by a click outside only once item 8 of 05 slice 2 puts them on their primitives. */
const notYetOutside = new Set(['the floating Tendy chat', "the composer's / menu", "the composer's @ menu, opened with no key"]);
test('the composer keeps what is typed into it, a key at a time and all at once', async () => {
  await boldFinch();
  await message().pressSequentially('/co');
  expect(await message().inputValue()).toBe('/co');

  await message().fill('hello @');
  expect(await message().inputValue()).toBe('hello @');
});

for (const [name, { on, reach, press, overlay, opens }] of Object.entries(overlays)) {
  test(`Esc closes ${name}, the focus goes back to what opened it, and the board stays`, async () => {
    await reach();
    await opens();
    await overlay().waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await overlay().waitFor({ state: 'hidden' });

    expect(await holds(press())).toBe(true);
    expect(await crumb()).toBe(on);
  });

  (notYetOutside.has(name) ? test.failing : test)(`a click outside closes ${name}, and the board stays`, async () => {
    await reach();
    await opens();
    await overlay().waitFor({ state: 'visible' });
    await outside();
    await overlay().waitFor({ state: 'hidden' });

    expect(await crumb()).toBe(on);
  });
}
