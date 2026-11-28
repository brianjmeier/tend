import { frame, openMenu } from "../../test-support/dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { useState } from "react"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { fakeClient } from "../../../../packages/client/src/fake"
import { AskId, own, PageId, RegionId, RoleId, TendyId, type Download, type Region, type Template } from "../../../../packages/protocol/src/index"
import type { Act, AskView, Board, ProposalView, SourceView, TendyRowView } from "../../../../packages/view/src/index"
import type { Act as Acted } from "../descriptions/acts"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import {
  BILLING,
  CALM_MOTH,
  DUSK_OTTER,
  drawnWith,
  gardenBoard,
  HOME,
  homeBoard,
  PAIRING,
  QUIET_HERON,
  SAMPLE_GARDEN,
  SAMPLE_HOME,
  SAMPLE_SCENE,
  TIDAL_WREN,
  withHelper,
  type Scene,
} from "../../test-support/boards"
import { CommentsGiven } from "../../test-support/comments"
import { answersBodies, namedBy } from "../../test-support/pages"
import { ListingKept } from "../descriptions/listing"
import { Surfacing } from "../descriptions/room"
import { DownloadsShelf, type DownloadsView } from "../files/downloads"
import { GardenBoard, type Seat } from "./board"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"
import { pressPort } from "../../test-support/descriptions/ports"
import { UNSCRIPTED } from "../../test-support/descriptions/ports"

afterEach(cleanup)

const regionIds = (): string[] => [...document.querySelectorAll("[data-region]")].map((section) => section.getAttribute("data-region")!)
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement
const grid = (): HTMLElement => region(regionIds()[0]!).parentElement as HTMLElement

const NO_SEAT = () => {}

const drawnFrom = (board: Board, last: TendyId | null) => {
  const acts: Acted[] = []
  const { view } = drawnWith(
    <ListingKept current={last}>
      <GardenBoard board={board} presses={pressPort({ sent: (act) => void acts.push(act), answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
    </ListingKept>,
  )
  return { view, acts }
}

const drawn = (board: Board) => drawnFrom(board, null)

const listing = (board: Board, change: (rows: readonly TendyRowView[]) => readonly TendyRowView[]): Board => ({
  ...board,
  regions: board.regions.map((each) => (each.region.id === "gardens" && each.view?.shape === "tendies" ? { ...each, view: { shape: "tendies", view: { tendies: change(each.view.view.tendies) } } } : each)),
})

const gardenLine = (id: string): HTMLElement => document.querySelector(`[data-region="gardens"] [data-garden="${id}"]`) as HTMLElement
const gardenLines = (): (string | null)[] => [...document.querySelectorAll('[data-region="gardens"] [data-garden]')].map((line) => line.getAttribute("data-garden"))

const said = (id: string): (string | null)[] => {
  const words = gardenLine(id).querySelector("[data-said]")!
  return [words.textContent, words.getAttribute("data-said")]
}

function Seated({ board }: { readonly board: Board }) {
  const [seat, setSeat] = useState<Seat | null>(null)
  return <GardenBoard board={board} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={seat} onSeat={setSeat} arranged="grid" />
}

const unfold = (inside: Element) => fireEvent.click(inside.querySelector('button[aria-expanded="false"]')!)

const floating = (): HTMLElement => document.querySelector("[data-board-tendy]") as HTMLElement

const opened = (tendy: TendyId): Act => ({ kind: "open", subject: { kind: "tendy", tendy } })

const withView = (board: Board, id: string, view: SourceView): Board => ({ ...board, regions: board.regions.map((each) => (each.region.id === id ? { ...each, view } : each)) })

const ASK: AskView = {
  key: "ask-cap",
  who: { id: TIDAL_WREN, name: "Linden", role: "Workers", palette: "role-2", garden: "Billing rewrite" },
  at: "41m",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  ask: AskId.spelled("ask-cap"),
  title: "Cap per endpoint, or per plan?",
  line: "Cap per endpoint, or per plan?",
  why: null,
  questions: [],
  sendsOnPick: false,
  dismiss: null,
  open: opened(TIDAL_WREN),
  waitsFor: null,
  wentAheadOn: null,
}

const asking = (board: Board): Board =>
  ({ ...board, regions: board.regions.map((each) => (each.view?.shape === "asks" ? { ...each, view: { shape: "asks", view: { ...each.view.view, asks: [ASK] } } } : each)) })

const homeOn = (template: Template, scene: Scene = SAMPLE_SCENE): Board => asking(homeBoard(scene, template))

const HOME_BOARD = homeOn(SAMPLE_HOME)

const changing = (board: Board): Board => {
  const count = board.regions.reduce((sum, each) => sum + each.proposals.length, 0)
  return { ...board, layout: count === 0 ? { kind: "locked" } : { kind: "changes", count } }
}

const proposing = (board: Board, id: string, proposals: readonly ProposalView[]): Board =>
  changing({ ...board, regions: board.regions.map((each) => (each.region.id === id ? { ...each, proposals } : each)) })

const BILLING_BOARD = gardenBoard(SAMPLE_SCENE, BILLING, SAMPLE_GARDEN)

const STARTER_HOME = startingBoard("home").template

const moved = (template: Template, moves: Readonly<Record<string, Region["area"]>>): Template => ({
  ...template,
  regions: template.regions.map((each) => (moves[each.id] === undefined ? each : { ...each, area: moves[each.id]! })),
})

const HOME_WITH_SIDEBAR: Template = {
  ...moved(SAMPLE_HOME, {
    tendies: { column: 8, row: 2, columns: 5, rows: 1 },
    asks: { column: 4, row: 2, columns: 4, rows: 1 },
    tendy: { column: 4, row: 1, columns: 9, rows: 1 },
    running: { column: 4, row: 3, columns: 9, rows: 1 },
  }),
}

const SIDEBAR: Region = { id: "sidebar", title: "Tendies", area: { column: 1, row: 1, columns: 3, rows: 4 }, component: "tendies-started", source: own("garden.tendies") }

describe("a garden's board", () => {
  test("places each region where its template says, and reads them top to bottom, left to right, whatever order the template lists them in", () => {
    drawn(homeOn({ ...SAMPLE_HOME, regions: [...SAMPLE_HOME.regions].reverse() }))

    expect(regionIds()).toEqual(["tendy", "asks", "tendies", "running"])
    expect(region("tendies").style.gridColumn).toBe("5 / span 8")
    expect(region("tendies").style.gridRow).toBe("2 / span 1")
    expect(region("running").style.gridRow).toBe("3 / span 1")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: "Open Billing rewrite" })).toBeDefined()
    expect(region("running").textContent).toContain("disk 94%")
  })

  test("the header over a board opens its Tendy's terminal with a pressed glyph", () => {
    const { view, acts } = drawn(homeOn(SAMPLE_HOME))
    const press = within(region("tendy")).getByRole("button", { name: "Open terminal" })
    expect(press.querySelector("svg.lucide-terminal")).not.toBeNull()
    fireEvent.click(press)
    expect(acts).toEqual([{ kind: "open", subject: { kind: "terminal", tendy: HOME } }])
    expect(view.queryByRole("tabpanel")).toBeNull()
  })

  test("a full-height sidebar on Home is only an edit to Home's template: the others move right, the sidebar takes the first columns down to the board's foot", () => {
    drawn(homeOn({ ...HOME_WITH_SIDEBAR, regions: [...HOME_WITH_SIDEBAR.regions, SIDEBAR] }))

    expect(regionIds()).toEqual(["sidebar", "tendy", "asks", "tendies", "running"])
    expect(region("sidebar").style.gridColumn).toBe("1 / span 3")
    expect(region("sidebar").style.gridRow).toBe("1 / span 4")
    expect(grid().style.gridTemplateRows).toBe("repeat(2, auto) 1fr")
    expect(within(region("sidebar")).getByRole("button", { name: "Open Phone pairing" })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: "Open Phone pairing" })).toBeDefined()
  })

  test("the board a Tendy starts with is its canvas, two thirds wide, beside what needs you over its conversation; its Tendy rests in the corner the conversation does not take", () => {
    drawn(gardenBoard(SAMPLE_SCENE, BILLING, startingBoard("garden").template))

    expect(regionIds()).toEqual(["canvas", "asks", "conversation"])
    expect([region("canvas").style.gridColumn, region("canvas").style.gridRow]).toEqual(["1 / span 8", "1 / span 2"])
    expect(region("asks").style.gridColumn).toBe("9 / span 4")
    expect(region("conversation").style.gridColumn).toBe("9 / span 4")
    expect(region("canvas").textContent).toContain("Nothing is drawn on this canvas yet.")
    expect(document.querySelector('[data-region="tendy"]')).toBeNull()
    expect(floating().getAttribute("data-corner")).toBe("bottom-left")
  })

  test("a conversation takes the height its region is given and no more, so a long one scrolls inside it and never pushes the box to write in off the board", () => {
    drawnWith(
      <Surfacing.Provider value={{ conversation: (tendy) => <div data-surface={tendy} /> }}>
        <GardenBoard board={gardenBoard(SAMPLE_SCENE, BILLING, startingBoard("garden").template)} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
      </Surfacing.Provider>,
    )

    const held = region("conversation").querySelector('[data-conversation="billing"]') as HTMLElement
    const filled = held.querySelector('[data-surface="billing"]')!.parentElement as HTMLElement
    expect(filled.parentElement).toBe(held)
    expect([held.classList.contains("relative"), held.classList.contains("min-h-[420px]")]).toEqual([true, true])
    expect([filled.classList.contains("absolute"), filled.classList.contains("inset-0")]).toEqual([true, true])
  })

  test("the board Home starts with is two components: its gardens down the left and what needs you beside them, a role in trouble among them; its Tendy rests bottom right", () => {
    drawn(homeOn(STARTER_HOME))

    expect(regionIds()).toEqual(["gardens", "asks"])
    expect([region("gardens").style.gridColumn, region("gardens").style.gridRow]).toEqual(["1 / span 3", "1 / span 1"])
    expect(region("asks").style.gridColumn).toBe("4 / span 9")
    expect(grid().style.gridTemplateRows).toBe("1fr")
    expect(region("asks").querySelector("header")!.textContent).toBe("Needs you2")
    expect(region("asks").querySelector('[data-trouble="Pantry"]')!.textContent).toBe("Pantrydisk 94%")
    expect(floating().getAttribute("data-corner")).toBe("bottom-right")
  })

  test("what needs you says so when nothing does", () => {
    drawn(withView(homeBoard(SAMPLE_SCENE, STARTER_HOME), "asks", { shape: "asks", view: { asks: [], troubles: [], names: [], deletions: [], waiting: [] } }))

    expect(region("asks").textContent).toBe("Needs you0Nothing waits on you.")
  })

  test("a helper's line offers no Role and no Grows in, and keeps Rename, Start over and Archive", async () => {
    const helper = (row: TendyRowView): TendyRowView => (row.id === BILLING ? { ...row, moves: { ...row.moves, roles: [], parents: [] } } : row)
    const { view } = drawn(listing(homeOn(STARTER_HOME), (rows) => rows.map(helper)))
    await act(async () => {
      openMenu(within(gardenLine("billing")).getByRole("button", { name: "More" }))
      await frame()
    })
    expect(within(view.getByRole("menu", { name: "More" })).getAllByRole("menuitem").map((item) => item.querySelector("span")?.textContent)).toEqual(["Open terminal", "Rename", "Start over", "Archive"])
  })

  test("a line in the gardens list offers what can be done to its Tendy, and using it does not open the garden", async () => {
    const { view, acts } = drawn(homeOn(STARTER_HOME))
    const chosen = async (id: string, verb: string) => {
      await act(async () => {
        openMenu(within(gardenLine(id)).getByRole("button", { name: "More" }))
        await frame()
      })
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }))
        await frame()
      })
    }

    await chosen("billing", "Archive")
    await chosen("dusk-otter", "Rename")
    await chosen("billing", "Open terminal")

    expect(acts).toEqual([{ kind: "archive", tendy: BILLING }, { kind: "rename", tendy: DUSK_OTTER, spot: `line:${DUSK_OTTER}` }, { kind: "open", subject: { kind: "terminal", tendy: BILLING } }])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("the gardens list is one line per garden, its face and name over its own words; inside a garden that stands open, one line per Tendy it started in that Tendy's words, coloured by its state, with no face and nothing deeper; a press opens that garden", () => {
    const { acts } = drawn(homeOn(STARTER_HOME))
    const list = region("gardens")
    const tree = within(list).getByRole("tree", { name: "Gardens" })

    expect(within(tree).getAllByRole("treeitem").map((line) => [line.getAttribute("data-garden"), line.getAttribute("aria-level")])).toEqual([
      ["billing", "1"],
      ["tidal-wren", "2"],
      ["quiet-heron", "2"],
      ["dusk-otter", "2"],
      ["pairing", "1"],
    ])
    expect(list.querySelector("header")!.textContent).toBe("Gardens2")
    expect(["billing", "pairing"].map((id) => gardenLine(id).querySelector("[data-sprite]")!.getAttribute("data-pose"))).toEqual(["attentive", "quiet"])
    expect(["tidal-wren", "quiet-heron", "dusk-otter"].map((id) => gardenLine(id).querySelector("[data-sprite]"))).toEqual([null, null, null])
    expect(["billing", "pairing"].map(said)).toEqual([["2 of 6 shipped", "idle"], ["1 of 4 shipped", "idle"]])
    expect(["tidal-wren", "quiet-heron", "dusk-otter"].map(said)).toEqual([
      ["Cap per endpoint, or per plan?", "needs"],
      ["Waiting on one Tendy it started.", "working"],
      ["Done for today.", "idle"],
    ])
    expect(gardenLine("tidal-wren").textContent).toContain("needs you")
    expect(gardenLine("tidal-wren").getAttribute("title")).toContain("Linden")
    expect(list.querySelector("[data-plays]")).toBeNull()
    expect(list.textContent).not.toContain("Workers")

    fireEvent.click(gardenLine("pairing"))
    expect(acts).toEqual([opened(PAIRING)])
  })

  test("a line whose Tendy has changes waiting for a link counts them beside its machine, with what waits in its tip; one with none shows no count", () => {
    const waits = ["Rename Linden waits for the link to devbox", "Words to Linden waits for the link to devbox"]
    drawn(listing(homeOn(STARTER_HOME), (rows) => rows.map((row) => ({ ...row, machine: "devbox", waiting: waits, started: row.started.map((kid) => (kid.id === TIDAL_WREN ? { ...kid, machine: "devbox", waiting: waits } : kid)) }))))
    const count = (id: string) => gardenLine(id).querySelector("[data-row-waiting]")
    expect([count("billing")!.textContent, count("tidal-wren")!.textContent, count("dusk-otter")]).toEqual(["2 waiting", "2 waiting", null])
    expect(gardenLine("billing").getAttribute("title")).toBe("Leads · 2 of 6 shipped · started 4 · on devbox · Rename Linden waits for the link to devbox · Words to Linden waits for the link to devbox")
    expect(gardenLine("tidal-wren").getAttribute("title")).toContain("Words to Linden waits for the link to devbox")
  })

  test("the gardens list puts what waits on you first, then what is working, then what rests, among gardens and inside each", () => {
    drawn(listing(homeOn(STARTER_HOME), (rows) => [...rows].reverse().map((row) => ({ ...row, started: [...row.started].reverse() }))))

    expect(gardenLines()).toEqual(["billing", "tidal-wren", "quiet-heron", "dusk-otter", "pairing"])
  })

  test("a Tendy with no words of its own is listed by its name", () => {
    drawn(listing(homeOn(STARTER_HOME), (rows) => rows.map((row) => ({ ...row, line: "", started: row.started.map((kid) => ({ ...kid, line: "", started: [] })) }))))

    expect(said("dusk-otter")).toEqual(["Willow", "idle"])
    expect(gardenLine("pairing").querySelector("[data-said]")).toBeNull()
    expect(gardenLine("pairing").textContent).toContain("Phone pairing")
  })

  test("on touch, a garden's line under its name starts with the word for its state that the tree already reads out, before its own words or alone", () => {
    drawn(listing(homeOn(STARTER_HOME), (rows) => rows.map((row) => ({ ...row, line: "", started: row.started.map((kid) => ({ ...kid, line: "", started: [] })) }))))

    const alone = gardenLine("pairing").querySelector("[data-state-words]") as HTMLElement
    expect(alone.textContent).toBe(gardenLine("pairing").querySelector(".sr-only")!.textContent)
    expect([alone.classList.contains("hidden"), alone.classList.contains("touch:inline"), alone.getAttribute("aria-hidden")]).toEqual([true, true, "true"])
    expect([alone.parentElement!.classList.contains("hidden"), alone.parentElement!.classList.contains("touch:block")]).toEqual([true, true])

    cleanup()
    drawn(homeOn(STARTER_HOME))
    const before = gardenLine("billing").querySelector("[data-state-words]") as HTMLElement
    expect(before.textContent).toBe(`${gardenLine("billing").querySelector(".sr-only")!.textContent} · `)
    expect(before.parentElement!.classList.contains("hidden")).toBe(false)
    expect(said("billing")[0]).toBe("2 of 6 shipped")
  })

  test("a garden stands open unasked only where something inside waits on you or where you were last; either is the person's to change", () => {
    const working = homeOn(STARTER_HOME, { gone: [TIDAL_WREN] })
    drawn(working)

    expect(gardenLines()).toEqual(["billing", "pairing"])
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("false")
    expect(gardenLine("pairing").getAttribute("aria-expanded")).toBeNull()

    fireEvent.click(within(gardenLine("billing")).getByRole("button", { name: "Unfold" }))
    expect(gardenLines()).toEqual(["billing", "quiet-heron", "dusk-otter", "pairing"])
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("true")

    cleanup()
    drawnFrom(working, CALM_MOTH)
    expect(gardenLines()).toEqual(["billing", "quiet-heron", "dusk-otter", "pairing"])
    expect([...region("gardens").querySelectorAll('[aria-current="true"]')].map((line) => line.getAttribute("data-garden"))).toEqual(["quiet-heron"])

    cleanup()
    const { acts } = drawn(homeOn(STARTER_HOME))
    expect(gardenLine("billing").getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(within(gardenLine("billing")).getByRole("button", { name: "Fold" }))
    expect(gardenLines()).toEqual(["billing", "pairing"])
    expect(acts).toEqual([])
  })

  test("a folded garden says its own words in the colour of the most pressing thing inside it, and the question itself once something inside waits on you, counting them when more than one does", () => {
    const board = homeOn(STARTER_HOME)
    drawn(board)
    const fold = (id: string) => fireEvent.click(within(gardenLine(id)).getByRole("button", { name: "Fold" }))
    const pose = (id: string) => gardenLine(id).querySelector("[data-sprite]")!.getAttribute("data-pose")

    expect([said("billing"), pose("billing")]).toEqual([["2 of 6 shipped", "idle"], "attentive"])
    fold("billing")
    expect([said("billing"), pose("billing")]).toEqual([["Cap per endpoint, or per plan?", "needs"], "attentive"])
    expect(gardenLine("billing").textContent).toContain("needs you")
    expect(gardenLine("billing").querySelector("[data-waiting]")).toBeNull()

    cleanup()
    drawn(homeOn(STARTER_HOME, { gone: [TIDAL_WREN] }))
    expect([said("billing"), pose("billing")]).toEqual([["2 of 6 shipped", "working"], "working"])

    cleanup()
    drawn(listing(board, (rows) => rows.map((row) => ({ ...row, started: row.started.map((kid) => ({ ...kid, state: "needs" as const })) }))))
    fold("billing")
    expect(gardenLine("billing").querySelector("[data-waiting]")!.textContent).toBe("3")
    expect([gardenLine("billing").querySelector("[data-waiting]")!.className.includes("text-waits-text"), gardenLine("billing").querySelector("[data-waiting]")!.className.includes("amber")]).toEqual([true, false])
  })

  test("the gardens list is one stop for the Tab key: the arrow keys walk its lines, Right unfolds then steps in, Left steps out then folds, and Enter opens the line", () => {
    const { acts } = drawn(homeOn(STARTER_HOME))
    const stops = () => [...region("gardens").querySelectorAll('[role="treeitem"]')].filter((line) => (line as HTMLElement).tabIndex === 0).map((line) => line.getAttribute("data-garden"))
    const at = () => document.activeElement!.getAttribute("data-garden")
    const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name })

    expect(stops()).toEqual(["billing"])
    act(() => gardenLine("billing").focus())
    key("ArrowDown")
    key("ArrowDown")
    expect(at()).toBe("quiet-heron")
    expect(stops()).toEqual(["quiet-heron"])

    key("ArrowRight")
    expect(at()).toBe("quiet-heron")
    key("ArrowLeft")
    expect(at()).toBe("billing")
    key("ArrowLeft")
    expect(gardenLines()).toEqual(["billing", "pairing"])
    key("ArrowRight")
    expect(gardenLines()).toEqual(["billing", "tidal-wren", "quiet-heron", "dusk-otter", "pairing"])
    key("ArrowRight")
    expect(at()).toBe("tidal-wren")
    key("End")
    expect(at()).toBe("pairing")
    key("Home")
    expect(at()).toBe("billing")

    key("Enter")
    expect(acts).toEqual([opened(BILLING)])
  })

  test("a region whose component throws shows its failure in place, and the rest of the board still draws", () => {
    const broken: SourceView = {
      shape: "tendies",
      view: {
        get tendies(): never {
          throw new Error("the feed broke")
        },
      },
    }
    drawn(withView(HOME_BOARD, "tendies", broken))

    expect(within(region("tendies")).getByRole("alert").textContent).toBe("Tendies could not draw: the feed broke")
    expect(region("asks").textContent).toContain("disk 94%")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("a region that could not draw draws again once the board is redrawn with a view that no longer throws", () => {
    const broken = { shape: "tendies", view: { tendies: null } } as unknown as SourceView
    const { view } = drawn(withView(HOME_BOARD, "tendies", broken))
    expect(within(region("tendies")).getByRole("alert")).toBeDefined()
    view.rerender(<GardenBoard board={HOME_BOARD} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />)

    expect(within(region("tendies")).queryByRole("alert")).toBeNull()
    expect(within(region("tendies")).getByRole("button", { name: "Open Billing rewrite" })).toBeDefined()
  })

  test("a region whose source has sent nothing says so in words, inside the region, never naming the source by its id", () => {
    const pulls: Region = { id: "pulls", title: "Pull requests", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "bound-list", source: { name: "prs.open", params: {} } }
    drawn(homeOn({ ...SAMPLE_HOME, regions: [...SAMPLE_HOME.regions, pulls] }))

    expect(region("pulls").textContent).toBe("Pull requestsNothing has arrived here yet.")
  })

  test("a region fed a shape its component does not show says so, inside the region", () => {
    drawn(withView(HOME_BOARD, "running", { shape: "list", view: { from: "databases", items: [], on: { board: { kind: "home" }, region: RegionId.spelled("running") }, unpressed: null, here: true } }))

    expect(within(region("running")).getByRole("alert").textContent).toBe("Always running could not draw: garden.running sent list, and always-running shows running.")
  })

  test("a region in trouble says why inside that region alone, and the rest of the board still draws", () => {
    const queue: Region = { id: "queue", title: "Queue", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "pr-queue", source: { name: "garden.tendies", params: {} } }
    const why = "pr-queue is a component this version of Tend does not draw."
    drawn({ ...HOME_BOARD, regions: [...HOME_BOARD.regions, { region: queue, view: null, trouble: why, proposals: [] }] })

    expect(within(region("queue")).getByRole("alert").textContent).toBe(`Queue cannot be drawn: ${why}`)
    expect(within(region("running")).queryByRole("alert")).toBeNull()
  })

  test("a region naming what every object answers to, as constructor, is padded as any region is", () => {
    const odd: Region = { id: "odd", title: "Odd", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "constructor", source: { name: "garden.tendies", params: {} } }
    drawn({ ...HOME_BOARD, regions: [...HOME_BOARD.regions, { region: odd, view: null, trouble: "constructor is a component this version of Tend does not draw.", proposals: [] }] })

    expect([region("odd").querySelector(".px-4.py-3") !== null, region("odd").innerHTML.includes("native code")]).toEqual([true, false])
  })

  test("Tendies stand side by side with no names, one level only, each in its role's colour and holding the pose of its state; a press opens that Tendy and hovering says its role, what it is doing and how many it started", async () => {
    const { view, acts } = drawn(BILLING_BOARD)
    const tendies = region("tendies")
    const mark = (id: string) => tendies.querySelector(`[data-tendy-mark="${id}"]`) as HTMLElement

    expect(within(tendies).getByRole("heading").textContent).toBe("Tendies")
    expect(tendies.querySelector("header")!.textContent).toBe("Tendies3Details")
    expect(tendies.querySelector("[data-tendy]")).toBeNull()
    expect(tendies.querySelector("[data-tendy-cluster]")!.textContent).toBe("")
    expect(
      [...tendies.querySelectorAll("[data-tendy-mark]")].map((each) => [each.getAttribute("data-tendy-mark"), each.getAttribute("data-state"), each.querySelector("[data-plays]")!.getAttribute("data-plays")]),
    ).toEqual([
      ["tidal-wren", "needs", "attentive"],
      ["quiet-heron", "idle", "quiet"],
      ["dusk-otter", "idle", "quiet"],
    ])
    expect(mark("quiet-heron").querySelector("[data-sprite]")!.getAttribute("data-sprite")).toBe(mark("tidal-wren").querySelector("[data-sprite]")!.getAttribute("data-sprite"))

    await act(async () => {
      mark("quiet-heron").focus()
    })
    expect(view.getByRole("tooltip").textContent).toBe("Workers · Waiting on one Tendy it started. · started 1")

    fireEvent.click(mark("quiet-heron"))
    expect(acts).toEqual([opened(QUIET_HERON)])
  })

  test("hovering a Tendy says what it is only after a moment", async () => {
    const { clock, view } = drawnWith(<GardenBoard board={BILLING_BOARD} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />)
    const mark = region("tendies").querySelector('[data-tendy-mark="dusk-otter"]') as HTMLElement

    await act(async () => {
      fireEvent.pointerEnter(mark, { pointerType: "mouse" })
      fireEvent.mouseEnter(mark)
      fireEvent.mouseMove(mark)
    })
    expect(view.queryByRole("tooltip")).toBeNull()
    await act(async () => clock.advance(400))
    expect(view.getByRole("tooltip").textContent).toBe("Workers · Done for today.")
  })

  test("unfolded, Tendies sort into Needs you, Working and Idle each by its own state, one line each with its name, role and what it last said; a Tendy another started says where it sits, and a press opens it", () => {
    const { acts } = drawn(BILLING_BOARD)
    const tendies = region("tendies")
    const line = (id: string) => tendies.querySelector(`[data-tendy="${id}"]`) as HTMLElement
    unfold(tendies)

    expect(tendies.querySelector("[data-tendy-cluster]")).toBeNull()
    expect([...tendies.querySelectorAll("[data-plate]")].map((plate) => [plate.getAttribute("data-plate"), [...plate.querySelectorAll("[data-tendy]")].map((row) => row.getAttribute("data-tendy"))])).toEqual([
      ["needs", ["tidal-wren"]],
      ["working", ["calm-moth"]],
      ["idle", ["quiet-heron", "dusk-otter"]],
    ])
    expect(line("calm-moth").textContent).toContain("in Rowan · Listing the rounding cases.")
    expect(line("tidal-wren").textContent).not.toContain("in Billing rewrite")
    expect(line("calm-moth").querySelector("[data-sprite]")!.getAttribute("data-sprite")).toBe(line("calm-moth").querySelector("[data-role-chip]")!.getAttribute("data-role-chip"))
    expect(line("tidal-wren").querySelector("[data-state]")!.getAttribute("data-state")).toBe("needs")
    expect(within(tendies).queryByRole("button", { name: "Answer" })).toBeNull()

    fireEvent.click(line("tidal-wren"))
    expect(acts).toEqual([opened(TIDAL_WREN)])
  })

  test("a Tendy's conversation is handed the Tendies it started, the first level side by side until unfolded to one line each with a Tendy another started under it; a Tendy that started none hands none", () => {
    const shown = (board: Board) =>
      drawnWith(
        <ListingKept current={null}>
          <Surfacing.Provider value={{ conversation: (_tendy, started) => <div data-handed="">{started}</div> }}>
            <GardenBoard board={board} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
          </Surfacing.Provider>
        </ListingKept>,
      ).view
    const view = shown(BILLING_BOARD)
    const handed = document.querySelector("[data-handed]") as HTMLElement
    const lines = () => [...handed.querySelectorAll("[data-tendy]")].map((line) => [line.getAttribute("data-tendy"), line.getAttribute("data-depth")])

    expect(handed.querySelector("header")!.textContent).toBe("Tendies it started3Details")
    expect([...handed.querySelectorAll("[data-tendy-mark]")].map((each) => each.getAttribute("data-tendy-mark"))).toEqual(["tidal-wren", "quiet-heron", "dusk-otter"])
    expect(lines()).toEqual([])
    unfold(handed)
    expect(lines()).toEqual([["tidal-wren", "0"], ["quiet-heron", "0"], ["calm-moth", "1"], ["dusk-otter", "0"]])
    expect(handed.querySelector("header")!.textContent).toBe("Tendies it started4Hide details")
    expect(handed.querySelector("[data-tendy-cluster]")).toBeNull()
    view.unmount()

    shown(gardenBoard(SAMPLE_SCENE, DUSK_OTTER, SAMPLE_GARDEN))
    expect((document.querySelector("[data-handed]") as HTMLElement).textContent).toBe("")
  })

  test("a row whose Tendy gave files offers Downloads (n) with a glyph, and it opens that Tendy's downloads until Close", async () => {
    const record = (id: string, tendy: string): Download => ({ kind: "done", id, give: `g-${id}`, machine: "devbox", tendy: TendyId.spelled(tendy), named: "Rowan", name: `${id}.csv`, label: null, bytes: 10, at: "2026-11-19T10:00:00.000Z", path: `/Users/person/Downloads/Tend/Rowan/${id}.csv` })
    const shelf: DownloadsView = { records: [record("a", "quiet-heron"), record("b", "quiet-heron"), record("c", "someone-else")], open: () => {}, again: () => {}, retry: () => {} }
    const { view } = drawnWith(
      <DownloadsShelf.Provider value={shelf}>
        <ListingKept current={null}>
          <GardenBoard board={BILLING_BOARD} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
        </ListingKept>
      </DownloadsShelf.Provider>,
    )
    unfold(region("tendies"))
    const row = () => region("tendies").querySelector('[data-tendy="quiet-heron"]') as HTMLElement
    await act(async () => {
      openMenu(within(row()).getByRole("button", { name: "More" }))
      await frame()
    })
    const item = view.getByRole("menuitem", { name: "Downloads (2)" })
    expect(item.querySelector("svg")).not.toBeNull()
    await act(async () => {
      fireEvent.click(item)
      await frame()
    })
    const dialog = view.getByRole("dialog", { name: /^Downloads from / })
    expect([...dialog.querySelectorAll("[data-download]")].length).toBe(2)
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }))
    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("a row's ⋯ is a menu that renames, changes role, gives a new parent, starts over and archives, without opening the row", async () => {
    const { view, acts } = drawn(BILLING_BOARD)
    unfold(region("tendies"))
    const row = () => region("tendies").querySelector('[data-tendy="quiet-heron"]') as HTMLElement
    const openedMenu = async () => {
      await act(async () => {
        openMenu(within(row()).getByRole("button", { name: "More" }))
        await frame()
      })
      return view.getByRole("menu", { name: "More" })
    }
    const chosen = async (chooser: RegExp, option: string) => {
      await act(async () => {
        fireEvent.mouseDown(within(await openedMenu()).getByRole("menuitem", { name: chooser }), { button: 0 })
        await frame()
        await frame()
      })
      await act(async () => {
        fireEvent.click(view.getByRole("menuitemradio", { name: option }))
        await frame()
      })
      await act(async () => {
        openMenu(within(row()).getByRole("button", { name: "More" }))
        await frame()
      })
      expect(view.queryByRole("menu")).toBeNull()
    }
    const pressed = async (verb: string) => {
      await openedMenu()
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }))
        await frame()
      })
    }

    expect(within(await openedMenu()).getAllByRole("menuitem").map((item) => item.querySelector("span")?.textContent)).toEqual(["Open terminal", "Rename", "Role", "Grows in", "Start over", "Archive"])
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: "Rename" }))
      await frame()
    })
    await chosen(/^Role/, "Planners")
    await chosen(/^Grows in/, "Home")
    await pressed("Start over")
    await pressed("Archive")

    expect(acts).toEqual([
      { kind: "rename", tendy: QUIET_HERON, spot: `line:${QUIET_HERON}` },
      { kind: "move", tendy: QUIET_HERON, role: RoleId.spelled("planners") },
      { kind: "adopt", tendy: QUIET_HERON, parent: HOME },
      { kind: "restart", tendy: QUIET_HERON },
      { kind: "archive", tendy: QUIET_HERON },
    ])
  })

  test("what a Tendy drew is shown in its region in its own words, saying who drew it", () => {
    const note: Region = { id: "note", title: "Note", area: { column: 1, row: 1, columns: 6, rows: 1 }, component: "drawn", source: { name: "garden.drawing", params: { drawing: "note" } } }
    drawn({
      ...BILLING_BOARD,
      regions: [{ region: note, view: { shape: "drawing", view: { by: "Linden", maker: "Linden", line: "Drawn by Linden just now.", drawing: { kind: "view", pieces: [{ kind: "heading", text: "Retries", level: 2 }, { kind: "word", words: "Retries back off.", tone: "calm" }], on: { board: { kind: "home" }, region: RegionId.spelled("note") } } } }, trouble: null, proposals: [] }],
    })

    expect(region("note").querySelector("header")!.textContent).toBe("NoteDrawn by Linden just now.")
    expect([region("note").querySelector("[data-drawn] h4")!.textContent, region("note").querySelector("[data-drawn] [data-tone]")!.textContent]).toEqual(["Retries", "Retries back off."])
  })

  test("Escape in the floating Tendy's tray closes the tray and reaches nothing inside it", () => {
    const heard: string[] = []
    const { view } = drawnWith(
      <Surfacing.Provider
        value={{
          conversation: (tendy) => (
            <input
              aria-label="Message"
              onKeyDown={(event) => {
                if (event.key === "Escape") heard.push(tendy)
              }}
            />
          ),
        }}
      >
        <GardenBoard board={HOME_BOARD} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
      </Surfacing.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    const message = view.getByRole("textbox", { name: "Message" })
    message.focus()
    fireEvent.keyDown(message, { key: "Escape" })

    expect(heard).toEqual([])
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("Escape while a / or @ menu is open over the box closes only the menu: the box hears it and the tray stays", () => {
    const heard: string[] = []
    const { view } = drawnWith(
      <Surfacing.Provider
        value={{
          conversation: (tendy) => (
            <div>
              <div data-menu="" role="listbox" aria-label="Commands" />
              <input
                aria-label="Message"
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return
                  event.preventDefault()
                  event.stopPropagation()
                  heard.push(tendy)
                }}
              />
            </div>
          ),
        }}
      >
        <GardenBoard board={HOME_BOARD} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
      </Surfacing.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    const message = view.getByRole("textbox", { name: "Message" })
    message.focus()
    fireEvent.keyDown(message, { key: "Escape" })

    expect(heard).toEqual([HOME])
    expect(document.querySelector("[data-chat-tray]")).not.toBeNull()
  })

  test("a long name in a header a board draws carries the whole name in its title", () => {
    const long = "Rewrite the billing service so every endpoint caps its retries per plan and per endpoint alike"
    drawn(withView(HOME_BOARD, "tendy", { shape: "tendy", view: { tendy: HOME, name: long, palette: "home", role: null, facts: [], heard: null, said: "" } }))

    expect(within(region("tendy")).getByRole("heading", { name: long }).getAttribute("title")).toBe(long)
    expect(within(region("tendy")).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Open terminal"])
  })

  test("on a narrow screen a header whose line is a long standing with its age grows to hold it whole, never a fixed height that spills", () => {
    const standing = "The billing retries cap per plan and per endpoint; slice 4 waits on reviews now. · 3m ago"
    setScreenWidth(390)
    try {
      drawn(withView(HOME_BOARD, "tendy", { shape: "tendy", view: { tendy: HOME, name: "Linden", palette: "role-2", role: "Fixer", facts: ["Working", "in Moss"], heard: null, said: standing } }))
      const row = within(region("tendy")).getByRole("heading", { name: "Linden" }).parentElement!
      expect([row.classList.contains("min-h-[38px]"), row.classList.contains("h-[38px]"), within(row).getByText(standing).getAttribute("title")]).toEqual([true, false, standing])
    } finally {
      setScreenWidth(1440)
    }
  })

  test("the board's Tendy floats over a corner with its bubble, taking no room from the board; a press opens who it is, Start a Tendy and its chat, and closes again", () => {
    const { view, acts } = drawn(HOME_BOARD)
    const talk = view.getByRole("button", { name: "Talk to Juniper" })

    expect(floating().closest("[data-region]")).toBeNull()
    expect(floating().closest("[data-board]")).not.toBeNull()
    expect(view.getByText("1 ask waits on you.")).toBeDefined()
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    fireEvent.click(talk)
    expect(talk.getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector("[data-board] [data-chat-tray]")).not.toBeNull()
    expect(view.queryByText("1 ask waits on you.")).toBeNull()
    expect(document.querySelector("[data-tendy-card]")!.textContent).toContain("Juniper")
    expect(document.querySelector('[data-chat-tray] [data-tray-conversation="juniper"]')).not.toBeNull()
    expect(acts).toEqual([])

    fireEvent.click(talk)
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    fireEvent.click(talk)
    fireEvent.click(view.getByRole("button", { name: "Start a Tendy" }))
    expect(acts).toEqual([{ kind: "spawn", parent: HOME }])
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("a board that draws its Tendy's conversation still has its Tendy, in a corner the conversation leaves free, with its presses and no second conversation", () => {
    const { view, acts } = drawn(BILLING_BOARD)
    const tendy = view.getByRole("button", { name: "Billing rewrite" })

    expect(floating().getAttribute("data-corner")).toBe("top-right")
    fireEvent.click(tendy)
    expect(document.querySelector("[data-chat-tray] [data-tray-conversation]")).toBeNull()
    expect(document.querySelector("[data-tendy-card]")!.textContent).toBe("Billing rewriteLeadsidle · in Home · 4 Tendies")
    fireEvent.click(view.getByRole("button", { name: "Start a Tendy" }))
    expect(acts).toEqual([{ kind: "spawn", parent: BILLING }])
  })

  test("with its garden's automations off, a quiet band over the board says once that nothing here starts by itself, before any press, and its glyphed press opens that garden's settings; the card says nothing of it; with them on there is no band", () => {
    const off = drawn({ ...BILLING_BOARD, tendy: { ...BILLING_BOARD.tendy, automations: "off" } })
    const band = document.querySelector('[data-automations="off"]') as HTMLElement
    expect([band.closest("[data-region]"), band.closest("[data-tendy-card]"), band.parentElement === document.querySelector("[data-board]")]).toEqual([null, null, true])
    expect(band.textContent).toBe("Automations are off. Nothing here starts by itself.Open settings")
    expect(band.className.includes("amber")).toBe(false)
    const press = within(band).getByRole("button", { name: "Open settings" })
    expect(press.querySelector("svg") === null).toBe(false)
    fireEvent.click(off.view.getByRole("button", { name: "Billing rewrite" }))
    expect(document.querySelector("[data-tendy-card] [data-automations]")).toBeNull()
    expect(document.body.textContent!.split("Automations are off.").length - 1).toBe(1)
    fireEvent.click(press)
    expect(off.acts).toEqual([{ kind: "settings", garden: BILLING }])
    off.view.unmount()
    const on = drawn(BILLING_BOARD)
    fireEvent.click(on.view.getByRole("button", { name: "Billing rewrite" }))
    expect([document.querySelector("[data-tendy-card]") === null, document.querySelector("[data-automations]"), document.body.textContent!.includes("Automations")]).toEqual([false, null, false])
  })

  test("when the layout has changes and automations are off, the layout band comes first and the automations band after it", () => {
    drawn({ ...proposing(BILLING_BOARD, BILLING_BOARD.regions[0]!.region.id, [{ id: "proposal-1", change: "remove", by: "you" }]), layout: { kind: "changes", count: 1 }, tendy: { ...BILLING_BOARD.tendy, automations: "off" } })
    const bands = [...document.querySelectorAll("[data-board] > [data-layout], [data-board] > [data-automations]")].map((band) => (band.hasAttribute("data-layout") ? "layout" : "automations"))
    expect(bands).toEqual(["layout", "automations"])
  })

  test("the Tendy is carried to the corner it is dropped nearest and stays there; a carry opens nothing, and a short slip of the pointer is still a press", () => {
    const { view } = drawnWith(<Seated board={HOME_BOARD} />)
    const board = document.querySelector("[data-board]") as HTMLElement
    board.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const tendy = () => view.getByRole("button", { name: "Talk to Juniper" })
    const carry = (to: { readonly clientX: number; readonly clientY: number }) => {
      fireEvent.pointerDown(tendy(), { button: 0, clientX: 950, clientY: 760 })
      act(() => {
        window.dispatchEvent(new PointerEvent("pointermove", to))
        window.dispatchEvent(new PointerEvent("pointerup", to))
      })
      fireEvent.click(tendy())
    }

    carry({ clientX: 120, clientY: 90 })
    expect(floating().getAttribute("data-corner")).toBe("top-left")
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    carry({ clientX: 953, clientY: 762 })
    expect(floating().getAttribute("data-corner")).toBe("top-left")
    expect(document.querySelector("[data-chat-tray]")).not.toBeNull()
  })

  test("a carry the pointer cancels leaves the Tendy where it sat, a later let-go seats nothing, and the next press opens its chat", () => {
    const { view } = drawnWith(<Seated board={HOME_BOARD} />)
    const board = document.querySelector("[data-board]") as HTMLElement
    board.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const tendy = () => view.getByRole("button", { name: "Talk to Juniper" })
    const was = floating().getAttribute("data-corner")
    fireEvent.pointerDown(tendy(), { button: 0, clientX: 950, clientY: 760 })
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientX: 120, clientY: 90 }))
      window.dispatchEvent(new PointerEvent("pointercancel", { clientX: 120, clientY: 90 }))
      window.dispatchEvent(new PointerEvent("pointerup", { clientX: 120, clientY: 90 }))
    })
    fireEvent.click(tendy())
    expect([floating().getAttribute("data-corner") === was, document.querySelector("[data-chat-tray]") !== null]).toEqual([true, true])
  })

  test("the foot of a page under the resting Tendy scrolls clear of it: padded by the Tendy's height, by less once it is tucked away, and by nothing once it is carried to the top or over another region", async () => {
    const notes = PageId.spelled("notes")
    const bodies = [{ tendy: BILLING, page: notes, revision: 1, body: { kind: "markdown" as const, markdown: "# Notes\n\nWe ship on Friday." } }]
    const paged = withView(gardenBoard(SAMPLE_SCENE, BILLING, startingBoard("garden").template), "canvas", {
      shape: "canvas",
      view: { tendy: BILLING, drawn: { by: "Billing rewrite", maker: "Billing rewrite", line: "Drawn by Billing rewrite just now.", drawing: { kind: "page", tendy: BILLING, page: notes, format: "markdown", revision: 1, on: { board: { kind: "tendy", tendy: BILLING }, region: "canvas" as never } } } },
    })
    const { view } = drawnWith(
      <CommentsGiven call={fakeClient({ live: [], reachable: true, script: { "boards.page": answersBodies(bodies) }, stream: [] }).call} ids={seqIds()} threads={[]} waiting={[]} named={namedBy(bodies)} now={FIXTURE_NOW}>
        <Seated board={paged} />
      </CommentsGiven>,
    )
    await waitFor(() => expect(region("canvas").querySelector("[data-page]")).not.toBeNull())
    const foot = () => (region("canvas").querySelector("[data-page]") as HTMLElement).style.paddingBottom
    const tendy = () => floating().querySelector("button") as HTMLElement

    expect(floating().getAttribute("data-corner")).toBe("bottom-left")
    expect(foot()).toBe("112px")

    fireEvent.click(tendy())
    fireEvent.click(view.getByRole("button", { name: "Tuck away" }))
    expect(foot()).toBe("48px")

    const board = document.querySelector("[data-board]") as HTMLElement
    board.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800, right: 1000, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const carry = (to: { readonly clientX: number; readonly clientY: number }) => {
      fireEvent.pointerDown(tendy(), { button: 0, clientX: 40, clientY: 760 })
      act(() => {
        window.dispatchEvent(new PointerEvent("pointermove", to))
        window.dispatchEvent(new PointerEvent("pointerup", to))
      })
    }

    carry({ clientX: 120, clientY: 90 })
    expect(floating().getAttribute("data-corner")).toBe("top-left")
    expect(foot()).toBe("0px")

    carry({ clientX: 950, clientY: 760 })
    expect(floating().getAttribute("data-corner")).toBe("bottom-right")
    expect(foot()).toBe("0px")
  })

  test("Tuck away shrinks the Tendy to a small mark that keeps saying an ask waits, and a press on it brings the Tendy back", () => {
    const { view } = drawnWith(<Seated board={HOME_BOARD} />)

    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    fireEvent.click(view.getByRole("button", { name: "Tuck away" }))
    expect(floating().getAttribute("data-board-tendy")).toBe("tucked")
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
    expect(view.queryByText("1 ask waits on you.")).toBeNull()
    expect(floating().querySelector("[data-waiting]")!.getAttribute("title")).toBe("1 ask waits on you.")
    expect([floating().querySelector("[data-waiting]")!.className.includes("bg-waits"), floating().querySelector("[data-waiting]")!.className.includes("amber")]).toEqual([true, false])

    fireEvent.click(view.getByRole("button", { name: "Bring Juniper back" }))
    expect(floating().getAttribute("data-board-tendy")).toBe("")
    expect(view.getByText("1 ask waits on you.")).toBeDefined()
  })

  test("when the board's Tendy offers a choice of Tendies to talk to, its tray lists them, each a press with a glyph that opens that Tendy", () => {
    const choosing: Board = { ...HOME_BOARD, tendy: { ...HOME_BOARD.tendy, name: "Home", talk: { kind: "choose", tendies: [{ value: BILLING, label: "Billing rewrite" }, { value: CALM_MOTH, label: "Maple" }] } } }
    const { view, acts } = drawn(choosing)

    fireEvent.click(view.getByRole("button", { name: "Talk to Home" }))
    const tray = document.querySelector("[data-chat-tray]") as HTMLElement
    const presses = within(tray).getAllByRole("button")
    expect(presses.map((press) => press.textContent)).toEqual(["Start a Tendy", "Tuck away", "Billing rewrite", "Maple"])
    expect(presses.every((press) => press.querySelector("svg") !== null)).toBe(true)
    fireEvent.click(presses[3]!)
    expect(acts).toEqual([opened(CALM_MOTH)])
  })

  test("a proposed region says who proposed it and what it changes, and Keep and Drop each carry a glyph: Keep settles it in place and calls nothing, Drop sends the drop with the Tendy and the proposal", () => {
    const note: Region = { id: "note", title: "Always running", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") }
    const { view, acts } = drawn(
      changing({ ...HOME_BOARD, regions: [...HOME_BOARD.regions, { region: note, view: null, trouble: null, proposals: [{ id: "proposal-1", change: "add", by: "Linden" }] }] }),
    )
    const proposed = region("note")

    expect(within(region("asks")).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(proposed.textContent).toContain("Proposed by Linden · adds this")
    const keep = within(proposed).getByRole("button", { name: "Keep" })
    const drop = within(proposed).getByRole("button", { name: "Drop" })
    expect([keep, drop].every((press) => press.querySelector("svg") !== null)).toBe(true)

    fireEvent.click(keep)
    expect(within(region("note")).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(region("note").textContent).toContain("Kept · Proposed by Linden")
    expect(region("note").querySelector("[data-leaving]")).toBeNull()
    expect(acts).toEqual([])

    fireEvent.click(within(region("note")).getByRole("button", { name: "Drop" }))
    expect(acts).toEqual([{ kind: "drop", tendy: HOME, proposal: "proposal-1" }])
    expect(view.getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("a region removed and added again under one id draws once and lists each waiting proposal with its own Drop", () => {
    const { acts } = drawn(
      proposing(HOME_BOARD, "running", [
        { id: "proposal-1", change: "remove", by: "you" },
        { id: "proposal-2", change: "add", by: "Linden" },
      ]),
    )

    expect(regionIds().filter((id) => id === "running")).toHaveLength(1)
    const proposed = region("running")
    expect(within(proposed).getAllByRole("button", { name: "Keep" })).toHaveLength(2)
    expect(proposed.textContent).toContain("Proposed by you · removes this")
    expect(proposed.textContent).toContain("Proposed by Linden · adds this")
    const drops = within(proposed).getAllByRole("button", { name: "Drop" })
    expect(drops).toHaveLength(2)
    fireEvent.click(drops[0]!)
    expect(acts).toEqual([{ kind: "drop", tendy: HOME, proposal: "proposal-1" }])
  })

  test("a removed region is dimmed only once every proposal on it is kept", () => {
    drawn(
      proposing(HOME_BOARD, "running", [
        { id: "proposal-1", change: "add", by: "Linden" },
        { id: "proposal-2", change: "remove", by: "you" },
      ]),
    )
    const leaving = () => region("running").querySelector("[data-leaving]")

    expect(leaving()).toBeNull()
    fireEvent.click(within(region("running")).getAllByRole("button", { name: "Keep" })[1]!)
    expect(leaving()).toBeNull()
    fireEvent.click(within(region("running")).getByRole("button", { name: "Keep" }))
    expect(leaving()).not.toBeNull()
  })

  test("a locked board says nothing about its layout; one with changes counts them in a strip over the board, beside Discard and Lock layout, each with a glyph and each sending its act", () => {
    const locked = drawn(HOME_BOARD)
    expect(document.querySelector("[data-layout]")).toBeNull()
    expect(locked.view.queryByText(/layout/)).toBeNull()
    locked.view.unmount()

    const one = drawn(proposing(HOME_BOARD, "running", [{ id: "proposal-1", change: "remove", by: "you" }]))
    expect(within(document.querySelector('[data-layout="changes"]') as HTMLElement).getByText("1 change to this layout")).toBeDefined()
    one.view.unmount()

    const { acts } = drawn({
      ...proposing(HOME_BOARD, "running", [{ id: "proposal-1", change: "remove", by: "you" }]),
      layout: { kind: "changes", count: 2 },
    })
    const strip = document.querySelector('[data-layout="changes"]') as HTMLElement
    expect(strip.closest("[data-region]")).toBeNull()
    expect(within(strip).getByText("2 changes to this layout")).toBeDefined()
    const discard = within(strip).getByRole("button", { name: "Discard" })
    const lock = within(strip).getByRole("button", { name: "Lock layout" })
    expect([discard, lock].every((press) => press.querySelector("svg") !== null)).toBe(true)

    fireEvent.click(lock)
    fireEvent.click(discard)
    expect(acts).toEqual([
      { kind: "lock", tendy: HOME },
      { kind: "discard", tendy: HOME },
    ])
  })
})

describe("a Tendy on a machine whose link is down", () => {
  const LAST = "last heard 5m ago"
  const heardIn = (inside: Element | null): readonly (string | boolean)[] => {
    const shown = inside?.querySelector("[data-heard]") ?? null
    return shown === null ? [] : [shown.textContent ?? "", shown.querySelector("svg") !== null]
  }
  const rowsIn = (board: Board, id: string, change: (row: TendyRowView) => TendyRowView): Board => {
    const each = (rows: readonly TendyRowView[]): readonly TendyRowView[] => rows.map((row) => change({ ...row, started: each(row.started) }))
    return { ...board, regions: board.regions.map((one) => (one.region.id === id && one.view?.shape === "tendies" ? { ...one, view: { shape: "tendies", view: { tendies: each(one.view.view.tendies) } } } : one)) }
  }

  test("a line in the gardens list says it in its tip beside its machine, or alone where no machine is shown", () => {
    drawn(rowsIn(homeOn(STARTER_HOME), "gardens", (row) => (row.id === BILLING ? { ...row, machine: "devbox", heard: LAST } : { ...row, heard: row.id === PAIRING ? LAST : null })))
    expect([gardenLine("billing").getAttribute("title"), gardenLine("pairing").getAttribute("title")]).toEqual(["Leads · 2 of 6 shipped · started 4 · on devbox · last heard 5m ago", "Leads · 1 of 4 shipped · last heard 5m ago"])
  })

  test("a row of Tendies, with its details shown, says it in words with a glyph, and a row heard from says nothing new", () => {
    drawn(rowsIn(BILLING_BOARD, "tendies", (row) => ({ ...row, heard: row.id === TIDAL_WREN ? LAST : null })))
    unfold(region("tendies"))
    const line = (id: string) => region("tendies").querySelector(`[data-tendy="${id}"]`)
    expect([heardIn(line(TIDAL_WREN)), heardIn(line(DUSK_OTTER))]).toEqual([[LAST, true], []])
  })

  test("its header and its floating Tendy say it in words with a glyph", () => {
    const board: Board = { ...withView(HOME_BOARD, "tendy", { shape: "tendy", view: { tendy: HOME, name: "Home", palette: "home", role: null, facts: ["6 Tendies"], heard: LAST, said: "" } }), tendy: { ...HOME_BOARD.tendy, heard: LAST } }
    const { view } = drawnWith(<Seated board={board} />)
    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    expect([heardIn(region("tendy")), heardIn(document.querySelector("[data-tendy-card]"))]).toEqual([[LAST, true], [LAST, true]])
  })

  test("before its floating Tendy is pressed, the figure says it in words with a glyph beside what waits, and tucked away it still says it", () => {
    const { view } = drawnWith(<Seated board={{ ...HOME_BOARD, tendy: { ...HOME_BOARD.tendy, heard: LAST } }} />)
    expect([heardIn(floating()), view.getByText("1 ask waits on you.") !== null]).toEqual([[LAST, true], true])

    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    expect(heardIn(floating())).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Tuck away" }))
    expect([floating().getAttribute("data-board-tendy"), heardIn(floating())]).toEqual(["tucked", [LAST, true]])
  })

  test("a floating Tendy with nothing waiting says it alone", () => {
    drawnWith(<Seated board={{ ...HOME_BOARD, tendy: { ...HOME_BOARD.tendy, bubble: null, heard: LAST } }} />)
    expect([heardIn(floating()), floating().querySelector("[data-waiting]")]).toEqual([[LAST, true], null])
  })

  test("in its card, last heard sits on a line of its own, so the facts beside the name are not cut short for it", () => {
    const { view } = drawnWith(<Seated board={{ ...HOME_BOARD, tendy: { ...HOME_BOARD.tendy, heard: LAST } }} />)
    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    const card = document.querySelector("[data-tendy-card]")!
    const beside = card.querySelector("[title]")!.parentElement!
    expect([beside === card, heardIn(beside), heardIn(card)]).toEqual([false, [], [LAST, true]])
  })

  test("with the link connected, neither the header nor the floating Tendy says anything new", () => {
    const { view } = drawnWith(<Seated board={HOME_BOARD} />)
    expect(heardIn(floating())).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Talk to Juniper" }))
    expect([heardIn(region("tendy")), heardIn(document.querySelector("[data-tendy-card]"))]).toEqual([[], []])
  })
})

const SEDGE = TendyId.spelled("still-sedge")
const RUSH = TendyId.spelled("pale-rush")

const inRegion = (board: Board, id: string, change: (rows: readonly TendyRowView[]) => readonly TendyRowView[]): Board => ({
  ...board,
  regions: board.regions.map((each) => {
    const view = each.view
    if (each.region.id !== id || view === null) return each
    if (view.shape === "tendies") return { ...each, view: { shape: "tendies", view: { tendies: change(view.view.tendies) } } }
    if (view.shape === "conversation") return { ...each, view: { shape: "conversation", view: { ...view.view, started: change(view.view.started) } } }
    return each
  }),
})

const helped = (board: Board, region: string, under: TendyId, helper: TendyId, state: TendyRowView["state"]): Board => inRegion(board, region, (rows) => withHelper(rows, under, helper, state))

describe("a Tendy's helpers stand folded under its line", () => {
  const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name })
  const at = () => document.activeElement!.getAttribute("data-garden") ?? document.activeElement!.getAttribute("data-tendy")
  const level = (line: HTMLElement) => line.getAttribute("aria-level")

  test("in Home's list a garden with a helper is folded, in the most pressing state among itself and its helper; opened, the helper is a line one step in with its name, role and state, and a press opens it", () => {
    const { acts } = drawn(helped(homeOn(STARTER_HOME), "gardens", PAIRING, SEDGE, "working"))
    const pose = gardenLine("pairing").querySelector("[data-sprite]")!.getAttribute("data-pose")

    expect([gardenLines(), gardenLine("pairing").getAttribute("aria-expanded"), said("pairing"), pose]).toEqual([["billing", "tidal-wren", "quiet-heron", "dusk-otter", "pairing"], "false", ["1 of 4 shipped", "working"], "working"])
    expect(within(gardenLine("pairing")).getAllByRole("button", { name: "Unfold" })).toHaveLength(1)

    fireEvent.click(within(gardenLine("pairing")).getByRole("button", { name: "Unfold" }))
    const helper = gardenLine(SEDGE)
    expect([gardenLines().slice(-2), level(helper), helper.hasAttribute("data-helper")]).toEqual([["pairing", SEDGE], "2", true])
    expect([helper.textContent?.includes("Alder"), helper.textContent?.includes("Safety reviewer"), helper.querySelector("[data-said]")!.getAttribute("data-said")]).toEqual([true, true, "working"])

    fireEvent.click(helper)
    expect(acts).toEqual([opened(SEDGE)])
  })

  test("a Tendy inside an open garden folds its helper one step further in, and folded takes the helper's state", () => {
    drawn(helped(homeOn(STARTER_HOME), "gardens", DUSK_OTTER, RUSH, "working"))

    expect([gardenLine("dusk-otter").getAttribute("aria-expanded"), said("dusk-otter")]).toEqual(["false", ["Done for today.", "working"]])
    fireEvent.click(within(gardenLine("dusk-otter")).getByRole("button", { name: "Unfold" }))
    expect([gardenLines().slice(3, 5), level(gardenLine(RUSH))]).toEqual([["dusk-otter", RUSH], "3"])
  })

  test("a line opens itself where its helper needs you or is where you were last, and once the person folds it, it stays folded", () => {
    const needing = helped(homeOn(STARTER_HOME), "gardens", PAIRING, SEDGE, "needs")
    const { view } = drawn(needing)
    expect([gardenLine("pairing").getAttribute("aria-expanded"), gardenLines().at(-1)]).toEqual(["true", SEDGE])

    fireEvent.click(within(gardenLine("pairing")).getByRole("button", { name: "Fold" }))
    view.rerender(
      <ListingKept current={null}>
        <GardenBoard board={helped(homeOn(STARTER_HOME), "gardens", PAIRING, SEDGE, "needs")} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
      </ListingKept>,
    )
    expect([gardenLine("pairing").getAttribute("aria-expanded"), gardenLines().includes(SEDGE), gardenLine("pairing").textContent?.includes("needs you")]).toEqual(["false", false, true])

    cleanup()
    drawnFrom(helped(homeOn(STARTER_HOME), "gardens", PAIRING, SEDGE, "idle"), SEDGE)
    expect([gardenLine("pairing").getAttribute("aria-expanded"), gardenLine(SEDGE).getAttribute("aria-current")]).toEqual(["true", "true"])
  })

  test("the keyboard reaches a helper's line: Right unfolds, Right again steps onto the helper, Left steps back, and Enter opens it", () => {
    const { acts } = drawn(helped(homeOn(STARTER_HOME), "gardens", PAIRING, SEDGE, "idle"))
    act(() => gardenLine("pairing").focus())
    key("ArrowRight")
    key("ArrowRight")
    expect(at()).toBe(SEDGE)
    key("ArrowLeft")
    expect(at()).toBe("pairing")
    key("ArrowDown")
    key("Enter")
    expect(acts).toEqual([opened(SEDGE)])
  })

  test("the marks have none for a helper, and a Tendy's mark takes the most pressing state among itself and its helpers; started counts no helper", async () => {
    const { view } = drawn(helped(BILLING_BOARD, "tendies", QUIET_HERON, SEDGE, "working"))
    const tendies = region("tendies")
    const marks = [...tendies.querySelectorAll("[data-tendy-mark]")].map((each) => [each.getAttribute("data-tendy-mark"), each.getAttribute("data-state")])

    expect([marks, tendies.querySelector("header")!.textContent]).toEqual([[["tidal-wren", "needs"], ["quiet-heron", "working"], ["dusk-otter", "idle"]], "Tendies3Details"])
    await act(async () => {
      ;(tendies.querySelector('[data-tendy-mark="quiet-heron"]') as HTMLElement).focus()
    })
    expect(view.getByRole("tooltip").textContent).toBe("Workers · Waiting on one Tendy it started. · started 1")
  })

  test("under Details a line with a helper is folded in the most pressing state among them; opened, the helper is a line one step in that opens its Tendy, and the keyboard walks to it", () => {
    const { acts } = drawn(helped(BILLING_BOARD, "tendies", QUIET_HERON, SEDGE, "working"))
    const tendies = region("tendies")
    unfold(tendies)
    const line = (id: string) => tendies.querySelector(`[data-tendy="${id}"]`) as HTMLElement
    const lines = () => [...tendies.querySelectorAll("[data-tendy]")].map((each) => [each.getAttribute("data-tendy"), each.getAttribute("data-depth")])

    expect([line("quiet-heron").getAttribute("aria-expanded"), line("quiet-heron").querySelector("[data-state]")!.getAttribute("data-state"), line(SEDGE) === null]).toEqual(["false", "working", true])
    fireEvent.click(within(line("quiet-heron")).getByRole("button", { name: "Unfold" }))
    expect(lines().filter(([id]) => id === SEDGE)).toEqual([[SEDGE, "1"]])
    expect([line(SEDGE).textContent?.includes("Safety reviewer"), tendies.querySelector("header")!.textContent]).toEqual([true, "Tendies4Hide details"])

    fireEvent.click(within(line("quiet-heron")).getByRole("button", { name: "Fold" }))
    act(() => line("quiet-heron").focus())
    key("ArrowRight")
    key("ArrowRight")
    expect(at()).toBe(SEDGE)
    key("Enter")
    expect(acts).toEqual([opened(SEDGE)])
  })

  test("the lines of Tendies it started fold a helper under its Tendy, and the count leaves it out", () => {
    drawnWith(
      <ListingKept current={null}>
        <Surfacing.Provider value={{ conversation: (_tendy, started) => <div data-handed="">{started}</div> }}>
          <GardenBoard board={helped(BILLING_BOARD, "conversation", CALM_MOTH, SEDGE, "needs")} presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })} seat={null} onSeat={NO_SEAT} arranged="grid" />
        </Surfacing.Provider>
      </ListingKept>,
    )
    const handed = document.querySelector("[data-handed]") as HTMLElement
    unfold(handed)
    const lines = () => [...handed.querySelectorAll("[data-tendy]")].map((each) => [each.getAttribute("data-tendy"), each.getAttribute("data-depth")])
    expect([lines(), handed.querySelector("header")!.textContent]).toEqual([[["tidal-wren", "0"], ["quiet-heron", "0"], ["calm-moth", "1"], [SEDGE, "2"], ["dusk-otter", "0"]], "Tendies it started4Hide details"])
  })
})
