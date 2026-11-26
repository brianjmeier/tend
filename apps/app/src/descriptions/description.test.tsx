import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import { Description } from "./description"

afterEach(cleanup)

const lines = (...said: readonly string[]): string => said.join("\n")

const drawn = (text: string, onDo: (what: string) => void = () => {}) => render(<Description text={text} onDo={onDo} />)

const problemsOf = (view: ReturnType<typeof drawn>): readonly string[] =>
  view.queryAllByRole("listitem").filter((item) => item.closest("[data-problems]") !== null).map((item) => item.textContent ?? "")

describe("a description drawn with the kit", () => {
  test("each of the ten parts draws", () => {
    const view = drawn(
      lines(
        'root = Stack("stack", [title, label, text, badge, press, card, section, board])',
        'title = Title("The week")',
        'label = Label("Now")',
        'text = Text("Writing the kit.")',
        'badge = Badge("Going", "good")',
        'press = Press("Open", "plus", @Do("open"))',
        'card = Card([Text("Inside a card")])',
        'section = Section("More", "row", [Text("In a section")])',
        'board = Board("Work", [Column("Doing", [Text("In a column")])])',
      ),
    )
    expect(view.getByRole("heading", { name: "The week" })).toBeTruthy()
    expect(view.getByText("Now")).toBeTruthy()
    expect(view.getByText("Writing the kit.")).toBeTruthy()
    expect(view.getByText("Going")).toBeTruthy()
    expect(view.getByRole("button", { name: "Open" })).toBeTruthy()
    expect(within(view.getByRole("article")).getByText("Inside a card")).toBeTruthy()
    expect(within(view.getByRole("region", { name: "More" })).getByText("In a section")).toBeTruthy()
    expect(within(view.getByRole("region", { name: "Work" })).getByText("In a column")).toBeTruthy()
    expect(problemsOf(view)).toEqual([])
  })

  test("a part the kit does not have is reported, and the rest still draws", () => {
    const view = drawn('root = Stack("stack", [Title("Still here"), Gauge("x"), Text("And this")])')
    expect(problemsOf(view).join("\n")).toContain('Unknown component "Gauge"')
    expect(view.getByRole("heading", { name: "Still here" })).toBeTruthy()
    expect(view.getByText("And this")).toBeTruthy()
  })
})
