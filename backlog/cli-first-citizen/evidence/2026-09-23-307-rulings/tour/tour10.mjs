import { helpers } from "./lib.mjs"
/* 11 (after 8c9040a0 and 1eabace4) "Fork from here" opens the branch: pressing it on the person's second message lands
   on the branch itself — its own conversation on the same program, holding the first exchange, with "second
   question" back in its composer. FORK=<conversation name>. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  const name = process.env.FORK
  await h.open(name)
  const stage = page.locator("main[aria-label=Stage]").or(page.locator("body")).first()
  const box = () => page.getByPlaceholder(/^(Message…|Answer, or steer…)$/).first()
  const bubble = page.getByText("second question", { exact: true }).first()
  await bubble.scrollIntoViewIfNeeded()
  if (phone) await bubble.tap(); else await bubble.hover()
  await page.waitForTimeout(600)
  const fork = page.getByRole("button", { name: "Fork from here" })
  await shot("11-fork-offer")
  log("fork buttons", await fork.count(), "composer before:", JSON.stringify(await box().inputValue()))
  await fork.nth(1).click({ force: true })
  const pressed = Date.now()
  await page.waitForFunction(() => {
    const t = document.querySelector("textarea[placeholder='Message…'],textarea[placeholder='Answer, or steer…']")
    return t && t.value === "second question"
  }, null, { timeout: 15_000 })
  log(`landed with the draft ${Date.now() - pressed} ms after the press`)
  await page.waitForTimeout(1500)
  await shot("11-fork-opened")
  const text = (await stage.innerText()).replace(/\n+/g, " | ")
  log("opened:", JSON.stringify(await h.facts()), "draft:", JSON.stringify(await box().inputValue()))
  log("stage:", text.slice(0, 500))
  log("holds the third question:", text.includes("third question"), "holds a fork title:", /\(fork\)/.test(text))
}
