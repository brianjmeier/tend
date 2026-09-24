import { helpers } from "../../2026-09-23-307-rulings/tour/lib.mjs"
/* AG-03, the Chats station (agent pi) started on Claude Code, end to end:
   09 the station's + opens its intake wearing π; Claude Code picked from the picker's rows, the trigger wears its mark;
   10 Start: the conversation lands on Claude Code — its composer control reads [Claude Code mark] then the fake's model and
   effort — and 11 the fake Claude Code answers. */
export default async ({ page, shot, log, phone, frame, scheme }) => {
  const h = helpers({ page, phone, log })
  const pickerFacts = async () => page.evaluate(() => {
    const t = document.querySelector("[data-start-picker] button")
    return { label: t?.getAttribute("aria-label"), title: t?.getAttribute("title"), mark: t?.querySelector("[data-program-mark]")?.getAttribute("data-program-mark"), text: t?.textContent }
  })
  if (phone) { await page.goto(page.url().replace(/#.*$/, ""), { waitUntil: "load" }); await page.waitForTimeout(2500); await page.getByText("Chats", { exact: true }).first().click() }
  else await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Chats", exact: true }).click()
  await page.getByRole("button", { name: "New conversation" }).first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1200)
  await page.getByRole("button", { name: "New conversation" }).first().click()
  const dialog = page.getByRole("dialog", { name: "New conversation" })
  await dialog.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  log("09 picker default", JSON.stringify(await pickerFacts()))
  await page.locator("[data-start-picker] button").click()
  /* On the phone the rows stand in a bottom sheet on the body; on the desktop in a popover under the row. */
  const menu = phone ? page.locator("[data-menu-sheet][aria-label=Provider]") : page.locator("[data-start-picker] [role=menu]")
  await menu.getByRole("menuitemradio", { name: "Claude Code" }).waitFor({ timeout: 20_000 })
  await page.waitForTimeout(800)
  await shot("09-picker-rows-claude-code")
  await menu.getByRole("menuitemradio", { name: "Claude Code" }).click()
  await page.waitForTimeout(500)
  log("09 picked", JSON.stringify(await pickerFacts()))
  await shot("09-picked-claude-code")
  /* AG03_TAKE names a second take on a world where this frame's first conversation already stands. */
  const name = `AG-03 ${frame} ${scheme} on Claude Code${process.env.AG03_TAKE ? ` (take ${process.env.AG03_TAKE})` : ""}`
  await dialog.getByPlaceholder("Chat").fill(name)
  await page.getByRole("button", { name: "Start", exact: true }).click()
  /* The new conversation's row on the station's page first: the sidebar folds its later rows under "+ N more",
     which open() unfolds only once the row exists. */
  if (!phone) await page.locator("main").getByText(name, { exact: true }).first().waitFor({ timeout: 30_000 })
  await h.open(name)
  await page.waitForTimeout(1500)
  log("10 conversation", JSON.stringify(await h.facts()))
  await shot("10-started-on-claude-code")
  await h.line(shot, "10-started-on-claude-code-zoom")
  await h.send("hello from the start picker")
  await h.waitText("You said: hello from the start picker")
  await page.waitForTimeout(1200)
  await shot("11-claude-code-answered")
}
