import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { SourceMark } from "./source-mark"

afterEach(cleanup)

test("a source mark says where the value comes from, and its one press sends the value back", () => {
  const pressed: string[] = []
  const view = render(<SourceMark from="chosen here" back={{ word: "Use the default", glyph: "undo", onPress: () => pressed.push("back") }} />)
  expect(view.getByText("chosen here")).toBeTruthy()
  const back = view.getByRole("button", { name: "Use the default" })
  expect(back.querySelector("svg")).not.toBeNull()
  fireEvent.click(back)
  expect(pressed).toEqual(["back"])
})

test("a value already from where it would go back to has no press", () => {
  const view = render(<SourceMark from="default" back={null} />)
  expect(view.getByText("default")).toBeTruthy()
  expect(view.queryByRole("button")).toBeNull()
})
