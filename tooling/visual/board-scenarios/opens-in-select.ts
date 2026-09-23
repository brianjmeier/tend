/** opens-in-select (BD-04): the board opens in Select, with V pressed in
 *  the strip. On the desk a click picks a box and shows its handles, a
 *  still click in Pencil picks too, and a double-click in Pencil opens the
 *  box's editor. On the iPads a finger tap picks and a finger drag moves;
 *  then, in Pencil, two pen taps on "rank" (the second the browser's
 *  double-click) and one beside it are three dots of ink: "rank" is not
 *  selected and no editor opens. From the audit: the board opened in
 *  Smart draw, a click selected nothing, a finger drag drew, and a
 *  double-click edited only under Select. Exits non-zero when the tool on
 *  open is not select, a pick or a move misses, or a pen tap picks or
 *  edits. */
import { centreOf, type Proof, type Scenario } from "../board-proof/proof"

const near = (a: number, b: number, within = 1): boolean => Math.abs(a - b) <= within

const withMouse = async ({ board, mouse, page, keys, fact, check, shot, settle }: Proof): Promise<void> => {
  const intake = await board.shapeBox("intake")
  const rank = await board.shapeBox("rank")
  check(intake !== null && rank !== null, "the board holds intake and rank")
  if (intake === null || rank === null) return
  await mouse.click(centreOf(intake))
  await settle(200)
  const picked = await board.selectedIds()
  fact("selected after a click on intake, in the tool the board opened in", picked)
  check(picked.join() === "intake", "the click picked intake")
  check((await board.handleBox("ne")) !== null, "intake wears its corner handles")
  await shot("click-picks-with-handles")

  await board.tool("Pencil")
  const idsBefore = (await board.shapeIds()).length
  await mouse.click(centreOf(rank))
  await settle(200)
  fact("selected after a still click on rank in Pencil", await board.selectedIds())
  check((await board.selectedIds()).join() === "rank", "a still click in Pencil picked rank")
  check((await board.shapeIds()).length === idsBefore, "the still click drew nothing")
  /* The label is read first: while the editor is open, the draft stands in its place. */
  const label = await board.label("rank")
  await page.mouse.dblclick(centreOf(rank).x, centreOf(rank).y)
  await settle(300)
  const editor = await board.editor()
  fact("editor after a double-click on rank in Pencil", editor)
  check(editor !== null && editor === label, "the double-click in Pencil opened rank's editor holding its text")
  await shot("pencil-dblclick-editor")
  await keys.press("Escape")
  await settle(200)
  check((await board.editor()) === null, "Escape closed the editor")
  check((await board.shapeIds()).length === idsBefore, "the double-click drew nothing")
}

const withFingerAndPen = async ({ board, finger, pen, fact, check, shot, settle, pointers }: Proof): Promise<void> => {
  const intake = await board.shapeBox("intake")
  check(intake !== null, "the board holds intake")
  if (intake === null) return
  await finger.tap(centreOf(intake))
  await settle(200)
  const picked = await board.selectedIds()
  fact("selected after a finger tap on intake, in the tool the board opened in", picked)
  check(picked.join() === "intake", "a finger tap picked intake")
  await shot("finger-tap-picks")

  const rankBefore = await board.geometry("rank")
  const rankBox = await board.shapeBox("rank")
  check(rankBefore !== null && rankBox !== null, "the board holds rank")
  if (rankBefore === null || rankBox === null) return
  const { scale } = await board.camera()
  const idsBefore = (await board.shapeIds()).length
  await pointers.reset()
  await finger.drag(centreOf(rankBox), { x: centreOf(rankBox).x + 80, y: centreOf(rankBox).y }, { steps: 20 })
  await settle(400)
  const seen = await pointers.take("finger drag")
  check(seen.pointerTypes.join() === "touch", "the drag reached the page as touch pointer events")
  const rankMoved = await board.geometry("rank")
  fact("rank before and after an 80 px finger drag", [rankBefore, rankMoved])
  check(rankMoved !== null && near(rankMoved.x - rankBefore.x, 80 / scale, 1), `the finger drag moved rank 80 screen px (${(80 / scale).toFixed(1)} board units) right, and drew nothing`)
  check((await board.shapeIds()).length === idsBefore, "the finger drag drew nothing")
  await shot("finger-drag-moves")

  /* The pen in Pencil: taps are ink. Picking Pencil lets the selection go. */
  await board.tool("Pencil")
  const rankNow = await board.shapeBox("rank")
  if (rankNow === null) return
  const on = centreOf(rankNow)
  const beside = { x: rankNow.x + rankNow.width + 24, y: on.y }
  const before = new Set(await board.shapeIds())
  await pointers.reset()
  await pen.tap(on, { force: 0.6 })
  await pen.tap(on, { force: 0.6, clicks: 2 })
  await pen.tap(beside, { force: 0.6 })
  await settle(400)
  const penSeen = await pointers.take("pen taps")
  check(penSeen.pointerTypes.join() === "pen", "the taps reached the page as pen pointer events")
  const ids = await board.shapeIds()
  const added = ids.filter((id) => !before.has(id))
  fact("shapes added by two pen taps on rank and one beside it", added)
  check(added.length === 3, "three dots of ink were added")
  const selected = await board.selectedIds()
  fact("selected after the pen taps", selected)
  check(!selected.includes("rank"), "rank was not selected by the pen's taps")
  const editor = await board.editor()
  fact("editor after the pen's double-tap", editor)
  check(editor === null, "the pen's double-tap opened no editor")
  await shot("pen-dots-stay-ink")
}

const opensInSelect: Scenario = {
  name: "opens-in-select",
  about: "the board opens in Select; a still mouse or finger press picks and a double-click edits in any tool, while the pen in Pencil always inks",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run: async (proof) => {
    const { board, page, fact, check, shot, profile } = proof
    await board.open()
    const tool = await board.currentTool()
    fact("tool on open", tool)
    check(tool === "select", "the board opened in Select")
    const pressed = await page.getByRole("button", { name: "Select", exact: true }).first().getAttribute("aria-pressed")
    fact("the strip's Select (V) aria-pressed on open", pressed)
    check(pressed === "true", "the strip shows V pressed")
    await shot("open-in-select")
    if (profile.hasTouch) await withFingerAndPen(proof)
    else await withMouse(proof)
  },
}

export default opensInSelect
