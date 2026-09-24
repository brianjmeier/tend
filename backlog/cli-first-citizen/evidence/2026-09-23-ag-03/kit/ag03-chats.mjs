import { helpers } from "../../2026-09-23-307-rulings/tour/lib.mjs"
import { readSnapshot } from "./snapshot.mjs"
/* AG-03, the Chats station (agent pi, every other program in its catalog):
   01 the station's + opens its intake with the provider picker wearing the station's agent (π);
   02 the picker's rows, one per program, the unavailable ones blocked with their reason;
   03 Codex picked: the trigger wears its mark; 04 Start: the conversation lands on Codex — its composer control
   reads [Codex mark] then the fake's model and effort — and 05 the fake Codex answers. 06 (desktop) ⌘K's row for the station
   opens the same intake, with the same picker. 07 (desktop) Delegate… from a box on that conversation's board
   opens the same intake with the box's words, and the delegated conversation starts on the program picked. */
export default async ({ page, shot, log, phone, rpc, until, scheme, frame }) => {
  const h = helpers({ page, phone, log })
  const stage = page.locator("main[aria-label=Stage]")
  const openChats = async () => {
    if (phone) { await page.goto(page.url().replace(/#.*$/, ""), { waitUntil: "load" }); await page.waitForTimeout(2500); await page.getByText("Chats", { exact: true }).first().click() }
    else await page.locator("aside[aria-label=Sidebar]").getByRole("button", { name: "Chats", exact: true }).click()
    await page.getByRole("button", { name: "New conversation" }).first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1200)
  }
  const pickerFacts = async () => page.evaluate(() => {
    const t = document.querySelector("[data-start-picker] button")
    return { label: t?.getAttribute("aria-label"), title: t?.getAttribute("title"), mark: t?.querySelector("[data-program-mark]")?.getAttribute("data-program-mark"), text: t?.textContent }
  })
  const name = `AG-03 ${frame} ${scheme} on Codex`
  /* AG03_FROM=07 reruns only the Delegate… part on a world where this frame's conversation already exists. */
  if (process.env.AG03_FROM !== "07") {
  await openChats()
  await page.getByRole("button", { name: "New conversation" }).first().click()
  await page.getByRole("dialog", { name: "New conversation" }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(600)
  log("01 picker default", JSON.stringify(await pickerFacts()))
  await shot("01-intake-picker-default")
  await page.locator("[data-start-picker] button").click()
  await page.getByText("is not installed").first().waitFor({ timeout: 20_000 })
  await page.getByText("is not signed in").first().waitFor({ timeout: 20_000 })
  await page.waitForTimeout(1200)
  /* On the phone the rows stand in a bottom sheet on the body; on the desktop in a popover under the row. */
  const menu = phone ? page.locator("[data-menu-sheet][aria-label=Provider]") : page.locator("[data-start-picker] [role=menu]")
  log("02 rows", (await menu.innerText()).replace(/\n/g, " | "))
  log("02 blocked", JSON.stringify(await menu.locator("[role=menuitemradio][aria-disabled=true]").evaluateAll((rows) => rows.map((r) => r.getAttribute("aria-label")))))
  log("02 checked", JSON.stringify(await menu.locator("[role=menuitemradio][aria-checked=true]").evaluateAll((rows) => rows.map((r) => r.getAttribute("aria-label")))))
  await shot("02-picker-rows")
  /* A blocked row is pressed: nothing changes. */
  await menu.getByRole("menuitemradio", { name: "Kimi CLI" }).click({ force: true })
  await page.waitForTimeout(300)
  log("02 after pressing Kimi", JSON.stringify(await pickerFacts()), "menu open:", await menu.count())
  await menu.getByRole("menuitemradio", { name: "Codex" }).click()
  await page.waitForTimeout(500)
  log("03 picked", JSON.stringify(await pickerFacts()))
  await shot("03-picked-codex")
  await page.getByRole("dialog", { name: "New conversation" }).getByPlaceholder("Chat").fill(name)
  await page.getByRole("button", { name: "Start", exact: true }).click()
  await h.open(name)
  await page.waitForTimeout(1500)
  log("04 conversation", JSON.stringify(await h.facts()))
  await shot("04-started-on-codex")
  await h.line(shot, "04-started-on-codex-zoom")
  await h.send("hello from the start picker")
  await h.waitText("You said: hello from the start picker")
  await page.waitForTimeout(1200)
  await shot("05-codex-answered")
  if (!phone) {
    await page.keyboard.press("Escape")
    await page.keyboard.press("Meta+k")
    const box = page.getByRole("combobox", { name: "Jump to" })
    await box.waitFor({ timeout: 10_000 })
    await box.fill("new conversation")
    await page.waitForTimeout(600)
    await shot("06-palette-row")
    await page.keyboard.press("Enter")
    await page.getByRole("dialog", { name: "New conversation" }).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(800)
    log("06 palette intake picker", JSON.stringify(await pickerFacts()))
    await shot("06-palette-intake-picker")
    await page.keyboard.press("Escape")
  }
  }
  if (!phone) {
    /* 07 Delegate… from a box on the Codex conversation's board. The box is drawn over RPC (setup only); the
       sheet opens on the conversation's stage as soon as the board exists, and everything after is in the UI. */
    const sessionId = await until("the conversation's id on the board stream", async () => {
      const snapshot = await readSnapshot(`${process.env.RPC_URL ?? "http://127.0.0.1:5207"}/v1/board/stream`)
      for (const context of snapshot?.contexts ?? []) for (const session of context.sessions ?? []) if (session.displayName === name) return session.id
      return undefined
    }, 30_000)
    const words = frame === "desktop" && scheme === "light" ? "rank the open PRs by project" : `rank the open PRs by project (${frame} ${scheme})`
    /* One box on the conversation's board, this frame's words; a box an earlier run left is taken off first. */
    const held = Object.values((await rpc("board.read", { session: sessionId })).body?.boards ?? {}).flatMap((b) => b.shapes ?? [])
    const ops = [
      ...held.filter((shape) => shape.id.startsWith("ag03-box") && shape.text !== words).map((shape) => ({ op: "remove", id: shape.id })),
      ...(held.some((shape) => shape.text === words) ? [] : [{ op: "add", shape: { id: `ag03-box-${frame}-${scheme}`, kind: "rect", x: 80, y: 80, w: 260, h: 96, text: words } }]),
    ]
    log("07 board.patch", JSON.stringify(ops.length === 0 ? "nothing to draw" : await rpc("board.patch", { session: sessionId, board: "proof", ops })))
    await h.open(name)
    /* The box on the sheet, not a row that carries the same words. */
    const drawn = stage.locator("[data-board]").getByText(words, { exact: true }).first()
    await drawn.waitFor({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    await shot("07-conversation-board-box")
    const at = await drawn.boundingBox()
    await page.mouse.click(at.x - 120, at.y + 220)
    await page.keyboard.press("v")
    await page.waitForTimeout(300)
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up()
    await page.getByRole("button", { name: "Delegate…" }).waitFor({ timeout: 20_000 })
    await page.waitForTimeout(600)
    await shot("07-box-island-delegate")
    await page.getByRole("button", { name: "Delegate…" }).click()
    await page.getByRole("dialog", { name: "New conversation" }).waitFor({ timeout: 20_000 })
    await page.waitForTimeout(1000)
    log("07 delegate intake picker", JSON.stringify(await pickerFacts()), "name:", await page.getByRole("dialog", { name: "New conversation" }).getByPlaceholder("Chat").inputValue())
    await shot("07-delegate-intake-picker")
    await page.locator("[data-start-picker] button").click()
    await page.locator("[data-start-picker] [role=menuitemradio]").first().waitFor({ timeout: 20_000 })
    await page.waitForTimeout(800)
    await shot("07-delegate-picker-rows")
    await page.locator("[data-start-picker]").getByRole("menuitemradio", { name: "Claude Code" }).click()
    await page.waitForTimeout(400)
    await page.getByRole("button", { name: "Start", exact: true }).click()
    await h.open(words)
    await page.waitForTimeout(1500)
    /* The delegated conversation opened beside the one whose board holds the box: its control is the last on the page. */
    log("07 delegated conversation", JSON.stringify(await page.evaluate(() => {
      const t = [...document.querySelectorAll("[data-provider-control] button")].at(-1)
      const row = t?.closest("[data-provider-control]")?.parentElement
      return { label: t?.getAttribute("aria-label"), title: t?.getAttribute("title"), line: row?.innerText.replace(/\s+/g, " ").trim(), linked: document.querySelector("[data-link-chip]")?.textContent ?? null }
    })))
    await shot("07-delegated-on-claude-code")
  }
}
