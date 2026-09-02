import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"

import { Markdown } from "./chat-markdown"

afterEach(cleanup)

describe("markdown pipe tables", () => {
  test("preserves the rows and columns of an agent-authored table", () => {
    const view = render(
      <Markdown
        text={[
          "| Worker | Task | Status of the work |",
          "| --- | --- | --- |",
          "| c14eb563 | Sol review | reported, archived ✅ |",
          "| bf69ab59 | PR fix agent | reported, archived ✅ |",
        ].join("\n")}
      />,
    )

    const table = view.getByRole("table")
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Worker", "Task", "Status of the work"])
    expect(
      within(table)
        .getAllByRole("row")
        .map((row) =>
          Array.from(row.querySelectorAll("th, td"))
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      ["Worker", "Task", "Status of the work"],
      ["c14eb563", "Sol review", "reported, archived ✅"],
      ["bf69ab59", "PR fix agent", "reported, archived ✅"],
    ])
  })

  test("does not turn ordinary prose containing pipes into a table", () => {
    const view = render(<Markdown text="worker | task | status" />)

    expect(view.queryByRole("table")).toBeNull()
    expect(view.getByText("worker | task | status")).toBeTruthy()
  })

  test("keeps escaped and code-span pipes inside their cells", () => {
    const view = render(
      <Markdown
        text={[
          "| Expression | Meaning |",
          "| :--- | ---: |",
          "| `left | right` | A \\| B |",
        ].join("\n")}
      />,
    )

    const cells = view.getAllByRole("cell")
    expect(cells.map((cell) => cell.textContent)).toEqual(["left | right", "A | B"])
    expect(cells[1]?.className).toBe("chat-markdown__cell--right")
  })

  test("starts a table after prose without flattening its rows", () => {
    const view = render(
      <Markdown
        text={[
          "Worker accounting:",
          "| Worker | Status |",
          "| --- | --- |",
          "| c14 | done |",
        ].join("\n")}
      />,
    )

    expect(view.getByText("Worker accounting:")).toBeTruthy()
    expect(view.getByRole("table")).toBeTruthy()
  })
})
