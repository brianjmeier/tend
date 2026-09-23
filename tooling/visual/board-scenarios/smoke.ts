/** smoke: the harness mounts once (BD-01) and each profile's input reaches
 *  the board. On the desk a mouse drags "intake" 80 px right, ArrowRight
 *  nudges it one unit and ⌘Z takes back only the nudge; on the iPads a
 *  finger picks and drags "intake", and a pen strokes a path with pressure.
 *  Exits non-zero when the entry evaluated twice, when a console warning
 *  says createRoot ran on the same container, or when the board did not
 *  move as the input said. */
import { centreOf, type Proof, type Scenario } from "../board-proof/proof"

const near = (a: number, b: number, within = 1): boolean => Math.abs(a - b) <= within

const mountedOnce = async ({ board, fact, check, consoleErrors }: Proof): Promise<void> => {
  const mounts = await board.mounts()
  fact("visual.tsx mounts", mounts)
  check(mounts === 1, "visual.tsx evaluated once (the mount counter reads 1)")
  const doubled = consoleErrors().filter((line) => /already been passed to createRoot/.test(line))
  check(doubled.length === 0, "no 'already been passed to createRoot' warning in the console")
}

const withMouseAndKeys = async (proof: Proof): Promise<void> => {
  const { board, mouse, keys, fact, check, shot, settle, timing } = proof
  await board.tool("Select")
  const before = await board.geometry("intake")
  const box = await board.shapeBox("intake")
  check(before !== null && box !== null, "the board holds intake")
  if (before === null || box === null) return
  const { scale } = await board.camera()
  const from = centreOf(box)
  await mouse.click(from)
  await settle(150)
  await timing.reset()
  await mouse.drag(from, { x: from.x + 80, y: from.y }, { steps: 20 })
  await settle(400)
  await timing.take("mouse drag")
  const dragged = await board.geometry("intake")
  fact("intake before drag", before)
  fact("intake after 80 px drag", dragged)
  check(dragged !== null && near(dragged.x - before.x, 80 / scale, 1), `intake moved 80 screen px (${(80 / scale).toFixed(1)} board units) right`)
  if (dragged === null) return
  await shot("dragged")
  await keys.press("ArrowRight")
  await settle(300)
  const nudged = await board.geometry("intake")
  fact("intake after ArrowRight", nudged)
  const nudgeStood = nudged !== null && near(nudged.x, dragged.x + 1, 0.01)
  check(nudgeStood, "ArrowRight moved intake to the dragged x + 1 (once, from the dragged place)")
  await shot("nudged")
  await keys.press("ControlOrMeta+z")
  await settle(300)
  const undone = await board.geometry("intake")
  fact("intake after one undo", undone)
  /* Only a nudge that stood can be taken back: without it, an unmoved box
     would read as "the drag stands" and prove nothing. */
  check(nudgeStood && undone !== null && near(undone.x, nudged.x - 1, 0.01) && near(undone.x, dragged.x, 0.01), "one ⌘Z took back only the nudge (the nudged x − 1); the drag stands")
  await shot("undone")
}

const withFingerAndPen = async (proof: Proof): Promise<void> => {
  const { board, finger, pen, fact, check, shot, settle, timing, pointers } = proof
  await board.tool("Select")
  const box = await board.shapeBox("intake")
  const before = await board.geometry("intake")
  check(before !== null && box !== null, "the board holds intake")
  if (before === null || box === null) return
  const { scale } = await board.camera()
  const at = centreOf(box)
  await finger.tap(at)
  await settle(200)
  const picked = await board.selectedIds()
  fact("selected after a finger tap on intake", picked)
  check(picked.includes("intake"), "a finger tap picked intake")
  await shot("finger-picked")
  await timing.reset()
  await pointers.reset()
  await finger.drag(at, { x: at.x + 80, y: at.y }, { steps: 20 })
  await settle(400)
  await timing.take("finger drag")
  const fingerSeen = await pointers.take("finger drag")
  check(fingerSeen.events > 0 && fingerSeen.pointerTypes.join() === "touch", "the page received the drag as touch pointer events, nothing else")
  const dragged = await board.geometry("intake")
  fact("intake before the finger drag", before)
  fact("intake after an 80 px finger drag", dragged)
  check(dragged !== null && near(dragged.x - before.x, 80 / scale, 1), `a finger drag moved intake 80 screen px (${(80 / scale).toFixed(1)} board units) right`)
  await shot("finger-dragged")

  await board.tool("Pencil")
  const shapesBefore = (await board.shapeIds()).length
  const svg = await board.svgBox()
  /* A wave across empty sheet below the fixture's shapes, pressed harder
     towards its middle: the stroke stays inside the sheet on every profile. */
  const start = await board.toScreen({ x: 60, y: 470 })
  const width = Math.min(400, svg.x + svg.width - 40 - start.x)
  const points = Array.from({ length: 80 }, (_, index) => ({
    x: start.x + (index / 79) * width,
    y: Math.min(svg.y + svg.height - 40, start.y + Math.sin(index / 6) * 18),
  }))
  const idsBefore = new Set(await board.shapeIds())
  await timing.reset()
  await pointers.reset()
  await pen.stroke(points, { tiltX: 30, tiltY: 10, forceAt: (t) => 0.2 + 0.7 * Math.sin(t * Math.PI) })
  await settle(400)
  await timing.take("pen stroke")
  const penSeen = await pointers.take("pen stroke")
  check(penSeen.events > 0 && penSeen.pointerTypes.join() === "pen", "the page received the stroke as pen pointer events, nothing else")
  check(penSeen.pressure !== null && penSeen.pressure.min <= 0.3 && penSeen.pressure.max >= 0.8, "the pressure the page saw ran from light (≤ 0.3) to firm (≥ 0.8)")
  check(penSeen.tilts.join() === "30/10", "the page saw the pen's tilt, 30/10")
  const ids = await board.shapeIds()
  const shapesAfter = ids.length
  fact("shapes before and after the pen stroke", [shapesBefore, shapesAfter])
  check(shapesAfter === shapesBefore + 1, "the pen stroke left one path on the board")
  const added = ids.find((id) => !idsBefore.has(id))
  const strokeWidth = added === undefined ? null : await board.strokeWidth(added)
  fact("the new path's stroke width (its mean pressure × 2 × the default 1.25)", strokeWidth)
  check(strokeWidth !== null && strokeWidth > 1.25 && strokeWidth < 3, "the path is drawn at the pen's pressure: wider than a mouse's 1.25 (mean pressure ≈ 0.65 → ≈ 1.6)")
  await shot("pen-stroke")
}

const smoke: Scenario = {
  name: "smoke",
  about: "the harness mounts once, and a mouse drag with a nudge and an undo (desk), a finger tap and drag, and a pen stroke (iPads) each reach the board",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run: async (proof) => {
    await mountedOnce(proof)
    await proof.board.open()
    proof.fact("tool on open", await proof.board.currentTool())
    await proof.shot("board-open")
    if (proof.profile.hasTouch) await withFingerAndPen(proof)
    else await withMouseAndKeys(proof)
  },
}

export default smoke
