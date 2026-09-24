/** Shared helpers for the #307 tour steps. */
export const helpers = ({ page, phone, log }) => {
  const open = async (name, { last = false } = {}) => {
    const pick = (loc) => (last ? loc.last() : loc.first())
    const text = (root) => (name instanceof RegExp ? root.getByText(name) : root.getByText(name, { exact: true }))
    if (phone) {
      await page.goto(page.url().replace(/#.*$/, ""), { waitUntil: "load" }); await page.waitForTimeout(2500)
      for (const more of await page.getByText(/^\+ ?\d+ more$/).all()) await more.click().catch(() => {})
      await pick(text(page)).click()
    } else {
      const side = page.locator("aside[aria-label=Sidebar]")
      for (const more of await side.getByText(/^\+ ?\d+ more$/).all()) await more.click().catch(() => {})
      await pick(text(side)).click()
    }
    await page.locator("[data-provider-control]").first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)
  }
  const trigger = () => page.locator("[data-provider-control] button").first()
  const presses = () => page.locator("[data-provider-control] ~ button[data-base-ui-tooltip-trigger]")
  const facts = async () => page.evaluate(() => {
    const t = document.querySelector("[data-provider-control] button")
    const row = t?.closest("[data-provider-control]")?.parentElement
    const note = [...document.querySelectorAll("[data-switch]")].map((n) => n.textContent)
    return { label: t?.getAttribute("aria-label"), title: t?.getAttribute("title"), line: row?.innerText.replace(/\s+/g, " ").trim(), notes: note }
  })
  const line = async (shot, name) => {
    const row = page.locator("[data-provider-control]").first().locator("..")
    const box = await row.boundingBox()
    if (box) await shot(name, { clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: Math.min(420, box.width + 16), height: box.height + 16 } })
  }
  const send = async (words) => {
    const box = page.getByPlaceholder(/^(Message…|Answer, or steer…)$/).first()
    await box.click(); await box.fill(words); await page.keyboard.press("Enter")
  }
  const waitText = async (text, ms = 30_000) => page.getByText(text).first().waitFor({ timeout: ms })
  return { open, trigger, presses, facts, line, send, waitText }
}
