/** pen-probe: BD-42's probe page in emulation. Without `?probe=pen` nothing
 *  stands over the sheet and the board is as it is; with it, the probe's
 *  summary stands across the sheet's top, fills in from the five-minute
 *  script played with BD-02's drivers — handwriting (a pen stroke with
 *  pressure and tilt on the iPad, a mouse wave on the desk), a resting
 *  palm, a fingertip tap, a hovering pen, a double-tap edit and a pinch on
 *  the chrome — and stays on screen for the shot. Each step's line is read
 *  before and after the step, so a check says what that step did: the
 *  fingertip tap is the contact it added, the double-tap is the dblclick it
 *  added. The band is held to the sheet: whole, clear of the strip, and
 *  clear of the box the script taps and double-taps (so the editor that
 *  opens on it can be seen), at the profile's size and at a short viewport
 *  (the 11-inch iPad in Safari's landscape chrome), and shot under the dark
 *  appearance too. The emulated numbers are printed as facts; Brian's device
 *  runs are BD-52. Exits non-zero when the probe shows without the
 *  parameter, is missing with it, a line the drivers can fill in stays
 *  empty, or the band covers the strip or the tapped box. */
import { type Box, centreOf, type Proof, type Scenario } from "../board-proof/proof"

type ProbeLines = Readonly<Record<string, string>>

const readProbe = (page: Proof["page"]): Promise<ProbeLines> =>
  page.locator("[data-probe]").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.getAttribute("data-probe") ?? "", node.textContent ?? ""])))

const hasRate = (line: string | undefined): boolean => line !== undefined && /^\d+(\.\d)? Hz · coalesced /.test(line)

/** The count a line carries before `unit` ("7 contacts" → 7, "2 dblclicks" → 2); NaN when the line has none. */
const countOf = (line: string | undefined, unit: string): number => {
  const found = new RegExp(`(\\d+) ${unit}`).exec(line ?? "")
  return found === null ? Number.NaN : Number(found[1])
}
const contactsOf = async (page: Proof["page"]): Promise<number> => countOf((await readProbe(page)).palm, "contact")
const doubleClicksOf = async (page: Proof["page"]): Promise<number> => countOf((await readProbe(page)).dblclick, "dblclick")

/** What a step was seen to add: the count before it and after it. */
type Counted = { readonly before: number; readonly after: number }
type Witness = {
  /** The fingertip tap's contact (touch profiles). */
  readonly tap: Counted | null
  /** The double-tap's dblclick. */
  readonly doubleTap: Counted
}

/** The 11-inch iPad Pro in Safari's landscape chrome: 1194 logical px wide, the page about 760 tall. */
const SHORT_VIEWPORT = { width: 1194, height: 760 }

/** A wave across empty sheet below the fixture's shapes, as smoke draws it. */
const waveOf = async (board: Proof["board"]) => {
  const svg = await board.svgBox()
  const start = await board.toScreen({ x: 60, y: 470 })
  const width = Math.min(400, svg.x + svg.width - 40 - start.x)
  return Array.from({ length: 80 }, (_, index) => ({
    x: start.x + (index / 79) * width,
    y: Math.min(svg.y + svg.height - 40, start.y + Math.sin(index / 6) * 18),
  }))
}

/** Steps 1–5 with a finger and a pen; the pinch is `pinchOnChrome`, after the shots. */
const withFingerAndPen = async ({ board, finger, pen, settle, page }: Proof): Promise<Witness> => {
  const wave = await waveOf(board)
  const intake = await board.shapeBox("intake")
  if (intake === null) throw new Error("the board holds no intake")
  /* 1. Handwriting. */
  await pen.stroke(wave, { tiltX: 30, tiltY: 10, forceAt: (t) => 0.2 + 0.7 * Math.sin(t * Math.PI) })
  await settle(300)
  /* 2. A resting palm, 40 px radius, below the wave. */
  await finger.rest({ x: wave[40]!.x, y: wave[40]!.y + 60 }, 40, 1200)
  await settle(200)
  /* 3. A fingertip tap on intake: one more contact, the fingertip's. */
  const contactsBefore = await contactsOf(page)
  await finger.tap(centreOf(intake))
  await settle(200)
  const tap = { before: contactsBefore, after: await contactsOf(page) }
  /* 4. Hover: the pen in the air along the wave. */
  for (const point of wave.slice(0, 40)) await pen.hover(point, { tiltX: 30, tiltY: 10 })
  await settle(200)
  /* 5. A double-tap edit: two fingertip taps on intake, and the dblclick the browser makes of them alone. */
  const doubleClicksBefore = await doubleClicksOf(page)
  await finger.tap(centreOf(intake))
  await finger.tap(centreOf(intake))
  await settle(400)
  return { tap, doubleTap: { before: doubleClicksBefore, after: await doubleClicksOf(page) } }
}

/* 6. A pinch on the chrome: two fingers on the sidebar, apart. In emulation
   this zooms the whole page, so it comes after the shots. */
const pinchOnChrome = async ({ finger, settle, page }: Proof): Promise<void> => {
  const sidebar = page.getByText("Planner", { exact: true }).first()
  const chrome = await sidebar.boundingBox()
  await finger.pinch({ x: chrome === null ? 120 : chrome.x + chrome.width / 2, y: chrome === null ? 700 : chrome.y + chrome.height + 200 }, 100, 260, { steps: 16 })
  await settle(400)
}

const withMouse = async ({ board, mouse, page, keys, settle }: Proof): Promise<Witness> => {
  const wave = await waveOf(board)
  const intake = await board.shapeBox("intake")
  if (intake === null) throw new Error("the board holds no intake")
  /* 1. Handwriting, with the mouse. */
  await mouse.move(wave[0]!)
  await mouse.down()
  for (const point of wave) await mouse.move(point)
  await mouse.up()
  await settle(300)
  /* 4. Hover: the mouse in the air. */
  for (const point of wave.slice(0, 40)) await mouse.move(point)
  /* 5. A double-click edit on intake, then Escape. */
  const doubleClicksBefore = await doubleClicksOf(page)
  await page.mouse.dblclick(centreOf(intake).x, centreOf(intake).y)
  await settle(300)
  await keys.press("Escape")
  await settle(400)
  return { tap: null, doubleTap: { before: doubleClicksBefore, after: await doubleClicksOf(page) } }
}

/** Where the band stands: inside the sheet, above the strip, whole (nothing of it clipped), and off the box the script taps. */
type Fit = {
  readonly inSheet: boolean
  readonly clearOfStrip: boolean
  readonly whole: boolean
  /** The tapped box's bounding box lies outside the band's: what the script taps, and the editor it opens, can be seen. */
  readonly clearOfTapped: boolean
  readonly box: { readonly top: number; readonly bottom: number; readonly width: number }
  readonly tapped: { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number }
}

const fitOf = (page: Proof["page"], tapped: Box): Promise<Fit> =>
  page.locator("[data-pen-probe]").evaluate((card, tapped) => {
    const sheet = card.parentElement?.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    const strip = document.querySelector('[role="toolbar"][aria-label="Tools"]')?.getBoundingClientRect()
    const tappedBox = { top: tapped.y, bottom: tapped.y + tapped.height, left: tapped.x, right: tapped.x + tapped.width }
    return {
      inSheet: sheet !== undefined && box.top >= sheet.top && box.bottom <= sheet.bottom,
      clearOfStrip: strip !== undefined && box.bottom <= strip.top,
      whole: card.scrollHeight <= card.clientHeight + 1 && card.scrollWidth <= card.clientWidth + 1,
      clearOfTapped: tappedBox.top >= box.bottom || tappedBox.bottom <= box.top || tappedBox.left >= box.right || tappedBox.right <= box.left,
      box: { top: Math.round(box.top), bottom: Math.round(box.bottom), width: Math.round(box.width) },
      tapped: { top: Math.round(tappedBox.top), bottom: Math.round(tappedBox.bottom), left: Math.round(tappedBox.left), right: Math.round(tappedBox.right) },
    }
  }, tapped)

const cardBackground = (page: Proof["page"]): Promise<string> => page.locator("[data-pen-probe]").evaluate((card) => getComputedStyle(card).backgroundColor)

/** The band's fit at a size, against the box the script taps ("intake"), read where it stands now. */
const checkFit = async (proof: Proof, where: string): Promise<void> => {
  const intake = await proof.board.shapeBox("intake")
  if (intake === null) throw new Error("the board holds no intake")
  const fit = await fitOf(proof.page, intake)
  proof.fact(`probe band ${where}`, fit.box)
  proof.fact(`tapped box (intake) ${where}`, fit.tapped)
  proof.check(fit.inSheet, `the band stands inside the sheet ${where}`)
  proof.check(fit.clearOfStrip, `the band stops above the tool strip ${where}`)
  proof.check(fit.whole, `the whole summary and script are in view ${where}`)
  proof.check(fit.clearOfTapped, `the band leaves the tapped box in view ${where}`)
}

const penProbe: Scenario = {
  name: "pen-probe",
  about: "BD-42: without ?probe=pen nothing stands over the sheet; with it the probe's summary fills in from the emulated pen, finger and mouse, stays whole, clear of the strip and off the tapped box at the profile's size, at a short viewport and in the dark, and stays on screen",
  profiles: ["desk", "ipad-land"],
  run: async (proof) => {
    const { page, board, profile, shot, fact, check, settle } = proof
    await board.open()
    check((await page.locator("[data-pen-probe]").count()) === 0, "without ?probe=pen nothing stands over the sheet")
    const plainIds = await board.shapeIds()
    await shot("without-probe")
    await page.goto(`${page.url()}&probe=pen`, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    await board.open()
    check((await page.locator("[data-pen-probe]").count()) === 1, "with ?probe=pen the probe's summary stands over the sheet")
    check((await board.shapeIds()).join() === plainIds.join(), "the board holds the same shapes with the probe on")
    fact("probe lines before the script", await readProbe(page))
    await board.tool("Pencil")
    const witness = profile.hasTouch ? await withFingerAndPen(proof) : await withMouse(proof)
    await settle(500)
    const lines = await readProbe(page)
    for (const [key, value] of Object.entries(lines)) fact(`probe ${key}`, value)
    check((await page.locator("[data-pen-probe]").count()) === 1, "the summary stays on screen")
    check(lines["frame-hz"] !== undefined && lines["frame-hz"] !== "—", "the animation frame's rate filled in")
    check(lines.coalesced === "present", "Chromium's getCoalescedEvents was found")
    fact("dblclicks across the double-tap", witness.doubleTap)
    check(witness.doubleTap.after === witness.doubleTap.before + 1, profile.hasTouch ? "the two fingertip taps fired one dblclick of the browser's own" : "the double-click fired one dblclick")
    check(lines.gesture === "not seen", "Chromium fires no WebKit gesturechange")
    check(lines.pinched?.startsWith("no") === true, "nothing has pinched before the chrome is pinched")
    if (profile.hasTouch) {
      check(lines["pointer-types"] === "pen, touch", "the page received pen and touch pointers")
      check(hasRate(lines["moves-pen"]), "the pen's moves have a rate, plain and coalesced")
      check(lines.pressure !== undefined && lines.pressure !== "—", "the pressure range filled in")
      check(lines.tilt === "x 30 … 30° · y 10 … 10°", "the tilt filled in as 30/10")
      check(lines.hover?.startsWith("yes") === true, "the hovering pen filled in")
      fact("contacts across the fingertip tap", witness.tap)
      check(witness.tap !== null && witness.tap.after === witness.tap.before + 1, "the fingertip tap was counted as one contact")
      check(lines.fingertip === "2 × 2 px", "the fingertip reads as the driver's 2 × 2 px contact")
      check(lines.palm?.startsWith("80 × 80 px") === true, "the palm reads as the 40 px radius the script rested")
    } else {
      check(lines["pointer-types"] === "mouse", "the page received a mouse")
      check(hasRate(lines["moves-mouse"]), "the mouse's moves have a rate")
      check(lines.hover === "not seen", "a mouse in the air is not a hovering pen")
    }
    /* The band on the sheet: whole, clear of the strip and off the tapped box, at this size and, on the iPad, at Safari's shorter one. */
    await checkFit(proof, `at ${profile.viewport.width}×${profile.viewport.height}`)
    await shot("probe")
    if (profile.hasTouch) {
      await page.setViewportSize(SHORT_VIEWPORT)
      await settle(400)
      await checkFit(proof, `at ${SHORT_VIEWPORT.width}×${SHORT_VIEWPORT.height}`)
      await shot("short-viewport")
      await page.setViewportSize(profile.viewport)
      await settle(400)
    }
    /* The same band under the dark appearance: its tokens swap. */
    const light = await cardBackground(page)
    const appearance = await page.evaluate(() => document.documentElement.dataset.appearance ?? null)
    await page.evaluate(() => {
      document.documentElement.dataset.appearance = "dark"
    })
    await settle(300)
    const dark = await cardBackground(page)
    fact("probe band background", { light, dark })
    check(light !== dark, "the band's colours swap under the dark appearance")
    await shot("probe-dark")
    await page.evaluate((was) => {
      if (was === null) delete document.documentElement.dataset.appearance
      else document.documentElement.dataset.appearance = was
    }, appearance)
    await settle(300)
    if (profile.hasTouch) {
      /* The viewport line before the pinch (the short viewport above shrank
         it once, unzoomed, as a window does); the pinch must add nothing. */
      const viewportBefore = (await readProbe(page)).viewport
      await pinchOnChrome(proof)
      const pinched = await readProbe(page)
      fact("probe pinched after the chrome's pinch", pinched.pinched)
      fact("probe viewport across the chrome's pinch", { before: viewportBefore, after: pinched.viewport })
      check(pinched.pinched?.startsWith("yes") === true, "the pinch on the chrome zoomed the page (the visual viewport's scale left 1)")
      check(pinched.viewport === viewportBefore, "the pinch's smaller viewport is not counted as a keyboard: the line reads as before it")
    }
    await shot("after-the-script")
  },
}

export default penProbe
