/** letter-key (BD-03): with "rank" selected, R picks the Rectangle tool and
 *  opens no editor, Enter then rewrites nothing, and a drag draws one
 *  rectangle while "rank" keeps its label. Ported from the 2026-09-23
 *  audit's desktop-select run, whose fact was: press R with rank selected
 *  → editor open, value "r"; Enter → rank's text "r". Exits non-zero when
 *  the editor opens, when the tool is not rect, or when the label changes. */
import { centreOf, type Scenario } from "../board-proof/proof"

const letterKey: Scenario = {
  name: "letter-key",
  about: "with a box selected, R switches to the Rectangle tool and no keypress replaces the box's label",
  profiles: ["desk"],
  run: async ({ board, mouse, keys, fact, check, shot, settle }) => {
    await board.open()
    await board.tool("Select")
    const box = await board.shapeBox("rank")
    check(box !== null, "the board holds rank")
    if (box === null) return
    await mouse.click(centreOf(box))
    await settle(200)
    const picked = await board.selectedIds()
    fact("selected after a click on rank", picked)
    check(picked.join() === "rank", "the click selected rank alone")
    const before = await board.label("rank")
    fact("rank's label before R", before)
    await shot("rank-selected")

    await keys.press("r")
    await settle(250)
    const editor = await board.editor()
    const tool = await board.currentTool()
    fact("after R: tool", tool)
    fact("after R: editor value (null when no editor is open)", editor)
    check(editor === null, "R opened no editor over rank's text")
    check(tool === "rect", "R picked the Rectangle tool")
    await shot("r-pressed")

    await keys.press("Enter")
    await settle(250)
    const afterEnter = await board.label("rank")
    fact("rank's label after Enter", afterEnter)
    check(afterEnter === before, "Enter rewrote nothing: rank's label stands")
    check((await board.editor()) === null, "no editor is open after Enter")

    const idsBefore = new Set(await board.shapeIds())
    const from = await board.toScreen({ x: 300, y: 420 })
    const to = await board.toScreen({ x: 460, y: 500 })
    await mouse.drag(from, to, { steps: 16 })
    await settle(400)
    const ids = await board.shapeIds()
    const added = ids.filter((id) => !idsBefore.has(id))
    fact("shapes added by the drag", added)
    check(added.length === 1, "the drag added one shape")
    const drawn = added[0] === undefined ? null : await board.geometry(added[0])
    fact("the drawn shape's geometry", drawn)
    check(drawn !== null && Math.abs(drawn.w - 160) <= 1 && Math.abs(drawn.h - 80) <= 1, "the drawn shape is the 160×80 rectangle the drag described")
    const after = await board.label("rank")
    fact("rank's label after the rectangle", after)
    check(after === before, "rank keeps its label")
    await shot("rectangle-drawn")
  },
}

export default letterKey
