import { helpers } from "./lib.mjs"
/* 07 contrast: the Claude desk's + starts a NEW conversation on its own agent, Claude Code. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Add to Claude desk" }).click()
  await page.locator("aside[aria-label=Sidebar]").getByText("Desk chat", { exact: true }).waitFor({ timeout: 30_000 })
  await h.open("Desk chat")
  await h.send("hello from the desk")
  await page.getByText("You said: hello from the desk").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot("07-desk-new-conversation")
  log("desk new", JSON.stringify(await h.facts()))
}
