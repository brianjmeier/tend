import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useMemo, type ReactNode } from "react"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { BILLING_SOURCES, BILLING_TEMPLATE, boardOf, HOME_BOARD } from "../test-support/boards"
import { sourcesOf } from "../test-support/sources"
import { GardenShell, useTabs, type Act, type Board, type OpenTab, type Opening, type Tab } from "./index"

afterEach(cleanup)

const BILLING_BOARD = boardOf(BILLING_TEMPLATE, BILLING_SOURCES, "Billing rewrite")

const TALKING = { name: "garden.conversation", params: {} }
const TIDAL_WREN_BOARD = boardOf(
  { id: "tidal-wren", regions: [{ id: "conversation", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "conversation", source: TALKING }] },
  sourcesOf([[TALKING, { shape: "conversation", view: { tendy: "tidal-wren" } }]]),
  "tidal-wren",
)

const DRAWING = { name: "garden.canvas", params: {} }
const PALE_LYNX_TAB: OpenTab = { kind: "tendy", id: "pale-lynx", name: "pale-lynx" }
const PALE_LYNX_BOARD = boardOf(
  {
    id: "pale-lynx",
    regions: [
      { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 1 }, component: "canvas", source: DRAWING },
      { id: "conversation", title: null, area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "conversation", source: TALKING },
    ],
  },
  sourcesOf([[DRAWING, { shape: "canvas", view: { tendy: "pale-lynx" } }], [TALKING, { shape: "conversation", view: { tendy: "pale-lynx" } }]]),
  "pale-lynx",
)

const boards = (tab: Tab): Board | null => {
  if (tab.kind === "tendy" && tab.id === "pale-lynx") return PALE_LYNX_BOARD
  if (tab.kind === "home") return HOME_BOARD
  if (tab.kind === "tendy" && tab.id === "billing") return BILLING_BOARD
  if (tab.kind === "tendy" && tab.id === "tidal-wren") return TIDAL_WREN_BOARD
  return null
}

const nameIn = (boardOf: (tab: Tab) => Board | null) => (garden: string): string | undefined => boardOf({ kind: "tendy", id: garden, name: garden })?.name

function Shell({ opening, boardOf, acts, archive }: { readonly opening: Opening; readonly boardOf: (tab: Tab) => Board | null; readonly acts: Act[]; readonly archive: ReactNode }) {
  const nameOf = useMemo(() => nameIn(boardOf), [boardOf])
  const held = useTabs(opening, nameOf)
  const onAct = (act: Act) => {
    if (act.kind === "open") held.open(act.tab)
    else if (act.kind === "close") held.close(act.tab)
    else acts.push(act)
  }
  return <GardenShell tabs={held.tabs} nameOf={nameOf} boardOf={boardOf} onAct={onAct} conversation={(tendy) => <p>Talking with {tendy}</p>} canvas={(tendy) => <p>Canvas of {tendy}</p>} archive={archive} />
}

const shell = (tabs: readonly OpenTab[], active: Tab) => {
  const acts: Act[] = []
  const view = render(<Shell opening={{ tabs, active }} boardOf={boards} acts={acts} archive={<p>What was archived</p>} />)
  return { view, acts }
}

const tabNames = (): string[] => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const shownBoard = (): string | null => document.querySelector("[data-board]")?.getAttribute("data-board") ?? null

describe("the garden shell", () => {
  test("opens on Home, the one tab that cannot close, beside the jump box and nothing else", () => {
    const { view } = shell([], { kind: "home" })

    expect(tabNames()).toEqual(["Home"])
    expect(selected()).toBe("Home")
    expect(shownBoard()).toBe("home")
    expect(view.queryByRole("button", { name: "Close Home" })).toBeNull()
    expect(view.getByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeDefined()
    expect(document.querySelector("nav, aside")).toBeNull()
  })

  test("pressing a Tendy's row on Home opens its garden in a tab; pressing it again goes back to that tab, not a second one", () => {
    const { view } = shell([], { kind: "home" })

    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
    expect(shownBoard()).toBe("billing")

    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(shownBoard()).toBe("home")
    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
  })

  test("pressing a Tendy's row opens that Tendy's garden in a tab", () => {
    const { view } = shell([{ kind: "tendy", id: "billing", name: "Billing rewrite" }], { kind: "tendy", id: "billing", name: "Billing rewrite" })

    fireEvent.click(document.querySelector('[data-tendy="calm-moth"]')!)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "calm-moth"])
    expect(selected()).toBe("calm-moth")
    expect(within(view.getByRole("tabpanel")).getByText("calm-moth has no board yet.")).toBeDefined()
  })

  test("a Tendy's conversation is a region of its board, drawn by the conversation the shell is given", () => {
    const { view } = shell([{ kind: "tendy", id: "billing", name: "Billing rewrite" }], { kind: "tendy", id: "billing", name: "Billing rewrite" })

    fireEvent.click(document.querySelector('[data-tendy="tidal-wren"]')!)
    expect(selected()).toBe("tidal-wren")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with tidal-wren")).toBeDefined()
    expect(view.queryByText("Talking with billing")).toBeNull()
  })

  test("a Tendy's canvas is a region of its board, the size the template gives it, drawn by the canvas the shell is given", () => {
    shell([PALE_LYNX_TAB], PALE_LYNX_TAB)
    const canvas = document.querySelector('[data-region="canvas"]') as HTMLElement

    expect(within(canvas).getByText("Canvas of pale-lynx")).toBeDefined()
    expect(canvas.style.gridColumn).toBe("1 / span 8")
    expect(canvas.className).not.toContain("px-3")
    expect(document.querySelector('[data-region="conversation"]')!.className).toContain("px-3")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with pale-lynx")).toBeDefined()
  })

  test("the archive opens in a tab of its own, drawn by what the shell is given, and closes back to Home", () => {
    const { view } = shell([{ kind: "archive" }], { kind: "archive" })

    expect(tabNames()).toEqual(["Home", "Archive"])
    expect(selected()).toBe("Archive")
    expect(within(view.getByRole("tabpanel", { name: "Archive" })).getByText("What was archived")).toBeDefined()
    expect(shownBoard()).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Close Archive" }))
    expect(tabNames()).toEqual(["Home"])
    expect(view.queryByText("What was archived")).toBeNull()
  })

  test("closing the open tab goes back to Home", () => {
    const { view } = shell([{ kind: "tendy", id: "billing", name: "Billing rewrite" }], { kind: "tendy", id: "billing", name: "Billing rewrite" })

    fireEvent.click(view.getByRole("button", { name: "Close Billing rewrite" }))
    expect(tabNames()).toEqual(["Home"])
    expect(shownBoard()).toBe("home")
  })

  test("presses the shell does not own reach the caller", () => {
    const { view, acts } = shell([], { kind: "home" })

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    fireEvent.click(within(document.querySelector('[data-region="asks"]') as HTMLElement).getByRole("button", { name: /6-digit code/ }))
    expect(acts).toEqual([{ kind: "jump", garden: "home" }, { kind: "answer", ask: "ask-1", option: "A" }])
  })

  test("⌘K jumps from the garden on screen, wherever focus is", () => {
    const { acts } = shell([{ kind: "tendy", id: "billing", name: "Billing rewrite" }], { kind: "tendy", id: "billing", name: "Billing rewrite" })

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    fireEvent.keyDown(document.body, { key: "k" })
    expect(acts).toEqual([{ kind: "jump", garden: "billing" }])
  })

  test("a tab reads its Tendy's name as the board has it now, not the name it was opened with", () => {
    const opening: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }
    const drawn = (boardOf: (tab: Tab) => Board | null) => <Shell opening={{ tabs: [opening], active: opening }} boardOf={boardOf} acts={[]} archive={null} />
    const view = render(drawn(boards))
    view.rerender(drawn((tab) => (tab.kind === "tendy" && tab.id === "billing" ? { ...BILLING_BOARD, name: "Billing, take two" } : boards(tab))))

    expect(tabNames()).toEqual(["Home", "Billing, take two"])
    expect(view.getByRole("tabpanel", { name: "Billing, take two" })).toBeDefined()
  })

  test("a tab whose Tendy has left says so in plain words and opens the Archive; New Tendy and ⌘K from it act on Home", () => {
    const opening: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }
    const acts: Act[] = []
    const drawn = (boardOf: (tab: Tab) => Board | null) => <Shell opening={{ tabs: [opening], active: opening }} boardOf={boardOf} acts={acts} archive={<p>What was archived</p>} />
    const view = render(drawn(boards))
    view.rerender(drawn((tab) => (tab.kind === "tendy" && tab.id === "billing" ? null : boards(tab))))
    const panel = view.getByRole("tabpanel")

    expect(panel.textContent).toContain("Billing rewrite is no longer here. It may have been archived.")
    expect(panel.textContent).not.toContain("has no board yet")
    fireEvent.click(within(view.getByRole("tablist")).getByRole("button", { name: "New Tendy" }))
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(acts).toEqual([
      { kind: "new-tendy", garden: "home" },
      { kind: "jump", garden: "home" },
    ])
    const archive = within(panel).getByRole("button", { name: "Open the Archive" })
    expect(archive.querySelector("svg")).not.toBeNull()
    fireEvent.click(archive)
    expect(selected()).toBe("Archive")
    expect(view.getByText("What was archived")).toBeDefined()
  })

  test("⌘K holds still while it repeats, once another handler took it, and while a modal dialog is open; the jump palette's own dialog still takes it", () => {
    const { acts } = shell([], { kind: "home" })
    const press = (more: Record<string, unknown>) => fireEvent.keyDown(document.body, { key: "k", metaKey: true, ...more })
    const taken = (event: KeyboardEvent) => event.preventDefault()

    press({ repeat: true })
    document.body.addEventListener("keydown", taken)
    press({})
    document.body.removeEventListener("keydown", taken)
    const palette = document.createElement("div")
    const modal = document.body.appendChild(document.createElement("div"))
    modal.setAttribute("role", "dialog")
    modal.setAttribute("aria-modal", "true")
    try {
      press({})
      expect(acts).toEqual([])

      palette.setAttribute("data-palette", "")
      document.body.appendChild(palette).appendChild(modal)
      press({})
      expect(acts).toEqual([{ kind: "jump", garden: "home" }])
    } finally {
      modal.remove()
      palette.remove()
    }
  })

  test("the tab strip's + starts a Tendy in the garden on screen", () => {
    const { view, acts } = shell([{ kind: "tendy", id: "billing", name: "Billing rewrite" }], { kind: "tendy", id: "billing", name: "Billing rewrite" })
    const plus = () => within(view.getByRole("tablist")).getByRole("button", { name: "New Tendy" })

    fireEvent.click(plus())
    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    fireEvent.click(plus())
    expect(acts).toEqual([
      { kind: "new-tendy", garden: "billing" },
      { kind: "new-tendy", garden: "home" },
    ])
  })
})
