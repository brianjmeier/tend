/**
 * PR #289 evidence, the person's reply in a sent comment's thread
 * (27-desktop-person-reply.png, 28-desktop-dark-person-reply.png), light and
 * dark, from the visual harness (no daemon). Run against `bun run dev` on
 * port 5189, after capture.mjs:
 *
 *   node backlog/board/evidence/2026-09-23-pr289/reply-capture.mjs backlog/board/evidence/2026-09-23-pr289
 *
 * TEND_CHROMIUM names the browser (default: Playwright's). Each scene opens
 * the seeded board, presses the sent pin, types a reply and sends it; the
 * `-typing` frames it also writes are working frames, not evidence.
 */
import { chromium } from "playwright"
const out = process.argv[2]
const executablePath = process.env.TEND_CHROMIUM
const browser = await chromium.launch(executablePath === undefined || executablePath === "" ? {} : { executablePath })
for (const [state, name] of [["html-comments", "27-desktop-person-reply"], ["html-comments-dark", "28-desktop-dark-person-reply"]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  await page.goto(`http://127.0.0.1:5189/visual.html?state=${state}&layout=s2boardwide`, { waitUntil: "networkidle" })
  await page.waitForTimeout(800)
  await page.locator("[data-comment-pin]").first().waitFor({ timeout: 30000 })
  const pins = await page.locator("[data-comment-pin]").evaluateAll((all) => all.map((pin) => [pin.getAttribute("data-comment-pin"), pin.getAttribute("data-state")]))
  console.log(pins)
  const sent = pins.find(([, s]) => s === "sent")[0]
  await page.locator(`[data-comment-pin='${sent}']`).click()
  const dialog = page.getByRole("dialog")
  await dialog.waitFor()
  await dialog.getByRole("textbox", { name: "Reply" }).fill("The page's heading, not the section's.")
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${name}-typing.png` })
  await dialog.getByRole("button", { name: "Reply" }).click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log(name, await dialog.getByRole("textbox", { name: "Reply" }).inputValue(), await dialog.getByRole("list", { name: "Replies" }).textContent())
  await page.close()
}
await browser.close()
