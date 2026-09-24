/** drag-cost (BD-05): a one-box drag re-renders what moved, not the whole
 *  board. Ported from the 2026-09-23 audit's profile-96-shapes run, whose
 *  fact was about 275 ms per pointermove at 96 shapes (worst frame 2.1 s)
 *  and a 44 s drag at 384. The whiteboard's dozen shapes are duplicated
 *  with ⌘A ⌘D until 96 are painted, "intake" is dragged 40 steps, and the
 *  moves' frame timing is taken; then again at 384. Exits non-zero when
 *  the 96-shape drag's moves have a long task (50 ms or more) or their
 *  event-to-paint p95 is over 16.7 ms (60 fps), or the 384-shape drag's
 *  moves' p95 is over 33 ms. The press and the release are printed too.
 *  Desk only: the numbers want `--prod` on an idle machine. */
import type { Proof, Scenario } from "../board-proof/proof"
import { SNAP_PX } from "../../../packages/renderer/src/boards/snap"

/** The frame budget at which tldraw, Figma and Freeform drag hundreds of shapes. */
const P95_AT_96_MS = 16.7
const P95_AT_384_MS = 33

/** ⌘A ⌘D until the sheet paints `wanted` shapes (each round doubles them,
 *  offset 10 px), then Escape so nothing stands selected. */
const duplicateTo = async ({ board, keys, settle, check, fact }: Proof, wanted: number): Promise<void> => {
  for (let round = 0; round < 8 && (await board.shapeIds()).length < wanted; round += 1) {
    await keys.press("ControlOrMeta+a")
    await keys.press("ControlOrMeta+d")
    /* The stand-in daemon fits and routes the doubled board before the
       next round: wait for the count to land. */
    for (let waited = 0; waited < 40 && (await board.shapeIds()).length < wanted; waited += 1) await settle(250)
  }
  await keys.press("Escape")
  await settle(400)
  const painted = (await board.shapeIds()).length
  fact(`shapes painted`, painted)
  check(painted === wanted, `the sheet paints ${wanted} shapes`)
}

/** A 40-step drag of "intake" by (+200, +160) from a point near its NW
 *  corner — clear of the copies, which sit 10 px down and right of it.
 *  The moves are timed on their own: they are the drag's frames, the
 *  ones the criteria are about. The press and the release are timed
 *  after them as a fact — the release is where the patch is applied,
 *  fitted and routed, which is the daemon's work and not a paint's. */
const dragIntake = async ({ board, mouse, settle, timing, fact, check, shot }: Proof, label: string) => {
  const box = await board.shapeBox("intake")
  const before = await board.geometry("intake")
  check(box !== null && before !== null, "the board holds intake")
  if (box === null || before === null) return null
  const from = { x: box.x + 8, y: box.y + 8 }
  const to = { x: from.x + 200, y: from.y + 160 }
  const steps = 40
  await mouse.move(from)
  await timing.reset()
  await mouse.down()
  await settle(100)
  const press = await timing.take(`${label} press`)
  for (let step = 1; step <= steps; step += 1) await mouse.move({ x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps })
  await settle(100)
  const summary = await timing.take(`${label} drag, ${steps} moves`)
  await mouse.up()
  await settle(400)
  const release = await timing.take(`${label} release`)
  fact(`${label} press and release, ms to paint`, { press: press.max, release: release.max, releaseLongTasks: release.longTasks })
  const after = await board.geometry("intake")
  const { scale } = await board.camera()
  fact(`intake before the ${label} drag`, before)
  fact(`intake after the ${label} drag`, after)
  /* BD-09 may align the released box by up to six screen pixels. This
   * scenario measures paint cost, while still proving the drag landed near
   * the hand rather than silently going elsewhere. */
  check(after !== null && Math.abs((after.x - before.x) * scale - 200) <= SNAP_PX + 0.01 && Math.abs((after.y - before.y) * scale - 160) <= SNAP_PX + 0.01, `intake moved 200 × 160 screen px, allowing at most ${SNAP_PX} px of alignment (${label})`)
  await shot(`${label}-after-drag`)
  return summary
}

const dragCost: Scenario = {
  name: "drag-cost",
  about: "a 40-step drag of one box among 96 shapes paints every frame within 16.7 ms with no long task, and within 33 ms among 384",
  profiles: ["desk"],
  run: async (proof) => {
    const { board, check } = proof
    await board.open()
    await board.tool("Select")
    await duplicateTo(proof, 96)
    const at96 = await dragIntake(proof, "96-shape")
    if (at96 !== null) {
      check(at96.longTasks === 0, `no long task (50 ms or more) during the 96-shape drag's moves (there were ${at96.longTasks}, worst ${at96.worstTaskMs} ms)`)
      check(at96.p95 <= P95_AT_96_MS, `event-to-paint p95 over the 96-shape drag's moves is ${P95_AT_96_MS} ms or less (it was ${at96.p95} ms)`)
    }
    await duplicateTo(proof, 384)
    const at384 = await dragIntake(proof, "384-shape")
    if (at384 !== null) check(at384.p95 <= P95_AT_384_MS, `event-to-paint p95 over the 384-shape drag's moves is ${P95_AT_384_MS} ms or less (it was ${at384.p95} ms)`)
  },
}

export default dragCost
