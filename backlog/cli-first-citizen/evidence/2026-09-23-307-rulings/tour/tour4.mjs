import { helpers } from "./lib.mjs"
/* 06 a provider's permission and question cards (Claude Code and Codex), answered from the card, with the
   "Sending…" acknowledgement photographed while the answer is held on its way to the daemon. */
const CASES = [
  ["Asks: Claude Code", "claude-code", "ask me", "permission"],
  ["Asks: Claude Code", "claude-code", "choose", "question"],
  ["Asks: Codex", "codex", "ask me now", "permission"],
  ["Asks: Codex", "codex", "choose", "question"],
]
export default async ({ page, shot, log, phone, hold }) => {
  const h = helpers({ page, phone, log })
  let opened = null
  for (const [name, slug, cue, kind] of CASES) {
    if (opened !== name) { await h.open(name); opened = name }
    const ids = () => page.evaluate(() => [...document.querySelectorAll("[data-ask]")].map((e) => e.getAttribute("data-ask")))
    const before = await ids()
    await h.send(cue)
    const id = await h.until?.("") ?? await (async () => { for (let i = 0; i < 75; i++) { const fresh = (await ids()).find((x) => !before.includes(x)); if (fresh) return fresh; await page.waitForTimeout(400) } throw new Error("no new ask") })()
    const ask = page.locator(`[data-ask="${id}"]`)
    await ask.scrollIntoViewIfNeeded(); await page.waitForTimeout(800)
    await shot(`06-${slug}-${kind}-card`)
    log(slug, kind, (await ask.innerText()).replace(/\n/g, " | ").slice(0, 400))
    hold(3000)
    const radio = ask.locator("[role=radio]").first()
    await radio.click()
    await page.waitForTimeout(250)
    if ((await ask.getByText("Sending…").count()) === 0) {
      const send = ask.getByRole("button", { name: /^Send|^Answer/ })
      if (await send.count()) await send.first().click(); else await page.keyboard.press("Enter")
      await page.waitForTimeout(250)
    }
    const sending = ask.getByText("Sending…")
    await sending.waitFor({ state: "visible", timeout: 2500 }).catch(() => log("Sending… not visible"))
    await sending.scrollIntoViewIfNeeded().catch(() => {})
    await shot(`06-${slug}-${kind}-sending`, { wait: 0 })
    log("sending visible:", await sending.isVisible(), JSON.stringify(await sending.boundingBox()))
    await page.waitForFunction(() => ![...document.querySelectorAll("[role=status]")].some((e) => e.textContent === "Sending…"), null, { timeout: 30_000 })
    await page.waitForTimeout(2500)
    await shot(`06-${slug}-${kind}-answered`)
    log("answered:", (await page.locator("main[aria-label=Stage], body").last().innerText()).slice(-300).replace(/\n/g, " | "))
  }
}
