import { helpers } from "./lib.mjs"
/* 10 LD-02 with a missing program. PART=pi: pi taken off the daemon's PATH — a provider is optional (C2), so there is
   no frame; each pi conversation rests, its revive refuses with pi's install sentence, and the menu's pi row says
   it is not installed. PART=zellij: the terminal taken off the PATH — the first-run check puts it on each context's
   frame before any spawn. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  if (process.env.PART === "zellij") {
    await page.waitForTimeout(2500)
    await shot("10-missing-terminal-overview")
    if (phone) await page.getByText("Chats", { exact: true }).first().click()
    else await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Chats", exact: true }).click()
    await page.waitForTimeout(2500)
    await shot("10-missing-terminal-context")
    log("frame lines:", JSON.stringify((await page.locator("body").innerText()).split("\n").filter((l) => /zellij|not installed|Missing/i.test(l)).slice(0, 6)))
    return
  }
  await h.open("Pi chat")
  await shot("10-missing-pi-conversation")
  await page.getByRole("button", { name: "Revive", exact: true }).click()
  const toast = page.getByText(/Pi is not installed/).first()
  await toast.waitFor({ timeout: 20_000 })
  await shot("10-missing-pi-revive-refused", { wait: 150 })
  log("refusal:", await toast.innerText(), JSON.stringify(await toast.boundingBox()))
  await page.waitForTimeout(6000)
  await h.open("Codex chat")
  await h.trigger().click()
  await page.getByText(/Pi is not installed/).first().waitFor({ timeout: 20_000 })
  await shot("10-missing-pi-menu-row", { wait: 1000 })
  log("menu:", (await page.locator("[role=menu]").last().innerText()).split("\n").slice(0, 4).join(" | "))
}
