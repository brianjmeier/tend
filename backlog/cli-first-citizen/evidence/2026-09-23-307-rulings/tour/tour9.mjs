import { execSync } from "node:child_process"
import { helpers } from "./lib.mjs"
/* 11 (after 8c9040a0, 1eabace4, ae9b7392) Claude Code on the line. PART=line: a Claude desk conversation
   (claudeCode({ model: "sonnet", effort: "high" })) reads [✳] [Sonnet] [high], the effort a fact of the launch (no
   press, and /effort says so). PART=revive: Tend restarts, the conversation is revived at boot, and the line is read
   from the moment the control first paints — every distinct line in the first 6 s is logged — then it answers. */
const SP = "/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad"
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  const effortFacts = () => page.evaluate(() => ({
    fact: [...document.querySelectorAll("[data-level-fact]")].map((e) => `${e.textContent} (title ${e.getAttribute("title")})`),
    presses: [...document.querySelectorAll("[data-provider-control] ~ button")].map((b) => b.textContent?.trim()),
  }))
  if (process.env.PART === "line") {
    await h.open("Claude line")
    log("line", JSON.stringify(await h.facts()), JSON.stringify(await effortFacts()))
    await shot("11-claude-code-line")
    await h.line(shot, "11-claude-code-line-zoom")
    await h.send("/effort")
    const toast = page.getByText(/is not picked here: it is a fact of the launch/).first()
    /* The slash menu takes the first Enter (it completes the command); the second runs it. */
    if (!(await toast.isVisible().catch(() => false))) { await page.waitForTimeout(500); if (!(await toast.isVisible().catch(() => false))) await page.keyboard.press("Enter") }
    await toast.waitFor({ timeout: 10_000 })
    await shot("11-claude-code-effort-slash", { wait: 150 })
    log("/effort:", await toast.innerText(), "dialogs open:", await page.locator("[role=menu],[role=listbox],[role=dialog]").count())
    return
  }
  const name = "Claude revive"
  await h.open(name)
  log("before", JSON.stringify(await h.facts()))
  await shot("11-revive-before")
  log("restart:", execSync(`${process.env.TEND_KIT ?? `${SP}/k8`}/restart.sh`).toString().trim())
  await page.waitForTimeout(1500)
  await shot("11-revive-restarting", { wait: 0 })
  /* An open conversation does not paint replies after a daemon restart until the page reloads (CH-10, the same on
     main c81663e3), so the page is reopened here, as the person would. */
  const started = Date.now()
  if (phone) {
    await page.goto(page.url().replace(/#.*$/, ""), { waitUntil: "load" })
    for (let i = 0; i < 30 && (await page.getByText(name, { exact: true }).count()) === 0; i++) {
      for (const more of await page.getByText(/^\+ ?\d+ more$/).all()) await more.click().catch(() => {})
      await page.waitForTimeout(200)
    }
    await page.getByText(name, { exact: true }).first().click()
  } else {
    await page.reload({ waitUntil: "load" })
    const side = page.locator("aside[aria-label=Sidebar]")
    await side.getByText(name, { exact: true }).first().waitFor({ timeout: 30_000 })
    await side.getByText(name, { exact: true }).first().click()
  }
  await page.locator("[data-provider-control]").first().waitFor({ timeout: 30_000 })
  const painted = Date.now()
  const first = await h.facts()
  await shot("11-revive-first-paint", { wait: 0 })
  log(`first paint (${painted - started} ms after the reload began):`, JSON.stringify(first))
  let last = first.line
  const lines = [`+0ms ${JSON.stringify(first.line)}`]
  while (Date.now() - painted < 6000) {
    const now = (await h.facts()).line
    if (now !== last) { lines.push(`+${Date.now() - painted}ms ${JSON.stringify(now)}`); last = now }
    await page.waitForTimeout(100)
  }
  log("every line in the first 6 s:", lines.join(" | "))
  await shot("11-revived")
  await h.send("are you still Claude Code?")
  await page.getByText("You said: are you still Claude Code?").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot("11-revived-answered")
  log("answered", JSON.stringify(await h.facts()))
}
