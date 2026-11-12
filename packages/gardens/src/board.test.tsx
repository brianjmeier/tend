import { openMenu } from "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "../../renderer/test-support/render"

import { CATALOGUE, HOME_TEMPLATE } from "../../protocol/test-support/garden-boards"
import { BILLING_SOURCES, BILLING_TEMPLATE, boardOf, HOME_BOARD, HOME_SOURCES, HOME_TENDY, MOVES } from "../test-support/boards"
import { sourcesOf } from "../test-support/sources"
import { addRegion, moveRegion, type GridArea, type Parsed, type Template } from "../../protocol/src/garden-template"
import { GardenBoard, type Act, type Board, type ProposalView } from "./index"
import { Conversing } from "./regions"

afterEach(cleanup)

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

const regionIds = (): string[] => [...document.querySelectorAll("[data-region]")].map((section) => section.getAttribute("data-region")!)
const region = (id: string): HTMLElement => document.querySelector(`[data-region="${id}"]`) as HTMLElement
const grid = (): HTMLElement => region(regionIds()[0]!).parentElement as HTMLElement

const drawn = (board: Board) => {
  const acts: Act[] = []
  const view = render(<GardenBoard board={board} onAct={(act) => { acts.push(act) }} />)
  return { view, acts }
}

const taken = (outcome: Parsed): Template => {
  if (outcome.kind === "refused") throw new Error(outcome.reasons.join("\n"))
  return outcome.template
}

const movedRight = (template: Template, moves: readonly (readonly [string, GridArea])[]): Template =>
  moves.reduce((current, [id, area]) => taken(moveRegion(current, id, area)), template)

describe("a garden's board", () => {
  test("places each region where its template says, and reads them top to bottom, left to right, whatever order the template lists them in", () => {
    drawn(boardOf({ ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions].reverse() }, HOME_SOURCES, "Home"))

    expect(regionIds()).toEqual(["tendy", "tendies", "asks", "running"])
    expect(region("tendies").style.gridColumn).toBe("5 / span 8")
    expect(region("tendies").style.gridRow).toBe("1 / span 2")
    expect(region("running").style.gridRow).toBe("3 / span 1")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: /^Billing rewrite/ })).toBeDefined()
    expect(region("asks").textContent).toContain("Fall back to a 6-digit code, or show an error?")
    expect(region("running").textContent).toContain("disk 94%")
  })

  test("a full-height sidebar on Home is only an edit to Home's template: the others move right, the sidebar takes the first columns down to the board's foot", () => {
    const roomy = movedRight(HOME_TEMPLATE, [
      ["tendies", { column: 8, row: 1, columns: 5, rows: 2 }],
      ["asks", { column: 4, row: 2, columns: 4, rows: 1 }],
      ["tendy", { column: 4, row: 1, columns: 4, rows: 1 }],
      ["running", { column: 4, row: 3, columns: 9, rows: 1 }],
    ])
    const withSidebar = taken(
      addRegion(
        roomy,
        { id: "sidebar", title: "Tendies", area: { column: 1, row: 1, columns: 3, rows: 4 }, component: "tendies-started", source: { name: "garden.tendies", params: { garden: "home" } } },
        CATALOGUE,
      ),
    )
    drawn(boardOf(withSidebar, HOME_SOURCES, "Home"))

    expect(regionIds()).toEqual(["sidebar", "tendy", "tendies", "asks", "running"])
    expect(region("sidebar").style.gridColumn).toBe("1 / span 3")
    expect(region("sidebar").style.gridRow).toBe("1 / span 4")
    expect(grid().style.gridTemplateRows).toBe("repeat(2, auto) 1fr")
    expect(within(region("sidebar")).getByRole("button", { name: /^Phone pairing/ })).toBeDefined()
    expect(within(region("tendies")).getByRole("button", { name: /^Phone pairing/ })).toBeDefined()
  })

  test("a region whose component throws shows its failure in place, and the rest of the board still draws", () => {
    const quiet = spyOn(console, "error").mockImplementation(() => {})
    const broken = sourcesOf([
      [
        { name: "garden.tendies", params: { garden: "home" } },
        {
          shape: "tendies",
          view: {
            get tendies(): never {
              throw new Error("the feed broke")
            },
          },
        },
      ],
    ])
    try {
      drawn(boardOf(HOME_TEMPLATE, { ...HOME_SOURCES, ...broken }, "Home"))
    } finally {
      quiet.mockRestore()
    }

    expect(within(region("tendies")).getByRole("alert").textContent).toBe("Tendies could not draw: the feed broke")
    expect(region("asks").textContent).toContain("Fall back to a 6-digit code")
    expect(within(region("tendy")).getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("a region whose source has sent nothing says so, inside the region", () => {
    const silent = sourcesOf([[{ name: "garden.tendy", params: { garden: "home" } }, HOME_SOURCES[Object.keys(HOME_SOURCES)[0]!]!]])
    drawn(boardOf(HOME_TEMPLATE, silent, "Home"))

    expect(region("running").textContent).toBe("Always runningNothing from garden.running yet.")
  })

  test("Tendies sort into Needs you and Working, a Tendy another started sits under it, and Answer opens the asking Tendy's garden where its question stands", () => {
    const { acts } = drawn(boardOf(BILLING_TEMPLATE, BILLING_SOURCES, "Billing rewrite"))
    const tendies = region("tendies")

    expect(within(tendies).getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)).toEqual(["Needs you1", "Working2"])
    const rows = [...tendies.querySelectorAll("[data-tendy]")].map((row) => [row.getAttribute("data-tendy"), row.getAttribute("data-depth")])
    expect(rows).toEqual([["tidal-wren", "0"], ["quiet-heron", "0"], ["calm-moth", "1"]])
    expect(within(tendies).getByText("planner")).toBeDefined()

    fireEvent.click(within(tendies).getByRole("button", { name: "Answer" }))
    expect(acts).toEqual([{ kind: "open", tab: { kind: "tendy", id: "tidal-wren", name: "tidal-wren" } }])
  })

  test("a Tendy files whole under its most urgent member: an idle Tendy whose child works stands under Working, its child nested under it, and each dot keeps its own state", () => {
    const resting = sourcesOf([
      [
        { name: "garden.tendies", params: { garden: "billing" } },
        {
          shape: "tendies",
          view: {
            tendies: [
              { id: "lead", name: "lead", role: { label: "Leads", palette: "station-1" }, line: "", age: "1h", state: "idle", machine: null, moves: MOVES, started: [{ id: "busy", name: "busy", role: { label: "Workers", palette: "station-2" }, line: "", age: "2m", state: "working", machine: null, moves: MOVES, started: [] }] },
              { id: "still", name: "still", role: { label: "Workers", palette: "station-2" }, line: "", age: "3h", state: "idle", machine: null, moves: MOVES, started: [] },
            ],
          },
        },
      ],
    ])
    drawn(boardOf(BILLING_TEMPLATE, resting, "Billing rewrite"))
    const tendies = region("tendies")

    expect(within(tendies).getAllByRole("button", { expanded: true }).map((plate) => plate.textContent)).toEqual(["Working2", "Idle1"])
    expect([...tendies.querySelectorAll("[data-tendy]")].map((row) => [row.getAttribute("data-tendy"), row.getAttribute("data-depth"), row.querySelector("[data-state]")?.getAttribute("data-state")])).toEqual([
      ["lead", "0", "resting"],
      ["busy", "1", "working"],
      ["still", "0", "resting"],
    ])
  })

  test("a row's ⋯ is a menu that renames, changes role, gives a new parent, starts over and archives, without opening the row", async () => {
    const { view, acts } = drawn(boardOf(BILLING_TEMPLATE, BILLING_SOURCES, "Billing rewrite"))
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
    await chosen(/^Role/, "planner")
    await chosen(/^Grows in/, "Home")
    await pressed("Start over")
    await pressed("Archive")

    expect(acts).toEqual([
      { kind: "rename", tendy: "quiet-heron" },
      { kind: "move", tendy: "quiet-heron", role: "planner" },
      { kind: "adopt", tendy: "quiet-heron", parent: "home" },
      { kind: "restart", tendy: "quiet-heron" },
      { kind: "archive", tendy: "quiet-heron" },
    ])
  })

  test("each option of an ask is a press with a glyph and its words, and answers that ask", () => {
    const { acts } = drawn(HOME_BOARD)
    const press = within(region("asks")).getByRole("button", { name: "A · 6-digit code" })

    expect(press.querySelector("svg")).not.toBeNull()
    fireEvent.click(press)
    expect(acts).toEqual([{ kind: "answer", ask: "ask-1", option: "A" }])
  })

  test("HTML a Tendy drew is shown in a sandbox that runs no script and loads nothing but its own styles and data images", () => {
    const page: Template = {
      id: "page",
      regions: [{ id: "note", title: "Note", area: { column: 1, row: 1, columns: 6, rows: 1 }, component: "drawn", source: { name: "tendy.drawing", params: { tendy: "tidal-wren", drawing: "note" } } }],
    }
    const html = sourcesOf([[page.regions[0]!.source, { shape: "drawing", view: { by: "tidal-wren", drawing: { kind: "html", html: "<p>Retries back off.</p>" } } }]])
    drawn(boardOf(page, html, "tidal-wren"))
    const frame = within(region("note")).getByTitle("Drawn by tidal-wren") as HTMLIFrameElement

    expect(frame.getAttribute("sandbox")).toBe("")
    expect(frame.getAttribute("srcdoc")).toBe(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank"><p>Retries back off.</p>`,
    )
  })

  test("Escape in the floating Tendy's tray closes the tray and reaches nothing inside it", () => {
    const heard: string[] = []
    const view = render(
      <Conversing.Provider value={(tendy) => <input aria-label="Message" onKeyDown={(event) => { if (event.key === "Escape") heard.push(tendy) }} />}>
        <GardenBoard board={HOME_BOARD} onAct={() => {}} />
      </Conversing.Provider>,
    )

    fireEvent.click(view.getByRole("button", { name: "Talk to Home" }))
    const message = view.getByRole("textbox", { name: "Message" })
    message.focus()
    fireEvent.keyDown(message, { key: "Escape" })

    expect(heard).toEqual([])
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("a long name in the header gives way: it shrinks and truncates with the whole name in its title, and the layout state and New Tendy never shrink", () => {
    const long = "Rewrite the billing service so every endpoint caps its retries per plan and per endpoint alike"
    const header = sourcesOf([
      [
        { name: "garden.tendy", params: { garden: "home" } },
        { shape: "tendy", view: { garden: "home", name: long, palette: "home", role: null, facts: [], said: "", layout: { kind: "changes", count: 1 }, canStart: true } },
      ],
    ])
    drawn(boardOf(HOME_TEMPLATE, { ...HOME_SOURCES, ...header }, "Home"))
    const name = within(region("tendy")).getByRole("heading", { name: long })

    expect(name.getAttribute("title")).toBe(long)
    expect(name.className.split(" ")).toContain("min-w-0")
    expect(name.className.split(" ")).toContain("truncate")
    expect(name.className.split(" ")).not.toContain("flex-none")
    for (const control of ["Lock layout", "New Tendy"]) {
      const press = within(region("tendy")).getByRole("button", { name: control })
      expect(press.closest(".flex-none")).not.toBeNull()
    }
  })

  test("a region removed and then added again under the same id draws once, as the latest proposal draws it, and lists each waiting proposal with its own Drop", () => {
    const readded = { ...HOME_TEMPLATE.regions[3]!, area: { column: 9, row: 3, columns: 4, rows: 1 } }
    const proposals: readonly ProposalView[] = [
      { id: "proposal-1", region: "running", change: "remove", by: "you" },
      { id: "proposal-2", region: "running", change: "add", by: "tidal-wren" },
    ]
    const { acts } = drawn({ ...HOME_BOARD, template: { ...HOME_TEMPLATE, regions: [...HOME_TEMPLATE.regions.slice(0, 3), readded] }, proposals })

    expect(regionIds().filter((id) => id === "running")).toHaveLength(1)
    const proposed = region("running")
    expect(proposed.className).toContain("border-dashed")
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

    fireEvent.click(option("A · 6-digit code"))
    fireEvent.click(option("A · 6-digit code"))
    expect(option("A · 6-digit code").getAttribute("aria-busy")).toBe("true")
    expect(option("B · Show an error").disabled).toBe(true)
    expect(acts).toEqual([{ kind: "answer", ask: "ask-1", option: "A" }])

    await act(async () => {
      refusing.refuse(new Error("That ask was answered or withdrawn."))
    })
    expect(option("A · 6-digit code").getAttribute("aria-busy")).toBeNull()
    expect(option("B · Show an error").disabled).toBe(false)
    view.unmount()
  })

  test("the board's Tendy floats over the bottom right corner with its bubble, taking no room from the board, and opens the chat tray and closes it again", () => {
    const { view, acts } = drawn(HOME_BOARD)
    const talk = view.getByRole("button", { name: "Talk to Home" })
    const floating = document.querySelector("[data-board-tendy]") as HTMLElement

    expect(floating.className).toContain("absolute")
    expect(floating.className).toContain("pointer-events-none")
    expect(talk.className).toContain("pointer-events-auto")

    expect(view.getByText("Three things need you.")).toBeDefined()
    expect(document.querySelector("[data-chat-tray]")).toBeNull()

    fireEvent.click(talk)
    expect(talk.getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector("[data-board] [data-chat-tray]")).not.toBeNull()
    expect(view.queryByText("Three things need you.")).toBeNull()
    expect(document.querySelector('[data-chat-tray] [data-tray-conversation="amber-lion"]')).not.toBeNull()
    expect(acts).toEqual([])

    fireEvent.click(talk)
    expect(document.querySelector("[data-chat-tray]")).toBeNull()
  })

  test("a board with no floating Tendy draws none", () => {
    const { view } = drawn({ ...HOME_BOARD, tendy: null })

    expect(view.queryByRole("button", { name: /^Talk to/ })).toBeNull()
    expect(document.querySelector("[data-board-tendy]")).toBeNull()
  })

  test("when the board's Tendy is not set, its tray offers the Tendies to set, each a press with a glyph", () => {
    const { view, acts } = drawn({ ...HOME_BOARD, tendy: { ...HOME_TENDY, talk: { kind: "choose", tendies: [{ value: "amber-lion", label: "amber-lion" }, { value: "calm-moth", label: "calm-moth" }] } } })

    fireEvent.click(view.getByRole("button", { name: "Talk to Home" }))
    const tray = document.querySelector("[data-chat-tray]") as HTMLElement
    const presses = within(tray).getAllByRole("button")
    expect(presses.map((press) => press.textContent)).toEqual(["amber-lion", "calm-moth"])
    expect(presses.every((press) => press.querySelector("svg") !== null)).toBe(true)
    fireEvent.click(presses[1]!)
    expect(acts).toEqual([{ kind: "home-tendy", tendy: "calm-moth" }])
  })

  test("a proposed region draws dashed with who proposed it, and Keep and Drop each carry a glyph: Keep settles it in place, Drop asks the daemon to drop it", () => {
    const proposals: readonly ProposalView[] = [{ id: "proposal-1", region: "running", change: "add", by: "tidal-wren" }]
    const { view, acts } = drawn({ ...HOME_BOARD, proposals })
    const proposed = region("running")

    expect(proposed.className).toContain("border-dashed")
    expect(region("asks").className).not.toContain("border-dashed")
    expect(proposed.textContent).toContain("Proposed by tidal-wren · adds this")
    const keep = within(proposed).getByRole("button", { name: "Keep" })
    const drop = within(proposed).getByRole("button", { name: "Drop" })
    expect([keep, drop].every((press) => press.querySelector("svg") !== null)).toBe(true)

    fireEvent.click(keep)
    expect(region("running").className).not.toContain("border-dashed")
    expect(within(region("running")).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(region("running").textContent).toContain("Kept · Proposed by tidal-wren")
    expect(acts).toEqual([])

    fireEvent.click(within(region("running")).getByRole("button", { name: "Drop" }))
    expect(acts).toEqual([{ kind: "drop", garden: "home", proposal: "proposal-1" }])
    expect(view.getByRole("heading", { name: "Home" })).toBeDefined()
  })

  test("the header's state slot reads layout locked, or counts the changes beside Discard and Lock layout, each with a glyph", () => {
    const changed = sourcesOf([
      [
        { name: "garden.tendy", params: { garden: "home" } },
        { shape: "tendy", view: { garden: "home", name: "Home", palette: "home", role: null, facts: [], said: "", layout: { kind: "changes", count: 2 }, canStart: false } },
      ],
    ])
    const locked = drawn(HOME_BOARD)
    expect(within(region("tendy")).getByText("layout locked")).toBeDefined()
    expect(within(region("tendy")).queryByRole("button", { name: "Lock layout" })).toBeNull()
    locked.view.unmount()

    const { acts } = drawn(boardOf(HOME_TEMPLATE, { ...HOME_SOURCES, ...changed }, "Home"))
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
