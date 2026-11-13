import { openMenu } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { lockedBoard, type GardenBoard as WireBoard, type Proposal } from "../../protocol/src/garden-board"
import { own, starterBoard } from "../../protocol/src/garden-starter-boards"
import { SAMPLE_BOARDS } from "../../protocol/test-support/garden-boards"
import type { Region } from "../../protocol/src/garden-template"
import { minutesAgo } from "../test-support/world"
import { boardIn, HOME_WITH_SIDEBAR, SAMPLE_SCENE, type Scene } from "../test-support/boards"
import { GardenBoard } from "./board"
import type { Act, Board, SourceView, Tab } from "./views"
import { Surfacing } from "./regions"

afterEach(cleanup)

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

const regionIds = (): string[] => [...document.querySelectorAll("[data-region]")].map((section) => section.getAttribute("data-region")!)
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement
const grid = (): HTMLElement => region(regionIds()[0]!).parentElement as HTMLElement

const HOME: Tab = { kind: "home" }
const BILLING: Tab = { kind: "tendy", id: "billing", name: "Billing rewrite" }

const drawn = (board: Board) => {
  const acts: Act[] = []
  const view = render(<GardenBoard board={board} onAct={(act) => { acts.push(act) }} />)
  return { view, acts }
}

const home = (scene: Scene): Board => boardIn(scene, HOME)

const BILLING_BOARD = boardIn(SAMPLE_SCENE, BILLING)

const HOME_BOARD = home({ ...SAMPLE_SCENE, homeTendy: { kind: "tendy", id: "billing" } })

const withView = (board: Board, id: string, view: SourceView): Board => ({ ...board, regions: board.regions.map((each) => (each.region.id === id ? { ...each, view } : each)) })

const proposedHome = (proposals: readonly Proposal[]): WireBoard => ({ template: SAMPLE_BOARDS.home, proposals })

const RUNNING = SAMPLE_BOARDS.home.regions.find((each) => each.id === "running")!

describe("a garden's board", () => {
  test("places each region where its template says, and reads them top to bottom, left to right, whatever order the template lists them in", () => {
    drawn(home({ ...SAMPLE_SCENE, home: lockedBoard({ ...SAMPLE_BOARDS.home, regions: [...SAMPLE_BOARDS.home.regions].reverse() }) }))

    expect(regionIds()).toEqual(["tendy", "asks", "tendies", "running"])
    expect(region("tendies").style.gridColumn).toBe("5 / span 8")
    expect(region("tendies").style.gridRow).toBe("2 / span 1")
    expect(region("running").style.gridRow).toBe("3 / span 1")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: /^Billing rewrite/ })).toBeDefined()
    expect(region("asks").textContent).toContain("Cap per endpoint, or per plan?")
    expect(region("running").textContent).toContain("disk 94%")
  })

  test("a full-height sidebar on Home is only an edit to Home's template: the others move right, the sidebar takes the first columns down to the board's foot", () => {
    drawn(home({ ...SAMPLE_SCENE, home: lockedBoard(HOME_WITH_SIDEBAR) }))

    expect(regionIds()).toEqual(["sidebar", "tendy", "asks", "tendies", "running"])
    expect(region("sidebar").style.gridColumn).toBe("1 / span 3")
    expect(region("sidebar").style.gridRow).toBe("1 / span 4")
    expect(grid().style.gridTemplateRows).toBe("repeat(2, auto) 1fr")
    expect(within(region("sidebar")).getByRole("button", { name: /^Phone pairing/ })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: /^Phone pairing/ })).toBeDefined()
  })

  test("the board a Tendy starts with is its header over its canvas, two thirds wide, beside its conversation, and no Tendy floats over it", () => {
    drawn(boardIn({ ...SAMPLE_SCENE, boards: { billing: starterBoard("garden") } }, BILLING))

    expect(regionIds()).toEqual(["tendy", "canvas", "conversation"])
    expect(region("tendy").style.gridColumn).toBe("1 / span 12")
    expect(region("canvas").style.gridColumn).toBe("1 / span 8")
    expect(region("conversation").style.gridColumn).toBe("9 / span 4")
    expect(region("canvas").querySelector('[data-canvas="billing"]')).not.toBeNull()
    expect(document.querySelector("[data-board-tendy]")).toBeNull()
  })

  test("the board Home starts with has its gardens down the left, Home's canvas in the middle, and what needs you over Home's conversation", () => {
    drawn(home({ ...SAMPLE_SCENE, home: starterBoard("home"), homeTendy: { kind: "tendy", id: "billing" } }))

    expect(regionIds()).toEqual(["gardens", "tendy", "canvas", "asks", "conversation"])
    expect([region("gardens").style.gridColumn, region("gardens").style.gridRow]).toEqual(["1 / span 2", "1 / span 3"])
    expect(region("tendy").style.gridColumn).toBe("3 / span 10")
    expect([region("canvas").style.gridColumn, region("canvas").style.gridRow]).toEqual(["3 / span 6", "2 / span 2"])
    expect(region("asks").style.gridColumn).toBe("9 / span 4")
    expect(region("conversation").style.gridColumn).toBe("9 / span 4")
    expect(grid().style.gridTemplateRows).toBe("repeat(2, auto) 1fr")
    expect(region("asks").textContent).toContain("Cap per endpoint, or per plan?")
    expect(region("conversation").querySelector('[data-conversation="billing"]')).not.toBeNull()
  })

  test("the gardens sidebar gives each garden one line with the Tendies it started under it; folding a garden puts its Tendies away, and a press opens that garden", () => {
    const { acts } = drawn(home({ ...SAMPLE_SCENE, home: starterBoard("home") }))
    const sidebar = region("gardens")
    const lines = () => [...sidebar.querySelectorAll("[data-garden]")].map((line) => [line.getAttribute("data-garden"), line.getAttribute("data-depth")])

    expect(within(sidebar).getByRole("heading", { name: "Gardens" })).toBeDefined()
    expect(lines()).toEqual([["billing", "0"], ["tidal-wren", "1"], ["quiet-heron", "1"], ["calm-moth", "2"], ["dusk-otter", "1"], ["pairing", "0"]])
    expect(sidebar.querySelector('[data-garden="tidal-wren"]')!.textContent).toContain("needs you")
    expect(sidebar.textContent).not.toContain("Cap per endpoint")

    fireEvent.click(within(sidebar).getByRole("button", { name: /^Phone pairing/ }))
    expect(acts).toEqual([{ kind: "open", tab: { kind: "tendy", id: "pairing", name: "Phone pairing" } }])

    fireEvent.click(within(sidebar.querySelector('[data-garden="quiet-heron"]') as HTMLElement).getByRole("button", { name: "Fold" }))
    expect(lines().map(([id]) => id)).toEqual(["billing", "tidal-wren", "quiet-heron", "dusk-otter", "pairing"])
    expect(acts).toHaveLength(1)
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
    expect(region("asks").textContent).toContain("Cap per endpoint")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("a region that could not draw draws again once the board is redrawn with a view that no longer throws", () => {
    const broken = { shape: "tendies", view: { tendies: null } } as unknown as SourceView
    const { view } = drawn(withView(HOME_BOARD, "tendies", broken))
    expect(within(region("tendies")).getByRole("alert")).toBeDefined()
    view.rerender(<GardenBoard board={HOME_BOARD} onAct={() => {}} />)

    expect(within(region("tendies")).queryByRole("alert")).toBeNull()
    expect(within(region("tendies")).getByRole("button", { name: /^Billing rewrite/ })).toBeDefined()
  })

  test("a region whose source has sent nothing says so, inside the region", () => {
    const pulls: Region = { id: "pulls", title: "Pull requests", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "bound-list", source: { name: "prs.open", params: {} } }
    drawn(home({ ...SAMPLE_SCENE, home: lockedBoard({ ...SAMPLE_BOARDS.home, regions: [...SAMPLE_BOARDS.home.regions, pulls] }) }))

    expect(region("pulls").textContent).toBe("Pull requestsNothing from prs.open yet.")
  })

  test("Tendies sort into Needs you and Working, a Tendy another started sits under it, and Answer opens the asking Tendy's garden where its question stands", () => {
    const { acts } = drawn(BILLING_BOARD)
    const tendies = region("tendies")

    expect(within(tendies).getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)).toEqual(["Needs you1", "Working2", "Idle1"])
    const rows = [...tendies.querySelectorAll("[data-tendy]")].map((row) => [row.getAttribute("data-tendy"), row.getAttribute("data-depth")])
    expect(rows).toEqual([["tidal-wren", "0"], ["quiet-heron", "0"], ["calm-moth", "1"], ["dusk-otter", "0"]])
    expect(within(tendies).getByText("Planners")).toBeDefined()

    fireEvent.click(within(tendies).getByRole("button", { name: "Answer" }))
    expect(acts).toEqual([{ kind: "open", tab: { kind: "tendy", id: "tidal-wren", name: "tidal-wren" } }])
  })

  test("a Tendy files whole under its most urgent member: an idle Tendy whose child works stands under Working, its child nested under it, and each dot keeps its own state", () => {
    drawn(BILLING_BOARD)
    const tendies = region("tendies")

    expect(within(tendies).getAllByRole("button", { expanded: true }).map((plate) => plate.textContent).slice(1)).toEqual(["Working2", "Idle1"])
    expect([...tendies.querySelectorAll("[data-tendy]")].map((row) => [row.getAttribute("data-tendy"), row.getAttribute("data-depth"), row.querySelector("[data-state]")?.getAttribute("data-state")]).slice(1)).toEqual([
      ["quiet-heron", "0", "resting"],
      ["calm-moth", "1", "working"],
      ["dusk-otter", "0", "resting"],
    ])
  })

  test("a row's ⋯ is a menu that renames, changes role, gives a new parent, starts over and archives, without opening the row", async () => {
    const { view, acts } = drawn(BILLING_BOARD)
    const row = () => region("tendies").querySelector('[data-tendy="quiet-heron"]') as HTMLElement
    const opened = async () => {
      await act(async () => {
        openMenu(within(row()).getByRole("button", { name: "More" }))
        await frame()
      })
      return view.getByRole("menu", { name: "More" })
    }
    const chosen = async (chooser: RegExp, option: string) => {
      await act(async () => {
        fireEvent.mouseDown(within(await opened()).getByRole("menuitem", { name: chooser }), { button: 0 })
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
      await opened()
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }))
        await frame()
      })
    }

    expect(within(await opened()).getAllByRole("menuitem").map((item) => item.querySelector("span")?.textContent)).toEqual(["Rename", "Role", "Grows in", "Start over", "Archive"])
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: "Rename" }))
      await frame()
    })
    await chosen(/^Role/, "Planners")
    await chosen(/^Grows in/, "Home")
    await pressed("Start over")
    await pressed("Archive")

    expect(acts).toEqual([
      { kind: "rename", tendy: "quiet-heron" },
      { kind: "move", tendy: "quiet-heron", role: "planners" },
      { kind: "adopt", tendy: "quiet-heron", parent: "home" },
      { kind: "restart", tendy: "quiet-heron" },
      { kind: "archive", tendy: "quiet-heron" },
    ])
  })

  test("each option of an ask is a press with a glyph and its words, and answers that ask", () => {
    const { acts } = drawn(HOME_BOARD)
    const press = within(region("asks")).getByRole("button", { name: "A · Per endpoint" })

    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect(acts).toEqual([{ kind: "answer", ask: "tidal-wren", option: "A" }])
  })

  test("HTML a Tendy drew is shown in a sandbox that runs no script and loads nothing but its own styles and data images", () => {
    const note: Region = { id: "note", title: "Note", area: { column: 1, row: 1, columns: 6, rows: 1 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "note" } } }
    drawn({
      garden: "tidal-wren",
      id: "page",
      regions: [{ region: note, view: { shape: "drawing", view: { by: "tidal-wren", html: "<p>Retries back off.</p>" } }, proposals: [] }],
      tendy: null,
    })
    const frame = within(region("note")).getByTitle("Drawn by tidal-wren") as HTMLIFrameElement

    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")).toBe(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank"><p>Retries back off.</p>`,
    )
  })

  test("Escape in the floating Tendy's tray closes the tray and reaches nothing inside it", () => {
    const heard: string[] = []
    const view = render(
      <Surfacing.Provider value={{ conversation: (tendy) => <input aria-label="Message" onKeyDown={(event) => { if (event.key === "Escape") heard.push(tendy) }} />, canvas: () => null }}>
        <GardenBoard board={HOME_BOARD} onAct={() => {}} />
      </Surfacing.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Talk to Billing rewrite" }))
    const message = view.getByRole("textbox", { name: "Message" })
    message.focus()
    fireEvent.keyDown(message, { key: "Escape" })

    expect(heard).toEqual([])
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("a long name in the header carries the whole name in its title, beside the layout state and New Tendy", () => {
    const long = "Rewrite the billing service so every endpoint caps its retries per plan and per endpoint alike"
    drawn(withView(HOME_BOARD, "tendy", { shape: "tendy", view: { garden: "home", name: long, palette: "home", role: null, facts: [], said: "", layout: { kind: "changes", count: 1 }, canStart: true } }))
    const name = within(region("tendy")).getByRole("heading", { name: long })

    expect(name.getAttribute("title")).toBe(long)
    expect(within(region("tendy")).getByRole("button", { name: "Lock layout" })).toBeDefined()
    expect(within(region("tendy")).getByRole("button", { name: "New Tendy" })).toBeDefined()
  })

  test("a region removed and then added again under the same id draws once, as the latest proposal draws it, and lists each waiting proposal with its own Drop", () => {
    const readded = { ...RUNNING, area: { column: 9, row: 3, columns: 4, rows: 1 } }
    const { acts } = drawn(
      home({
        ...SAMPLE_SCENE,
        home: proposedHome([
          { id: "proposal-1", edit: { kind: "remove", region: "running" }, by: { kind: "person" }, at: minutesAgo(2) },
          { id: "proposal-2", edit: { kind: "add", region: readded }, by: { kind: "tendy", sessionId: "tidal-wren" }, at: minutesAgo(1) },
        ]),
      }),
    )

    expect(regionIds().filter((id) => id === "running")).toHaveLength(1)
    const proposed = region("running")
    expect(within(proposed).getAllByRole("button", { name: "Keep" })).toHaveLength(2)
    expect(proposed.textContent).toContain("Proposed by you · removes this")
    expect(proposed.textContent).toContain("Proposed by tidal-wren · adds this")
    const drops = within(proposed).getAllByRole("button", { name: "Drop" })
    expect(drops).toHaveLength(2)
    fireEvent.click(drops[0]!)
    expect(acts).toEqual([{ kind: "drop", garden: "home", proposal: "proposal-1" }])
  })

  test("an option pressed on an ask stays busy and its siblings wait until the answer is refused; a second press sends nothing", async () => {
    const acts: Act[] = []
    const refusing: { refuse: (error: Error) => void } = { refuse: () => {} }
    const view = render(
      <GardenBoard
        board={HOME_BOARD}
        onAct={(act) => {
          acts.push(act)
          return new Promise<void>((_, reject) => {
            refusing.refuse = reject
          })
        }}
      />,
    )
    const option = (name: string) => within(region("asks")).getByRole("button", { name }) as HTMLButtonElement

    fireEvent.click(option("A · Per endpoint"))
    fireEvent.click(option("A · Per endpoint"))
    expect(option("A · Per endpoint").getAttribute("aria-busy")).toBe("true")
    expect(option("B · Per plan").disabled).toBe(true)
    expect(acts).toEqual([{ kind: "answer", ask: "tidal-wren", option: "A" }])

    await act(async () => {
      refusing.refuse(new Error("That ask was answered or withdrawn."))
    })
    expect(option("A · Per endpoint").getAttribute("aria-busy")).toBeNull()
    expect(option("B · Per plan").disabled).toBe(false)
    view.unmount()
  })

  test("the board's Tendy floats over the bottom right corner with its bubble, taking no room from the board, and opens the chat tray and closes it again", () => {
    const { view, acts } = drawn(HOME_BOARD)
    const talk = view.getByRole("button", { name: "Talk to Billing rewrite" })
    const floating = document.querySelector("[data-board-tendy]") as HTMLElement

    expect(floating.closest("[data-region]")).toBeNull()
    expect(floating.closest("[data-board]")).not.toBeNull()

    expect(view.getByText("1 ask waits on you.")).toBeDefined()
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    fireEvent.click(talk)
    expect(talk.getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector("[data-board] [data-chat-tray]")).not.toBeNull()
    expect(view.queryByText("1 ask waits on you.")).toBeNull()
    expect(document.querySelector('[data-chat-tray] [data-tray-conversation="billing"]')).not.toBeNull()
    expect(acts).toEqual([])

    fireEvent.click(talk)
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("a board that draws its Tendy's conversation has no floating Tendy", () => {
    const { view } = drawn(BILLING_BOARD)

    expect(view.queryByRole("button", { name: /^Talk to/ })).toBeNull()
    expect(document.querySelector("[data-board-tendy]")).toBeNull()
  })

  test("when the board's Tendy is not set, its tray offers the Tendies to set, each a press with a glyph", () => {
    const { view, acts } = drawn(home(SAMPLE_SCENE))

    fireEvent.click(view.getByRole("button", { name: "Talk to Home" }))
    const tray = document.querySelector("[data-chat-tray]") as HTMLElement
    const presses = within(tray).getAllByRole("button")
    expect(presses.map((press) => press.textContent)).toEqual(["Billing rewrite", "tidal-wren", "quiet-heron", "calm-moth", "dusk-otter", "Phone pairing"])
    expect(presses.every((press) => press.querySelector("svg") !== null)).toBe(true)
    fireEvent.click(presses[3]!)
    expect(acts).toEqual([{ kind: "home-tendy", tendy: "calm-moth" }])
  })

  test("a proposed region draws dashed with who proposed it, and Keep and Drop each carry a glyph: Keep settles it in place, Drop asks the daemon to drop it", () => {
    const note: Region = { id: "note", title: "Always running", area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "always-running", source: own("garden.running") }
    const { view, acts } = drawn(home({ ...SAMPLE_SCENE, home: proposedHome([{ id: "proposal-1", edit: { kind: "add", region: note }, by: { kind: "tendy", sessionId: "tidal-wren" }, at: minutesAgo(1) }]) }))
    const proposed = region("note")

    expect(within(proposed).getByRole("button", { name: "Keep" })).toBeDefined()
    expect(within(region("asks")).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(proposed.textContent).toContain("Proposed by tidal-wren · adds this")
    const keep = within(proposed).getByRole("button", { name: "Keep" })
    const drop = within(proposed).getByRole("button", { name: "Drop" })
    expect([keep, drop].every((press) => press.querySelector("svg") !== null)).toBe(true)

    fireEvent.click(keep)
    expect(within(region("note")).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(region("note").textContent).toContain("Kept · Proposed by tidal-wren")
    expect(acts).toEqual([])

    fireEvent.click(within(region("note")).getByRole("button", { name: "Drop" }))
    expect(acts).toEqual([{ kind: "drop", garden: "home", proposal: "proposal-1" }])
    expect(view.getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("the header's state slot reads layout locked, or counts the changes beside Discard and Lock layout, each with a glyph", () => {
    const locked = drawn(HOME_BOARD)
    expect(within(region("tendy")).getByText("layout locked")).toBeDefined()
    expect(within(region("tendy")).queryByRole("button", { name: "Lock layout" })).toBeNull()
    locked.view.unmount()

    const { acts } = drawn(
      home({
        ...SAMPLE_SCENE,
        home: proposedHome([
          { id: "proposal-1", edit: { kind: "remove", region: "running" }, by: { kind: "person" }, at: minutesAgo(2) },
          { id: "proposal-2", edit: { kind: "remove", region: "asks" }, by: { kind: "person" }, at: minutesAgo(1) },
        ]),
      }),
    )
    const header = region("tendy")
    expect(within(header).getByText("2 changes")).toBeDefined()
    const discard = within(header).getByRole("button", { name: "Discard" })
    const lock = within(header).getByRole("button", { name: "Lock layout" })
    expect([discard, lock].every((press) => press.querySelector("svg") !== null)).toBe(true)

    fireEvent.click(lock)
    fireEvent.click(discard)
    expect(acts).toEqual([
      { kind: "lock", garden: "home" },
      { kind: "discard", garden: "home" },
    ])
  })
})
