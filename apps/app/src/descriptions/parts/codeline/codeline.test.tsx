import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { Surface } from "../../description"
import { WordsContext } from "../../../transcript/markdown"
import { NO_TENDY_REFS } from "../../../transcript/tendy-refs"
import { drawnFrom, pressingPorts, Timed } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const LINE = 'root = Stack("stack", [CodeLine("bun run rollback:local", "Copy the line")])'

test("a CodeLine copies its line through the app's clipboard", async () => {
  const copied: string[] = []
  const view = render(
    <WordsContext.Provider value={{ open: () => {}, copy: async (text) => void copied.push(text), file: async () => ({ kind: "opened" }), notice: () => {}, tendies: NO_TENDY_REFS, machine: null }}>
      <Surface text={LINE} ports={pressingPorts(() => {})} />
    </WordsContext.Provider>,
    { wrapper: Timed },
  )
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy the line" }))
  })
  expect([copied, view.getByRole("status").textContent]).toEqual([["bun run rollback:local"], "Copied."])
})

test("where no clipboard is handed in, copying says the clipboard refused", async () => {
  const view = drawnFrom(LINE)
  expect(view.getByText("bun run rollback:local")).toBeTruthy()
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Copy the line" }))
  })
  expect(view.getByRole("alert").textContent).toBe("The clipboard refused.")
})
