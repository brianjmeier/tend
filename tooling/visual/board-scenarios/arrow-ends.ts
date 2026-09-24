/** arrow-ends (BD-08): an arrow is re-pointed by its end handles, and the
 *  shape an end would bind to is outlined. From the 2026-09-23 audit: a
 *  selected arrow showed no handle at either end (only the waypoint squares
 *  of a routed one), so moving an arrow to another box meant deleting and
 *  redrawing it; and while an arrow was drawn nothing marked the shape it
 *  would bind to — the preview jumped to that shape's centre, which made a
 *  bind to a text label ("model: sol…") easy to make by accident.
 *
 *  Every profile plays the same run with a mouse, a finger and a pen, the
 *  pen under Select (BD-45 proves it again with the pen's Lasso):
 *
 *  - "then" (a1, intake → rank) picked: it wears a round handle at each end,
 *    the `to` one on rank's left side;
 *  - its `to` handle pressed and walked, pressed all the way: over intake —
 *    the shape its other end holds — no outline, and "then" is drawn as it
 *    stands, still ending on rank (the release there is refused and leaves
 *    it so); over the bare sheet, none; over "deliver", exactly one, 2
 *    screen px wide, outside deliver's rim;
 *  - released there, "then" ends on deliver's rim; one ⌘Z puts it back on
 *    rank;
 *  - with the Arrow tool, a new arrow drawn from "gate" onto "rank": mid-
 *    stroke rank wears the outline, and the release binds the new arrow to
 *    it; ⌘Z takes it back.
 *
 *  Exits non-zero when the handles are missing, an outline is missing,
 *  doubled, the wrong width or on the wrong shape, an end is drawn over
 *  intake anywhere but where it stood, or an end lands on the wrong shape. */
import { centreOf, near, type Point, type Proof, type Scenario } from "../board-proof/proof"

type Hand = "mouse" | "finger" | "pen"
const HANDS: readonly Hand[] = ["mouse", "finger", "pen"]
const STEPS = 12

/** The whiteboard's geometry, in board units (tooling/visual/src/visual-fixtures.ts). */
const THEN_MIDDLE = { x: 250, y: 88 }
const INTAKE = { x: 120, y: 88 }
const BARE = { x: 250, y: 170 }
const DELIVER = { x: 650, y: 88, rx: 90, ry: 40 }
const RANK_LEFT = 300
const GATE = { x: 120, y: 340 }
const RANK = { x: 380, y: 88 }

type Halo = { readonly id: string | null; readonly tag: string; readonly strokeWidth: number; readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number } }

/** The bind-target outlines standing on the sheet, in board units. */
const halos = (proof: Proof): Promise<readonly Halo[]> =>
  proof.page.evaluate(() =>
    [...document.querySelectorAll("svg[data-board] [data-bind-target]")].map((element) => {
      const box = (element as SVGGraphicsElement).getBBox()
      return {
        id: element.getAttribute("data-bind-target"),
        tag: element.tagName.toLowerCase(),
        strokeWidth: Number(element.getAttribute("stroke-width")),
        box: { x: box.x, y: box.y, w: box.width, h: box.height },
      }
    }),
  )

/** An arrow's two ends as drawn, in board units, or null. */
const drawnEnds = (proof: Proof, id: string): Promise<{ readonly from: Point; readonly to: Point } | null> =>
  proof.page.evaluate((lineId) => {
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
    return points.length < 2 ? null : { from: points[0]!, to: points.at(-1)! }
  }, id)

/** An end's handle on screen, or null when the arrow wears none. */
const endHandle = async (proof: Proof, end: "from" | "to") => {
  const handle = proof.page.locator(`svg[data-board] [data-endpoint="${end}"]:not([data-hit])`).first()
  return (await handle.count()) === 0 ? null : handle.boundingBox()
}

const onDeliversRim = (point: Point): boolean =>
  Math.abs(Math.hypot((point.x - DELIVER.x) / DELIVER.rx, (point.y - DELIVER.y) / DELIVER.ry) - 1) < 0.03

/** Rank's box is 300..460 × 60..116. */
const onRanksOutline = (point: Point): boolean => {
  const within = (value: number, from: number, to: number) => value >= from - 1.5 && value <= to + 1.5
  return (
    (within(point.x, 300, 460) && (near(point.y, 60, 1.5) || near(point.y, 116, 1.5))) ||
    (within(point.y, 60, 116) && (near(point.x, 300, 1.5) || near(point.x, 460, 1.5)))
  )
}

const between = (from: Point, to: Point, t: number): Point => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })

/** A press held down while the hand walks through `legs`; after each leg
 *  `at(leg)` reads the sheet. Answers the lift. */
const walk = async (proof: Proof, hand: Hand, from: Point, legs: readonly Point[], at: (leg: number) => Promise<void>): Promise<() => Promise<void>> => {
  const { mouse, finger, pen, settle } = proof
  const move = hand === "mouse" ? (to: Point) => mouse.move(to) : hand === "finger" ? (to: Point) => finger.move(to) : (to: Point) => pen.move(to)
  if (hand === "mouse") {
    await mouse.move(from)
    await mouse.down()
  } else if (hand === "finger") {
    await finger.down(from)
    await settle(100)
  } else {
    await pen.down(from)
  }
  let here = from
  for (const [index, leg] of legs.entries()) {
    for (let step = 1; step <= STEPS; step += 1) await move(between(here, leg, step / STEPS))
    here = leg
    await settle(150)
    await at(index)
  }
  const last = here
  return async () => (hand === "mouse" ? mouse.up() : hand === "finger" ? finger.up() : pen.up(last))
}

const tap = async ({ mouse, finger, pen }: Proof, hand: Hand, at: Point): Promise<void> =>
  hand === "mouse" ? mouse.click(at) : hand === "finger" ? finger.tap(at) : pen.tap(at)

/** The one outline an end over `id` should show: one element, on `id`,
 *  2 screen px wide, its inner edge outside the shape. */
const oneHaloOn = (proof: Proof, what: string, standing: readonly Halo[], id: string, scale: number, shape: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }): void => {
  const { check } = proof
  check(standing.length === 1 && standing[0]!.id === id, `${what}: exactly one outline, on ${id} (${standing.map((halo) => halo.id).join(", ") || "none"})`)
  const halo = standing[0]
  if (halo === undefined) return
  check(near(halo.strokeWidth * scale, 2, 0.05), `${what}: the outline is 2 screen px wide (${(halo.strokeWidth * scale).toFixed(2)})`)
  const inner = halo.strokeWidth / 2
  check(
    halo.box.x + inner < shape.x && halo.box.y + inner < shape.y && halo.box.x + halo.box.w - inner > shape.x + shape.w && halo.box.y + halo.box.h - inner > shape.y + shape.h,
    `${what}: the outline stands outside ${id}'s outline`,
  )
}

/** "then" re-pointed from rank to deliver by its `to` handle, with the hand. */
const repointThen = async (proof: Proof, hand: Hand): Promise<void> => {
  const { board, keys, fact, check, shot, settle } = proof
  await keys.press("Escape")
  await keys.press("Escape")
  await settle(150)
  await tap(proof, hand, await board.toScreen(THEN_MIDDLE))
  await settle(300)
  check((await board.selectedIds()).join() === "a1", `a ${hand} tap picked "then"`)
  await shot(`${hand}-then-picked`)
  const from = await endHandle(proof, "from")
  const to = await endHandle(proof, "to")
  fact(`"then"'s end handles under the ${hand} (screen px)`, { from, to })
  check(from !== null && to !== null, `"then" wears a handle at each end under the ${hand}`)
  if (to === null) return
  const { scale } = await board.camera()
  const before = await drawnEnds(proof, "a1")
  check(before !== null && near(before.to.x, RANK_LEFT, 1.5), `"then" starts on rank's left side`)
  const legs = [await board.toScreen(INTAKE), await board.toScreen(BARE), await board.toScreen(DELIVER)]
  const readings: (readonly Halo[])[] = []
  const midway: { overIntake: Awaited<ReturnType<typeof drawnEnds>>; ends: Awaited<ReturnType<typeof drawnEnds>> } = { overIntake: null, ends: null }
  const lift = await walk(proof, hand, centreOf(to), legs, async (leg) => {
    readings.push(await halos(proof))
    if (leg === 0) {
      midway.overIntake = await drawnEnds(proof, "a1")
      await shot(`${hand}-then-over-intake`)
    }
    if (leg !== 2) return
    midway.ends = await drawnEnds(proof, "a1")
    await shot(`${hand}-then-over-deliver`)
  })
  fact(`the outlines as the ${hand} walked "then"'s end over intake, the bare sheet and deliver`, readings)
  check(readings[0]?.length === 0, `${hand}: over intake, which the other end holds, nothing is outlined`)
  const refused = midway.overIntake
  fact(`"then"'s ends mid-drag over intake, under the ${hand} (board units)`, refused)
  check(
    refused !== null && before !== null && near(refused.from.x, before.from.x, 1.5) && near(refused.from.y, before.from.y, 1.5) && near(refused.to.x, before.to.x, 1.5) && near(refused.to.y, before.to.y, 1.5),
    `${hand}: over intake (refused) "then" is drawn as it stands, still ending on rank`,
  )
  check(readings[1]?.length === 0, `${hand}: over the bare sheet nothing is outlined`)
  oneHaloOn(proof, `${hand}: over deliver`, readings[2] ?? [], "deliver", scale, { x: DELIVER.x - DELIVER.rx, y: DELIVER.y - DELIVER.ry, w: DELIVER.rx * 2, h: DELIVER.ry * 2 })
  await lift()
  await settle(400)
  const after = await drawnEnds(proof, "a1")
  fact(`"then"'s ends after the ${hand} re-point (board units)`, after)
  check(after !== null && onDeliversRim(after.to), `${hand}: "then" now ends on deliver's rim`)
  const held = midway.ends
  fact(`"then"'s ends mid-drag over deliver, under the ${hand} (board units)`, held)
  check(
    held !== null && after !== null && near(held.to.x, after.to.x, 1.5) && near(held.to.y, after.to.y, 1.5),
    `${hand}: mid-drag "then" already ends where the release leaves it`,
  )
  check((await halos(proof)).length === 0, `${hand}: the outline goes with the release`)
  await shot(`${hand}-then-on-deliver`)
  await keys.press("ControlOrMeta+z")
  await settle(400)
  const undone = await drawnEnds(proof, "a1")
  check(undone !== null && near(undone.to.x, RANK_LEFT, 1.5), `${hand}: one undo puts "then" back on rank`)
}

/** A new arrow drawn with the hand from gate onto rank: rank is outlined mid-stroke. */
const drawOntoRank = async (proof: Proof, hand: Hand): Promise<void> => {
  const { board, keys, fact, check, shot, settle } = proof
  await keys.press("Escape")
  await keys.press("Escape")
  await board.tool("Arrow")
  const ids = await board.shapeIds()
  const { scale } = await board.camera()
  let mid: readonly Halo[] = []
  const lift = await walk(proof, hand, await board.toScreen(GATE), [await board.toScreen(RANK)], async () => {
    mid = await halos(proof)
    await shot(`${hand}-new-arrow-over-rank`)
  })
  fact(`the outlines as the ${hand} drew a new arrow over rank`, mid)
  oneHaloOn(proof, `${hand}: drawing onto rank`, mid, "rank", scale, { x: 300, y: 60, w: 160, h: 56 })
  await lift()
  await settle(400)
  const added = (await board.shapeIds()).filter((id) => !ids.includes(id))
  const ends = added.length === 1 ? await drawnEnds(proof, added[0]!) : null
  fact(`the ${hand}'s new arrow (board units)`, { added, ends })
  check(added.length === 1 && ends !== null && onRanksOutline(ends.to), `${hand}: the new arrow is bound to rank, ending on its outline`)
  await keys.press("ControlOrMeta+z")
  await settle(400)
  await board.tool("Select")
}

const run = async (proof: Proof): Promise<void> => {
  const { board, pointers, check } = proof
  await board.open()
  await board.tool("Select")
  for (const hand of HANDS) {
    await pointers.reset()
    await repointThen(proof, hand)
    await drawOntoRank(proof, hand)
    const seen = await pointers.take(`${hand} re-point and draw`)
    const kind = hand === "finger" ? "touch" : hand
    check(seen.pointerTypes.includes(kind), `the ${hand}'s gestures reached the page as ${kind} pointer events`)
  }
}

const arrowEnds: Scenario = {
  name: "arrow-ends",
  about:
    "an arrow's ends are re-pointed by their handles and the bind target is outlined, with a mouse, a finger and a pen: \"then\" re-pointed from rank to deliver (no outline over intake or the bare sheet, one 2 px outline outside deliver) and undone in one step, and a new arrow drawn from gate onto rank with rank outlined",
  profiles: ["desk", "ipad-land", "ipad-port"],
  run,
}

export default arrowEnds
