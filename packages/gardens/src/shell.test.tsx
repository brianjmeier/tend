import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useMemo, type ReactNode } from "react"
import { cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { lockedBoard } from "../../protocol/src/garden-board"
import { HOME_GARDEN_ID } from "../../protocol/src/garden-home"
import { own, starterBoard } from "../../protocol/src/garden-starter-boards"
import { sceneOf, SAMPLE_SCENE, type Scene } from "../test-support/boards"
import { WORLD_NOW } from "../test-support/world"
import { boardsOf, gardenOf, GardenShell, useTabs, type Act, type OpenTab, type Opening, type Tab } from "./index"

afterEach(cleanup)

const BILLING_TAB: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }

const QUIET_HERON_TAB: OpenTab = { kind: "tendy", id: "quiet-heron", name: "quiet-heron" }
const CANVAS_BESIDE: Scene = {
  ...SAMPLE_SCENE,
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
  const garden = useMemo(() => gardenOf(sceneOf(scene)), [scene])
  const boardOf = useMemo(() => boardsOf(garden, WORLD_NOW, { phase: "ready", bySession: new Map() }), [garden])
  const held = useTabs(opening, garden.nameOf)
  const board = boardOf(held.tabs.active)
  const onAct = (act: Act) => {
    if (act.kind === "open") held.open(act.tab)
    else if (act.kind === "close") held.close(act.tab)
    else acts.push(act)
  }
  return <GardenShell tabs={held.tabs} board={board} garden={board === null ? HOME_GARDEN_ID : board.garden} onAct={onAct} surfaces={{ conversation: (tendy) => <p>Talking with {tendy}</p>, canvas: (tendy) => <p>Canvas of {tendy}</p> }} archive={archive} />
}

const shell = (tabs: readonly OpenTab[], active: Tab, scene: Scene) => {
  const acts: Act[] = []
  const view = render(<Shell opening={{ open: tabs, active }} scene={scene} acts={acts} archive={<p>What was archived</p>} />)
  return { view, acts }
}

const tabNames = (): string[] => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const boardShown = (name: string): HTMLElement => within(document.body).getByRole("tabpanel", { name })

describe("the garden shell", () => {
  test("opens on Home, the one tab that cannot close, beside the jump box and nothing else", () => {
    const { view } = shell([], { kind: "home" }, SAMPLE_SCENE)

    expect(tabNames()).toEqual(["Home"])
    expect(selected()).toBe("Home")
    expect(within(boardShown("Home")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(view.queryByRole("button", { name: "Close Home" })).toBeNull()
    expect(view.getByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeDefined()
    expect(document.querySelector("nav, aside")).toBeNull()
  })

  test("pressing a Tendy's row on Home opens its garden in a tab; pressing it again goes back to that tab, not a second one", () => {
    const { view } = shell([], { kind: "home" }, SAMPLE_SCENE)

    fireEvent.click(view.getByRole("button", { name: "Open Billing rewrite" }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
    expect(within(boardShown("Billing rewrite")).getByRole("heading", { name: "Billing rewrite" })).toBeDefined()

    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(boardShown("Home")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open Billing rewrite" }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
    expect(selected()).toBe("Billing rewrite")
  })

  test("the gardens list keeps its place across tabs: a garden folded stays folded, and the garden you were last in is marked until its tab closes, on its own line or on the folded garden that holds it", () => {
    const { view } = shell([], { kind: "home" }, { ...SAMPLE_SCENE, home: starterBoard("home") })
    const line = (id: string) => document.querySelector(`[data-region="gardens"] [data-garden="${id}"]`) as HTMLElement | null
    const marked = () => [...document.querySelectorAll('[data-region="gardens"] [aria-current="true"]')].map((each) => each.getAttribute("data-garden"))

    expect(marked()).toEqual([])
    fireEvent.click(line("dusk-otter")!)
    expect(selected()).toBe("dusk-otter")

    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(marked()).toEqual(["dusk-otter"])

    fireEvent.click(within(line("billing")!).getByRole("button", { name: "Fold" }))
    expect(marked()).toEqual(["billing"])
    fireEvent.click(view.getByRole("tab", { name: /dusk-otter/ }))
    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    expect(line("dusk-otter")).toBeNull()
    expect(marked()).toEqual(["billing"])

    fireEvent.click(view.getByRole("button", { name: "Close dusk-otter" }))
    expect(marked()).toEqual([])
  })

  test("pressing a Tendy's row opens that Tendy's garden in a tab", () => {
    shell([BILLING_TAB], BILLING_TAB, SAMPLE_SCENE)

    fireEvent.click(document.querySelector('[data-region="tendies"] [data-tendy-mark="dusk-otter"]')!)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "dusk-otter"])
    expect(selected()).toBe("dusk-otter")
    expect(within(boardShown("dusk-otter")).getByRole("heading", { name: "dusk-otter" })).toBeDefined()
  })

  test("a tab for a Tendy the snapshot does not show yet says it has no board yet", () => {
    const { view } = shell([{ kind: "tendy", id: "sprout", name: "sprout" }], { kind: "tendy", id: "sprout", name: "sprout" }, SAMPLE_SCENE)

    expect(selected()).toBe("sprout")
    expect(within(view.getByRole("tabpanel")).getByText("sprout has no board yet.")).toBeDefined()
  })

  test("a Tendy's conversation is a region of its board, drawn by the conversation the shell is given", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, SAMPLE_SCENE)

    fireEvent.click(document.querySelector('[data-region="tendies"] [data-tendy-mark="tidal-wren"]')!)
    expect(selected()).toBe("tidal-wren")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with tidal-wren")).toBeDefined()
    expect(view.queryByText("Talking with billing")).toBeNull()
  })

  test("a Tendy's canvas is a region of its board, the size the template gives it, drawn by the canvas the shell is given", () => {
    shell([QUIET_HERON_TAB], QUIET_HERON_TAB, CANVAS_BESIDE)
    const canvas = document.querySelector('[data-region="canvas"]') as HTMLElement

    expect(within(canvas).getByText("Canvas of quiet-heron")).toBeDefined()
    expect(canvas.style.gridColumn).toBe("1 / span 8")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with quiet-heron")).toBeDefined()
  })

  test("the archive opens in a tab of its own, drawn by what the shell is given, and closes back to Home", () => {
    const { view } = shell([{ kind: "archive" }], { kind: "archive" }, SAMPLE_SCENE)

    expect(tabNames()).toEqual(["Home", "Archive"])
    expect(selected()).toBe("Archive")
    expect(within(boardShown("Archive")).getByText("What was archived")).toBeDefined()
    expect(document.querySelector("[data-region]")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Close Archive" }))
    expect(tabNames()).toEqual(["Home"])
    expect(view.queryByText("What was archived")).toBeNull()
  })

  test("closing the open tab goes back to Home", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, SAMPLE_SCENE)

    fireEvent.click(view.getByRole("button", { name: "Close Billing rewrite" }))
    expect(tabNames()).toEqual(["Home"])
    expect(boardShown("Home")).toBeDefined()
  })

  test("presses the shell does not own reach the caller", () => {
    const { view, acts } = shell([], { kind: "home" }, SAMPLE_SCENE)

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    fireEvent.click(within(document.querySelector('[data-region="asks"]') as HTMLElement).getByRole("button", { name: /Per endpoint/ }))
    expect(acts).toEqual([{ kind: "jump", garden: "home" }, { kind: "answer", ask: "tidal-wren", option: "A" }])
  })

  test("a tab reads its Tendy's name as the snapshot has it now, not the name it was opened with", () => {
    const drawn = (scene: Scene) => <Shell opening={{ open: [BILLING_TAB], active: BILLING_TAB }} scene={scene} acts={[]} archive={null} />
    const view = render(drawn(SAMPLE_SCENE))
    view.rerender(drawn({ ...SAMPLE_SCENE, names: { billing: "Billing, take two" } }))

    expect(tabNames()).toEqual(["Home", "Billing, take two"])
    expect(boardShown("Billing, take two")).toBeDefined()
  })

  test("a tab whose Tendy has left says so in plain words and opens the Archive; Spawn a Tendy from it acts on Home", () => {
    const acts: Act[] = []
    const drawn = (scene: Scene) => <Shell opening={{ open: [BILLING_TAB], active: BILLING_TAB }} scene={scene} acts={acts} archive={<p>What was archived</p>} />
    const view = render(drawn(SAMPLE_SCENE))
    view.rerender(drawn({ ...SAMPLE_SCENE, gone: ["billing"] }))
    const panel = view.getByRole("tabpanel")

    expect(panel.textContent).toContain("Billing rewrite is no longer here. It may have been archived.")
    expect(panel.textContent).not.toContain("has no board yet")
    fireEvent.click(within(view.getByRole("tablist")).getByRole("button", { name: "Spawn a Tendy" }))
    expect(acts).toEqual([{ kind: "spawn", garden: "home" }])
    const archive = within(panel).getByRole("button", { name: "Open the Archive" })
    expect(archive.querySelector("svg")).not.toBeNull()
    fireEvent.click(archive)
    expect(selected()).toBe("Archive")
    expect(view.getByText("What was archived")).toBeDefined()
  })

  test("the tab strip's + starts a Tendy in the garden on screen", () => {
    const { view, acts } = shell([BILLING_TAB], BILLING_TAB, SAMPLE_SCENE)
    const plus = () => within(view.getByRole("tablist")).getByRole("button", { name: "Spawn a Tendy" })

    fireEvent.click(plus())
    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    fireEvent.click(plus())
    expect(acts).toEqual([
      { kind: "spawn", garden: "billing" },
      { kind: "spawn", garden: "home" },
    ])
  })
})
