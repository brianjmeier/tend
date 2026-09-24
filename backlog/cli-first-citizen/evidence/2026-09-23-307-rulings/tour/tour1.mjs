import { helpers } from "./lib.mjs"
/* 01 the composer's provider control for each program; 02 the provider menu's availability states; 03 the model and effort pickers. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  for (const [name, slug] of [["Pi chat", "pi"], ["Claude chat", "claude-code"], ["Codex chat", "codex"], ["OpenCode chat", "opencode"], ["Fake chat", "fake-agent"], ["Acme chat", "acme-agent"]]) {
    await h.open(name)
    log(slug, JSON.stringify(await h.facts()))
    await shot(`01-control-${slug}`)
    await h.line(shot, `01-control-${slug}-zoom`)
  }
  await h.open("Claude chat")
  await h.trigger().click()
  await page.getByText("is not installed").first().waitFor({ timeout: 20_000 })
  await shot("02-provider-menu", { wait: 1200 })
  log("menu", await page.locator("[role=menu]").last().innerText())
  await page.keyboard.press("Escape"); await page.waitForTimeout(400)
  for (const [name, slug] of [["Claude chat", "claude-code"], ["Codex chat", "codex"], ["Pi chat", "pi"]]) {
    await h.open(name)
    const n = await h.presses().count()
    for (let i = 0; i < n; i++) {
      const what = i === 0 ? "model" : "effort"
      await h.presses().nth(i).click(); await page.waitForTimeout(900)
      await shot(`03-${what}-picker-${slug}`)
      log(`${slug} ${what}`, (await page.locator("[role=menu],[role=listbox],[role=dialog]").last().innerText().catch(() => "?")).replace(/\n/g, " | "))
      await page.keyboard.press("Escape"); await page.waitForTimeout(400)
    }
  }
}
