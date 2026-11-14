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
      onBack={null}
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
    <CommandPalette query={query} sections={shown} onQuery={() => {}} onRun={() => {}} onClose={() => {}} onBack={null} />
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

describe("a wheel scroll stays where it was put while the palette is open (R-684)", () => {
  const watchScrolls = () => {
    const scrolled: string[] = []
    for (const row of document.querySelectorAll<HTMLElement>('[role="option"]')) {
      row.scrollIntoView = () => {
        scrolled.push(row.id)
      }
    }
    return scrolled
  }
  const without = (id: string): readonly PaletteSectionModel[] => sections.map((section) => ({ ...section, rows: section.rows.filter((row) => row.id !== id) }))
  const palette = (shown: readonly PaletteSectionModel[]) => (
    <CommandPalette query="" sections={shown} onQuery={() => {}} onRun={() => {}} onClose={() => {}} onBack={null} />
  )

  test("a world update that drops the selected row leaves the scrolled list where it was", () => {
    const view = render(palette(sections))
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "ArrowDown" })
    const list = view.getByRole("listbox")
    list.scrollTop = 240
    const scrolled = watchScrolls()

    view.rerender(palette(without("split-down")))

    expect(scrolled).toEqual([])
    expect(list.scrollTop).toBe(240)
  })

  test("rows sliding under a still pointer during a scroll do not move the list back", () => {
    const view = render(palette(sections))
    const list = view.getByRole("listbox")
    fireEvent.pointerMove(document.getElementById("palette-split-right")!, { clientX: 300, clientY: 200 })
    fireEvent.pointerMove(document.getElementById("palette-split-right")!, { clientX: 302, clientY: 204 })
    list.scrollTop = 240
    const scrolled = watchScrolls()

    const under = document.getElementById("palette-filler-8")!
    fireEvent.mouseEnter(under, { clientX: 302, clientY: 204 })
    fireEvent.pointerMove(under, { clientX: 302, clientY: 204 })

    expect(scrolled).toEqual([])
    expect(list.scrollTop).toBe(240)
  })

  test("a row the moving pointer highlights is not scrolled into view", () => {
    render(palette(sections))
    const scrolled = watchScrolls()
    const row = document.getElementById("palette-filler-8")!
    fireEvent.pointerMove(row, { clientX: 300, clientY: 200 })
    fireEvent.pointerMove(row, { clientX: 302, clientY: 204 })

    expect(document.querySelector('[role="option"][aria-selected="true"]')?.id).toBe("palette-filler-8")
    expect(scrolled).toEqual([])
  })

  test("ArrowDown past the visible rows still scrolls the selection into view", () => {
    const view = render(palette(sections))
    const input = view.getByRole("combobox", { name: "Jump to" })
    const scrolled = watchScrolls()
    for (let step = 0; step < 12; step += 1) fireEvent.keyDown(input, { key: "ArrowDown" })
    expect(scrolled.at(-1)).toBe("palette-filler-10")
    expect(scrolled).toHaveLength(12)
  })
})

describe("the highlight stays on its row and the order holds while open (R-558)", () => {
  const shown = (...ids: readonly string[]): readonly PaletteSectionModel[] => [{ label: "Sessions", rows: ids.map((id) => entry(id, id.toUpperCase())) }]
  const order = () => [...document.querySelectorAll('[role="option"]')].map((row) => row.id.replace("palette-", ""))
  const palette = (sectionsShown: readonly PaletteSectionModel[], ran: string[], query = "") => (
    <CommandPalette query={query} sections={sectionsShown} onQuery={() => {}} onRun={(chosen) => ran.push(chosen.id)} onClose={() => {}} onBack={null} />
  )

  test("a world update that moves the highlighted row leaves Enter on that row", () => {
    const ran: string[] = []
    const view = render(palette(shown("a", "b", "c"), ran))
    const input = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.keyDown(input, { key: "ArrowDown" })
    view.rerender(palette(shown("b", "c", "a"), ran))
    fireEvent.keyDown(input, { key: "Enter" })
    expect(ran).toEqual(["b"])
  })

  test("rows keep their opening order until the query changes, new rows join their section's end and gone rows drop out", () => {
    const ran: string[] = []
    const view = render(palette(shown("a", "b", "c"), ran))
    view.rerender(palette(shown("d", "c", "a", "b"), ran))
    expect(order()).toEqual(["a", "b", "c", "d"])
    view.rerender(palette(shown("c", "a", "d"), ran))
    expect(order()).toEqual(["a", "c", "d"])
    view.rerender(palette(shown("d", "c", "a"), ran, "x"))
    expect(order()).toEqual(["d", "c", "a"])
  })

  test("the highlight falls back to the first row only when its row is gone", () => {
    const ran: string[] = []
    const view = render(palette(shown("a", "b", "c"), ran))
    const input = view.getByRole("combobox", { name: "Jump to" })
    fireEvent.keyDown(input, { key: "ArrowDown" })
    view.rerender(palette(shown("a", "c"), ran))
    fireEvent.keyDown(input, { key: "Enter" })
    expect(ran).toEqual(["a"])
  })
})

test("Enter while an input method is composing runs nothing (R-558)", () => {
  const ran: string[] = []
  const view = render(<PaletteHarness ran={ran} />)
  const input = view.getByRole("combobox", { name: "Jump to" })
  fireEvent.keyDown(input, { key: "Enter", isComposing: true })
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 })
  expect(ran).toEqual([])
})

describe("closing returns focus to where it was (R-558)", () => {
  function Opener({ ran }: { readonly ran: string[] }) {
    const [open, setOpen] = useState(false)
    const [desk, setDesk] = useState(false)
    return (
      <>
        <input aria-label="Draft" />
        <button type="button" onClick={() => setOpen(true)}>Open</button>
        {desk ? <input aria-label="Desk" /> : null}
        {open ? (
          <CommandPalette
            query=""
            sections={sections}
            onQuery={() => {}}
            onRun={(chosen) => {
              ran.push(chosen.id)
              setOpen(false)
              setDesk(true)
            }}
            onClose={() => setOpen(false)}
            onBack={null}
          />
        ) : null}
      </>
    )
  }

  test("Esc gives focus back to the field that had it", async () => {
    const view = render(<Opener ran={[]} />)
    const draft = view.getByRole("textbox", { name: "Draft" })
    draft.focus()
    fireEvent.click(view.getByRole("button", { name: "Open" }))
    draft.focus()
    view.getByRole("combobox", { name: "Jump to" }).focus()
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Escape" })
    await waitFor(() => expect(document.activeElement).toBe(draft))
  })

  test("a command that opens a desk does not pull focus back to the field", async () => {
    const ran: string[] = []
    const view = render(<Opener ran={ran} />)
    const draft = view.getByRole("textbox", { name: "Draft" })
    draft.focus()
    fireEvent.click(view.getByRole("button", { name: "Open" }))
    draft.focus()
    view.getByRole("combobox", { name: "Jump to" }).focus()
    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Enter" })
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Desk" }) === null).toBe(false))
    expect(ran).toEqual(["split-right"])
    expect(document.activeElement === draft).toBe(false)
  })
})

describe("Backspace leaves a sub-menu (R-558)", () => {
  function SubMenu() {
    const [query, setQuery] = useState("")
    const [page, setPage] = useState(true)
    return (
      <CommandPalette
        {...(page ? { title: "Station" } : {})}
        query={query}
        sections={page ? [{ label: "Station", rows: [entry("page-one", "Page one")] }] : sections}
        onQuery={setQuery}
        onRun={() => {}}
        onClose={() => {}}
        onBack={page ? () => setPage(false) : null}
      />
    )
  }

  test("the footer says ⌫ back, and Backspace on an empty query shows the main list", () => {
    const view = render(<SubMenu />)
    expect(document.body.textContent).toContain("⌫ back")
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Backspace" })
    expect(document.body.textContent).not.toContain("⌫ back")
    expect(document.getElementById("palette-page-one")).toBeNull()
    expect(document.getElementById("palette-split-right")).not.toBeNull()
  })

  test("Backspace with text in the field only deletes", () => {
    const view = render(<SubMenu />)
    const input = view.getByRole("combobox")
    fireEvent.input(input, { target: { value: "p" } })
    fireEvent.keyDown(input, { key: "Backspace" })
    expect(document.getElementById("palette-page-one")).not.toBeNull()
  })
})
