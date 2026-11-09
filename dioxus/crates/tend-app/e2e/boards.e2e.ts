import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import type { Page } from 'playwright-core';
import { PNG } from 'pngjs';
import { DESKTOP, DRAWN, PHONE, lane, open } from './lane';

const BOARDS = join(import.meta.dir, '../../../../backlog/rust-rewrite/design/system');
const SHOTS = join(import.meta.dir, '../../../../.cache/tend-app-e2e');
const BASELINES = join(import.meta.dir, 'boards.json');

/** At or under this share of differing samples, a region matches its board. */
const ON_BOARD = 0.08;
/** How far past its recorded share a region may drift before the lane fails. */
const DRIFT = 0.03;
/** Both shots shrink to one sample per this many pixels a side, so words blur and layout and colour remain. */
const BLOCK = 8;

/** A region's board drawing: inside the `.sp` of `file#section` whose label starts with `label`, the first `pick`. */
type Drawing = { file: string; section: string; label: string; pick: string };

/** A board the fixture opens from Home: the row inside `within` named `name`, pressed. */
type Opens = { within: string; name: string };

/** A region of the fixture: `app` on Home, or on the board `opens` names once it is pressed. */
type Region = { name: string; opens: Opens | null; app: string; desktop: Drawing | null; phone: Drawing | null };

const at = (file: string, section: string, label: string, pick: string): Drawing => ({ file, section, label, pick });
const home = (name: string, desktop: Drawing | null, phone: Drawing | null): Region => ({ name, opens: null, app: `[data-region=${name}]`, desktop, phone });
const payments = (name: string, desktop: Drawing | null, phone: Drawing | null): Region => ({
  ...home(name, desktop, phone),
  opens: { within: '[data-region=gardens]', name: 'Payments' },
});
const upkeep = (name: string, desktop: Drawing | null, phone: Drawing | null): Region => ({
  ...home(name, desktop, phone),
  opens: { within: '[data-tendy-row=upkeep]', name: 'Upkeep' },
});

const STANDUP = home('standup', at('13-gardens.html', 'stand-up', 'Morning', '.reg'), at('13-gardens.html', 'stand-up', 'Phone', '.reg'));
const ASKS_BOARD = at('12-asks.html', 'asks-region', 'The whole region', '.reg');

const REGIONS: Region[] = [
  { name: 'top-bar', opens: null, app: '[data-tab-bar]', desktop: at('10-shell.html', 'top-bar', 'Tend-wide outage', '.bar'), phone: null },
  STANDUP,
  home('code-tendies', at('14-code-tendy.html', 'code-row', 'Amber, stalled, stopped', '.reg'), at('14-code-tendy.html', 'code-row', 'Phone', '.reg')),
  home('gardens', null, at('13-gardens.html', 'garden-card', 'Phone', '.reg')),
  home('asks', ASKS_BOARD, at('12-asks.html', 'asks-region', 'Phone', '.reg')),
  home('settings', at('05-forms-settings.html', 'health-foot', "Something's wrong", '.foot-band'), null),
  payments('goal', at('13-gardens.html', 'goal', 'With an end', '.reg'), null),
  payments('plan', at('13-gardens.html', 'plan-grid', 'Desktop, all cell states', '.planwrap'), at('13-gardens.html', 'plan-grid', 'Phone: one row per ticket', '.reg')),
  payments('roster', at('13-gardens.html', 'scarves', 'Its agents', '.reg'), at('13-gardens.html', 'scarves', 'Phone', '.reg')),
  upkeep('reports', at('14-code-tendy.html', 'what-a-board-adds', 'Reports, on', '.reg'), at('14-code-tendy.html', 'what-a-board-adds', 'Reports, on', '.reg')),
];

const { browser, url } = lane();
let boards: Page | undefined;
const baselines: Record<string, number> = JSON.parse(readFileSync(BASELINES, 'utf8'));
const measured: Record<string, number> = {};

beforeAll(() => mkdirSync(SHOTS, { recursive: true }));

/** `RECORD_BOARDS=1` only tightens: a region keeps its recorded share unless it moved nearer its board. */
afterAll(() => {
  if (!process.env.RECORD_BOARDS) return;
  const kept = Object.fromEntries(Object.entries(measured).map(([key, share]) => [key, Math.min(share, baselines[key] ?? share)]));
  writeFileSync(BASELINES, `${JSON.stringify({ ...baselines, ...kept }, null, 2)}\n`);
});

/** `png` shrunk to `width` by `height`, each pixel the mean of the block it stands for. */
function shrink(png: PNG, width: number, height: number): PNG {
  const out = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      let n = 0;
      for (let sy = Math.floor((y * png.height) / height); sy < Math.floor(((y + 1) * png.height) / height); sy++) {
        for (let sx = Math.floor((x * png.width) / width); sx < Math.floor(((x + 1) * png.width) / width); sx++) {
          const i = (sy * png.width + sx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += png.data[i + c];
          n++;
        }
      }
      const o = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) out.data[o + c] = n ? Math.round(sum[c] / n) : 0;
    }
  }
  return out;
}

/**
 * The share of samples that differ over the top both shots have. The board's words are not the
 * fixture's, so how long a region runs is not judged; its head, surfaces and rows are.
 */
function differs(app: PNG, board: PNG, diff: string): number {
  const width = Math.max(1, Math.round(app.width / BLOCK));
  const height = Math.max(1, Math.round(Math.min(app.height, board.height) / BLOCK));
  const top = (png: PNG) => shrink(png, width, Math.max(height, Math.round(png.height / BLOCK))).data.subarray(0, width * height * 4);
  const out = new PNG({ width, height });
  const differing = pixelmatch(top(app), top(board), out.data, width, height, { threshold: 0.1 });
  writeFileSync(diff, PNG.sync.write(out));
  return differing / (width * height);
}

/** The region in the app, and how wide it stands. */
async function appShot(page: Page, selector: string): Promise<[Buffer, number]> {
  const element = page.locator(selector);
  await element.waitFor();
  const box = await element.boundingBox();
  return [await element.screenshot({ style: '[data-float] { visibility: hidden; }' }), Math.round(box?.width ?? 0)];
}

/** The board's drawing, laid out `width` wide as the app's region stands. */
async function boardShot(drawing: Drawing, width: number): Promise<Buffer> {
  boards ??= await browser().newPage();
  const page = boards;
  await page.setViewportSize({ width: width + 400, height: 900 });
  await page.goto(`file://${join(BOARDS, drawing.file)}?show=light`);
  await page.evaluate(() => document.fonts.ready);
  const sp = page.locator(`#${drawing.section} .sp`).filter({ has: page.locator(`.sp-l:text-matches("^${drawing.label}")`) });
  const element = sp.first().locator(drawing.pick).first();
  await element.evaluate((el: HTMLElement, width) => Object.assign(el.style, { width: `${width}px`, maxWidth: 'none' }), width);
  return element.screenshot({ style: '.sys-top { visibility: hidden; }' });
}

/** One page per width and board, reused by every region drawn there. */
const pages = new Map<string, Promise<Page>>();

function appPage(width: number, opens: Opens | null): Promise<Page> {
  const key = `${width}/${opens?.name ?? 'Home'}`;
  const page =
    pages.get(key) ??
    open(browser(), url('/'), width, DRAWN).then(async (page) => {
      if (opens) await page.locator(opens.within).getByText(opens.name, { exact: true }).first().click();
      return page;
    });
  pages.set(key, page);
  return page;
}

/** How far `region` at `width` stands from `drawing`; the shots and the diff are kept under `key`. */
async function measure(key: string, width: number, region: Region, drawing: Drawing): Promise<number> {
  const [shot, wide] = await appShot(await appPage(width, region.opens), region.app);
  const board = await boardShot(drawing, wide);
  writeFileSync(join(SHOTS, `${key}.app.png`), shot);
  writeFileSync(join(SHOTS, `${key}.board.png`), board);
  return differs(PNG.sync.read(shot), PNG.sync.read(board), join(SHOTS, `${key}.diff.png`));
}

for (const width of [DESKTOP, PHONE]) {
  for (const region of REGIONS) {
    const key = `${region.name}@${width}`;
    const drawing = width === DESKTOP ? region.desktop : region.phone;
    if (!drawing) continue;
    test(`${key} stays as near its board as it was`, async () => {
      const share = await measure(key, width, region, drawing);
      measured[key] = Number(share.toFixed(3));

      expect(share).toBeLessThanOrEqual(Math.max(ON_BOARD, baselines[key] ?? ON_BOARD) + DRIFT);
    });
  }
}

test.failing("the stand-up set against the asks region's board is off it", async () => {
  expect(await measure('standup-on-asks@1280', DESKTOP, STANDUP, ASKS_BOARD)).toBeLessThanOrEqual(ON_BOARD);
});
