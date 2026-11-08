import { afterAll, beforeAll, setDefaultTimeout } from 'bun:test';
import { statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { webkit, type Browser, type Page } from 'playwright-core';

/** Where `bun run bundle` puts the web build: the repository's ignored `.cache/`. */
export const BUNDLE = join(import.meta.dir, '../../../../.cache/tend-app-web/public');

export const DESKTOP = 1280;
export const PHONE = 390;

/** What each window region waits for: the app has drawn a board. */
export const DRAWN = '[data-region]';

setDefaultTimeout(60_000);

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The web build on a free port; a path with no extension, such as `/catalog`, gets the app's page. */
function serve(): ReturnType<typeof Bun.serve> {
  if (!isFile(join(BUNDLE, 'index.html'))) {
    throw new Error(`No web build at ${BUNDLE}. Run \`bun run bundle\` in e2e/ first.`);
  }
  return Bun.serve({
    port: 0,
    fetch: (req) => {
      const path = new URL(req.url).pathname;
      const file = join(BUNDLE, extname(path) ? path : 'index.html');
      return isFile(file) ? new Response(Bun.file(file)) : new Response('Not in the bundle', { status: 404 });
    },
  });
}

/** WebKit and the served web build for one spec file, started before its tests and closed after. */
export function lane(): { browser: () => Browser; url: (path: string) => string } {
  let server: ReturnType<typeof Bun.serve> | undefined;
  let browser: Browser | undefined;
  beforeAll(async () => {
    server = serve();
    browser = await webkit.launch();
  });
  afterAll(async () => {
    await browser?.close();
    server?.stop();
  });
  const started = <T>(it: T | undefined): T => {
    if (it === undefined) throw new Error('The lane starts in beforeAll; read it inside a test.');
    return it;
  };
  return {
    browser: () => started(browser),
    url: (path) => `http://localhost:${started(server).port}${path}`,
  };
}

/** What axe finds wrong inside `scope` on `page`, one line per rule. */
export async function axe(page: Page, scope: string): Promise<{ rule: string; on: string[] }[]> {
  if (!(await page.evaluate(() => 'axe' in window))) {
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  }
  const violations = await page.evaluate(
    async (scope) => (await (window as unknown as { axe: typeof import('axe-core') }).axe.run(scope)).violations,
    scope,
  );
  return violations.map((v) => ({ rule: v.id, on: v.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary}`) }));
}

/** A page `width` wide on `url`, once the app has drawn `ready` and its fonts. */
export async function open(browser: Browser, url: string, width: number, ready: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  await page.goto(url, { timeout: 120_000 });
  await page.locator(ready).first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}
