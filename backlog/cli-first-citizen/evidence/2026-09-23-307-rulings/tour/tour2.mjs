import { helpers } from "./lib.mjs"
/* 04 switching a live conversation between programs, and the transcript's switch note. TARGET names the menu row. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  const target = process.env.TARGET
  await h.open("Switch tour")
  await shot("04-switch-before")
  log("before", JSON.stringify(await h.facts()))
  await h.trigger().click()
  await page.getByText("is not installed").first().waitFor({ timeout: 20_000 })
  await shot("04-switch-menu")
  await page.getByRole("menuitemradio", { name: new RegExp(`^${target}`) }).or(page.getByRole("menuitem", { name: new RegExp(`^${target}`) })).first().click()
  await h.until?.("")
  const deadline = Date.now() + 30_000
  await page.waitForTimeout(1500)
  await shot("04-switch-note")
  log("switched", JSON.stringify(await h.facts()))
  const words = `after the switch to ${target}`
  await h.send(words)
  await page.getByText(`You said:`).last().waitFor({ timeout: 30_000 })
  await page.waitForFunction((w) => [...document.querySelectorAll("p,div")].some((e) => e.textContent?.includes("You said") && e.textContent.includes(w)), words, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot("04-switch-answered")
  log("answered", JSON.stringify(await h.facts()))
}
