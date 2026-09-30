/** bd58-ends (BD-58): every head at each end and the dash, drawn by the
 *  real BoardCanvas in the app's shell, and the island's Ends control
 *  changing a selected arrow.
 *
 *  Desk (1440×1000, mouse, the conversation panel open): the BD-58 board
 *  in light and in dark; then the Ends control on a bound arrow selected
 *  alone — it must show, and the island must stay inside the sheet — a
 *  head picked and taken back with ⌘Z pressed where focus stays, a head at
 *  each end, the dash and the swap, each undone with ⌘Z, and a selection
 *  of two lines set together and undone in one step.
 *
 *  iPad (1366×1024, finger): the same arrow picked with a tap, every key
 *  of the control measured at 44 px or more, heads, the dash and the swap
 *  chosen with the finger, and the strip's Undo tapped; then the phone
 *  (390×844) in light and in dark.
 *
 *  What a head is, is read back from the canvas: `data-head` on each end
 *  of the shape's drawing. Exits non-zero when any check fails. */
import type { Page } from "playwright"
import { centreOf, type Proof, type Scenario } from "../board-proof/proof"

type Point = { readonly x: number; readonly y: number }

const goTo = async ({ page, board, finger }: Proof, state: string): Promise<void> => {
  const url = new URL(page.url())
  url.search = `?state=${state}`
  await page.goto(url.toString(), { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  if ((page.viewportSize()?.width ?? 0) >= 700) {
    await board.open()
    return
  }
  /* The phone: one screen at a time — the station's list, its session, then the board it holds. */
  const visible = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first()
  const tap = async (text: string) => {
    await visible(text).waitFor({ state: "visible" })
    await finger.tap(centreOf((await visible(text).boundingBox())!))
    await page.waitForTimeout(500)
  }
  if (!(await visible("Notifications rollout").isVisible().catch(() => false))) await tap("Planner")
  await tap("Notifications rollout")
  const sheet = page.locator('svg[data-board="plan"]')
  if (!(await sheet.isVisible().catch(() => false))) {
    const opener = page.getByRole("button", { name: /board/i }).filter({ visible: true }).first()
    await finger.tap(centreOf((await opener.boundingBox())!))
  }
  await sheet.waitFor({ state: "visible", timeout: 15_000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
}

/** A point on the shape's painted shaft, half-way along it, in page px. */
const onShaft = (page: Page, id: string): Promise<Point> =>
  page.evaluate((shape) => {
    const shaft = document.querySelector(`[data-shape="${shape}"] > line, [data-shape="${shape}"] > polyline:not([data-arrowhead]):not([data-arrowtail])`) as SVGGeometryElement | null
    if (shaft === null) throw new Error(`no shaft drawn for ${shape}`)
    const at = shaft.getPointAtLength(shaft.getTotalLength() / 2)
    const matrix = shaft.getScreenCTM()!
    return { x: at.x * matrix.a + at.y * matrix.c + matrix.e, y: at.x * matrix.b + at.y * matrix.d + matrix.f }
  }, id)

/** The heads the canvas draws for a shape now: `from`, `to` and whether its shaft is dashed. */
const drawnEnds = (page: Page, id: string): Promise<{ from: string; to: string; dash: boolean }> =>
  page.evaluate((shape) => {
    const g = document.querySelector(`[data-shape="${shape}"]`)
    const shaft = g?.querySelector(":scope > line, :scope > polyline:not([data-arrowhead]):not([data-arrowtail])")
    return {
      from: g?.querySelector("[data-arrowtail]")?.getAttribute("data-head") ?? "none",
      to: g?.querySelector("[data-arrowhead]")?.getAttribute("data-head") ?? "none",
      dash: shaft?.getAttribute("stroke-dasharray") != null,
    }
  }, id)

/** What the control reads: each select's value ("" is Mixed) and the dash's pressed state. */
const controlReads = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const group = document.querySelector('[role="group"][aria-label="Ends"]')
    if (group === null) return null
    const selects = [...group.querySelectorAll("select")].map((select) => `${select.getAttribute("aria-label")}=${select.value || "Mixed"}`)
    return [...selects, `Dash=${group.querySelector('[aria-label="Dash"]')?.getAttribute("aria-pressed")}`].join(" · ")
  })

/** The island inside the sheet: its box, the sheet's box, and whether every key sits inside the island's pill. */
const islandFit = (page: Page) =>
  page.evaluate(() => {
    const island = document.querySelector("[data-island]")
    const pill = island?.querySelector('[role="toolbar"]')
    const sheet = document.querySelector("svg[data-board]")?.parentElement
    if (!island || !pill || !sheet) return null
    const i = pill.getBoundingClientRect()
    const s = sheet.getBoundingClientRect()
    const keys = [...pill.querySelectorAll("button, select")].map((key) => key.getBoundingClientRect())
    return {
      island: { left: Math.round(i.left), right: Math.round(i.right), width: Math.round(i.width), height: Math.round(i.height) },
      sheet: { left: Math.round(s.left), right: Math.round(s.right) },
      inside: i.left >= s.left - 0.5 && i.right <= s.right + 0.5,
      keysInPill: keys.every((key) => key.left >= i.left - 0.5 && key.right <= i.right + 0.5 && key.top >= i.top - 0.5 && key.bottom <= i.bottom + 0.5),
      wrapped: island.hasAttribute("data-island-narrow"),
    }
  })

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

const heads = async (proof: Proof, theme: "light" | "dark", layout: "desktop" | "phone"): Promise<void> => {
  const { page, shot, fact, check, settle } = proof
  await goTo(proof, `${layout === "phone" ? "ends-phone" : "ends"}${theme === "dark" ? "-dark" : ""}`)
  await settle(600)
  if (layout === "phone") {
    /* The window was narrowed in place from the iPad's; fit the drawing to the phone's sheet as a person would. */
    await proof.finger.tap(centreOf((await page.getByRole("button", { name: "Fit the drawing" }).boundingBox())!))
    await settle(600)
  }
  const counted = await page.evaluate(() => {
    const count = (selector: string) => document.querySelectorAll(selector).length
    return {
      arrow: count('[data-head="arrow"]'),
      triangle: count('[data-head="triangle"]'),
      diamond: count('[data-head="diamond"]'),
      "filled-diamond": count('[data-head="filled-diamond"]'),
      dashed: count("[data-shape] [stroke-dasharray]"),
      appearance: document.documentElement.dataset.appearance ?? "light",
    }
  })
  fact(`heads drawn, ${layout} ${theme}`, counted)
  check(counted.appearance === theme, `the ${theme} theme is on`)
  check(counted.triangle > 0 && counted.diamond > 0 && counted["filled-diamond"] > 0 && counted.dashed > 0, `every head and the dash drawn (${layout}, ${theme})`)
  await shot(`heads-${layout}-${theme}`)
}

const endsWithMouse = async (proof: Proof): Promise<void> => {
  const { page, board, mouse, keys, shot, fact, check, settle } = proof
  await goTo(proof, "ends")
  await board.tool("Select")
  /* A bound arrow (Arrow ─▷ Shape), selected alone, its boxes not. */
  await mouse.click(await onShaft(page, "r-arrow"))
  await settle(500)
  fact("selected", await board.selectedIds())
  const reads = await controlReads(page)
  fact("the control on the bound arrow alone", reads)
  check(reads === "From end=none · To end=triangle · Dash=false", "a bound arrow selected alone shows the Ends control, reading none ─ triangle, solid")
  const fit = await islandFit(page)
  fact("the island on a 1440 px window with the conversation open", fit)
  check(fit !== null && fit.inside && fit.keysInPill, "the island and every key stay inside the sheet and the pill (it wraps when its row is wider)")
  await shot("bound-arrow-alone-ends-control")

  /* A head picked with the select, then ⌘Z pressed where focus stays. */
  const from = page.getByRole("combobox", { name: "From end" })
  await from.focus()
  await from.selectOption("filled-diamond")
  await settle(500)
  check(same(await drawnEnds(page, "r-arrow"), { from: "filled-diamond", to: "triangle", dash: false }), "From → Filled diamond draws a filled diamond at from")
  await shot("from-filled-diamond")
  fact("focus after the pick", await page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
  await keys.press("ControlOrMeta+z")
  await settle(500)
  const undone = await drawnEnds(page, "r-arrow")
  fact("after ⌘Z on the focused select", undone)
  check(same(undone, { from: "none", to: "triangle", dash: false }), "⌘Z pressed on the focused select undoes the pick")
  await shot("cmd-z-on-the-select")

  /* A head at each end, the dash and the swap. */
  await page.getByRole("combobox", { name: "From end" }).selectOption("diamond")
  await settle(400)
  await page.getByRole("combobox", { name: "To end" }).selectOption("filled-diamond")
  await settle(400)
  await mouse.click(centreOf((await page.getByRole("button", { name: "Dash" }).boundingBox())!))
  await settle(400)
  check(same(await drawnEnds(page, "r-arrow"), { from: "diamond", to: "filled-diamond", dash: true }), "diamond ─ ─ ◆ after the two heads and the dash")
  await shot("two-heads-dashed")
  await mouse.click(centreOf((await page.getByRole("button", { name: "Swap ends" }).boundingBox())!))
  await settle(400)
  check(same(await drawnEnds(page, "r-arrow"), { from: "filled-diamond", to: "diamond", dash: true }), "the swap exchanges the heads")
  await shot("swapped")
  const steps: [string, { from: string; to: string; dash: boolean }][] = [
    ["swap", { from: "diamond", to: "filled-diamond", dash: true }],
    ["dash", { from: "diamond", to: "filled-diamond", dash: false }],
    ["to", { from: "diamond", to: "triangle", dash: false }],
    ["from", { from: "none", to: "triangle", dash: false }],
  ]
  for (const [step, expected] of steps) {
    await keys.press("ControlOrMeta+z")
    await settle(400)
    const now = await drawnEnds(page, "r-arrow")
    fact(`after ⌘Z (${step})`, now)
    check(same(now, expected), `one ⌘Z takes back the ${step}, one step`)
  }
  await shot("undone-to-start")

  /* Two lines of the matrix together: mixed, then one choice sets both, one ⌘Z takes both back. */
  await keys.press("Escape")
  await mouse.click(await onShaft(page, "m-none-to"))
  await settle(300)
  await page.keyboard.down("Shift")
  await mouse.click(await onShaft(page, "m-triangle-to"))
  await page.keyboard.up("Shift")
  await settle(500)
  const mixed = await controlReads(page)
  fact("two lines, none and triangle at to", mixed)
  check(mixed === "From end=none · To end=Mixed · Dash=false", "the control reads Mixed at to")
  await shot("mixed-selection")
  await page.getByRole("combobox", { name: "To end" }).selectOption("diamond")
  await settle(500)
  const both = [await drawnEnds(page, "m-none-to"), await drawnEnds(page, "m-triangle-to")]
  check(both.every((ends) => ends.to === "diamond"), "one choice sets both lines' to end")
  await shot("both-set-together")
  await keys.press("ControlOrMeta+z")
  await settle(500)
  const back = [await drawnEnds(page, "m-none-to"), await drawnEnds(page, "m-triangle-to")]
  fact("after one ⌘Z", back)
  check(back[0]!.to === "none" && back[1]!.to === "triangle", "one ⌘Z takes both back")
  await shot("both-undone")
}

const endsWithFinger = async (proof: Proof): Promise<void> => {
  const { page, board, finger, shot, fact, check, settle, pointers } = proof
  await goTo(proof, "ends")
  await board.tool("Select")
  await pointers.reset()
  await finger.tap(await onShaft(page, "r-arrow"))
  await settle(600)
  fact("pointers for the tap", await pointers.take("tap on the arrow"))
  fact("selected", await board.selectedIds())
  check(same(await board.selectedIds(), ["r-arrow"]), "a finger's tap selects the bound arrow alone")
  const reads = await controlReads(page)
  check(reads === "From end=none · To end=triangle · Dash=false", "the Ends control shows for it")
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll('[role="group"][aria-label="Ends"] button, [role="group"][aria-label="Ends"] select')].map((key) => {
      const box = key.getBoundingClientRect()
      return { key: key.getAttribute("aria-label"), width: Math.round(box.width), height: Math.round(box.height) }
    }),
  )
  fact("the control's keys under a finger (px)", sizes)
  check(sizes.length === 4 && sizes.every((size) => size.width >= 44 && size.height >= 44), "every key of the control is at least 44 × 44 px")
  const fit = await islandFit(page)
  fact("the island on the iPad", fit)
  check(fit !== null && fit.inside && fit.keysInPill, "the island and its keys stay inside the sheet and the pill")
  await shot("ipad-ends-control")

  const tapKey = async (name: string) => {
    await finger.tap(centreOf((await page.getByRole("button", { name }).boundingBox())!))
    await settle(500)
  }
  const pickWithFinger = async (label: string, head: string) => {
    const select = page.getByRole("combobox", { name: label })
    await finger.tap(centreOf((await select.boundingBox())!))
    await select.selectOption(head)
    await settle(500)
  }
  await pickWithFinger("From end", "filled-diamond")
  await pickWithFinger("To end", "diamond")
  check(same(await drawnEnds(page, "r-arrow"), { from: "filled-diamond", to: "diamond", dash: false }), "the finger's picks draw ◆ at from and ◇ at to")
  await shot("ipad-two-heads")
  await tapKey("Dash")
  check((await drawnEnds(page, "r-arrow")).dash, "a tap on Dash dashes it")
  await tapKey("Swap ends")
  check(same(await drawnEnds(page, "r-arrow"), { from: "diamond", to: "filled-diamond", dash: true }), "a tap on ⇄ swaps the heads")
  await shot("ipad-dashed-swapped")
  const undo = page.getByRole("button", { name: /^Undo/ }).first()
  for (const expected of [
    { from: "filled-diamond", to: "diamond", dash: true },
    { from: "filled-diamond", to: "diamond", dash: false },
    { from: "filled-diamond", to: "triangle", dash: false },
    { from: "none", to: "triangle", dash: false },
  ]) {
    await finger.tap(centreOf((await undo.boundingBox())!))
    await settle(500)
    check(same(await drawnEnds(page, "r-arrow"), expected), `a tap on Undo takes back one step (${JSON.stringify(expected)})`)
  }
  await shot("ipad-undone-to-start")
}

const bd58Ends: Scenario = {
  name: "bd58-ends-replay",
  about: "BD-58: every head and the dash in light and dark on the desk and the phone, and the Ends control on a selected arrow with a mouse and ⌘Z (desk) and a finger (iPad)",
  profiles: ["desk", "ipad-land"],
  run: async (proof) => {
    if (proof.profile.hasTouch) {
      await endsWithFinger(proof)
      await proof.page.setViewportSize({ width: 390, height: 844 })
      await heads(proof, "light", "phone")
      await heads(proof, "dark", "phone")
    } else {
      await heads(proof, "light", "desktop")
      await heads(proof, "dark", "desktop")
      await endsWithMouse(proof)
    }
  },
}

export default bd58Ends
