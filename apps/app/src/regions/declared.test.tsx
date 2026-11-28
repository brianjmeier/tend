import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, within } from "@testing-library/react"

import { ComponentId, own, RegionId, type Region } from "../../../../packages/protocol/src/index"
import { piecesOf, type Board, type BoardRegion, type SourceView } from "../../../../packages/view/src/index"
import { BILLING, drawnWith, gardenBoard, SAMPLE_GARDEN, SAMPLE_SCENE } from "../../test-support/boards"
import { GardenBoard, type Arranged } from "../board/board"
import { ScrollContext } from "../transcript/scroll"
import { fakeScroll } from "../../test-support/scroll"
import { VisibilityContext } from "../transcript/visibility"
import { fakeVisibility } from "../../test-support/visibility"
import { pressPort } from "../../test-support/descriptions/ports"
import { UNSCRIPTED } from "../../test-support/descriptions/ports"

afterEach(cleanup)

const NOTE = ComponentId.spelled("greeting.note")
const at = (column: number, row: number, columns: number) => ({ column, row, columns, rows: 1 })

const asks: BoardRegion = {
  region: { id: "asks", title: "Needs you", area: at(1, 1, 6), component: "needs-you", source: own("garden.asks") },
  view: { shape: "asks", view: { asks: [], troubles: [], names: [], deletions: [], waiting: [] } },
  trouble: null,
  proposals: [],
}
const leases: BoardRegion = {
  region: { id: "leases", title: "Leases", area: at(7, 1, 6), component: "bound-list", source: own("databases.leases") },
  view: { shape: "list", view: { from: "databases", items: [{ id: "l1", title: "billing-db", end: "2 h", word: null, tone: "plain", press: null, also: null, address: null, opens: null, asks: null }], on: { board: { kind: "tendy", tendy: BILLING }, region: RegionId.spelled("leases") }, unpressed: null, here: true } },
  trouble: null,
  proposals: [],
}
const plan: BoardRegion = { region: { id: "plan", title: null, area: at(1, 2, 12), component: "drawn", source: { name: "garden.drawing", params: { drawing: "plan" } } }, view: null, trouble: null, proposals: [] }

const showing = (id: string, row: number, view: SourceView | null, trouble: string | null): BoardRegion => ({ region: { id, title: "Asked of you", area: at(1, row, 12), component: NOTE } as Region, view, trouble, proposals: [] })

const NOTE_VIEW: SourceView = { shape: "component", view: { id: NOTE, regions: [asks, leases, plan] } }

const boardWith = (...added: readonly BoardRegion[]): Board => {
  const board = gardenBoard(SAMPLE_SCENE, BILLING, SAMPLE_GARDEN)
  return { ...board, regions: [...board.regions.map((each) => ({ ...each, region: { ...each.region, area: { ...each.region.area, row: each.region.area.row + 2 } } })), ...added] }
}

const drawn = (board: Board, arranged: Arranged) => drawnWith(<GardenBoard board={board} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={() => {}} arranged={arranged} />).view

const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement

const innerOf = (outer: string): readonly HTMLElement[] => [...region(outer).querySelectorAll<HTMLElement>("[data-component-regions] > [data-region]")]

describe("a region that shows a component a toolkit declared", () => {
  test("draws the component's regions inside it, under its title, each where the component's own grid puts it", () => {
    drawn(boardWith(showing("note", 1, NOTE_VIEW, null)), "grid")
    const inner = innerOf("note")
    expect(region("note").getAttribute("data-component")).toBe("greeting.note")
    expect(within(region("note")).getByRole("heading", { name: "Asked of you" })).toBeTruthy()
    expect(inner.map((one) => [one.getAttribute("data-region"), one.style.getPropertyValue("--column"), one.style.getPropertyValue("--row")])).toEqual([
      ["asks", "1 / span 6", "1 / span 1"],
      ["leases", "7 / span 6", "1 / span 1"],
      ["plan", "1 / span 12", "2 / span 1"],
    ])
    expect(within(inner[1]!).getByText("billing-db")).toBeTruthy()
  })

  test("in a list, as on a phone, its regions stack in its cell as the board's do, with no grid", () => {
    drawn({ ...boardWith(), regions: [showing("note", 1, NOTE_VIEW, null)], holdsConversation: false }, "list")
    expect(innerOf("note").map((one) => [one.getAttribute("data-region"), one.style.getPropertyValue("--column")])).toEqual([
      ["asks", ""],
      ["leases", ""],
      ["plan", ""],
    ])
    expect(region("note").querySelector("[data-component-regions]")!.className).toContain("flex-col")
  })

  test("a drawing inside it is never drawn, even handed one with a press: it says a drawing shows on the board's own regions, and there is nothing to press", () => {
    const pressed: BoardRegion = {
      ...plan,
      view: { shape: "drawing", view: { by: "billing", maker: "billing", line: "Drawn by billing just now.", drawing: { kind: "view", pieces: piecesOf({ kind: "press", label: "Ship", tool: "items.ship", input: {}, open: [], glyph: null }), on: { board: { kind: "tendy", tendy: BILLING }, region: RegionId.spelled("plan") } } } },
    }
    drawn(boardWith(showing("note", 1, { shape: "component", view: { id: NOTE, regions: [asks, leases, pressed] } }, null)), "grid")
    const inside = innerOf("note").find((one) => one.getAttribute("data-region") === "plan")!
    expect([inside.textContent, inside.querySelectorAll("button").length]).toEqual(["plan cannot be drawn: A drawing shows on a board's own regions, not inside a component.", 0])
  })

  test("its own regions are drawn without a border of their own inside its one; with more than one region each is titled under its title, and with one only its own title shows", () => {
    const lone: SourceView = { shape: "component", view: { id: ComponentId.spelled("greeting.lone"), regions: [leases] } }
    drawn(boardWith(showing("note", 1, NOTE_VIEW, null), showing("lone", 2, lone, null)), "grid")
    const headings = (outer: string) => within(region(outer)).queryAllByRole("heading").map((one) => one.textContent)
    expect([region("note").className.includes("border-line"), innerOf("note").map((one) => one.className.includes("border"))]).toEqual([true, [false, false, false]])
    expect([headings("note"), headings("lone")]).toEqual([["Asked of you", "Needs you", "Leases"], ["Asked of you"]])
  })

  test("shown by a region with no title, a component of one region keeps that region's own title, so it is never left unnamed", () => {
    const lone: SourceView = { shape: "component", view: { id: ComponentId.spelled("greeting.lone"), regions: [leases] } }
    const untitled: BoardRegion = { ...showing("lone", 1, lone, null), region: { id: "lone", title: null, area: at(1, 1, 12), component: NOTE } as Region }
    drawn(boardWith(untitled), "grid")
    expect(within(region("lone")).queryAllByRole("heading").map((one) => one.textContent)).toEqual(["Leases"])
  })

  test("its section is a container its regions are laid out by: a column while it is narrow, the component's grid once it is wide", () => {
    drawn(boardWith(showing("note", 1, NOTE_VIEW, null)), "grid")
    const inner = region("note").querySelector<HTMLElement>("[data-component-regions]")!
    expect([region("note").className.split(" ").includes("@container"), inner.className.split(" ").filter((name) => name.startsWith("flex-col") || name.startsWith("@min-[50rem]:grid"))]).toEqual([true, ["flex-col", "@min-[50rem]:grid", "@min-[50rem]:grid-cols-12"]])
  })

  test("on a phone, a board whose only conversation is inside a component is kept at its bottom", () => {
    const talk: BoardRegion = { region: { id: "chat", title: null, area: at(1, 1, 12), component: "conversation", source: own("garden.conversation") }, view: null, trouble: null, proposals: [] }
    const scroll = fakeScroll()
    const board: Board = { ...boardWith(), regions: [showing("talk", 1, { shape: "component", view: { id: ComponentId.spelled("greeting.talk"), regions: [talk] } }, null)], holdsConversation: true, tendy: { ...boardWith().tendy, talk: null } }
    drawnWith(
      <ScrollContext.Provider value={scroll}><VisibilityContext.Provider value={fakeVisibility()}>
        <GardenBoard board={board} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={() => {}} arranged="list" />
      </VisibilityContext.Provider></ScrollContext.Provider>,
    )
    expect(scroll.bottomed.map((one) => one.hasAttribute("data-board-scroller"))).toEqual([true])
  })

  test("the same small component shown in two places, one inside another, draws its regions in both", () => {
    const wide: SourceView = { shape: "component", view: { id: ComponentId.spelled("greeting.wide"), regions: [{ ...showing("inner", 1, NOTE_VIEW, null), region: { id: "inner", title: null, area: at(1, 1, 12), component: NOTE } as Region }] } }
    drawn(boardWith(showing("note", 1, NOTE_VIEW, null), showing("wide", 2, wide, null)), "grid")
    const nested = innerOf("wide")[0]!
    expect([innerOf("note").map((one) => one.getAttribute("data-region")), [...nested.querySelectorAll("[data-component-regions] > [data-region]")].map((one) => one.getAttribute("data-region"))]).toEqual([
      ["asks", "leases", "plan"],
      ["asks", "leases", "plan"],
    ])
  })

  test("one in trouble says why in words in that one region, and the rest of the board draws", () => {
    const why = "greeting.note is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused."
    drawn(boardWith(showing("note", 1, null, why)), "grid")
    expect(within(region("note")).getByRole("alert").textContent).toBe(`Asked of you cannot be drawn: ${why}`)
    expect(region("note").querySelector("[data-component-regions]")).toBeNull()
    expect(document.querySelectorAll("[data-region-failed]").length).toBe(1)
    expect(region("conversation")).toBeTruthy()
  })
})
