/** shift-resize (BD-07): shift while dragging a corner handle keeps the
 *  box's ratio, anchored at the opposite corner. Ported from the
 *  2026-09-23 audit's desktop-resize run, whose fact was: "intake" grown
 *  to 228×103 by its SE handle, then its NE handle shift-dragged +40,−10 →
 *  268×268, a square that swallowed its neighbour. The same shift-drag on
 *  "rank" is the ticket's visual. Exits non-zero when a ratio drifts by
 *  more than 0.01 or the anchored corner moves. */
import { centreOf, type Box, type Geometry, type Point, type Proof, type Scenario } from "../board-proof/proof"

/* The ratio and the anchor are read from the geometry (board units, the
   stroke left out), which is what the pen sets; the screen-pixel sizes
   are printed as the audit printed them. */
type Extent = Pick<Geometry, "x" | "y" | "w" | "h">
const ratioOf = (box: Extent): number => box.w / box.h
const sw = (box: Extent): Point => ({ x: box.x, y: box.y + box.h })
const size = (box: Box): string => `${Math.round(box.width)}×${Math.round(box.height)} (ratio ${(box.width / box.height).toFixed(2)})`
const boundsOf = (a: Extent, b: Extent): Extent => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x),
  h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y),
})

/** A shift-drag of one corner handle, by (dx, dy) screen px, with a shot mid-way. */
const shiftDragHandle = async ({ board, mouse, keys, shot, check }: Proof, corner: "ne" | "se", dx: number, dy: number, label: string): Promise<void> => {
  const handle = await board.handleBox(corner)
  check(handle !== null, `the selection wears a ${corner} handle`)
  if (handle === null) return
  const from = centreOf(handle)
  const steps = 20
  await keys.down("Shift")
  await mouse.move(from)
  await mouse.down()
  for (let step = 1; step <= steps; step += 1) {
    await mouse.move({ x: from.x + (dx * step) / steps, y: from.y + (dy * step) / steps })
    if (step === steps / 2) await shot(`${label}-mid`)
  }
  await mouse.up()
  await keys.up("Shift")
}

const shiftResizeOf = async (proof: Proof, id: string): Promise<void> => {
  const { board, fact, check, shot, settle } = proof
  const beforeBox = await board.shapeBox(id)
  const before = await board.geometry(id)
  check(beforeBox !== null && before !== null, `the board holds ${id}`)
  if (beforeBox === null || before === null) return
  await shiftDragHandle(proof, "ne", 40, -10, `${id}-shift-resize`)
  await settle(300)
  const afterBox = await board.shapeBox(id)
  const after = await board.geometry(id)
  fact(`${id} shift-resize ne (+40,−10), screen px`, afterBox === null ? null : `${size(beforeBox)} → ${size(afterBox)}`)
  fact(`${id} shift-resize ne (+40,−10), board units`, after === null ? null : `${before.w.toFixed(1)}×${before.h.toFixed(1)} (ratio ${ratioOf(before).toFixed(3)}) → ${after.w.toFixed(1)}×${after.h.toFixed(1)} (ratio ${ratioOf(after).toFixed(3)})`)
  check(after !== null && Math.abs(ratioOf(after) - ratioOf(before)) <= 0.01, `${id} keeps its ratio (${ratioOf(before).toFixed(2)}) within 0.01`)
  check(after !== null && after.w > before.w, `${id} grew`)
  check(after !== null && Math.abs(sw(after).x - sw(before).x) <= 0.5 && Math.abs(sw(after).y - sw(before).y) <= 0.5, `${id}'s SW corner, the anchor, has not moved`)
  await shot(`${id}-shift-resize-after`)
}

const shiftResize: Scenario = {
  name: "shift-resize",
  about: "shift while dragging a corner handle keeps the box's ratio, anchored at the opposite corner, on a single box and on a group",
  profiles: ["desk"],
  run: async (proof) => {
    const { board, mouse, keys, fact, check, settle, shot } = proof
    await board.open()
    await board.tool("Select")
    /* The audit's box: intake grown by its SE handle to 228×103. */
    const intake = await board.shapeBox("intake")
    check(intake !== null, "the board holds intake")
    if (intake === null) return
    await mouse.click(centreOf(intake))
    await settle(200)
    const se = await board.handleBox("se")
    check(se !== null, "intake wears a SE handle")
    if (se === null) return
    await mouse.drag(centreOf(se), { x: centreOf(se).x + 80, y: centreOf(se).y + 50 })
    await settle(300)
    const grown = await board.shapeBox("intake")
    fact("intake se drag (+80,+50)", grown === null ? null : `${size(intake)} → ${size(grown)}`)
    await shiftResizeOf(proof, "intake")

    /* The ticket's visual: rank. */
    const rank = await board.shapeBox("rank")
    check(rank !== null, "the board holds rank")
    if (rank === null) return
    await mouse.click(centreOf(rank))
    await settle(200)
    await shiftResizeOf(proof, "rank")

    /* A group: intake and rank together, by the multi-selection's SE corner. */
    await keys.down("Shift")
    await mouse.click(centreOf((await board.shapeBox("intake"))!))
    await keys.up("Shift")
    await settle(200)
    const picked = await board.selectedIds()
    fact("selected for the group resize", picked)
    check(picked.length === 2, "intake and rank are selected together")
    const a = await board.geometry("intake")
    const b = await board.geometry("rank")
    if (a === null || b === null) return
    const bounds = boundsOf(a, b)
    await shiftDragHandle(proof, "se", 60, 60, "group-shift-resize")
    await settle(300)
    const a2 = await board.geometry("intake")
    const b2 = await board.geometry("rank")
    if (a2 === null || b2 === null) return
    const bounds2 = boundsOf(a2, b2)
    fact("group shift-resize se (+60,+60), board units", `${bounds.w.toFixed(1)}×${bounds.h.toFixed(1)} (ratio ${ratioOf(bounds).toFixed(3)}) → ${bounds2.w.toFixed(1)}×${bounds2.h.toFixed(1)} (ratio ${ratioOf(bounds2).toFixed(3)})`)
    check(Math.abs(ratioOf(bounds2) - ratioOf(bounds)) <= 0.01, `the group's bounds keep their ratio (${ratioOf(bounds).toFixed(2)}) within 0.01`)
    check(bounds2.w > bounds.w, "the group grew")
    check(Math.abs(bounds2.x - bounds.x) <= 0.5 && Math.abs(bounds2.y - bounds.y) <= 0.5, "the group's NW corner, the anchor, has not moved")
    await shot("group-shift-resize-after")
  },
}

export default shiftResize
