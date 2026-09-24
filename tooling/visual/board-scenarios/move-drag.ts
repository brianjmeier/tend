/** move-drag (BD-06): a move and a resize show the real shape, and its
 *  arrows follow every frame. Ported from the 2026-09-23 audit's
 *  desktop-move run, whose fact was "arrow a1 during drag: x=434 (before
 *  434, after 521) → ARROW DID NOT FOLLOW during drag (snaps at release)":
 *  the dragged box was hidden, a dashed copy moved under the cursor, and
 *  "then" kept pointing at the empty old spot until the release.
 *
 *  Every profile plays the same run with a mouse, a finger and a pen, each
 *  read mid-gesture — pressed and moved, not yet lifted:
 *
 *  - "intake" dragged by (+140, +120) screen px, the audit's drag: it is
 *    drawn itself, solid, at the new place; no dashed copy stands; "then"
 *    (a1) ends on its edge, and stands mid-drag where it lands on release;
 *  - "rank" picked and grown by its SE corner (+60, +40): drawn solid at
 *    the new size, with a1, a2 and a3 ending on its edges;
 *  - the agent-drawings fixture 03 (a decision loop an agent drew with
 *    `route: "auto"` arrows), laid on the sheet as the agent's patch:
 *    "Revise" dragged (+120, +90), and every arrow at it — "no" from
 *    "Valid?" and the loop back to "Receive request" — ending on its edge.
 *
 *  Each gesture is undone before the next. Exits non-zero when a moved or
 *  resized shape is not drawn, is dashed, or is not where the pointer has
 *  it, when a dashed copy stands, or when an arrow at it does not end on
 *  its edge mid-gesture. */
import { centreOf, near, type Point, type Proof, type Scenario } from "../board-proof/proof"

type Hand = "mouse" | "finger" | "pen"
const HANDS: readonly Hand[] = ["mouse", "finger", "pen"]

/** The audit's drag. */
const DRAG = { x: 140, y: 120 }
/** The resize: rank's SE corner, out. */
const GROW = { x: 60, y: 40 }
/** Revise's drag in the agent's drawing. */
const REVISE_DRAG = { x: 120, y: 90 }
const STEPS = 16

/** The agent-drawings audit's fixture 03 (2026-09-23), as the flowchart
 *  helper drew it: four nodes and four auto-routed edges, one a loop. */
const FIXTURE_03 = [
  { id: "review:0:node:A", kind: "rect", text: "Receive request", x: 0, y: 0, w: 175, h: 90 },
  { id: "review:0:node:B", kind: "diamond", text: "Valid?", x: 0, y: 160, w: 175, h: 90 },
  { id: "review:0:node:C", kind: "rect", text: "Publish", x: 0, y: 320, w: 175, h: 90 },
  { id: "review:0:node:D", kind: "rect", text: "Revise", x: 245, y: 320, w: 175, h: 90 },
  { id: "review:0:edge:0", kind: "arrow", from: "review:0:node:A", to: "review:0:node:B", route: "auto" },
  { id: "review:0:edge:1", kind: "arrow", from: "review:0:node:B", to: "review:0:node:C", route: "auto", text: "yes" },
  { id: "review:0:edge:2", kind: "arrow", from: "review:0:node:B", to: "review:0:node:D", route: "auto", text: "no" },
  {
    id: "review:0:edge:3",
    kind: "arrow",
    from: "review:0:node:D",
    to: "review:0:node:A",
    route: "auto",
    points: [{ x: 229, y: 365 }, { x: 229, y: 45 }, { x: 191, y: 45 }],
  },
] as const
const REVISE = "review:0:node:D"
const REVISE_ARROWS = ["review:0:edge:2", "review:0:edge:3"]

/** What the sheet draws of a shape and of the lines at it, mid-gesture, in
 *  board units: whether it is drawn, dashed, its box; each line's two
 *  drawn ends and its on-screen left; the dashed copies standing. */
type Reading = {
  readonly drawn: boolean
  readonly dashed: boolean
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null
  readonly previews: number
  readonly lines: Readonly<Record<string, { readonly from: Point; readonly to: Point; readonly left: number } | null>>
}

const read = (proof: Proof, id: string, lines: readonly string[]): Promise<Reading> =>
  proof.page.evaluate(
    ({ id, lines }) => {
      const group = document.querySelector(`svg[data-board] [data-shape="${CSS.escape(id)}"]`)
      const primitive = group?.querySelector(":scope > rect, :scope > ellipse, :scope > polygon") as SVGGraphicsElement | null | undefined
      const dashed = (element: Element | null | undefined): boolean =>
        element !== null && element !== undefined && (element.hasAttribute("stroke-dasharray") || getComputedStyle(element).strokeDasharray !== "none")
      const bbox = primitive?.getBBox()
      const ends = (lineId: string) => {
        const line = document.querySelector(`svg[data-board] [data-shape="${CSS.escape(lineId)}"]`)
        if (line === null) return null
        const straight = line.querySelector(":scope > line")
        const shaft = line.querySelector(":scope > polyline:not([data-arrowhead])")
        const points =
          straight !== null
            ? [
                { x: Number(straight.getAttribute("x1")), y: Number(straight.getAttribute("y1")) },
                { x: Number(straight.getAttribute("x2")), y: Number(straight.getAttribute("y2")) },
              ]
            : (shaft?.getAttribute("points") ?? "").trim().split(/\s+/).map((pair) => {
                const [x = 0, y = 0] = pair.split(",").map(Number)
                return { x, y }
              })
        return { from: points[0]!, to: points.at(-1)!, left: line.getBoundingClientRect().x }
      }
      return {
        drawn: group !== null,
        dashed: dashed(group) || dashed(primitive),
        box: bbox === undefined ? null : { x: bbox.x, y: bbox.y, w: bbox.width, h: bbox.height },
        previews: document.querySelectorAll("svg[data-board] [data-preview]").length,
        lines: Object.fromEntries(lines.map((lineId) => [lineId, ends(lineId)])),
      }
    },
    { id, lines },
  )

/** Whether a point lies on a box's outline, within `within` board units. */
const onOutline = (point: Point, box: NonNullable<Reading["box"]>, within = 1.5): boolean => {
  const inX = point.x >= box.x - within && point.x <= box.x + box.w + within
  const inY = point.y >= box.y - within && point.y <= box.y + box.h + within
  return (
    (inY && (near(point.x, box.x, within) || near(point.x, box.x + box.w, within))) ||
    (inX && (near(point.y, box.y, within) || near(point.y, box.y + box.h, within)))
  )
}

const between = (from: Point, to: Point, t: number): Point => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })

/** A press at `from` walked to `to` in steps, left standing: the hand's
 *  own driver, so the board can be read before the lift. */
const press = async ({ mouse, finger, pen, settle }: Proof, hand: Hand, from: Point, to: Point): Promise<() => Promise<void>> => {
  if (hand === "mouse") {
    await mouse.move(from)
    await mouse.down()
    for (let step = 1; step <= STEPS; step += 1) await mouse.move(between(from, to, step / STEPS))
    await settle(150)
    return async () => mouse.up()
  }
  if (hand === "finger") {
    await finger.down(from)
    await settle(100)
    for (let step = 1; step <= STEPS; step += 1) await finger.move(between(from, to, step / STEPS))
    await settle(150)
    return async () => finger.up()
  }
  await pen.down(from)
  for (let step = 1; step <= STEPS; step += 1) await pen.move(between(from, to, step / STEPS))
  await settle(150)
  return async () => pen.up(to)
}

const tap = async ({ mouse, finger, pen }: Proof, hand: Hand, at: Point): Promise<void> =>
  hand === "mouse" ? mouse.click(at) : hand === "finger" ? finger.tap(at) : pen.tap(at)

/** The mid-gesture checks: the shape drawn solid where the pointer has it,
 *  no dashed copy, and each line at it ending on its edge. */
const midGesture = (proof: Proof, what: string, mid: Reading, expected: NonNullable<Reading["box"]>, lines: readonly string[]): void => {
  const { fact, check } = proof
  fact(`${what}, mid-gesture (board units)`, mid)
  check(mid.drawn, `${what}: the shape itself is drawn mid-gesture`)
  check(!mid.dashed, `${what}: it is drawn solid, not dashed`)
  check(mid.previews === 0, `${what}: no dashed copy stands in for it (there were ${mid.previews})`)
  check(
    mid.box !== null && near(mid.box.x, expected.x, 1.5) && near(mid.box.y, expected.y, 1.5) && near(mid.box.w, expected.w, 1.5) && near(mid.box.h, expected.h, 1.5),
    `${what}: it stands at the live geometry ${JSON.stringify(expected)}`,
  )
  for (const line of lines) {
    const ends = mid.lines[line]
    check(ends !== null && ends !== undefined && mid.box !== null && (onOutline(ends.from, mid.box) || onOutline(ends.to, mid.box)), `${what}: ${line} ends on its edge`)
  }
}

/** "intake" dragged by the audit's (+140, +120) with the hand; "then" follows. */
const dragIntake = async (proof: Proof, hand: Hand): Promise<void> => {
  const { board, keys, fact, check, shot, settle } = proof
  await keys.press("Escape")
  await settle(150)
  const box = await board.shapeBox("intake")
  const before = await read(proof, "intake", ["a1"])
  check(box !== null && before.box !== null, "the board holds intake")
  if (box === null || before.box === null) return
  const { scale } = await board.camera()
  const from = centreOf(box)
  const lift = await press(proof, hand, from, { x: from.x + DRAG.x, y: from.y + DRAG.y })
  const mid = await read(proof, "intake", ["a1"])
  await shot(`${hand}-intake-mid-drag`)
  await lift()
  await settle(400)
  const after = await read(proof, "intake", ["a1"])
  const expected = { ...before.box, x: before.box.x + DRAG.x / scale, y: before.box.y + DRAG.y / scale }
  midGesture(proof, `${hand} drag of intake`, mid, expected, ["a1"])
  const at = (reading: Reading) => reading.lines.a1?.left.toFixed(0) ?? "none"
  fact(`arrow a1 (then) during the ${hand} drag`, `x=${at(mid)} (before ${at(before)}, after ${at(after)})`)
  check(
    mid.lines.a1 !== null && after.lines.a1 !== null && mid.lines.a1 !== undefined && after.lines.a1 !== undefined && near(mid.lines.a1.left, after.lines.a1.left, 1.5),
    `${hand} drag: "then" follows intake during the drag, standing where it lands on release`,
  )
  check(after.box !== null && near(after.box.x, expected.x, 1.5) && near(after.box.y, expected.y, 1.5), `${hand} drag: intake lands where it was drawn`)
  await shot(`${hand}-intake-dropped`)
  await keys.press("ControlOrMeta+z")
  await settle(400)
}

/** "rank" picked with the hand and grown by its SE corner; a1, a2 and a3 follow. */
const resizeRank = async (proof: Proof, hand: Hand): Promise<void> => {
  const { board, keys, check, shot, settle } = proof
  const lines = ["a1", "a2", "a3"]
  await keys.press("Escape")
  await settle(150)
  const box = await board.shapeBox("rank")
  check(box !== null, "the board holds rank")
  if (box === null) return
  await tap(proof, hand, centreOf(box))
  await settle(300)
  check((await board.selectedIds()).join() === "rank", `a ${hand} tap picked rank`)
  const se = await board.handleBox("se")
  const before = await read(proof, "rank", lines)
  check(se !== null && before.box !== null, `rank wears a SE handle under the ${hand}`)
  if (se === null || before.box === null) return
  const { scale } = await board.camera()
  const from = centreOf(se)
  const lift = await press(proof, hand, from, { x: from.x + GROW.x, y: from.y + GROW.y })
  const mid = await read(proof, "rank", lines)
  await shot(`${hand}-rank-mid-resize`)
  await lift()
  await settle(400)
  const expected = { ...before.box, w: before.box.w + GROW.x / scale, h: before.box.h + GROW.y / scale }
  midGesture(proof, `${hand} resize of rank by its SE corner`, mid, expected, lines)
  const after = await read(proof, "rank", lines)
  check(after.box !== null && near(after.box.w, expected.w, 1.5) && near(after.box.h, expected.h, 1.5), `${hand} resize: rank keeps the size it was drawn at`)
  await keys.press("ControlOrMeta+z")
  await settle(400)
}

/** The agent's drawing on the sheet: the whiteboard cleared and fixture 03
 *  added, as one `board.patch` from the agent, then fitted. */
const layAgentDrawing = async (proof: Proof): Promise<void> => {
  const { page, board, keys, check, settle, shot } = proof
  await page.evaluate(async (shapes) => {
    const hand = (window as unknown as { tendVisual?: { agentHand?: { patch?: (input: unknown) => Promise<void> } } }).tendVisual?.agentHand
    if (hand?.patch === undefined) throw new Error("the harness has no agent patch (tendVisual.agentHand.patch)")
    await hand.patch({ session: "sess-plan", board: "plan", ops: [{ op: "clear" }, ...shapes.map((shape) => ({ op: "add", shape }))] })
  }, FIXTURE_03 as unknown as readonly Record<string, unknown>[])
  await settle(400)
  await keys.press("Escape")
  await keys.press("Shift+Digit1")
  await settle(400)
  const ids = await board.shapeIds()
  check(FIXTURE_03.every((shape) => ids.includes(shape.id)), "the agent's decision loop (fixture 03) is on the sheet")
  await shot("agent-drawing-03")
}

/** "Revise" dragged with the hand; every arrow at it follows. */
const dragRevise = async (proof: Proof, hand: Hand): Promise<void> => {
  const { board, keys, fact, check, shot, settle } = proof
  await keys.press("Escape")
  await settle(150)
  const box = await board.shapeBox(REVISE)
  const before = await read(proof, REVISE, REVISE_ARROWS)
  check(box !== null && before.box !== null, "the sheet holds Revise")
  if (box === null || before.box === null) return
  const { scale } = await board.camera()
  const from = centreOf(box)
  const lift = await press(proof, hand, from, { x: from.x + REVISE_DRAG.x, y: from.y + REVISE_DRAG.y })
  const mid = await read(proof, REVISE, REVISE_ARROWS)
  await shot(`${hand}-revise-mid-drag`)
  await lift()
  await settle(400)
  const expected = { ...before.box, x: before.box.x + REVISE_DRAG.x / scale, y: before.box.y + REVISE_DRAG.y / scale }
  midGesture(proof, `${hand} drag of Revise`, mid, expected, REVISE_ARROWS)
  const after = await read(proof, REVISE, REVISE_ARROWS)
  fact(`Revise's arrows after the ${hand} drag (board units)`, after.lines)
  await shot(`${hand}-revise-dropped`)
  await keys.press("ControlOrMeta+z")
  await settle(400)
}

const run = async (proof: Proof): Promise<void> => {
  const { board, pointers, check } = proof
  await board.open()
  await board.tool("Select")
  for (const hand of HANDS) {
    await pointers.reset()
    await dragIntake(proof, hand)
    await resizeRank(proof, hand)
    const seen = await pointers.take(`${hand} drag and resize`)
    const kind = hand === "finger" ? "touch" : hand
    check(seen.pointerTypes.includes(kind), `the ${hand}'s gestures reached the page as ${kind} pointer events`)
  }
  await layAgentDrawing(proof)
  for (const hand of HANDS) await dragRevise(proof, hand)
}

const moveDrag: Scenario = {
  name: "move-drag",
  about:
    "a move and a resize show the real shape and its arrows follow every frame, with a mouse, a finger and a pen: intake dragged +140,+120 with \"then\" ending on its edge mid-drag, rank grown by its SE corner with a1–a3 on its edges, and Revise in the agent's decision loop (fixture 03) dragged with both its arrows",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run,
}

export default moveDrag
