import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Tip, TIP_DELAY_MS } from "./tip"
import { renderOnClock, standKit } from "../test-support/render-on-clock"

afterEach(cleanup)

/** The pointer comes to rest on the trigger, as a hand's does. */
const rest = (element: Element) =>
  act(() => {
    fireEvent.pointerEnter(element, { pointerType: "mouse" })
    fireEvent.mouseEnter(element)
    fireEvent.mouseMove(element)
  })
/** The pointer moves on the trigger, by `px` along its width. */
const move = (element: Element, px: number) =>
  act(() => {
    fireEvent.mouseMove(element, { movementX: px, movementY: 0 })
  })
/** The pointer moves off the trigger. */
const leave = (element: Element) =>
  act(() => {
    fireEvent.mouseLeave(element)
    fireEvent.pointerLeave(element, { pointerType: "mouse" })
  })
/** The pointer presses the trigger where it rests: down, up, click. */
const press = (element: Element) =>
  act(() => {
    fireEvent.pointerDown(element, { pointerType: "mouse" })
    fireEvent.mouseDown(element)
    fireEvent.pointerUp(element, { pointerType: "mouse" })
    fireEvent.mouseUp(element)
    fireEvent.click(element)
  })
const tooltip = () => document.body.querySelector('[role="tooltip"]')

describe("a tip", () => {
  /* The delay is the Tip's own timer on the kit's clock, so the test steps
     it: nothing until the delay has passed, the words at it. */
  test("waits its delay on the kit's clock, then stands with its role and its words", async () => {
    const { view, clock, advance, advanceSettled } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    expect(TIP_DELAY_MS).toBe(400)
    await rest(view.getByRole("button", { name: "go" }))
    expect(tooltip()).toBeNull()
    expect(clock.pending()).toEqual([TIP_DELAY_MS])
    advance(TIP_DELAY_MS - 1)
    expect(tooltip()).toBeNull()
    /* Settled: the popup that stands at the delay positions itself after
       it mounts. */
    await advanceSettled(1)
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })

  /* The delay is a rest: it runs from the pointer's last real movement,
     not from its entry, so a hand still crossing the control never has a
     tip stand under it. */
  test("a pointer that moves before the delay starts it over: the tip stands its delay after the last move", async () => {
    const { view, clock, advance, advanceSettled } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    advance(300)
    expect(clock.pending()).toEqual([TIP_DELAY_MS - 300])
    await move(button, 20)
    expect(clock.pending()).toEqual([TIP_DELAY_MS])
    advance(TIP_DELAY_MS - 1)
    expect(tooltip()).toBeNull()
    await advanceSettled(1)
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })

  test("a move too small to be a hand's leaves the delay running", async () => {
    const { view, clock, advance } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    advance(300)
    await move(button, 1)
    expect(clock.pending()).toEqual([TIP_DELAY_MS - 300])
  })

  test("a pointer that leaves before the delay disarms it: no tip stands on nothing", async () => {
    const { view, clock, advance } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    advance(TIP_DELAY_MS - 1)
    await leave(button)
    expect(clock.pending()).toEqual([])
    advance(TIP_DELAY_MS)
    expect(tooltip()).toBeNull()
  })

  /* The press is what the tip's button is for; the tip must not pop over
     what the press opened. The button's own click still runs. */
  test("a press before the delay disarms it: the button's click runs and no tip stands after it", async () => {
    const clicks: string[] = []
    const { view, clock, advance } = renderOnClock(
      <Tip text="Open on GitHub">
        <button onClick={() => clicks.push("go")}>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    advance(TIP_DELAY_MS - 1)
    await press(button)
    expect(clicks).toEqual(["go"])
    expect(clock.pending()).toEqual([])
    advance(TIP_DELAY_MS)
    expect(tooltip()).toBeNull()
  })

  test("a pointer that leaves after the tip stands takes it down", async () => {
    const { view, clock, advanceSettled } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await rest(button)
    await advanceSettled(TIP_DELAY_MS)
    expect(tooltip()?.textContent).toBe("Open on GitHub")
    await leave(button)
    expect(tooltip()).toBeNull()
    expect(clock.pending()).toEqual([])
  })

  /* A keyboard's focus is not a rest: the tip stands at once, with no
     timer, so a keyboard user never waits the pointer's delay. */
  test("focus stands the tip at once, on no timer", async () => {
    const { view, clock } = renderOnClock(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
    )
    const button = view.getByRole("button", { name: "go" })
    await act(() => {
      fireEvent.focus(button)
    })
    expect(clock.pending()).toEqual([])
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })

  test("a delay stood over the tree is the one the tip waits: with none, the words stand as the pointer rests", async () => {
    const view = render(standKit(
      <Tip text="Open on GitHub">
        <button>go</button>
      </Tip>,
      { tipDelay: 0 },
    ))
    await rest(view.getByRole("button", { name: "go" }))
    expect(tooltip()?.textContent).toBe("Open on GitHub")
  })
})
