/** Complete the existing PR #303 capture.mjs with dark iPad and phone states.
 * Run against the visual harness: node capture-dark.mjs <base-url> <output-dir>.
 * TEND_CHROMIUM may name an installed Chromium; no browser is downloaded. */
import { chromium } from "playwright"
import { join } from "node:path"

const [base, out] = process.argv.slice(2)
if (!base || !out) throw new Error("Pass the visual harness base URL and output directory.")
const browser = await chromium.launch(process.env.TEND_CHROMIUM ? { executablePath: process.env.TEND_CHROMIUM } : {})
try {
  const ipad = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: true, colorScheme: "dark" })
  const ipadPage = await ipad.newPage()
  await ipadPage.goto(`${base}/visual.html?state=html-comments-dark&layout=t3portrait`, { waitUntil: "networkidle" })
  await ipadPage.evaluate(() => document.fonts.ready)
  if (await ipadPage.locator("[data-comment-pin]").count() !== 2) throw new Error("Dark iPad pins did not render.")
  await ipadPage.screenshot({ path: join(out, "ipad-dark-board.png"), animations: "disabled" })
  await ipad.close()

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "dark" })
  const page = await phone.newPage()
  await page.goto(`${base}/visual.html?state=html-comments-dark&layout=m5sheet`, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await page.getByRole("button", { name: "Fit the drawing" }).click()
  if (await page.locator("[data-comment-pin]").count() !== 2) throw new Error("Dark phone pins did not render.")
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).tap()
  const calm = await page.locator("[data-shape='calm']").boundingBox()
  if (calm === null) throw new Error("The calm box did not render.")
  await page.touchscreen.tap(calm.x + calm.width / 4, calm.y + calm.height * 3 / 4)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("Give this box more room.")
  await page.screenshot({ path: join(out, "phone-dark-composer.png"), animations: "disabled" })
  await phone.close()
} finally {
  await browser.close()
}
