import "../../test-support/dom"

import { OnTheMac } from "../../test-support/reach"
import { WINDOW_REACH } from "../kit/offered"
import { afterEach, describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId, type Subject } from "../../../../packages/protocol/src/index"
import type { Act, Board } from "../../../../packages/view/src/index"
import { BILLING, drawnWith, DUSK_OTTER, gardenBoard, HOME, homeBoard, nameIn, SAMPLE_GARDEN, SAMPLE_HOME, SAMPLE_SCENE, TIDAL_WREN, type Scene } from "../../test-support/boards"
import { GardenShell } from "./shell"
import { openingOf, useTabs, type OpenTab, type Opening } from "./tabs"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"

afterEach(cleanup)

const BILLING_TAB: OpenTab = { kind: "tendy", tendy: BILLING }

type World = { readonly scene: Scene; readonly names: (tendy: TendyId) => string | null; readonly home: Board }

const SAMPLE: World = { scene: SAMPLE_SCENE, names: nameIn(SAMPLE_SCENE), home: homeBoard(SAMPLE_SCENE, SAMPLE_HOME) }

const STARTER_HOME: World = { ...SAMPLE, home: homeBoard(SAMPLE_SCENE, startingBoard("home").template) }

const boardFor = (world: World, tab: Subject): Board | null => {
  if (tab.kind === "home") return world.home
  if (tab.kind === "settings" || tab.kind === "archive" || tab.kind === "health" || tab.kind === "kit" || tab.kind === "terminal" || world.names(tab.tendy) === null) return null
  return gardenBoard(world.scene, tab.tendy, SAMPLE_GARDEN)
}

function Shell({ opening, world, acts, settings }: { readonly opening: Opening; readonly world: World; readonly acts: Act[]; readonly settings: ReactNode }) {
  const held = useTabs(opening, world.names, HOME, true, "panes", WINDOW_REACH.offered)
  const onAct = (act: Act) => {
    if (act.kind === "open") return held.open(act.subject)
    if (act.kind === "close") return held.close(act.subject)
    acts.push(act)
  }
  return (
    <OnTheMac>
    <GardenShell
      layout="panes"
      held={held}
      home={HOME}
      boardOf={(tab) => boardFor(world, tab)}
      describedOf={() => null}
      onAct={onAct}
      surfaces={{ conversation: (tendy) => <p>Talking with {tendy}</p> }}
      settings={settings}
      archive={<p>What ended</p>}
      ended={(_tendy, gone) => gone}
      health={<p>How each machine is</p>} kit={<p>Every part of the kit</p>}
      terminal={(tendy) => <p>The shell of {tendy}</p>}
      onWindow={() => {}}
      onNotice={() => {}}
    />
    </OnTheMac>
  )
}

const shell = (tabs: readonly OpenTab[], active: Subject, world: World) => {
  const acts: Act[] = []
  const { view } = drawnWith(<Shell opening={openingOf(tabs, active)} world={world} acts={acts} settings={<p>What can be set</p>} />)
  return { view, acts }
}

const tabNames = (): string[] => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent!.trim())
const selected = (): string => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent!.trim()
const boardShown = (name: string): HTMLElement => within(document.body).getByRole("tabpanel", { name })

describe("the garden shell", () => {
  test("opens on Home, the one tab that cannot close, beside the jump box and nothing else", () => {
    const { view } = shell([], { kind: "home" }, SAMPLE)

    expect(tabNames()).toEqual(["Home"])
    expect(selected()).toBe("Home")
    expect(within(boardShown("Home")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(view.queryByRole("button", { name: "Close Home" })).toBeNull()
    expect(view.getByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeDefined()
    expect(document.querySelector("nav, aside")).toBeNull()
  })

  test("pressing a Tendy's row on Home opens its garden in a tab; pressing it again goes back to that tab, not a second one", () => {
    const { view } = shell([], { kind: "home" }, SAMPLE)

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
    const { view } = shell([], { kind: "home" }, STARTER_HOME)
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
    shell([BILLING_TAB], BILLING_TAB, SAMPLE)

    fireEvent.click(document.querySelector(`[data-region="tendies"] [data-tendy-mark="${DUSK_OTTER}"]`)!)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "dusk-otter"])
    expect(selected()).toBe("dusk-otter")
    expect(within(boardShown("dusk-otter")).getByRole("heading", { name: "dusk-otter" })).toBeDefined()
  })

  test("a tab for a Tendy the data does not hold yet says it has no board yet", () => {
    const sprout: OpenTab = { kind: "tendy", tendy: TendyId.spelled("sprout") }
    const { view } = shell([sprout], sprout, SAMPLE)

    expect(selected()).toBe("sprout")
    expect(within(view.getByRole("tabpanel")).getByText("sprout has no board yet.")).toBeDefined()
  })

  test("a Tendy's conversation is a region of its board, drawn by the conversation the shell is given", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, SAMPLE)

    fireEvent.click(document.querySelector(`[data-region="tendies"] [data-tendy-mark="${TIDAL_WREN}"]`)!)
    expect(selected()).toBe("tidal-wren")
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText("Talking with tidal-wren")).toBeDefined()
    expect(view.queryByText("Talking with billing")).toBeNull()
  })

  test("Settings opens in a tab of its own, drawn by what the shell is given, and closes back to Home", () => {
    const { view } = shell([{ kind: "settings" }], { kind: "settings" }, SAMPLE)

    expect(tabNames()).toEqual(["Home", "Settings"])
    expect(selected()).toBe("Settings")
    expect(within(boardShown("Settings")).getByText("What can be set")).toBeDefined()
    expect(document.querySelector("[data-region]")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Close Settings" }))
    expect(tabNames()).toEqual(["Home"])
    expect(view.queryByText("What can be set")).toBeNull()
  })

  test("a Tendy's terminal opens in a tab of its own named for the Tendy, with the terminal glyph, drawn by what the shell is given, and has no board", () => {
    const terminal: OpenTab = { kind: "terminal", tendy: BILLING }
    const { view } = shell([BILLING_TAB, terminal], terminal, SAMPLE)

    expect(tabNames()).toEqual(["Home", "Billing rewrite", "Terminal · Billing rewrite"])
    expect(selected()).toBe("Terminal · Billing rewrite")
    expect(within(boardShown("Terminal · Billing rewrite")).getByText(`The shell of ${BILLING}`)).toBeDefined()
    expect(document.querySelector("[data-region]")).toBeNull()
    expect(document.querySelector('[role="tab"][aria-selected="true"] svg')?.classList.contains("lucide-terminal")).toBe(true)

    fireEvent.click(view.getByRole("button", { name: "Close Terminal · Billing rewrite" }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
  })

  test("the gear beside Jump opens Settings in its tab", () => {
    const { view } = shell([], { kind: "home" }, SAMPLE)
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    expect(tabNames()).toEqual(["Home", "Settings"])
    expect(selected()).toBe("Settings")
  })

  test("closing the open tab goes back to Home", () => {
    const { view } = shell([BILLING_TAB], BILLING_TAB, SAMPLE)

    fireEvent.click(view.getByRole("button", { name: "Close Billing rewrite" }))
    expect(tabNames()).toEqual(["Home"])
    expect(boardShown("Home")).toBeDefined()
  })

  test("presses the shell does not own reach the caller", () => {
    const { view, acts } = shell([], { kind: "home" }, SAMPLE)

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    expect(acts).toEqual([{ kind: "jump", tendy: HOME }])
  })

  test("a tab reads its Tendy's name as the data has it now, not the name it was opened with", () => {
    const drawn = (world: World) => <Shell opening={openingOf([BILLING_TAB], BILLING_TAB)} world={world} acts={[]} settings={null} />
    const { view } = drawnWith(drawn(SAMPLE))
    view.rerender(drawn({ ...SAMPLE, names: (tendy) => (tendy === BILLING ? "Billing, take two" : SAMPLE.names(tendy)) }))

    expect(tabNames()).toEqual(["Home", "Billing, take two"])
    expect(boardShown("Billing, take two")).toBeDefined()
  })

  test("a tab whose Tendy has left says so in plain words; Spawn a Tendy from it acts on Home", () => {
    const acts: Act[] = []
    const drawn = (world: World) => <Shell opening={openingOf([BILLING_TAB], BILLING_TAB)} world={world} acts={acts} settings={null} />
    const { view } = drawnWith(drawn(SAMPLE))
    view.rerender(drawn({ ...SAMPLE, names: (tendy) => (tendy === BILLING ? null : SAMPLE.names(tendy)) }))
    const panel = view.getByRole("tabpanel")

    expect(panel.textContent).toContain("Billing rewrite is no longer here. It may have been archived.")
    expect(panel.textContent).not.toContain("has no board yet")
    fireEvent.click(within(view.getByRole("tablist")).getByRole("button", { name: "Spawn a Tendy" }))
    expect(acts).toEqual([{ kind: "spawn", parent: HOME }])
  })

  test("a tab whose Tendy has left offers the Archive, which opens in a tab of its own, drawn by what the shell is given", () => {
    const drawn = (world: World) => <Shell opening={openingOf([BILLING_TAB], BILLING_TAB)} world={world} acts={[]} settings={null} />
    const { view } = drawnWith(drawn(SAMPLE))
    view.rerender(drawn({ ...SAMPLE, names: (tendy) => (tendy === BILLING ? null : SAMPLE.names(tendy)) }))
    const open = within(view.getByRole("tabpanel")).getByRole("button", { name: "Open the Archive" })
    expect(open.querySelector("svg")).not.toBeNull()

    fireEvent.click(open)
    expect(tabNames()).toEqual(["Home", "Billing rewrite", "Archive"])
    expect(selected()).toBe("Archive")
    expect(within(boardShown("Archive")).getByText("What ended")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Close Archive" }))
    expect(tabNames()).toEqual(["Home", "Billing rewrite"])
  })

  test("the tab strip's + starts a Tendy in the garden on screen", () => {
    const { view, acts } = shell([BILLING_TAB], BILLING_TAB, SAMPLE)
    const plus = () => within(view.getByRole("tablist")).getByRole("button", { name: "Spawn a Tendy" })

    fireEvent.click(plus())
    fireEvent.click(view.getByRole("tab", { name: /Home/ }))
    fireEvent.click(plus())
    expect(acts).toEqual([
      { kind: "spawn", parent: BILLING },
      { kind: "spawn", parent: HOME },
    ])
  })
})
