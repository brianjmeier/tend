/** hit-areas (BD-10): hit reach and handles are measured on the screen.
 *  From the 2026-09-23 audit: reach was 6 board units whatever the zoom,
 *  so at 44 % an arrow was hittable only within about 2.6 screen px; the
 *  handles were 7 px squares on every screen, and a finger 10 px outside
 *  one dropped the selection instead of resizing.
 *
 *  On the desk the board is zoomed out to 44 %: a click 9 px off "a2"'s
 *  line picks nothing, one 5 px off picks it; "intake"'s handles are 7 px
 *  squares in 24 px zones, and a mouse pressed 6 px outside the SE square
 *  resizes it by the drag, without a jump. On the iPads a finger tap
 *  10 px off "a2" picks it; "intake"'s handles are 12 px squares in 44 px
 *  zones, and a finger landing 10 px outside the SE square resizes it; a
 *  pen 10 px outside "rank"'s NE square resizes "rank". Exits non-zero
 *  when a press misses what it should reach, a handle is the wrong size,
 *  or a resize does not follow the pointer's travel. */
import { centreOf, near, type Box, type Point, type Proof, type Scenario } from "../board-proof/proof"

/** The zoom the audit measured the miss at. */
const ZOOMED_OUT = 0.44
/** ⌘-wheel: 1.2 times per 100 px of wheel (BoardCanvas's ZOOM_PER_100PX). */
const ZOOM_PER_100PX = 1.2

const side = (box: Box | null): string => (box === null ? "none" : `${box.width.toFixed(1)}×${box.height.toFixed(1)}`)
const outsideSe = (square: Box, by: number): Point => ({ x: square.x + square.width + by, y: square.y + square.height + by })
const outsideNe = (square: Box, by: number): Point => ({ x: square.x + square.width + by, y: square.y - by })

/** A point `px` screen pixels below the middle of "a2", rank → deliver:
 *  a straight arrow along y = 88 from rank's right edge to deliver's left. */
const offA2 = async ({ board }: Proof, px: number): Promise<Point> => {
  const onLine = await board.toScreen({ x: 510, y: 88 })
  return { x: onLine.x, y: onLine.y + px }
}

/** The handles a selection wears, as facts and checks: the square drawn
 *  and the zone it is grabbed by, in screen pixels. */
const handlesAre = async ({ board, fact, check }: Proof, who: string, square: number, zone: number): Promise<Box | null> => {
  const drawn = await board.handleBox("se")
  const grabbed = await board.handleZone("se")
  fact(`${who}'s SE handle, square and zone (screen px)`, { square: side(drawn), zone: side(grabbed) })
  check(drawn !== null && near(drawn.width, square, 1.5) && near(drawn.height, square, 1.5), `${who}'s SE square is ${square} px`)
  check(grabbed !== null && grabbed.width >= zone - 0.5 && grabbed.height >= zone - 0.5, `${who}'s SE handle is grabbed by a ${zone} px zone`)
  return drawn
}

const withMouse = async (proof: Proof): Promise<void> => {
  const { board, mouse, keys, page, fact, check, shot, settle } = proof
  /* Zoomed out about the sheet's centre to 44 %, as the audit was. */
  const before = await board.camera()
  const svg = await board.svgBox()
  const centre = centreOf(svg)
  await mouse.move(centre)
  await keys.down("Control")
  await mouse.wheel(0, (-100 * Math.log(ZOOMED_OUT / before.scale)) / Math.log(ZOOM_PER_100PX))
  await keys.up("Control")
  await settle(300)
  const zoomed = await board.camera()
  fact("zoom", `${before.scale.toFixed(3)} → ${zoomed.scale.toFixed(3)}`)
  check(near(zoomed.scale, ZOOMED_OUT, 0.005), `the board is at ${ZOOMED_OUT * 100} %`)

  /* Off the line by 9 px: nothing (a mouse reaches 6); by 5 px: the arrow. */
  await mouse.click(await offA2(proof, 9))
  await settle(200)
  const far = await board.selectedIds()
  fact("selected after a click 9 screen px off a2 at 44 %", far)
  check(far.length === 0, "a click 9 px off a2 picks nothing")
  const near5 = await offA2(proof, 5)
  await mouse.move(near5)
  await shot("zoomed-out-5px-off-a2")
  await mouse.click(near5)
  await settle(200)
  const picked = await board.selectedIds()
  fact("selected after a click 5 screen px off a2 at 44 %", picked)
  check(picked.join() === "a2", "a click 5 px off a2's line at 44 % picks a2")
  await shot("zoomed-out-a2-picked")

  /* Intake's handles at 44 %: a 7 px square in a 24 px zone. */
  const intake = await board.shapeBox("intake")
  check(intake !== null, "the board holds intake")
  if (intake === null) return
  await mouse.click(centreOf(intake))
  await settle(200)
  const square = await handlesAre(proof, "intake (mouse)", 7, 24)
  if (square === null) return
  await shot("zoomed-out-intake-handles")
  /* Pressed 6 px outside the square (inside the zone), dragged +40, +20:
     intake grows by exactly the drag. */
  const from = outsideSe(square, 6)
  const grown = await board.geometry("intake")
  await mouse.drag(from, { x: from.x + 40, y: from.y + 20 }, { steps: 12 })
  await settle(300)
  const after = await board.geometry("intake")
  const scale = (await board.camera()).scale
  fact("intake after a mouse drag from 6 px outside its SE square, +40,+20 screen px (board units)", { before: grown, after })
  check(
    grown !== null && after !== null && near(after.w - grown.w, 40 / scale, 1.5) && near(after.h - grown.h, 20 / scale, 1.5),
    "a mouse 6 px outside the SE square resized intake by the drag",
  )
  check((await board.selectedIds()).join() === "intake", "intake stays selected")
  await shot("zoomed-out-intake-resized")
  await page.waitForTimeout(100)
}

const withFingerAndPen = async (proof: Proof): Promise<void> => {
  const { board, finger, pen, fact, check, shot, settle, pointers, page } = proof
  fact("(pointer: coarse)", await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches))
  const scale = (await board.camera()).scale
  fact("zoom", scale.toFixed(3))

  /* A fingertip reaches 12 px: a tap 10 px off a2 picks it. */
  await finger.tap(await offA2(proof, 10))
  await settle(250)
  const picked = await board.selectedIds()
  fact("selected after a finger tap 10 screen px off a2", picked)
  check(picked.join() === "a2", "a finger tap 10 px off a2's line picks a2")
  await shot("finger-10px-off-a2-picked")

  /* Intake under a finger: 12 px squares in 44 px zones. */
  const intake = await board.shapeBox("intake")
  check(intake !== null, "the board holds intake")
  if (intake === null) return
  await finger.tap(centreOf(intake))
  await settle(250)
  check((await board.selectedIds()).join() === "intake", "a finger tap picked intake")
  const square = await handlesAre(proof, "intake (finger)", 12, 44)
  if (square === null) return
  await shot("finger-intake-handles")

  /* A finger landing 10 px outside the SE square, dragged +60, +30. */
  const from = outsideSe(square, 10)
  const before = await board.geometry("intake")
  await pointers.reset()
  await finger.down(from)
  const steps = 16
  for (let step = 1; step <= steps; step += 1) {
    await finger.move({ x: from.x + (60 * step) / steps, y: from.y + (30 * step) / steps })
    if (step === steps / 2) await shot("finger-resizing-mid")
  }
  await finger.up()
  await settle(300)
  const seen = await pointers.take("finger resize")
  check(seen.pointerTypes.join() === "touch", "the resize reached the page as touch pointer events")
  const after = await board.geometry("intake")
  fact("intake after a finger drag from 10 px outside its SE square, +60,+30 screen px (board units)", { before, after })
  check(
    before !== null && after !== null && near(after.w - before.w, 60 / scale, 1.5) && near(after.h - before.h, 30 / scale, 1.5),
    "a finger 10 px outside the SE square resized intake by the drag",
  )
  check((await board.selectedIds()).join() === "intake", "intake stays selected")
  await shot("finger-intake-resized")

  /* A pen, 10 px outside rank's NE square, dragged +40, −20. */
  const rank = await board.shapeBox("rank")
  check(rank !== null, "the board holds rank")
  if (rank === null) return
  await pen.tap(centreOf(rank))
  await settle(250)
  check((await board.selectedIds()).join() === "rank", "a pen tap in Select picked rank")
  const ne = await board.handleBox("ne")
  const neZone = await board.handleZone("ne")
  fact("rank's NE handle after the pen, square and zone (screen px)", { square: side(ne), zone: side(neZone) })
  check(ne !== null && near(ne.width, 12, 1.5), "rank's NE square is 12 px under a pen")
  if (ne === null) return
  const penFrom = outsideNe(ne, 10)
  const rankBefore = await board.geometry("rank")
  await pointers.reset()
  await pen.stroke(
    Array.from({ length: 13 }, (_, step) => ({ x: penFrom.x + (40 * step) / 12, y: penFrom.y - (20 * step) / 12 })),
    { forceAt: () => 0.5 },
  )
  await settle(300)
  const penSeen = await pointers.take("pen resize")
  check(penSeen.pointerTypes.includes("pen"), "the resize reached the page as pen pointer events")
  const rankAfter = await board.geometry("rank")
  fact("rank after a pen drag from 10 px outside its NE square, +40,−20 screen px (board units)", { before: rankBefore, after: rankAfter })
  check(
    rankBefore !== null && rankAfter !== null && near(rankAfter.w - rankBefore.w, 40 / scale, 1.5) && near(rankAfter.h - rankBefore.h, 20 / scale, 1.5),
    "a pen 10 px outside the NE square resized rank by the drag",
  )
  await shot("pen-rank-resized")
}

const hitAreas: Scenario = {
  name: "hit-areas",
  about: "reach and handles in screen pixels: at 44 % a click 5 px off an arrow picks it; handles are 7 px (mouse) or 12 px (finger, pen) in 24 or 44 px zones, and a finger or pen 10 px outside a square resizes",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run: async (proof) => {
    await proof.board.open()
    await proof.board.tool("Select")
    if (proof.profile.hasTouch) await withFingerAndPen(proof)
    else await withMouse(proof)
  },
}

export default hitAreas
