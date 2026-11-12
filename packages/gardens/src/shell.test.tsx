import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useMemo, type ReactNode } from "react"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { lockedBoard } from "../../protocol/src/garden-board"
import { own } from "../../protocol/src/garden-starter-boards"
import { gardenIn, sceneOf, STARTER_SCENE, type Scene } from "../test-support/boards"
import { WORLD_NOW } from "../test-support/world"
import { boardsOf, GardenShell, useTabs, type Act, type OpenTab, type Opening, type Tab } from "./index"

afterEach(cleanup)

const BILLING_TAB: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }

const QUIET_HERON_TAB: OpenTab = { kind: "tendy", id: "quiet-heron", name: "quiet-heron" }
const CANVAS_BESIDE: Scene = {
  ...STARTER_SCENE,
  boards: {
    "quiet-heron": lockedBoard({
      id: "canvas-beside",
      regions: [
        { id: "canvas", title: null, area: { column: 1, row: 1, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
        { id: "conversation", title: null, area: { column: 9, row: 1, columns: 4, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      ],
    }),
  },
}

function Shell({ opening, scene, acts, archive }: { readonly opening: Opening; readonly scene: Scene; readonly acts: Act[]; readonly archive: ReactNode }) {
  const garden = useMemo(() => gardenIn(sceneOf(scene)), [scene])
  const boardOf = useMemo(() => boardsOf(garden, WORLD_NOW), [garden])
  const held = useTabs(opening, garden.nameOf)
  const onAct = (act: Act) => {
    if (act.kind === "open") held.open(act.tab)
    else if (act.kind === "close") held.close(act.tab)
    else acts.push(act)
  }
  return <GardenShell tabs={held.tabs} nameOf={garden.nameOf} boardOf={boardOf} onAct={onAct} surfaces={{ conversation: (tendy) => <p>Talking with {tendy}</p>, canvas: (tendy) => <p>Canvas of {tendy}</p> }} archive={archive} />
}

const shell = (tabs: readonly OpenTab[], active: Tab, scene: Scene) => {
  const acts: Act[] = []
  const view = render(<Shell opening={{ tabs, active }} scene={scene} acts={acts} archive={<p>What was archived</p>} />)
  return { view, acts }
}

const tabNames = (): string[] => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const boardShown = (name: string): HTMLElement => within(document.body).getByRole("tabpanel", { name })

describe("the garden shell", () => {
  test("opens on Home, the one tab that cannot close, beside the jump box and nothing else", () => {
    const { view } = shell([], { kind: "home" }, STARTER_SCENE)

    expect(tabNames()).toEqual(["Home"])
    expect(selected()).toBe("Home")
    expect(within(boardShown("Home")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(view.queryByRole("button", { name: "Close Home" })).toBeNull()
    expect(view.getByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeDefined()
    expect(document.querySelector("nav, aside")).toBeNull()
  })

  test("pressing a Tendy's row on Home opens its garden in a tab; pressing it again goes back to that tab, not a second one", () => {
    const { view } = shell([], { kind: "home" }, STARTER_SCENE)

    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
    expect(within(boardShown("Billing rewrite")).getByRole("heading", { name: "Billing rewrite" })).toBeDefined()

    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(boardShown("Home")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: /^Billing rewrite/ }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
  })

  test("pressing a Tendy's row opens that Tendy's garden in a tab", () => {
    shell([BILLING_TAB], BILLING_TAB, STARTER_SCENE)

    fireEvent.click(document.querySelector('[data-tendy="calm-moth"]')!)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "calm-moth"])
    expect(selected()).toBe("calm-moth")
    expect(within(boardShown("calm-moth")).getByRole("heading", { name: "calm-moth" })).toBeDefined()
  })

  test("a tab for a Tendy the snapshot does not show yet says it has no board yet", () => {
    const { view } = shell([{ kind: "tendy", id: "sprout", name: "sprout" }], { kind: "tendy", id: "sprout", name: "sprout" }, STARTER_SCENE)

    expect(selected()).toBe("sprout")
    expect(within(view.getByRole("tabpanel")).getByText("sprout has no board yet.")).toBeDefined()
  })

  test("a Tendy's conversation is a region of its board, drawn by the conversation the shell is given", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, STARTER_SCENE)

    fireEvent.click(document.querySelector('[data-tendy="tidal-wren"]')!)
    expect(selected()).toBe("tidal-wren")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with tidal-wren")).toBeDefined()
    expect(view.queryByText("Talking with billing")).toBeNull()
  })

  test("a Tendy's canvas is a region of its board, the size the template gives it, drawn by the canvas the shell is given", () => {
    shell([QUIET_HERON_TAB], QUIET_HERON_TAB, CANVAS_BESIDE)
    const canvas = document.querySelector('[data-region="canvas"]') as HTMLElement

    expect(within(canvas).getByText("Canvas of quiet-heron")).toBeDefined()
    expect(canvas.style.gridColumn).toBe("1 / span 8")
    expect(canvas.className).not.toContain("px-3")
    expect(document.querySelector('[data-region="conversation"]')!.className).toContain("px-3")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with quiet-heron")).toBeDefined()
  })

  test("the archive opens in a tab of its own, drawn by what the shell is given, and closes back to Home", () => {
    const { view } = shell([{ kind: "archive" }], { kind: "archive" }, STARTER_SCENE)

    expect(tabNames()).toEqual(["Home", "Archive"])
    expect(selected()).toBe("Archive")
    expect(within(boardShown("Archive")).getByText("What was archived")).toBeDefined()
    expect(document.querySelector("[data-region]")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Close Archive" }))
    expect(tabNames()).toEqual(["Home"])
    expect(view.queryByText("What was archived")).toBeNull()
  })

  test("closing the open tab goes back to Home", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, STARTER_SCENE)

    fireEvent.click(view.getByRole("button", { name: "Close Billing rewrite" }))
    expect(tabNames()).toEqual(["Home"])
    expect(boardShown("Home")).toBeDefined()
  })

  test("presses the shell does not own reach the caller", () => {
    const { view, acts } = shell([], { kind: "home" }, STARTER_SCENE)

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    fireEvent.click(within(document.querySelector('[data-region="asks"]') as HTMLElement).getByRole("button", { name: /Per endpoint/ }))
    expect(acts).toEqual([{ kind: "jump", garden: "home" }, { kind: "answer", ask: "tidal-wren", option: "A" }])
  })

  test("⌘K jumps from the garden on screen, wherever focus is", () => {
    const { acts } = shell([BILLING_TAB], BILLING_TAB, STARTER_SCENE)

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    fireEvent.keyDown(document.body, { key: "k" })
    expect(acts).toEqual([{ kind: "jump", garden: "billing" }])
  })

  test("a tab reads its Tendy's name as the snapshot has it now, not the name it was opened with", () => {
    const drawn = (scene: Scene) => <Shell opening={{ tabs: [BILLING_TAB], active: BILLING_TAB }} scene={scene} acts={[]} archive={null} />
    const view = render(drawn(STARTER_SCENE))
    view.rerender(drawn({ ...STARTER_SCENE, names: { billing: "Billing, take two" } }))

    expect(tabNames()).toEqual(["Home", "Billing, take two"])
    expect(boardShown("Billing, take two")).toBeDefined()
  })

  test("a tab whose Tendy has left says so in plain words and opens the Archive; New Tendy and ⌘K from it act on Home", () => {
    const acts: Act[] = []
    const drawn = (scene: Scene) => <Shell opening={{ tabs: [BILLING_TAB], active: BILLING_TAB }} scene={scene} acts={acts} archive={<p>What was archived</p>} />
    const view = render(drawn(STARTER_SCENE))
    view.rerender(drawn({ ...STARTER_SCENE, gone: ["billing"] }))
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
    const { acts } = shell([], { kind: "home" }, STARTER_SCENE)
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
    const { view, acts } = shell([BILLING_TAB], BILLING_TAB, STARTER_SCENE)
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
