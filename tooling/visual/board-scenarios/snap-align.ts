/** BD-09: intake returns to rank's top edge from three screen pixels away.
 * The live box and its guide are read before release, on desk mouse and iPad
 * finger; the committed box is read after release. */
import { centreOf, near, type Point, type Proof, type Scenario } from "../board-proof/proof"

const STEPS = 12
const between = (from: Point, to: Point, t: number): Point => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
})

const heldDrag = async (proof: Proof, from: Point, to: Point): Promise<() => Promise<void>> => {
  if (proof.profile.name === "desk") {
    await proof.mouse.move(from)
    await proof.mouse.down()
    for (let step = 1; step <= STEPS; step += 1) await proof.mouse.move(between(from, to, step / STEPS))
    return () => proof.mouse.up()
  }
  await proof.finger.down(from)
  for (let step = 1; step <= STEPS; step += 1) await proof.finger.move(between(from, to, step / STEPS))
  return () => proof.finger.up()
}

const snapAlign: Scenario = {
  name: "snap-align",
  about: "intake dragged to three screen pixels from rank's top shows one guide and lands exactly aligned on desk and iPad",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run: async (proof) => {
    const { board, mouse, finger, profile, page, fact, check, shot, settle } = proof
    await board.open()
    await board.tool("Select")
    const initial = await board.shapeBox("intake")
    const rank = await board.geometry("rank")
    check(initial !== null && rank !== null, "intake and rank stand on the board")
    if (initial === null || rank === null) return
    await shot("initially-aligned")

    const first = centreOf(initial)
    const away = { x: first.x, y: first.y + 80 }
    if (profile.name === "desk") await mouse.drag(first, away, { steps: STEPS })
    else await finger.drag(first, away, { steps: STEPS })
    await settle(200)
    const before = await board.geometry("intake")
    const moved = await board.shapeBox("intake")
    const { scale } = await board.camera()
    check(before !== null && moved !== null, "intake moved off rank's top edge")
    if (before === null || moved === null) return
    check(Math.abs(before.y - rank.y) * scale > 6, "intake stands beyond the six-pixel snap threshold before the alignment drag")
    await shot("off-line")

    const from = centreOf(moved)
    const to = { x: from.x, y: from.y + (rank.y - before.y) * scale - 3 }
    const release = await heldDrag(proof, from, to)
    await settle(150)
    const mid = await board.geometry("intake")
    const guides = await page.locator('[data-snap-guide="y"]').count()
    fact("intake and rank top, mid-drag (board units)", { intake: mid?.y, rank: rank.y, guides, scale })
    check(mid !== null && near(mid.y, rank.y, 0.01), "intake draws exactly at rank's top before release")
    check(guides === 1, "one horizontal alignment guide shows during the snap")
    await shot("near-aligned-mid-drag")
    await release()
    await settle(300)
    const after = await board.geometry("intake")
    fact("intake after release (board units)", after)
    check(after !== null && near(after.y, rank.y, 0.01), "intake commits exactly at rank's top")
    check(await page.locator("[data-snap-guide]").count() === 0, "the guide leaves when the hand releases")
    await shot("aligned-after-release")
  },
}

export default snapAlign
