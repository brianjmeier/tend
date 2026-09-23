/** opens-in-select (BD-04): the board opens in Select, with V pressed in
 *  the strip. On the desk a click picks a box and shows its handles, a
 *  still click in Pencil picks too and lands in Select, and a double-click
 *  in Pencil opens the box's editor. On the iPads a finger tap picks and a
 *  finger drag moves; then, in Pencil, two pen taps on "rank" (the second
 *  the browser's double-click, witnessed as a dblclick the page received)
 *  and one on the bare sheet just above it are three dots of ink: "rank"
 *  is not selected and no editor opens; a pinch zooms in on them for the
 *  shot. From the audit: the board opened in Smart draw, a click selected
 *  nothing, a finger drag drew, and a double-click edited only under
 *  Select. Exits non-zero when the tool on open is not select, a pick or
 *  a move misses, the double-tap fired no dblclick, or a pen tap picks or
 *  edits. */
import { centreOf, near, type Point, type Proof, type Scenario } from "../board-proof/proof"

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
  /* A drawing tool holds no selection: the pick lands in Select, where
     rank's handles work rather than decorate. */
  const toolAfterPick = await board.currentTool()
  fact("tool after the still click in Pencil", toolAfterPick)
  check(toolAfterPick === "select", "the pick in Pencil landed in Select")
  check((await board.handleBox("se")) !== null, "rank wears its corner handles")
  await shot("pencil-still-click-picks")
  /* The label is read first: while the editor is open, the draft stands in its place. */
  const label = await board.label("rank")
  await board.tool("Pencil")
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
  /* The bare sheet just above rank: the drag left rank's right edge
     against "deliver", and the arrows leave rank to the left and below. */
  const beside = { x: on.x, y: rankNow.y - 24 }
  check(await onBareSheet(board, beside), "the point above rank is on the bare sheet, inside no shape's box")
  const before = new Set(await board.shapeIds())
  await pointers.reset()
  await pen.tap(on, { force: 1 })
  await pen.tap(on, { force: 1, clicks: 2 })
  await pen.tap(beside, { force: 1 })
  await settle(400)
  const penSeen = await pointers.take("pen taps")
  check(penSeen.pointerTypes.join() === "pen", "the taps reached the page as pen pointer events")
  check(penSeen.doubleClicks === 1, "the second tap on rank fired the browser's dblclick")
  const ids = await board.shapeIds()
  const added = ids.filter((id) => !before.has(id))
  fact("shapes added by two pen taps on rank and one above it", added)
  check(added.length === 3, "three dots of ink were added")
  const widths = await Promise.all(added.map((id) => board.strokeWidth(id)))
  fact("the dots' stroke widths (board units)", widths)
  check(widths.every((width) => width !== null && width > 0), "each dot is a path of the pen's width")
  const selected = await board.selectedIds()
  fact("selected after the pen taps", selected)
  check(!selected.includes("rank"), "rank was not selected by the pen's taps")
  const editor = await board.editor()
  fact("editor after the pen's double-tap", editor)
  check(editor === null, "the pen's double-tap opened no editor")
  await shot("pen-dots-stay-ink")
  /* A pinch on rank zooms three times in, so the dots can be seen; the
     fingers add nothing and pick nothing. */
  await finger.pinch(on, 100, 300, { steps: 16 })
  await settle(400)
  const { scale: zoomed } = await board.camera()
  fact("camera scale after the pinch", Math.round(zoomed * 100) / 100)
  check(near(zoomed, scale * 3, 0.2), "the pinch zoomed three times in")
  check((await board.shapeIds()).length === ids.length, "the pinch drew nothing")
  check(!(await board.selectedIds()).includes("rank"), "the pinch picked nothing")
  await shot("pen-dots-zoomed")
}

/** Whether a screen point lies inside no shape's drawn box — the bare sheet. */
const onBareSheet = async (board: Proof["board"], at: Point): Promise<boolean> => {
  const { scale, origin, box } = await board.camera()
  const point = { x: (at.x - box.x - origin.x) / scale, y: (at.y - box.y - origin.y) / scale }
  for (const id of await board.shapeIds()) {
    const shape = await board.geometry(id)
    if (shape === null) continue
    if (point.x >= shape.x - 4 && point.x <= shape.x + shape.w + 4 && point.y >= shape.y - 4 && point.y <= shape.y + shape.h + 4) return false
  }
  return true
}

const opensInSelect: Scenario = {
  name: "opens-in-select",
  about: "the board opens in Select; a still mouse or finger press picks (and lands in Select) and a double-click edits in any tool, while the pen in Pencil always inks",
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
