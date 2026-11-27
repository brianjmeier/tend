import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"

import { frame } from "../../../../test-support/dom"
import { drawnFrom, drawnPressing, problemsOf, Timed } from "../../../../test-support/descriptions/seen"
import { IN_THE_BOX } from "../../../kit-page/box"
import { OverlaysIn } from "../../place"
import { Opening } from "../../../../test-support/descriptions/opening"
import { Description } from "../../description"

afterEach(cleanup)

const TALK = 'root = Stack("stack", [Overlay("Talking to Fern", @Do("put away"), [Text("Shall I run it tonight?"), Press("Tonight", "check", @Do("tonight"))])])'

test("an Overlay dims the whole window, holds its parts on one surface, and takes focus onto that surface", () => {
  const view = drawnFrom(TALK)
  const talk = view.getByRole("dialog", { name: "Talking to Fern" })
  expect(talk.getAttribute("aria-modal")).toBe("true")
  expect(within(talk).getByText("Shall I run it tonight?")).toBeTruthy()
  expect(talk.closest("[data-dimmed]")?.getAttribute("data-dimmed")).toBe("window")
  expect(document.activeElement).toBe(talk)
})

test("Esc, its Close press and pressing the dimmed page each report what closing does, and pressing on the surface does not", () => {
  const pressed: string[] = []
  const view = drawnPressing(TALK, ({ what }) => pressed.push(what))
  const talk = view.getByRole("dialog", { name: "Talking to Fern" })
  fireEvent.click(talk)
  fireEvent.keyDown(talk, { key: "Escape" })
  fireEvent.click(within(talk).getByRole("button", { name: "Close" }))
  fireEvent.click(talk.closest("[data-dimmed]")!)
  fireEvent.click(within(talk).getByRole("button", { name: "Tonight" }))
  expect(pressed).toEqual(["put away", "put away", "put away", "tonight"])
})

test("Tab and Shift+Tab from the surface stay inside the Overlay", () => {
  const view = drawnFrom(TALK)
  const talk = view.getByRole("dialog", { name: "Talking to Fern" })
  fireEvent.keyDown(talk, { key: "Tab", shiftKey: true })
  expect(document.activeElement).toBe(within(talk).getByRole("button", { name: "Tonight" }))
  fireEvent.keyDown(document.activeElement!, { key: "Tab" })
  expect(document.activeElement).toBe(within(talk).getByRole("button", { name: "Close" }))
})

test("when the page takes the Overlay away, focus goes back to the press that opened it", async () => {
  const shut = 'root = Stack("stack", [Press("Talk", "users", @Do("open"))])'
  const open = 'root = Stack("stack", [Press("Talk", "users", @Do("open")), Overlay("Talking to Fern", @Do("put away"), [Text("Here.")])])'
  const view = render(<Opening shut={shut} open={open} onDo={() => {}} />, { wrapper: Timed })
  view.getByRole("button", { name: "Talk" }).focus()
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Talk" }))
    await frame()
  })
  expect(document.activeElement).toBe(view.getByRole("dialog", { name: "Talking to Fern" }))
  await act(async () => {
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    await frame()
  })
  expect(view.queryByRole("dialog")).toBeNull()
  expect(document.activeElement).toBe(view.getByRole("button", { name: "Talk" }))
})

test("in the kit page's box an Overlay dims only its box and leaves focus where it was, and Esc still reports closing", () => {
  const pressed: string[] = []
  const view = render(
    <OverlaysIn place={IN_THE_BOX}>
      <Description text={TALK} onDo={({ what }) => pressed.push(what)} />
    </OverlaysIn>,
    { wrapper: Timed },
  )
  const talk = view.getByRole("dialog", { name: "Talking to Fern" })
  expect(talk.closest("[data-dimmed]")?.getAttribute("data-dimmed")).toBe("box")
  expect(document.activeElement).toBe(document.body)
  fireEvent.keyDown(talk, { key: "Escape" })
  expect(pressed).toEqual(["put away"])
})

test("an Overlay with nothing in it says so, and one that closes by anything but @Do is not drawn", () => {
  expect(within(drawnFrom('root = Stack("stack", [Overlay("Empty", @Do("close"), [])])').getByRole("dialog")).getByText("Nothing here.")).toBeTruthy()
  cleanup()
  const view = drawnFrom('root = Stack("stack", [Overlay("Away", @OpenUrl("https://example.com"), [Text("Inside")])])')
  expect(view.queryByRole("dialog")).toBeNull()
  expect(problemsOf(view).some((problem) => problem.startsWith("In root, Overlay") || problem.includes("@OpenUrl"))).toBe(true)
})

test("an Overlay shows its name in its top row, beside its Close press", () => {
  const talk = drawnFrom(TALK).getByRole("dialog")
  const name = within(talk).getByRole("heading", { name: "Talking to Fern" })
  expect(name.parentElement?.contains(within(talk).getByRole("button", { name: /Close/ }))).toBe(true)
})

test("an Overlay drawn where nobody said where overlays mount is not drawn, and says so under the description", () => {
  const view = render(<Description text={TALK} onDo={() => {}} />, { wrapper: Timed })
  expect(view.queryByRole("dialog")).toBeNull()
  expect(problemsOf(view).some((problem) => problem.includes("Overlay"))).toBe(true)
})
