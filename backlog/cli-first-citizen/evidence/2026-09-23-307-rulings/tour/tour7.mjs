import { helpers } from "./lib.mjs"
/* 09 AG-02: Workers configured to start new Workers on Claude Code (settings.json program: "claude-code"). A new
   Worker lands on Claude Code (its mark on the composer and the Workers page), taught Workers' guidance. */
export default async ({ page, shot, log, phone, rpc, until }) => {
  const h = helpers({ page, phone, log })
  const stage = page.locator("main[aria-label=Stage]")
  if (phone) { await page.getByText("Workers", { exact: true }).first().click(); await page.waitForTimeout(2500) }
  else { await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Workers", exact: true }).click(); await stage.getByRole("button", { name: "New worker" }).first().waitFor({ timeout: 30_000 }) }
  await shot("09-workers-page")
  if (process.env.WORKER_EXISTS) { await h.open(/AG-02 tour: say hello/); if (await stage.getByRole("button", { name: "Stop" }).count()) { await stage.getByRole("button", { name: "Stop" }).click(); await page.waitForTimeout(2500) }; await h.send("hello, worker"); await page.getByText("You said: hello, worker").first().waitFor({ timeout: 30_000 }); await page.waitForTimeout(1500); await shot("09-worker-conversation"); log("worker", JSON.stringify(await h.facts())); await h.line(shot, "09-worker-conversation-zoom"); return }
  await stage.getByRole("button", { name: "New worker" }).first().click(); await page.waitForTimeout(600)
  const goal = "AG-02 tour: say hello from Claude Code"
  await page.keyboard.type(goal)
  await shot("09-new-worker-intake")
  await stage.getByRole("button", { name: "Start worker" }).click()
  const landed = await until("the Worker to land", async () => {
    const { body } = await rpc("actions.workers.inspect")
    const w = body?.workers?.find((x) => x.goal === goal)
    if (w?.failure) throw new Error(w.failure.message)
    return w?.sessionId && w.state === "running" ? w : undefined
  }, 120_000)
  log("landed", JSON.stringify({ id: landed.sessionId, ws: landed.workspace }))
  await stage.getByText(goal).first().waitFor()
  await page.waitForTimeout(2000)
  await shot("09-worker-landed")
  await page.locator("aside[aria-label=Sidebar]").getByText(/^AG-02 tour/).first().click()
  await page.locator("[data-provider-control]").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(2000)
  if (await stage.getByRole("button", { name: "Stop" }).count()) { await stage.getByRole("button", { name: "Stop" }).click(); await page.waitForTimeout(2500) }
  await h.send("hello, worker")
  await page.getByText("You said: hello, worker").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot("09-worker-conversation")
  log("worker", JSON.stringify(await h.facts()))
  await h.line(shot, "09-worker-conversation-zoom")
}
