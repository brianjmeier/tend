/** groups (BD-22): two boxes and the arrow between them are grouped and move
 *  as one. A band over "intake", "rank" and their arrow "a1" picks the three;
 *  ⌘G groups them on the desk, the island's Group on the iPads. A click on
 *  the bare sheet lets the group go, and a click (a tap) on "intake" alone
 *  picks all three again; a drag of "intake" moves "rank" by the same
 *  distance; a double-click (a pen's double-tap) on "intake" picks only it.
 *  On the desk two ⌘Z take back the move and then the grouping, so the next
 *  click on "intake" picks only it. Exits non-zero when a pick, the move or
 *  an undo comes out otherwise. */
import { centreOf, near, type Point, type Proof, type Scenario } from "../board-proof/proof"

const GROUP = ["a1", "intake", "rank"]
/** The band in board units: across intake and rank, short of the arrows that
 *  leave rank to the right and below. */
const BAND = { from: { x: 30, y: 50 }, to: { x: 455, y: 110 } }
/** The bare sheet, in board units, below intake and clear of the island. */
const BARE = { x: 220, y: 160 }
const DRAG = { x: 0, y: 200 }

const sorted = (ids: readonly string[]): string => [...ids].sort().join()

const bandOn = async (proof: Proof): Promise<{ from: Point; to: Point }> => ({
  from: await proof.board.toScreen(BAND.from),
  to: await proof.board.toScreen(BAND.to),
})

const groupsAndMoves = async (proof: Proof): Promise<void> => {
  const { board, page, keys, finger, pen, mouse, fact, check, shot, settle, profile } = proof
  const isTouch = profile.hasTouch
  await board.tool("Select")
  const band = await bandOn(proof)
  if (isTouch) await pen.stroke([band.from, { x: (band.from.x + band.to.x) / 2, y: (band.from.y + band.to.y) / 2 }, band.to], { force: 0.5 })
  else await mouse.drag(band.from, band.to, { steps: 12 })
  await settle(300)
  const banded = await board.selectedIds()
  fact("selected by the band", banded)
  check(sorted(banded) === GROUP.join(), "the band picked intake, rank and a1")
  await shot("band-picks-three")

  if (isTouch) {
    const press = await page.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Group", exact: true }).boundingBox()
    check(press !== null, "the selection island offers Group")
    if (press === null) return
    await finger.tap(centreOf(press))
  } else {
    await keys.press("ControlOrMeta+g")
  }
  await settle(300)
  await shot("grouped")

  const bare = await board.toScreen(BARE)
  if (isTouch) await finger.tap(bare)
  else await mouse.click(bare)
  await settle(200)
  check((await board.selectedIds()).length === 0, "a press on the bare sheet let the group go")

  const intake = await board.shapeBox("intake")
  check(intake !== null, "the board holds intake")
  if (intake === null) return
  if (isTouch) await finger.tap(centreOf(intake))
  else await mouse.click(centreOf(intake))
  await settle(200)
  const picked = await board.selectedIds()
  fact("selected by one press on intake", picked)
  check(sorted(picked) === GROUP.join(), "one press on intake picked the whole group")
  await shot("press-picks-group")

  const intakeBefore = await board.geometry("intake")
  const rankBefore = await board.geometry("rank")
  if (intakeBefore === null || rankBefore === null) return
  const { scale } = await board.camera()
  const from = centreOf(intake)
  const to = { x: from.x + DRAG.x, y: from.y + DRAG.y }
  if (isTouch) await finger.drag(from, to, { steps: 20 })
  else await mouse.drag(from, to, { steps: 20 })
  await settle(400)
  const intakeAfter = await board.geometry("intake")
  const rankAfter = await board.geometry("rank")
  fact("intake before and after the drag", [intakeBefore, intakeAfter])
  fact("rank before and after the drag", [rankBefore, rankAfter])
  const moved = (before: typeof intakeBefore, after: typeof intakeAfter): boolean =>
    after !== null && near(after.x - before.x, DRAG.x / scale, 1) && near(after.y - before.y, DRAG.y / scale, 1)
  check(moved(intakeBefore, intakeAfter), `intake moved (${DRAG.x}, ${DRAG.y}) screen px`)
  check(moved(rankBefore, rankAfter), "rank moved with it, by the same distance")
  await shot("group-moved-as-one")

  const intakeNow = await board.shapeBox("intake")
  if (intakeNow === null) return
  const at = centreOf(intakeNow)
  if (isTouch) {
    await pen.tap(at, { force: 0.5 })
    await pen.tap(at, { force: 0.5, clicks: 2 })
  } else {
    await page.mouse.dblclick(at.x, at.y)
  }
  await settle(300)
  const member = await board.selectedIds()
  fact("selected by a double press on intake", member)
  check(member.join() === "intake", "a double press inside the group picked only intake")
  check((await board.editor()) === null, "the double press opened no editor")
  await shot("double-press-picks-member")

  if (isTouch) return
  await keys.press("ControlOrMeta+z")
  await settle(300)
  const undoneMove = await board.geometry("intake")
  check(undoneMove !== null && near(undoneMove.x, intakeBefore.x, 0.01) && near(undoneMove.y, intakeBefore.y, 0.01), "the first ⌘Z took back the move")
  await keys.press("ControlOrMeta+z")
  await settle(300)
  await mouse.click(bare)
  await settle(200)
  const intakeBack = await board.shapeBox("intake")
  if (intakeBack === null) return
  await mouse.click(centreOf(intakeBack))
  await settle(200)
  const alone = await board.selectedIds()
  fact("selected by a press on intake after the second ⌘Z", alone)
  check(alone.join() === "intake", "the second ⌘Z took back the grouping: intake is picked alone")
  await shot("undone-to-ungrouped")
}

const groups: Scenario = {
  name: "groups",
  about: "two boxes and their arrow are grouped (⌘G on the desk, the island's Group on the iPads), one press picks all three, they move as one, a double press picks a member, and two ⌘Z undo the move and the grouping",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run: async (proof) => {
    await proof.board.open()
    await groupsAndMoves(proof)
  },
}

export default groups
