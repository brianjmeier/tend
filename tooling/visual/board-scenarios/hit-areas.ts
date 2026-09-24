/** hit-areas (BD-10): hit reach and handles are measured on the screen.
 *  From the 2026-09-23 audit: reach was 6 board units whatever the zoom,
 *  so at 44 % an arrow was hittable only within about 2.6 screen px; the
 *  handles were 7 px squares on every screen, and a finger 10 px outside
 *  one dropped the selection instead of resizing.
 *
 *  Every profile plays the same run with a mouse, a finger and a pen, at
 *  44 % — where the handles' zones of a default box meet, and where a
 *  wrong zone on top would take a press meant for another corner or for
 *  the box itself:
 *
 *  - reach: a mouse click 9 px off "a2" picks nothing and one 5 px off
 *    picks it; a finger tap and a pen tap 10 px off pick it;
 *  - the handles follow what pressed last: 12 px squares in 44 px zones
 *    after a finger, 7 px in 24 px after a mouse, on a coarse screen too;
 *  - a zone gives way: a finger tap on "a1" 10 px right of intake's edge,
 *    inside intake's corner zones, picks a1;
 *  - intake's corners stay their own: a finger on the lower part of the
 *    NW square drags the NW corner, and a finger inside intake near that
 *    corner, off the square, moves intake;
 *  - a still tap in a zone changes nothing: the next undo takes back the
 *    move before it, not an empty step;
 *  - a mouse 6 px outside intake's SE square resizes it by the drag;
 *  - a pen 10 px outside rank's NE square resizes rank, and a pen on the
 *    lower part of its NW square drags that corner.
 *
 *  Exits non-zero when a press misses what it should reach, a handle is
 *  the wrong size, the wrong corner moves, or a tap leaves a step. */
import { centreOf, near, type Box, type Geometry, type Point, type Proof, type Scenario } from "../board-proof/proof"

/** The zoom the audit measured the miss at. */
const ZOOMED_OUT = 0.44
/** ⌘-wheel: 1.2 times per 100 px of wheel (BoardCanvas's ZOOM_PER_100PX). */
const ZOOM_PER_100PX = 1.2

const side = (box: Box | null): string => (box === null ? "none" : `${box.width.toFixed(1)}×${box.height.toFixed(1)}`)
const outsideSe = (square: Box, by: number): Point => ({ x: square.x + square.width + by, y: square.y + square.height + by })
const outsideNe = (square: Box, by: number): Point => ({ x: square.x + square.width + by, y: square.y - by })
const moved = (point: Point, by: Point): Point => ({ x: point.x + by.x, y: point.y + by.y })

/** A point `px` screen pixels below the middle of "a2", rank → deliver:
 *  a straight arrow along y = 88 from rank's right edge to deliver's left. */
const offA2 = async ({ board }: Proof, px: number): Promise<Point> => {
  const onLine = await board.toScreen({ x: 510, y: 88 })
  return { x: onLine.x, y: onLine.y + px }
}

/** Whether `after` is `before` with its NW corner moved by (dx, dy) board
 *  units and its SE corner where it was. */
const nwMovedBy = (before: Geometry | null, after: Geometry | null, dx: number, dy: number): boolean =>
  before !== null &&
  after !== null &&
  near(after.x - before.x, dx, 1.5) &&
  near(after.y - before.y, dy, 1.5) &&
  near(after.x + after.w, before.x + before.w, 1.5) &&
  near(after.y + after.h, before.y + before.h, 1.5)

/** The handles a selection wears, as facts and checks: the square drawn
 *  and the zone it is grabbed by, in screen pixels. A corner's zone
 *  reaches half its side out past the handle; toward the box it stops at
 *  the box's middle, so the corners' zones never overlap. */
const handlesAre = async ({ board, fact, check }: Proof, who: string, square: number, zone: number): Promise<Box | null> => {
  const drawn = await board.handleBox("se")
  const grabbed = await board.handleZone("se")
  fact(`${who}'s SE handle, square and zone (screen px)`, { square: side(drawn), zone: side(grabbed) })
  check(drawn !== null && near(drawn.width, square, 1.5) && near(drawn.height, square, 1.5), `${who}'s SE square is ${square} px`)
  const at = drawn === null ? null : centreOf(drawn)
  check(
    at !== null && grabbed !== null && near(grabbed.x + grabbed.width, at.x + zone / 2, 1) && near(grabbed.y + grabbed.height, at.y + zone / 2, 1),
    `${who}'s SE handle is grabbed by a zone reaching ${zone / 2} px out`,
  )
  return drawn
}

/** Zoomed out about the sheet's centre to 44 %, as the audit was. */
const zoomOut = async ({ board, mouse, keys, fact, check, settle }: Proof): Promise<number> => {
  const before = await board.camera()
  await mouse.move(centreOf(await board.svgBox()))
  await keys.down("Control")
  await mouse.wheel(0, (-100 * Math.log(ZOOMED_OUT / before.scale)) / Math.log(ZOOM_PER_100PX))
  await keys.up("Control")
  await settle(300)
  const zoomed = await board.camera()
  fact("zoom", `${before.scale.toFixed(3)} → ${zoomed.scale.toFixed(3)}`)
  check(near(zoomed.scale, ZOOMED_OUT, 0.005), `the board is at ${ZOOMED_OUT * 100} %`)
  return zoomed.scale
}

/** A mouse reaches 6 px, a fingertip and a pencil 12. */
const reach = async (proof: Proof, who: "mouse" | "finger" | "pen"): Promise<void> => {
  const { board, mouse, finger, pen, keys, fact, check, shot, settle } = proof
  const tap = (at: Point) => (who === "mouse" ? mouse.click(at) : who === "finger" ? finger.tap(at) : pen.tap(at))
  await keys.press("Escape")
  await settle(150)
  if (who === "mouse") {
    await mouse.click(await offA2(proof, 9))
    await settle(200)
    const far = await board.selectedIds()
    fact("selected after a click 9 screen px off a2", far)
    check(far.length === 0, "a click 9 px off a2 picks nothing")
  }
  const px = who === "mouse" ? 5 : 10
  await tap(await offA2(proof, px))
  await settle(250)
  const picked = await board.selectedIds()
  fact(`selected after a ${who} press ${px} screen px off a2`, picked)
  check(picked.join() === "a2", `a ${who} press ${px} px off a2's line picks a2`)
  await shot(`${who}-${px}px-off-a2-picked`)
}

/** The press on the lower part of a NW square, dragged 10 px up and out:
 *  that corner follows, the opposite one stays. */
const nwSquareDrag = async (proof: Proof, who: "finger" | "pen", id: string, scale: number): Promise<void> => {
  const { board, finger, pen, fact, check, shot, settle } = proof
  const nw = await board.handleBox("nw")
  check(nw !== null, `${id} wears a NW square under the ${who}`)
  if (nw === null) return
  const from = moved(centreOf(nw), { x: 0, y: nw.height / 2 - 1 })
  const before = await board.geometry(id)
  const path = Array.from({ length: 13 }, (_, step) => moved(from, { x: (-10 * step) / 12, y: (-10 * step) / 12 }))
  if (who === "finger") await finger.drag(from, path.at(-1)!, { steps: 12 })
  else await pen.stroke(path, { forceAt: () => 0.5 })
  await settle(300)
  const after = await board.geometry(id)
  fact(`${id} after a ${who} drag from the lower part of its NW square, −10,−10 screen px (board units)`, { before, after })
  check(nwMovedBy(before, after, -10 / scale, -10 / scale), `the ${who} on ${id}'s NW square drags the NW corner, and only it`)
  await shot(`${who}-${id}-nw-corner-dragged`)
}

const run = async (proof: Proof): Promise<void> => {
  const { board, mouse, finger, pen, keys, page, fact, check, shot, settle, pointers } = proof
  await board.open()
  await board.tool("Select")
  fact("(pointer: coarse)", await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches))
  const scale = await zoomOut(proof)
  await shot("zoomed-out")

  await reach(proof, "mouse")
  await reach(proof, "finger")

  /* Intake's handles follow the pointer that pressed last. */
  const intake = await board.shapeBox("intake")
  check(intake !== null, "the board holds intake")
  if (intake === null) return
  await finger.tap(centreOf(intake))
  await settle(250)
  check((await board.selectedIds()).join() === "intake", "a finger tap picked intake")
  await handlesAre(proof, "intake (finger)", 12, 44)
  await shot("finger-intake-handles")
  await mouse.click(centreOf(intake))
  await settle(250)
  await handlesAre(proof, "intake (mouse)", 7, 24)
  await shot("mouse-intake-handles")
  await finger.tap(centreOf(intake))
  await settle(250)
  await handlesAre(proof, "intake (finger again)", 12, 44)

  /* A finger tap on a1, 10 px right of intake's edge — inside intake's
     corner zones, off its squares — picks a1. */
  const onA1 = await board.toScreen({ x: 200, y: 88 })
  await pointers.reset()
  await finger.tap(moved(onA1, { x: 10, y: 0 }))
  await settle(250)
  const seenTap = await pointers.take("finger tap on a1")
  check(seenTap.pointerTypes.join() === "touch", "the tap on a1 reached the page as touch pointer events")
  const yielded = await board.selectedIds()
  fact("selected after a finger tap on a1 10 px right of intake's edge, with intake picked", yielded)
  check(yielded.join() === "a1", "intake's corner zones give way to a1 under them")
  await shot("finger-a1-picked-through-intake-zone")

  /* Back on intake, at 44 % (70×25 px on screen). */
  await finger.tap(centreOf((await board.shapeBox("intake"))!))
  await settle(250)
  await nwSquareDrag(proof, "finger", "intake", scale)

  /* Inside intake near its NW corner, off the square: intake moves. */
  const nw = await board.handleBox("nw")
  check(nw !== null, "intake wears a NW square")
  if (nw === null) return
  const inside = moved(centreOf(nw), { x: 9, y: 8 })
  const beforeMove = await board.geometry("intake")
  await finger.drag(inside, moved(inside, { x: 20, y: 0 }), { steps: 12 })
  await settle(300)
  const afterMove = await board.geometry("intake")
  fact("intake after a finger drag from 9,8 px inside its NW corner, +20,0 screen px (board units)", { before: beforeMove, after: afterMove })
  check(
    beforeMove !== null && afterMove !== null && near(afterMove.x - beforeMove.x, 20 / scale, 1.5) && near(afterMove.y, beforeMove.y, 0.5) && near(afterMove.w, beforeMove.w, 0.5),
    "a finger inside intake near its corner, off the square, moves intake",
  )
  await shot("finger-intake-moved-by-its-body")

  /* A still finger tap in the SE zone: nothing changes, and the next undo
     takes back the move. */
  const se = await board.handleBox("se")
  check(se !== null, "intake wears a SE square")
  if (se === null) return
  await finger.tap(outsideSe(se, 10))
  await settle(250)
  const afterTap = await board.geometry("intake")
  fact("intake after a still finger tap 10 px outside its SE square (board units)", afterTap)
  check(afterTap !== null && afterMove !== null && near(afterTap.w, afterMove.w, 0.5) && near(afterTap.x, afterMove.x, 0.5), "a still tap in the zone changes nothing")
  check((await board.selectedIds()).join() === "intake", "intake stays picked")
  await keys.press("Control+z")
  await settle(300)
  const undone = await board.geometry("intake")
  fact("intake after one undo (board units)", undone)
  check(undone !== null && beforeMove !== null && near(undone.x, beforeMove.x, 0.5), "the undo after the tap takes back the move: the tap left no step")
  await shot("undo-took-back-the-move")

  /* A mouse 6 px outside intake's SE square, +40, +20. */
  await mouse.click(centreOf((await board.shapeBox("intake"))!))
  await settle(250)
  const square = await handlesAre(proof, "intake (mouse, again)", 7, 24)
  if (square === null) return
  const from = outsideSe(square, 6)
  const grown = await board.geometry("intake")
  await mouse.drag(from, { x: from.x + 40, y: from.y + 20 }, { steps: 12 })
  await settle(300)
  const after = await board.geometry("intake")
  fact("intake after a mouse drag from 6 px outside its SE square, +40,+20 screen px (board units)", { before: grown, after })
  check(
    grown !== null && after !== null && near(after.w - grown.w, 40 / scale, 1.5) && near(after.h - grown.h, 20 / scale, 1.5),
    "a mouse 6 px outside the SE square resized intake by the drag",
  )
  check((await board.selectedIds()).join() === "intake", "intake stays selected")
  await shot("mouse-intake-resized")

  /* The pen: reach off a2, then rank's corners. */
  await reach(proof, "pen")
  const rank = await board.shapeBox("rank")
  check(rank !== null, "the board holds rank")
  if (rank === null) return
  await pen.tap(centreOf(rank))
  await settle(250)
  check((await board.selectedIds()).join() === "rank", "a pen tap in Select picked rank")
  const ne = await board.handleBox("ne")
  fact("rank's NE handle after the pen, square and zone (screen px)", { square: side(ne), zone: side(await board.handleZone("ne")) })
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
  await nwSquareDrag(proof, "pen", "rank", scale)
}

const hitAreas: Scenario = {
  name: "hit-areas",
  about:
    "reach and handles in screen pixels, at 44 % with a mouse, a finger and a pen: presses reach a2 5 px (mouse) or 10 px (finger, pen) off; handles follow the last pointer; zones give way to a1 and to intake's body; each corner is its own; a still tap leaves no undo step",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run,
}

export default hitAreas
