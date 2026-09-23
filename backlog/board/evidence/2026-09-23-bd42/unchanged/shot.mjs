/**
 * The "without ?probe=pen the board is unchanged" shot: the fixture board
 * opened the way board-proof opens it (Planner, then Notifications rollout),
 * with no probe parameter, at one profile's size.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers \
 *   TEND_CHROMIUM=/opt/pw-browsers/chromium-1194/chrome-linux/chrome \
 *   node shot.mjs <harness base url> <out.png> <width> <height> mouse|touch
 *
 * Run once against a dev server of the base branch and once against the
 * head branch; the two PNGs are compared byte for byte (sha256.txt).
 */
import { chromium } from "playwright"

const [base, out, width, height, input] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.TEND_CHROMIUM })
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: 1, hasTouch: input === "touch" })
const page = await context.newPage()
await page.goto(`${base}visual.html?state=whiteboard`, { waitUntil: "networkidle" })
await page.evaluate(() => document.fonts.ready)
const press = (locator) => (input === "touch" ? locator.tap() : locator.click())
await press(page.getByText("Planner", { exact: true }).first())
const session = page.getByText("Notifications rollout", { exact: true }).first()
await session.waitFor({ state: "visible" })
await press(session)
await page.locator('svg[data-board="plan"]').waitFor({ timeout: 15000 })
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(800)
await page.mouse.move(0, 0)
const probes = await page.locator("[data-probe]").count()
await page.screenshot({ path: out, animations: "disabled", caret: "hide" })
console.log(out, "probe elements:", probes)
await browser.close()
