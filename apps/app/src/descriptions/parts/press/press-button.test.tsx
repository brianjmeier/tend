import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { PressButton } from "./press"

afterEach(cleanup)

test("a press shows its glyph beside its word and calls back when pressed", () => {
  const pressed: string[] = []
  const view = render(<PressButton look="plain" glyph="plus" word="Open" onPress={() => pressed.push("open")} />)
  const press = view.getByRole("button", { name: "Open" })
  expect(press.querySelector("svg")).not.toBeNull()
  fireEvent.click(press)
  expect(pressed).toEqual(["open"])
})

test("a press that submits its form sends the form, not a click of its own", () => {
  const sent: string[] = []
  const view = render(
    <form
      onSubmit={(event) => {
        event.preventDefault()
        sent.push("sent")
      }}
    >
      <PressButton look="plain" glyph="comment" submits={{ word: "Add", sentence: "Add the remark typed." }} />
    </form>,
  )
  fireEvent.click(view.getByRole("button", { name: "Add" }))
  expect(sent).toEqual(["sent"])
})

test("a press can carry a name of its own, a description, and be held back while busy", () => {
  const pressed: string[] = []
  const view = render(
    <>
      <p id="said">It stops.</p>
      <PressButton look="ghost" glyph="read" word="Look" aria-label="Look at notes.md" onPress={() => pressed.push("look")} />
      <PressButton look="primary" glyph="busy" word="Answer" aria-describedby="said" aria-busy={true} disabled={true} onPress={() => pressed.push("answer")} />
    </>,
  )
  fireEvent.click(view.getByRole("button", { name: "Look at notes.md" }))
  const answer = view.getByRole("button", { name: "Answer" })
  fireEvent.click(answer)
  expect(pressed).toEqual(["look"])
  expect([answer.getAttribute("aria-busy"), answer.getAttribute("aria-describedby"), answer.querySelector("[data-loader]") !== null]).toEqual(["true", "said", true])
})

test("a press on a toast reads as a press of its own: a glyph beside its word", () => {
  const view = render(<PressButton look="toast-quiet" glyph="x" word="Dismiss" onPress={() => {}} />)
  expect(view.getByRole("button", { name: "Dismiss" }).querySelector("svg")).not.toBeNull()
})
