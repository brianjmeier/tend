import "../../test-support/test-dom"

import { useState } from "react"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import { CommandPalette } from "./CommandPalette"
import type { PaletteEntry, PaletteSectionModel } from "./palette-index"

afterEach(cleanup)

test("arrow navigation updates authored previews and Enter opens the selected destination", () => {
  const ran: string[] = []
  const view = render(<PaletteHarness ran={ran} shown={[{ label: "Results", rows: [
    { ...entry("first", "First"), preview: { fields: [{ label: "Owner", value: "Alan" }] } },
    { ...entry("second", "Second"), preview: { fields: [{ label: "Owner", value: "Brian" }] } },
  ] }]} />)
  expect(view.getByRole("region", { name: "Result preview" }).textContent).toContain("Alan")
  const input = view.getByRole("combobox", { name: "Jump to" })
  fireEvent.keyDown(input, { key: "ArrowDown" })
  expect(view.getByRole("region", { name: "Result preview" }).textContent).toContain("Brian")
  fireEvent.keyDown(input, { key: "Enter" })
  expect(ran).toEqual(["second"])
})

test("Enter never activates a disabled command", () => {
  const ran: string[] = []
  const view = render(<PaletteHarness ran={ran} shown={[{ label: "Actions", rows: [{ ...entry("disabled", "Disabled"), disabled: true }] }]} />)
  fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Enter" })
  expect(ran).toEqual([])
})

describe("the keyboard owns the selection until the mouse moves (CK-06)", () => {
  const selectedId = () => document.querySelector('[role="option"][aria-selected="true"]')?.id

  test("a row's pointermove after a key in the field leaves the selection alone, and ↑ from the first row wraps to the last", () => {
    const view = render(<PaletteHarness ran={[]} />)
    const input = view.getByRole("combobox", { name: "Jump to" })
    const list = view.getByRole("listbox")
    fireEvent.pointerMove(list, { clientX: 300, clientY: 200 })
    fireEvent.keyDown(input, { key: "r" })
    fireEvent.pointerMove(document.getElementById("palette-filler-3")!, { clientX: 300, clientY: 200 })
    expect(selectedId()).toBe("palette-split-right")

    fireEvent.keyDown(input, { key: "ArrowUp" })
    fireEvent.pointerMove(document.getElementById("palette-filler-3")!, { clientX: 300, clientY: 200 })
    expect(selectedId()).toBe("palette-settings")
  })

  test("once the mouse actually moves, the row under it is selected", () => {
    const view = render(<PaletteHarness ran={[]} />)
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "ArrowDown" })
    expect(selectedId()).toBe("palette-split-down")
    const row = document.getElementById("palette-filler-3")!
    fireEvent.pointerMove(row, { clientX: 300, clientY: 200 })
    expect(selectedId()).toBe("palette-split-down")
    fireEvent.pointerMove(row, { clientX: 302, clientY: 204 })
    expect(selectedId()).toBe("palette-filler-3")
  })
})

const entry = (id: string, label: string, kbd?: string): PaletteEntry => ({
  id,
  icon: "split",
  label,
  ...(kbd === undefined ? {} : { kbd }),
  run: { kind: "save-home" },
})

const keyed = [
  { entry: entry("split-right", "Split right", "⌘\\"), key: "\\", shiftKey: false },
  { entry: entry("split-down", "Split down", "⌘⇧\\"), key: "|", shiftKey: true },
  { entry: entry("reload", "Reload stations", "⌘⇧R"), key: "R", shiftKey: true },
  { entry: entry("settings", "Settings", "⌘,"), key: ",", shiftKey: false },
] as const

const sections: readonly PaletteSectionModel[] = [
  {
    label: "Actions",
    rows: [
      keyed[0].entry,
      keyed[1].entry,
      ...Array.from({ length: 14 }, (_, index) => entry(`filler-${index}`, `Filler ${index}`)),
      keyed[2].entry,
      keyed[3].entry,
    ],
  },
]

function PaletteHarness({ ran, shown = sections }: { readonly ran: string[]; readonly shown?: readonly PaletteSectionModel[] }) {
  const [open, setOpen] = useState(true)
  return open ? (
    <CommandPalette
      query=""
      sections={shown}
      onQuery={() => {}}
      onRun={(chosen) => {
        ran.push(chosen.id)
        setOpen(false)
      }}
      onClose={() => setOpen(false)}
    />
  ) : null
}

describe("⌘K's printed shortcuts", () => {
  for (const shortcut of keyed) {
    test(`${shortcut.entry.kbd} scrolls to and presses ${shortcut.entry.label}, through the row's click path`, async () => {
      const ran: string[] = []
      const view = render(<PaletteHarness ran={ran} />)
      const row = document.getElementById(`palette-${shortcut.entry.id}`)
      if (row === null) throw new Error(`Missing ${shortcut.entry.label} row`)
      let scrolled = false
      let clickedWhileSelected = false
      row.scrollIntoView = () => {
        scrolled = true
      }
      row.addEventListener("click", () => {
        clickedWhileSelected = row.getAttribute("aria-selected") === "true"
      })

      fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), {
        key: shortcut.key,
        metaKey: true,
        shiftKey: shortcut.shiftKey,
      })

      await waitFor(() => expect(view.queryByRole("dialog", { name: "Jump to" }) === null).toBe(true))
      expect(scrolled).toBe(true)
      expect(clickedWhileSelected).toBe(true)
      expect(ran).toEqual([shortcut.entry.id])
    })
  }

  test("a disabled printed shortcut receives the same inert click as its row", async () => {
    const ran: string[] = []
    const reload = { ...keyed[2].entry, disabled: true }
    const view = render(<PaletteHarness ran={ran} shown={[{ label: "Actions", rows: [reload] }]} />)
    const row = document.getElementById("palette-reload")
    if (row === null) throw new Error("Missing Reload stations row")
    let clicked = false
    row.addEventListener("click", () => {
      clicked = true
    })

    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), {
      key: "R",
      metaKey: true,
      shiftKey: true,
    })

    await waitFor(() => expect(clicked).toBe(true))
    expect(row.getAttribute("aria-disabled")).toBe("true")
    expect(view.queryByRole("dialog", { name: "Jump to" }) === null).toBe(false)
    expect(ran).toEqual([])
  })
})

describe("the list scrolls only when the selection moves (R-556)", () => {
  const rebuilt = (): readonly PaletteSectionModel[] => sections.map((section) => ({ ...section, rows: [...section.rows] }))
  const watchScrolls = () => {
    const scrolled: string[] = []
    for (const row of document.querySelectorAll<HTMLElement>('[role="option"]')) {
      row.scrollIntoView = () => {
        scrolled.push(row.id)
      }
    }
    return scrolled
  }
  const palette = (shown: readonly PaletteSectionModel[], query = "") => (
    <CommandPalette query={query} sections={shown} onQuery={() => {}} onRun={() => {}} onClose={() => {}} />
  )

  test("rows rebuilt with the same selection leave a wheel-scrolled list where it was", () => {
    const view = render(palette(rebuilt()))
    const list = view.getByRole("listbox")
    list.scrollTop = 240
    const scrolled = watchScrolls()

    view.rerender(palette(rebuilt()))
    view.rerender(palette(rebuilt()))

    expect(scrolled).toEqual([])
    expect(list.scrollTop).toBe(240)
  })

  test("ArrowDown still brings the newly selected row into view", () => {
    const view = render(palette(rebuilt()))
    const scrolled = watchScrolls()
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "ArrowDown" })
    expect(scrolled).toEqual(["palette-split-down"])
  })

  test("a new query brings the first row back into view", () => {
    const view = render(palette(rebuilt()))
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "ArrowDown" })
    const scrolled = watchScrolls()
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), { target: { value: "s" } })
    view.rerender(palette(rebuilt(), "s"))
    expect([...new Set(scrolled)]).toEqual(["palette-split-right"])
  })
})
