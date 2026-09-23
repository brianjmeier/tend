/** pen-probe: BD-42's probe page in emulation. Without `?probe=pen` nothing
 *  stands over the sheet and the board is as it is; with it, the probe's
 *  summary stands over the sheet's corner, fills in from the five-minute
 *  script played with BD-02's drivers — handwriting (a pen stroke with
 *  pressure and tilt on the iPad, a mouse wave on the desk), a resting
 *  palm, a fingertip tap, a hovering pen, a double-tap edit and a pinch on
 *  the chrome — and stays on screen for the shot. The emulated numbers are
 *  printed as facts; Brian's device runs are BD-52. Exits non-zero when
 *  the probe shows without the parameter, is missing with it, or a line
 *  the drivers can fill in stays empty. */
import { centreOf, type Proof, type Scenario } from "../board-proof/proof"

type ProbeLines = Readonly<Record<string, string>>

const readProbe = (page: Proof["page"]): Promise<ProbeLines> =>
  page.locator("[data-probe]").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.getAttribute("data-probe") ?? "", node.textContent ?? ""])))

const hasRate = (line: string | undefined): boolean => line !== undefined && /^\d+(\.\d)? Hz · coalesced /.test(line)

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

const withFingerAndPen = async ({ board, finger, pen, settle, page, shot }: Proof): Promise<void> => {
  const wave = await waveOf(board)
  const intake = await board.shapeBox("intake")
  if (intake === null) throw new Error("the board holds no intake")
  /* 1. Handwriting. */
  await pen.stroke(wave, { tiltX: 30, tiltY: 10, forceAt: (t) => 0.2 + 0.7 * Math.sin(t * Math.PI) })
  await settle(300)
  /* 2. A resting palm, 40 px radius, below the wave. */
  await finger.rest({ x: wave[40]!.x, y: wave[40]!.y + 60 }, 40, 1200)
  await settle(200)
  /* 3. A fingertip tap on intake. */
  await finger.tap(centreOf(intake))
  await settle(200)
  /* 4. Hover: the pen in the air along the wave. */
  for (const point of wave.slice(0, 40)) await pen.hover(point, { tiltX: 30, tiltY: 10 })
  await settle(200)
  /* 5. A double-tap edit: two fingertip taps on intake, then a pen's second tap witnessed as the browser's dblclick. */
  await finger.tap(centreOf(intake))
  await finger.tap(centreOf(intake))
  await settle(200)
  await pen.tap({ x: wave[0]!.x, y: wave[0]!.y + 120 }, { force: 1, clicks: 2 })
  await settle(400)
  /* The summary, before the chrome's pinch zooms the whole page. */
  await shot("probe")
  /* 6. A pinch on the chrome: two fingers on the sidebar, apart. */
  const sidebar = page.getByText("Planner", { exact: true }).first()
  const chrome = await sidebar.boundingBox()
  await finger.pinch({ x: chrome === null ? 120 : chrome.x + chrome.width / 2, y: chrome === null ? 700 : chrome.y + chrome.height + 200 }, 100, 260, { steps: 16 })
  await settle(400)
}

const withMouse = async ({ board, mouse, page, keys, settle, shot }: Proof): Promise<void> => {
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
  await page.mouse.dblclick(centreOf(intake).x, centreOf(intake).y)
  await settle(300)
  await keys.press("Escape")
  await settle(400)
  await shot("probe")
}

const penProbe: Scenario = {
  name: "pen-probe",
  about: "BD-42: without ?probe=pen nothing stands over the sheet; with it the probe's summary fills in from the emulated pen, finger and mouse and stays on screen",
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
    if (profile.hasTouch) await withFingerAndPen(proof)
    else await withMouse(proof)
    await settle(500)
    const lines = await readProbe(page)
    for (const [key, value] of Object.entries(lines)) fact(`probe ${key}`, value)
    check((await page.locator("[data-pen-probe]").count()) === 1, "the summary stays on screen")
    check(lines["frame-hz"] !== undefined && lines["frame-hz"] !== "—", "the animation frame's rate filled in")
    check(lines.coalesced === "present", "Chromium's getCoalescedEvents was found")
    check(lines.dblclick?.startsWith("yes") === true, "the double-tap fired the browser's dblclick")
    check(lines.pinched?.startsWith(profile.hasTouch ? "yes" : "no") === true, profile.hasTouch ? "the pinch on the chrome zoomed the page (the visual viewport's scale left 1)" : "nothing pinched under a mouse")
    if (profile.hasTouch) {
      check(lines["pointer-types"] === "pen, touch", "the page received pen and touch pointers")
      check(hasRate(lines["moves-pen"]), "the pen's moves have a rate, plain and coalesced")
      check(lines.pressure !== undefined && lines.pressure !== "—", "the pressure range filled in")
      check(lines.tilt === "x 30 … 30° · y 10 … 10°", "the tilt filled in as 30/10")
      check(lines.hover?.startsWith("yes") === true, "the hovering pen filled in")
      check(lines.fingertip !== undefined && lines.fingertip !== "—", "the fingertip's contact filled in")
      check(lines.palm !== undefined && !lines.palm.startsWith("—"), "the palm's contact filled in")
    } else {
      check(lines["pointer-types"] === "mouse", "the page received a mouse")
      check(hasRate(lines["moves-mouse"]), "the mouse's moves have a rate")
      check(lines.hover === "not seen", "a mouse in the air is not a hovering pen")
    }
    await shot("after-the-script")
  },
}

export default penProbe
