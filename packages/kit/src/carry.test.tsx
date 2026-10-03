/**
 * Carrying a row (h5): what a press means, where a release lands, and the
 * keyboard twin of every gesture. The zones here are plain labels — the
 * hook never learns what they stand for.
 */
import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { CARRY_SLOP_PX, Grip, useCarry, type CarryDrop, type CarryZone } from "./carry"
import { Plate, Row } from "./rows"

afterEach(cleanup)

const ZONES: readonly CarryZone[] = [
  { zone: "one", label: "One", keys: ["a", "b"] },
  { zone: "two", label: "Two", keys: ["c"] },
  { zone: "empty", label: "Empty", keys: [] },
]

function Board({ onDrop, zones = ZONES }: { readonly onDrop: (drop: CarryDrop) => void; readonly zones?: readonly CarryZone[] }) {
  const carry = useCarry({ zones, onDrop })
  return (
    <div>
      <p data-said="">{carry.announcement}</p>
      {zones.map((zone) => (
        <div key={zone.zone}>
          <Plate label={zone.label} count={zone.keys.length} dropping={carry.target?.zone === zone.zone} {...carry.zoneProps(zone.zone)} />
          {zone.keys.map((key) => (
            <Row
              key={key}
              name={key}
              state="working"
              word="working"
              age="1m"
              grip={<Grip {...carry.grip(zone.zone, key, key)} />}
              {...carry.rowProps(zone.zone, key)}
            />
          ))}
          {carry.insertAtEnd(zone.zone) ? <span data-end={zone.zone} /> : null}
        </div>
      ))}
    </div>
  )
}

/* The house pattern: query the rendered tree, never a global screen. */
const gripOf = (key: string) => document.querySelector<HTMLElement>(`[aria-label="Carry ${key}"]`)!
const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-carry-key="${key}"]`)!
const plateOf = (label: string) => [...document.querySelectorAll<HTMLElement>("[aria-expanded]")].find((node) => node.textContent?.startsWith(label))!
const said = () => document.querySelector("[data-said]")?.textContent

describe("carrying a row", () => {
  test("a press on the grip is no carry until the pointer has moved", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("a"), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 10 + CARRY_SLOP_PX - 1, clientY: 10 })
    fireEvent.pointerEnter(rowOf("c"), { clientX: 10, clientY: 10 })
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([])
  })

  test("a release over another zone's row files it there, above that row", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("a"), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 10, clientY: 40 })
    fireEvent.pointerEnter(rowOf("c"), { clientX: 10, clientY: 40 })
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([{ key: "a", from: "one", to: "two", before: "c" }])
  })

  test("a release over an empty zone lands at its end", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("b"), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 10, clientY: 40 })
    fireEvent.pointerEnter(plateOf("Empty"), {})
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([{ key: "b", from: "one", to: "empty", before: null }])
  })

  test("a DOM that measures nothing still drops where the hand let go", () => {
    /* happy-dom gives every box a height of 0: the landing place can only
       be heard, never measured, and the row the pointer is over is it. */
    expect(rowOfHeight()).toBe(0)
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("c"), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 10, clientY: 40 })
    fireEvent.pointerMove(rowOf("b"), { clientX: 10, clientY: 999 })
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([{ key: "c", from: "two", to: "one", before: "b" }])
  })

  test("touch picks the row up on contact — a finger has no hover to rehearse with", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("a"), { button: 0, clientX: 10, clientY: 10, pointerId: 1, pointerType: "touch" })
    fireEvent.pointerEnter(rowOf("c"), { clientX: 10, clientY: 10 })
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([{ key: "a", from: "one", to: "two", before: "c" }])
  })
})

describe("the keyboard twin", () => {
  test("Space picks up, ↑↓ move inside the group, Enter drops", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    expect(said()).toContain("Carrying")
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown" })
    fireEvent.keyDown(gripOf("a"), { key: "Enter" })
    /* 'a' left the places, so index 1 is past 'b': the end of the group. */
    expect(drops).toEqual([{ key: "a", from: "one", to: "one", before: null }])
  })

  test("⌥↓ crosses into the next group", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(gripOf("a"), { key: "Enter" })
    expect(drops).toEqual([{ key: "a", from: "one", to: "two", before: "c" }])
  })

  test("Esc puts it back and drops nothing", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(gripOf("a"), { key: "Escape" })
    expect(drops).toEqual([])
    expect(said()).toBe("")
  })

  test("the move is spoken: the place and the group it is in", () => {
    /* Crossing into the group above arrives at its near edge — the end —
       the way the hand would have come into it. */
    render(<Board onDrop={() => {}} />)
    fireEvent.keyDown(gripOf("c"), { key: " " })
    fireEvent.keyDown(gripOf("c"), { key: "ArrowUp", altKey: true })
    expect(said()).toBe("Carrying — 3 of 3 in One")
  })
})

describe("what the row and the plate draw", () => {
  test("the group under the hand wears the accent edge, and the row it would land above carries the line", () => {
    render(<Board onDrop={() => {}} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    const plate = plateOf("Two")
    expect(plate.className).toContain("bg-accent-wash")
    expect(document.querySelector("[data-drop-line]")).not.toBeNull()
  })

  test("the carried row lifts off the page", () => {
    render(<Board onDrop={() => {}} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    expect(rowOf("a").className).toContain("shadow-pop")
  })
})

const rowOfHeight = (): number => {
  const node = document.createElement("div")
  document.body.append(node)
  const height = node.getBoundingClientRect().height
  node.remove()
  return height
}

describe("what is not a move", () => {
  test("a tap on the grip drops nothing — and cannot flip a group's order by accident", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.pointerDown(gripOf("a"), { button: 0, clientX: 10, clientY: 10, pointerId: 1, pointerType: "touch" })
    fireEvent.pointerUp(window, {})
    expect(drops).toEqual([])
  })

  test("picking a row up and putting it back where it was is not a move", () => {
    const drops: CarryDrop[] = []
    render(<Board onDrop={(drop) => drops.push(drop)} />)
    fireEvent.keyDown(gripOf("b"), { key: " " })
    fireEvent.keyDown(gripOf("b"), { key: "Enter" })
    expect(drops).toEqual([])
  })

  test("the ends of the list are ends: ⌥↑ in the first group stays there", () => {
    render(<Board onDrop={() => {}} />)
    fireEvent.keyDown(gripOf("a"), { key: " " })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowUp", altKey: true })
    expect(said()).toBe("Carrying — 1 of 2 in One")
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    fireEvent.keyDown(gripOf("a"), { key: "ArrowDown", altKey: true })
    expect(said()).toBe("Carrying — 1 of 1 in Empty")
  })

  test("a row that keeps its handle somewhere of its own says where: the grip wears the class it is given", () => {
    const { container } = render(
      <Grip label="Carry Workers" held={false} onPointerDown={() => {}} onKeyDown={() => {}} className="absolute inset-0 !h-full !w-full" />,
    )
    const grip = container.querySelector("[data-carry-grip]") as HTMLElement
    expect(grip.className).toContain("absolute inset-0 !h-full !w-full")
    /* Its own sizing still stands ahead of what it is handed, so a caller
       that hands it nothing keeps the 12px gutter. */
    expect(grip.className).toContain("w-3")
  })

  test("the press that starts a carry never reaches the row under it", () => {
    const opened: string[] = []
    const { container } = render(
      <div onClick={() => opened.push("row")}>
        <Board onDrop={() => {}} />
      </div>,
    )
    expect(container).toBeDefined()
    fireEvent.click(gripOf("a"))
    expect(opened).toEqual([])
  })
})
