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

  test("a Card sits in a Column that sits in a Board", () => {
    const view = drawn(lines('root = Board("Work", [doing, done])', 'doing = Column("Doing", [Card([Title("Kit page")])])', 'done = Column("Done", [])'))
    const board = view.getByRole("region", { name: "Work" })
    const doing = within(board).getByRole("region", { name: "Doing" })
    expect(within(within(doing).getByRole("article")).getByRole("heading", { name: "Kit page" })).toBeTruthy()
    expect(within(board).getByRole("region", { name: "Done" })).toBeTruthy()
  })

  test("a part the kit does not have is reported, and the rest still draws", () => {
    const view = drawn('root = Stack("stack", [Title("Still here"), Gauge("x"), Text("And this")])')
    expect(problemsOf(view).join("\n")).toContain('Unknown component "Gauge"')
    expect(view.getByRole("heading", { name: "Still here" })).toBeTruthy()
    expect(view.getByText("And this")).toBeTruthy()
  })

  test("a part given the wrong props is reported and left out, and the rest still draws", () => {
    const view = drawn('root = Stack("stack", [Title(3), Text("And this")])')
    expect(problemsOf(view).some((problem) => problem.startsWith("Title"))).toBe(true)
    expect(view.queryByRole("heading", { level: 2 })).toBeNull()
    expect(view.getByText("And this")).toBeTruthy()
  })

  test("a Board given something other than a Column leaves it out and says so", () => {
    const view = drawn('root = Board("Work", [Column("Doing", []), Card([Text("Loose")])])')
    expect(problemsOf(view).join("\n")).toContain("Board holds only Column")
    expect(view.queryByText("Loose")).toBeNull()
    expect(within(view.getByRole("region", { name: "Work" })).getByRole("region", { name: "Doing" })).toBeTruthy()
  })

  test("a Press shows its glyph beside its word, and one with no word is not drawn", () => {
    const view = drawn('root = Stack("row", [Press("Open", "plus", @Do("open")), Press("", "x", @Do("close"))])')
    const open = view.getByRole("button", { name: "Open" })
    expect(open.querySelector("svg")).not.toBeNull()
    expect(view.getAllByRole("button")).toHaveLength(1)
    expect(problemsOf(view).some((problem) => problem.startsWith("Press"))).toBe(true)
  })

  test("pressing a Press hands the page what the description named", () => {
    const pressed: string[] = []
    const view = drawn('root = Stack("row", [Press("Settings", "settings", @Do("settings")), Press("Health", "health", @Do("health"))])', (what) => pressed.push(what))
    fireEvent.click(view.getByRole("button", { name: "Health" }))
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    expect(pressed).toEqual(["health", "settings"])
  })
})
