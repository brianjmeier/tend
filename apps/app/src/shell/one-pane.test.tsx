import { frame, openMenu } from "../../test-support/dom"

import { OnTheMac } from "../../test-support/reach"
import { WINDOW_REACH } from "../kit/offered"
import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, within } from "@testing-library/react"

import { type Subject, type TendyId } from "../../../../packages/protocol/src/index"
import type { Act, Board } from "../../../../packages/view/src/index"
import { BILLING, drawnWith, DUSK_OTTER, gardenBoard, HOME, homeBoard, nameIn, SAMPLE_SCENE, TIDAL_WREN, type Scene } from "../../test-support/boards"
import type { Layout } from "../screen/screen"
import { ScrollContext } from "../transcript/scroll"
import { fakeScroll, type FakeScroll } from "../../test-support/scroll"
import { GardenShell } from "./shell"
import { openingOf, useTabs, type OpenTab } from "./tabs"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"

afterEach(cleanup)

const names = nameIn(SAMPLE_SCENE)

const automationsOff = (board: Board): Board => ({ ...board, tendy: { ...board.tendy, automations: "off" } })

const boardsIn =
  (scene: Scene) =>
  (tab: Subject): Board | null => {
    if (tab.kind === "home") return automationsOff(homeBoard(scene, startingBoard("home").template))
    if (tab.kind !== "tendy" || names(tab.tendy) === null) return null
    return automationsOff(gardenBoard(scene, tab.tendy, startingBoard("garden").template))
  }

type Drawn = { readonly layout: Layout; readonly open: readonly OpenTab[]; readonly active: Subject; readonly acts: Act[]; readonly talked: TendyId[]; readonly again: number; readonly scroll: FakeScroll; readonly scene: Scene }

function Shell({ layout, open, active, acts, talked, again, scroll, scene }: Drawn) {
  const held = useTabs(openingOf(open, active), names, HOME, true, layout, WINDOW_REACH.offered)
  const onAct = (act: Act) => {
    if (act.kind === "open") return held.open(act.subject)
    if (act.kind === "close") return held.close(act.subject)
    acts.push(act)
  }
  return (
    <OnTheMac>
    <ScrollContext.Provider value={scroll}>
      <GardenShell
        key={again}
        layout={layout}
        held={held}
        home={HOME}
        boardOf={boardsIn(scene)}
        onAct={onAct}
        surfaces={{
          conversation: (tendy) => {
            talked.push(tendy)
            return <p>Talking with {tendy}</p>
          },
        }}
        settings={<p>What can be set</p>}
        archive={<p>What ended</p>}
        ended={(_tendy, gone) => gone}
        health={<p>How each machine is</p>}
        terminal={(tendy) => <p>The shell of {tendy}</p>}
        onWindow={() => {}}
        onNotice={() => {}}
      />
    </ScrollContext.Provider>
    </OnTheMac>
  )
}

const shell = (layout: Layout, open: readonly OpenTab[] = [], active: Subject = { kind: "home" }, scene: Scene = SAMPLE_SCENE) => {
  const acts: Act[] = []
  const talked: TendyId[] = []
  const scroll = fakeScroll()
  const drawn = (again: number) => <Shell layout={layout} open={open} active={active} acts={acts} talked={talked} again={again} scroll={scroll} scene={scene} />
  const { view } = drawnWith(drawn(0))
  return { view, acts, talked, scroll, drawnAgain: () => view.rerender(drawn(1)) }
}

const line = (id: string): HTMLElement => document.querySelector(`[data-region="gardens"] [data-garden="${id}"]`) as HTMLElement

const PANE_CHROME = ["Split right", "Open in its own window", "Spawn a Tendy", "Close pane"]

describe("one pane at a time", () => {
  test("opens on the list of Tendies with what needs you, and none of the panes' chrome", () => {
    const { view } = shell("one")

    expect(line(BILLING)).not.toBeNull()
    expect(document.querySelector('[data-region="asks"]')).not.toBeNull()
    expect(view.queryByRole("tablist")).toBeNull()
    expect(document.querySelector("[data-pane-strip]")).toBeNull()
    expect(view.queryByRole("button", { name: /Jump to a garden or a Tendy/ })).toBeNull()
    for (const chrome of PANE_CHROME) expect(view.queryByRole("button", { name: chrome })).toBeNull()
    expect(view.queryByRole("button", { name: "Back to the list" })).toBeNull()
    expect(view.getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("Home is first in the list, with what waits on it, and opens Home's own conversation", () => {
    const { view } = shell("one")

    const own = view.getByRole("button", { name: "Talk to juniper" })
    expect(own.compareDocumentPosition(line(BILLING)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(own).getByText("1 ask waits on you.")).toBeDefined()
    expect(document.querySelector("[data-board-tendy]")).toBeNull()

    fireEvent.click(own)
    expect(view.getByText(`Talking with ${HOME}`)).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Back to the list" }))
    expect(view.queryByText(`Talking with ${HOME}`)).toBeNull()
    expect(line(BILLING)).not.toBeNull()
  })

  test("pressing a Tendy shows its conversation alone, with a way back to the list", () => {
    const { view } = shell("one")

    fireEvent.click(line(BILLING))
    expect(line(BILLING)).toBeNull()
    expect(view.getByRole("heading", { name: "Billing rewrite" })).toBeDefined()
    expect(within(document.querySelector('[data-region="conversation"]') as HTMLElement).getByText(`Talking with ${BILLING}`)).toBeDefined()
    expect(view.queryByRole("tablist")).toBeNull()
    expect(view.queryByRole("button", { name: "Talk to Billing rewrite" })).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Back to the list" }))
    expect(line(BILLING)).not.toBeNull()
    expect(view.queryByText(`Talking with ${BILLING}`)).toBeNull()
  })

  test("opens on the list even when a Tendy was open when the page was left, and that Tendy is still a press away", () => {
    const { view } = shell("one", [{ kind: "tendy", tendy: BILLING }], { kind: "tendy", tendy: BILLING })

    expect(line(BILLING)).not.toBeNull()
    expect(view.queryByRole("button", { name: "Back to the list" })).toBeNull()
    expect(line(BILLING).getAttribute("aria-current")).toBe("true")
  })

  test("a Tendy left open inside a garden is marked on the list at start, its garden open around it", () => {
    shell("one", [{ kind: "tendy", tendy: DUSK_OTTER }], { kind: "tendy", tendy: DUSK_OTTER }, { gone: [TIDAL_WREN] })

    expect(line(BILLING).getAttribute("aria-expanded")).toBe("true")
    expect(line(DUSK_OTTER).getAttribute("aria-current")).toBe("true")
  })

  test("the Tendy that was open when the page was left is not drawn, not even for a moment, before the list", () => {
    const { talked } = shell("one", [{ kind: "tendy", tendy: BILLING }], { kind: "tendy", tendy: BILLING })

    expect(talked).toEqual([])
  })

  test("drawn again while the page stays, as when Tend comes back after a drop, the person stays in the Tendy they were reading", () => {
    const { view, drawnAgain } = shell("one")
    fireEvent.click(line(BILLING))

    drawnAgain()
    expect(view.getByRole("heading", { name: "Billing rewrite" })).toBeDefined()
    expect(line(BILLING)).toBeNull()
  })

  test("the board's regions are drawn as a list, one under the other, not on the grid", () => {
    shell("one")
    fireEvent.click(line(BILLING))

    const board = document.querySelector("[data-board]") as HTMLElement
    expect(board.dataset.arranged).toBe("list")
    const regions = [...board.querySelectorAll<HTMLElement>("[data-region]")]
    expect(regions.map((region) => region.dataset.region)).toEqual(["canvas", "asks", "conversation"])
    expect(regions.every((region) => region.style.gridColumn === "")).toBe(true)
  })

  test("a Tendy's page opens at its bottom, where the composer is, and stays there when something above the conversation grows", () => {
    const { scroll } = shell("one")
    fireEvent.click(line(BILLING))

    const board = document.querySelector("[data-board-scroller]") as HTMLElement
    expect(scroll.bottomed.at(-1)).toBe(board)
    const bottomed = scroll.bottomed.length
    scroll.resize()
    expect(scroll.bottomed.slice(bottomed)).toEqual([board])
  })

  test("once the person scrolls the page up to read what is above, a growth leaves the page where they put it, and back at the bottom it follows again", () => {
    const { scroll } = shell("one")
    fireEvent.click(line(BILLING))
    const board = document.querySelector("[data-board-scroller]") as HTMLElement

    scroll.close = false
    fireEvent.scroll(board)
    const bottomed = scroll.bottomed.length
    scroll.resize()
    expect(scroll.bottomed.length).toBe(bottomed)

    scroll.close = true
    fireEvent.scroll(board)
    scroll.resize()
    expect(scroll.bottomed.slice(bottomed)).toEqual([board])
  })

  test("the list itself is left where the person scrolls it", () => {
    const { scroll } = shell("one")

    expect(scroll.bottomed).toEqual([])
    expect(scroll.watched()).toBe(0)
  })

  test("that automations are off stands over the list; over a Tendy's conversation a phone leaves it out, to keep the room for the conversation", () => {
    shell("one")
    const band = (): HTMLElement => document.querySelector('[data-automations="off"]') as HTMLElement

    expect(band().classList.contains("phone:hidden")).toBe(false)
    fireEvent.click(line(BILLING))
    expect(band().classList.contains("phone:hidden")).toBe(true)
  })

  test("a row's More holds what can be done to that Tendy, none of it a pane or a window; on touch it is centred on the whole row, so it stays inside it, and each of its rows is a finger's height", async () => {
    const { view } = shell("one")
    const more = within(line(BILLING)).getByRole("button", { name: "More" })
    expect((more.parentElement as HTMLElement).parentElement!.classList.contains("touch:static")).toBe(true)

    await act(async () => {
      openMenu(more)
      await frame()
    })
    const rows = within(view.getByRole("menu", { name: "More" })).getAllByRole("menuitem")
    expect(rows.every((row) => row.classList.contains("touch:min-h-11"))).toBe(true)
    const items = rows.map((item) => item.textContent)
    expect(items.length).toBeGreaterThan(0)
    expect(items.filter((item) => /split|window|pane/i.test(item ?? ""))).toEqual([])
  })

  test("on touch, a garden's row keeps the More's width clear at its end, so neither of its lines runs under it", () => {
    shell("one")
    const more = within(line(BILLING)).getByRole("button", { name: "More" })
    const slot = (more.parentElement as HTMLElement).parentElement as HTMLElement

    expect(line(BILLING).classList.contains("touch:pr-11")).toBe(true)
    expect([slot.classList.contains("touch:w-0"), slot.classList.contains("touch:ml-0")]).toEqual([true, true])
  })

  test("settings are reached from the list, and back leads to the list again", () => {
    const { view } = shell("one")

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    expect(view.getByText("What can be set")).toBeDefined()
    expect(view.getByRole("heading", { name: "Settings" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Back to the list" }))
    expect(line(BILLING)).not.toBeNull()
  })
})

describe("the list beside the conversation", () => {
  test("the list stays while a Tendy is opened beside it, the one open marked in the list", () => {
    const { view } = shell("beside")

    expect(line(BILLING)).not.toBeNull()
    fireEvent.click(line(BILLING))
    expect(line(BILLING).getAttribute("aria-current")).toBe("true")
    expect(view.getByText(`Talking with ${BILLING}`)).toBeDefined()
    expect(view.queryByRole("tablist")).toBeNull()
    expect(view.queryByRole("button", { name: "Back to the list" })).toBeNull()
    for (const chrome of PANE_CHROME) expect(view.queryByRole("button", { name: chrome })).toBeNull()
  })
})

describe("at the desktop's layout", () => {
  test("the board is laid on its grid and the panes keep their chrome", () => {
    const { view } = shell("panes")

    expect((document.querySelector("[data-board]") as HTMLElement).dataset.arranged).toBe("grid")
    expect(view.getByRole("tablist")).toBeDefined()
    expect(view.getByRole("button", { name: "Split right" })).toBeDefined()
    expect(document.querySelector("[data-board-tendy]")).not.toBeNull()
    expect(view.queryByRole("button", { name: "Talk to juniper" })).not.toBeNull()
    expect((document.querySelector('[data-automations="off"]') as HTMLElement).classList.contains("phone:hidden")).toBe(false)
  })
})

describe("the shell's edges on a touch screen", () => {
  const EDGES = ["env(safe-area-inset-top)", "env(safe-area-inset-right)", "env(safe-area-inset-left)", "env(safe-area-inset-bottom)"]
  const edgesOf = (layout: string): readonly boolean[] => EDGES.map((edge) => (document.querySelector(`[data-layout="${layout}"]`) as HTMLElement).className.includes(edge))

  test("one pane and the list beside keep clear of the status bar, the island, the home bar and the rounded sides; the Mac's panes do not change", () => {
    shell("one")
    const one = edgesOf("one")
    cleanup()
    shell("beside")
    const beside = edgesOf("beside")
    cleanup()
    shell("panes")
    expect([one, beside, document.querySelector('[data-layout="one"], [data-layout="beside"]'), document.body.innerHTML.includes("safe-area")]).toEqual([[true, true, true, true], [true, true, true, true], null, false])
  })

  test("the page's own sheet no longer pads every page, so the shell's edges are not padded twice", async () => {
    const sheet = await Bun.file(new URL("../design-system.css", import.meta.url)).text()
    expect(sheet.includes("safe-area")).toBe(false)
  })
})
