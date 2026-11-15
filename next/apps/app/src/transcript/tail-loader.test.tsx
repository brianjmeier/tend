import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"

import { manualClock } from "../../../../packages/world/src/fake"
import { TimersContext } from "../kit/tip"
import { LEAF_PHRASES, ROTATE_EVERY_MS, TailLoader, type Leaves } from "./tail-loader"

afterEach(cleanup)

const loading = (leaves: Leaves) => {
  const clock = manualClock(0)
  const view = render(
    <TimersContext.Provider value={clock}>
      <TailLoader word="working" leaves={leaves} />
    </TimersContext.Provider>,
  )
  return { view, clock }
}

describe("the leaf's calm working words", () => {
  test("keeps twenty capitalized phrases, including Tending and never the rejected line", () => {
    expect(LEAF_PHRASES).toHaveLength(20)
    expect(new Set(LEAF_PHRASES).size).toBe(20)
    expect(LEAF_PHRASES).toContain("Tending")
    expect(LEAF_PHRASES).not.toContain("Listening for the answer")
    expect(LEAF_PHRASES.every((phrase) => /^[A-Z]/.test(phrase))).toBe(true)
  })

  test("rotates to another phrase on the clock handed in, drawn from the random source handed in, without changing the leaf's accessible state", () => {
    const { view, clock } = loading({ random: () => 0, still: () => false })
    expect(view.getByText("Tending")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()
    act(() => clock.advance(ROTATE_EVERY_MS - 1))
    expect(view.getByText("Tending")).toBeDefined()
    act(() => clock.advance(1))
    expect(view.getByText("Meditating")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()
  })

  test("keeps one phrase when the person asked for less motion", () => {
    const { view, clock } = loading({ random: () => 0, still: () => true })
    expect(clock.pending()).toEqual([])
    act(() => clock.advance(ROTATE_EVERY_MS * 3))
    expect(view.getByText("Tending")).toBeDefined()
  })
})
