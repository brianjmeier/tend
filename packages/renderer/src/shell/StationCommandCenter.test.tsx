import { setScreenWidth } from "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"
import type { CommandCenterMode } from "../../../kit/src/index"
import { StationCommandCenter } from "./StationCommandCenter"

afterEach(() => { cleanup(); setScreenWidth(1440) })

for (const width of [1440, 390]) test(`authored modes own search, checked choices and transitions at ${width}px`, () => {
  setScreenWidth(width)
  let closed = 0
  const queries: string[] = []
  const mode = (checked = false): CommandCenterMode => ({
    title: "Document tools",
    placeholder: "Find a document option",
    search: (query) => {
      queries.push(query)
      return [{ label: "Choices", rows: [
        { id: "pinned", title: "Pinned only", checked, onSelect: () => mode(!checked) },
        { id: "done", title: "Show documents", onSelect: () => undefined },
      ] }]
    },
  })
  const view = render(<StationCommandCenter initial={mode()} onClose={() => { closed++ }} onError={() => { throw new Error("Unexpected error") }} />)
  const input = view.getByRole("combobox", { name: "Document tools" })
  fireEvent.input(input, { target: { value: "anything the author accepts" } })
  expect(queries.at(-1)).toBe("anything the author accepts")
  const pinned = view.getByRole("option", { name: "Pinned only" })
  expect(fireEvent.mouseDown(pinned)).toBe(false)
  fireEvent.click(pinned)
  expect(closed).toBe(0)
  expect(view.getByRole("option", { name: "Pinned only" }).getAttribute("aria-checked")).toBe("true")
  expect((input as HTMLInputElement).value).toBe("")
  fireEvent.keyDown(input, { key: "Escape" })
  expect(closed).toBe(1)
  fireEvent.keyDown(input, { key: "ArrowDown" })
  fireEvent.keyDown(input, { key: "Enter" })
  expect(closed).toBe(2)
})
