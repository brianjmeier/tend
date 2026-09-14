import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "playwright"

const fixture = fileURLToPath(new URL("./authored-facts-qa.html", import.meta.url))
const expected = ["First: resting", "Second: needs", "Third: settled", "Fourth: parent", "Fifth: queued", "Sixth: resting", "Seventh: needs"]
const browser = await chromium.launch()
try {
  for (const [viewport, width, height, budget] of [["desktop",1440,900,6], ["tablet",820,1180,6], ["phone",390,844,4]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(`http://127.0.0.1:5191/@fs${fixture}`, { waitUntil: "networkidle" })
    if (viewport === "tablet") await page.getByRole("button", { name: "Sidebar", exact: true }).click()
    await page.getByText("First: resting", { exact: true }).waitFor()
    const rows = page.locator('[data-sidebar-section="authored"] [data-sidebar-depth="0"] span.truncate')
    assert.deepEqual(await rows.allTextContents(), expected.slice(0,budget))
    await page.getByRole("button", { name: `+ ${7-budget} more`, exact: true }).click()
    assert.deepEqual(await rows.allTextContents(), expected)
    await page.screenshot({ path: join(tmpdir(), `tend-authored-order-${viewport}.png`), animations: "disabled" })
    await page.getByText("Fourth: parent", { exact: true }).click()
    const wire = page.locator('[data-subagent="Generic dead child"]')
    const authored = page.locator('[data-subagent="Authored returned child"]')
    await wire.waitFor()
    assert.equal(await wire.getAttribute("data-state"), "resting")
    assert.equal(await authored.getAttribute("data-state"), "returned")
    await page.screenshot({ path: join(tmpdir(), `tend-authored-children-${viewport}.png`), animations: "disabled" })
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ viewport, authoredOrder:true, expansion:true, genericResting:true, authoredReturned:true, pageErrors:errors }))
    await page.close()
  }
} finally { await browser.close() }
