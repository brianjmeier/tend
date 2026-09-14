import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const fixture = fileURLToPath(new URL("./subtitle-qa.html", import.meta.url))
const url = `http://127.0.0.1:5191/@fs${fixture}`
const browser = await chromium.launch()
try {
  for (const [name, width, height] of [["desktop", 1440, 1000], ["tablet", 820, 1180], ["phone", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()) })
    await page.goto(url, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    await page.getByText("Session subtitles", { exact: true }).waitFor()
    const measurements = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
      return {
        header: box('[data-qa="header"] [data-page-header]'),
        headerSubtitle: box('[data-qa="header"] [data-session-subtitle]'),
        tabs: box('[data-pane-tabs]'), tabSubtitle: box('[data-tab-subtitle]'),
        row: box('[data-qa="rows"] > div'), rowSubtitle: box('[data-qa="rows"] [data-session-subtitle]'),
        overflow: document.documentElement.scrollWidth > innerWidth,
        plainSubtitles: document.querySelectorAll('[data-qa="rows"] > div:last-child [data-session-subtitle]').length,
      }
    })
    for (const [child, parent] of [[measurements.headerSubtitle, measurements.header], [measurements.tabSubtitle, measurements.tabs], [measurements.rowSubtitle, measurements.row]]) {
      assert.ok(child.top >= parent.top && child.bottom <= parent.bottom + 1, `${name}: subtitle outside parent vertically`)
      assert.ok(child.left >= parent.left && child.right <= parent.right + 1, `${name}: subtitle outside parent horizontally`)
    }
    assert.equal(measurements.overflow, false)
    assert.equal(measurements.plainSubtitles, 0)
    assert.ok((await page.locator('[data-glance="normal"] [data-card="subtitle"]').textContent()).length > 0)
    assert.equal(await page.locator('[data-glance="small"] [data-card="subtitle"]').count(), 0)
    assert.match(await page.locator('[data-glance="small"] title').textContent(), /separately authored description/)
    await page.screenshot({ path: `/private/tmp/tend-subtitle-${name}.png`, fullPage: true, animations: "disabled" })
    await page.goto(`${url}?app`, { waitUntil: "networkidle" })
    if (name === "phone") await page.getByText("Authored label", { exact: true }).click()
    await page.locator('[data-page-header] [data-session-subtitle]').waitFor()
    if (name === "desktop") {
      await page.getByRole("complementary", { name: "Sidebar" }).getByText("Authored navigation takes precedence").waitFor()
      await page.getByRole("tab", { name: /worker:kept/ }).getByText(/separately authored description/).waitFor()
    }
    await page.screenshot({ path: `/private/tmp/tend-subtitle-app-${name}.png`, animations: "disabled" })
    if (name === "desktop") {
      await page.getByRole("complementary", { name: "Sidebar" }).getByText("Authored label", { exact: true }).click()
      await page.getByRole("tab", { name: /worker:kept/ }).getByText("Authored navigation takes precedence").waitFor()
      assert.match(await page.locator('[data-page-header] [data-session-subtitle]').textContent(), /separately authored description/)
    }
    await page.getByRole("button", { name: "worker:kept · Literal name", exact: true }).click()
    const rename = page.getByRole("textbox", { name: "Session name" })
    await rename.waitFor()
    await rename.press("Escape")
    await page.locator('[data-page-header] [data-session-subtitle]').waitFor()
    if (name === "desktop") {
      await page.getByRole("button", { name: "Close Plain session", exact: true }).click()
      assert.equal(await page.getByRole("tab", { name: /Plain session/ }).count(), 0)
    }
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ viewport: name, width, height, measurements, actualApp: true, pageErrors: errors }))
    await page.close()
  }
} finally {
  await browser.close()
}
