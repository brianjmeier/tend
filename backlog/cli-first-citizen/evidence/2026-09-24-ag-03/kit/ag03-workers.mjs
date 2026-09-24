import { helpers } from "../../2026-09-23-307-rulings/tour/lib.mjs"
/* AG-03, the shipped Workers station, customized to start on Claude Code (settings.json program: "claude-code"):
   07 New worker's intake carries the picker wearing Claude Code's mark (✳); 08 pi picked, the Worker lands on pi
   (π on its composer, the Workers page). Delegate… from a shape is shown on the Chats step: a desk's own board
   offers Link…, not Delegate… (BoardCanvas: only where an intake can answer it). */
export default async ({ page, shot, log, phone, rpc, until, scheme, frame }) => {
  const h = helpers({ page, phone, log })
  const stage = page.locator("main[aria-label=Stage]")
  const pickerFacts = async () => page.evaluate(() => {
    const t = document.querySelector("[data-start-picker] button")
    return { label: t?.getAttribute("aria-label"), title: t?.getAttribute("title"), mark: t?.querySelector("[data-program-mark]")?.getAttribute("data-program-mark") }
  })
  /* AG03_TAKE=2 names a second take on a world where the first Worker already landed (its goal must differ). */
  const goal = `AG-03 ${frame} ${scheme}: say hello from pi${process.env.AG03_TAKE ? ` (take ${process.env.AG03_TAKE})` : ""}`
  const escaped = new RegExp(goal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  /* A rerun on a world where this frame's Worker already landed goes straight to it. */
  const standing = (await rpc("actions.workers.inspect")).body?.workers?.find((x) => x.goal === goal && x.state === "running")
  if (standing) { log("worker standing", standing.sessionId); return }
  if (phone) { await page.getByText("Workers", { exact: true }).first().click(); await page.waitForTimeout(2500) }
  else await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Workers", exact: true }).click()
  await page.getByRole("button", { name: "New worker" }).first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(800)
  await page.getByRole("button", { name: "New worker" }).first().click()
  await page.getByRole("dialog", { name: "New worker" }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  await page.keyboard.type(goal)
  log("07 workers picker default", JSON.stringify(await pickerFacts()))
  await shot("07-new-worker-picker-claude-code")
  await page.locator("[data-start-picker] button").click()
  /* On the phone the rows stand in a bottom sheet on the body; on the desktop in a popover under the row. */
  const menu = phone ? page.locator("[data-menu-sheet][aria-label=Provider]") : page.locator("[data-start-picker] [role=menu]")
  await menu.locator("[role=menuitemradio]").first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(800)
  log("07 rows", (await menu.innerText()).replace(/\n/g, " | "))
  await shot("07-new-worker-picker-rows")
  await menu.getByRole("menuitemradio", { name: "Pi" }).click()
  await page.waitForTimeout(400)
  log("08 picked", JSON.stringify(await pickerFacts()))
  await shot("08-new-worker-picked-pi")
  await page.getByRole("button", { name: "Start worker" }).click()
  const landed = await until("the Worker to land", async () => {
    const { body } = await rpc("actions.workers.inspect")
    const w = body?.workers?.find((x) => x.goal === goal)
    if (w?.failure) throw new Error(w.failure.message)
    return w?.sessionId && w.state === "running" ? w : undefined
  }, 120_000)
  log("08 landed", JSON.stringify({ id: landed.sessionId, ws: landed.workspace }))
  await page.getByText(goal).first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(2000)
  await shot("08-worker-landed-on-pi")
  await h.open(escaped)
  await page.waitForTimeout(1500)
  log("08 worker conversation", JSON.stringify(await h.facts()))
  await shot("08-worker-conversation-on-pi")
  await h.line(shot, "08-worker-conversation-on-pi-zoom")
}
