import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const fixture = fileURLToPath(new URL("./literal-names-qa.html", import.meta.url))
const url = `http://127.0.0.1:5191/@fs${fixture}?session`
const browser = await chromium.launch()
try {
  for (const [name, width, height] of [["desktop", 1440, 900], ["tablet", 820, 1180], ["phone", 390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(url, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    await page.getByText("worker:kept · Fix layout", { exact: true }).first().waitFor()
    assert.equal(await page.getByText("Fix layout", { exact: true }).count(), 0)
    await page.screenshot({ path: `/private/tmp/tend-literal-${name}.png`, animations: "disabled" })
    if (name === "phone") {
      await page.getByText("worker:kept · Fix layout", { exact: true }).first().click()
      await page.getByRole("button", { name: "Revive", exact: true }).waitFor()
      await page.screenshot({ path: "/private/tmp/tend-literal-phone-session.png", animations: "disabled" })
    }
    await page.evaluate(() => window.literalNamesQA.rename())
    await page.getByText("tend:renamed · Review layout", { exact: true }).first().waitFor()
    assert.equal(await page.getByText("Review layout", { exact: true }).count(), 0)
    assert.equal(await page.getByText("worker:kept · Fix layout", { exact: true }).count(), 0)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ viewport: name, width, height, literalName: true, renameSnapshot: true, pageErrors: errors }))
    await page.close()
  }
} finally {
  await browser.close()
}
