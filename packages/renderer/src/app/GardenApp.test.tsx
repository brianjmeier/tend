import { openMenu } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, within } from "../../test-support/render"

import type { OpenTab } from "../../../gardens/src/index"
import { SAMPLE_BOARDS } from "../../../protocol/test-support/garden-boards"
import type { Region } from "../../../protocol/src/garden-template"
import { createFakeTendClient, type FakeTendClient, type TendBoardSnapshot, type TendClientState, type TendGardensPort } from "../../../protocol/src/client"
import { lockedBoard, type GardenBoard, type Proposal } from "../../../protocol/src/garden-board"
import { NO_PALETTE_HISTORY } from "../../../protocol/src/palette-history"
import type { HomeTendy } from "../../../protocol/src/garden-home"
import { asking, role, snapshotOf, tendy, working, type Conversation, type Planted } from "../../../gardens/test-support/world"
import { preloadBoardCanvas } from "../boards/LazyBoardCanvas"
import type { SessionAsk } from "../../../protocol/src/session-ask"
import type { BoardsRecord } from "../../../boards/src/board-geometry"
import { GardenApp, HOME_OPENING } from "./GardenApp"
import { SpawnTendyDialog } from "./SpawnTendyDialog"

afterEach(cleanup)

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

const NOTE_REGION: Region = { id: "note", title: "Note", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "always-running", source: { name: "garden.running", params: {} } }

const NOTE: Proposal = {
  id: "proposal-1",
  edit: { kind: "add", region: NOTE_REGION },
  by: { kind: "tendy", sessionId: "billing" },
  at: "2026-11-11T10:00:00.000Z",
}

const LOCKED: GardenBoard = lockedBoard(SAMPLE_BOARDS.garden)
const PROPOSED: GardenBoard = { ...LOCKED, proposals: [NOTE] }
const WITH_NOTE: GardenBoard = lockedBoard({ ...SAMPLE_BOARDS.garden, regions: [...SAMPLE_BOARDS.garden.regions, NOTE_REGION] })

const CANVAS_REGION: Region = { id: "canvas", title: null, area: { column: 1, row: 4, columns: 12, rows: 1 }, component: "canvas", source: { name: "garden.canvas", params: {} } }
const WITH_CANVAS: GardenBoard = lockedBoard({ ...SAMPLE_BOARDS.garden, regions: [...SAMPLE_BOARDS.garden.regions, CANVAS_REGION] })

const SHIP_IT = asking("Ship it on Friday?", [["yes", "Yes"], ["monday", "Wait for Monday"]], "request-3")

const ROLES = [role("leads", "Leads", { agent: null, frame: null }), role("workers", "Workers", { agent: "pi", frame: null })]

const billing = (board: GardenBoard, conversation: Conversation | null): Planted =>
  tendy("billing", { name: "Billing rewrite", role: "leads", parent: null, conversation, board, machine: "local", minutes: 5 })

const SPROUT = tendy("sprout", { name: "Add the products test", role: "workers", parent: "billing", conversation: null, board: LOCKED, machine: "local", minutes: 5 })

const gardenOf = (revision: number, tendies: readonly Planted[], homeTendy: HomeTendy): TendBoardSnapshot =>
  snapshotOf({ revision, roles: ROLES, tendies, home: lockedBoard(SAMPLE_BOARDS.home), homeTendy, pins: [] })

const BILLING_IS_HOME: HomeTendy = { kind: "tendy", id: "billing" }

const snapshotWith = (board: GardenBoard, revision: number): TendBoardSnapshot => gardenOf(revision, [billing(board, SHIP_IT)], BILLING_IS_HOME)

const withSprout = (revision: number, homeTendy: HomeTendy): TendBoardSnapshot => gardenOf(revision, [billing(LOCKED, SHIP_IT), SPROUT], homeTendy)

const answered = (revision: number): TendBoardSnapshot => gardenOf(revision, [billing(LOCKED, working(""))], BILLING_IS_HOME)

const withCanvasDrawn = (): TendBoardSnapshot =>
  gardenOf(1, [billing(WITH_CANVAS, { ...SHIP_IT, boards: { plan: { name: "Plan", revision: 1, shapes: [{ id: "intake", kind: "rect", x: 0, y: 0, w: 200, h: 60, text: "Intake" }] } } })], BILLING_IS_HOME)

const ready = (snapshot: TendBoardSnapshot): TendClientState => ({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot })

const BILLING_TAB: OpenTab = { kind: "tendy", id: "billing", name: "Billing rewrite" }

type Call = readonly [string, ...string[]]

const opened = (board: GardenBoard, answers: (client: FakeTendClient, call: Call) => void) => {
  const calls: Call[] = []
  const responses: unknown[] = []
  const held: { client: FakeTendClient | null } = { client: null }
  const record = (call: Call): Promise<void> => {
    calls.push(call)
    answers(held.client!, call)
    return Promise.resolve()
  }
  const gardens: TendGardensPort = {
    start: (tendy) => {
      calls.push(["start", tendy.role, tendy.name, tendy.parent])
      answers(held.client!, ["start", tendy.role, tendy.name, tendy.parent])
      return Promise.resolve({ id: "sprout" })
    },
    adopt: (tendy, parent) => record(["adopt", tendy, parent]),
    setHomeTendy: (tendy) => record(["home-tendy", tendy.kind === "tendy" ? tendy.id : "none"]),
    board: {
      drop: (garden, proposal) => record(["drop", garden, proposal]),
      discard: (garden) => record(["discard", garden]),
      lock: (garden) => record(["lock", garden]),
    },
  }
  const client = createFakeTendClient(ready(snapshotWith(board, 1)), {
    gardens,
    chat: {
      subscribe: () => () => {},
      transcript: () => Promise.reject(new Error("not in this test")),
      programs: () => Promise.reject(new Error("not in this test")),
      prompt: () => Promise.reject(new Error("not in this test")),
      draft: () => Promise.resolve(),
      fork: () => Promise.reject(new Error("not in this test")),
      abort: () => Promise.resolve(),
      withdraw: () => Promise.reject(new Error("not in this test")),
      recall: () => Promise.reject(new Error("not in this test")),
      steer: () => Promise.resolve(),
      respond: async (sessionId, requestId, answer) => {
        responses.push([sessionId, requestId, answer])
      },
      configure: () => Promise.resolve(),
    },
    sessions: {
      move: (id: string, role: string) => record(["move", id, role]),
      restart: (id: string) => record(["restart", id]),
      archive: (id: string) => record(["archive", id]),
      archived: () => Promise.resolve([{ stationId: "workers", id: "retired", callsign: "called-retired", displayName: "Retired idea" }]),
      restore: (id: string) => record(["restore", id]),
      rename: (id: string, identity: { readonly displayName: string; readonly expectedIdentityRevision: number }) => record(["rename", id, identity.displayName, String(identity.expectedIdentityRevision)]),
    } as never,
  })
  held.client = client
  const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)
  return { view, client, calls, responses }
}

const region = (id: string): HTMLElement | null => document.querySelector(`[data-region="${id}"]`)
const unfold = (within: Element) => fireEvent.click(within.querySelector('button[aria-expanded="false"]')!)
const strip = (): HTMLElement => document.querySelector('[data-layout="changes"]') as HTMLElement
const boardTendy = (): HTMLElement => document.querySelector("[data-board-tendy] button") as HTMLElement
const spawnFromTendy = () => {
  fireEvent.click(boardTendy())
  fireEvent.click(within(document.querySelector("[data-chat-tray]") as HTMLElement).getByRole("button", { name: "Spawn a Tendy" }))
}

describe("the garden app on a live snapshot", () => {
  test("opens on Home, drawn from the snapshot, with no station shell", () => {
    const client = createFakeTendClient(ready(snapshotWith(LOCKED, 1)))
    const view = render(<GardenApp client={client} opening={HOME_OPENING} />)

    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Home")
    expect(within(region("tendies")!).getByRole("button", { name: "Open Billing rewrite" })).toBeDefined()
    expect(region("asks")!.textContent).toContain("Ship it on Friday?")
    expect(document.querySelector("[data-station-id], nav, aside")).toBeNull()
    fireEvent.click(within(region("tendies")!).getByRole("button", { name: "Open Billing rewrite" }))
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Billing rewrite")
    expect(document.querySelector('[data-conversation="billing"]')).not.toBeNull()
    view.unmount()
  })

  test("a proposal shows on its region; Keep then Lock layout sends the lock, and the board redraws from the snapshot that follows", async () => {
    const { calls } = opened(PROPOSED, (client, call) => {
      if (call[0] === "lock") client.publish(ready(snapshotWith(WITH_NOTE, 2)))
    })

    expect(within(region("note")!).getByRole("button", { name: "Keep" })).toBeDefined()
    expect(within(strip()).getByText("1 change to this layout")).toBeDefined()
    fireEvent.click(within(region("note")!).getByRole("button", { name: "Keep" }))
    expect(calls).toEqual([])
    await act(async () => {
      fireEvent.click(within(strip()).getByRole("button", { name: "Lock layout" }))
    })

    expect(calls).toEqual([["lock", "billing"]])
    expect(within(region("note")!).queryByRole("button", { name: "Keep" })).toBeNull()
    expect(within(region("note")!).queryByRole("button", { name: "Drop" })).toBeNull()
    expect(document.querySelector("[data-layout]")).toBeNull()
  })

  test("Discard sends the discard, and the board is as it was before the proposal", async () => {
    const { calls } = opened(PROPOSED, (client, call) => {
      if (call[0] === "discard") client.publish(ready(snapshotWith(LOCKED, 2)))
    })

    await act(async () => {
      fireEvent.click(within(strip()).getByRole("button", { name: "Discard" }))
    })

    expect(calls).toEqual([["discard", "billing"]])
    expect(region("note")).toBeNull()
    expect([...document.querySelectorAll("[data-region]")].map((each) => each.getAttribute("data-region"))).toEqual(SAMPLE_BOARDS.garden.regions.map((each) => each.id))
    expect(document.querySelector("[data-layout]")).toBeNull()
  })

  test("Drop sends the drop for that proposal alone", async () => {
    const { calls } = opened(PROPOSED, () => {})

    await act(async () => {
      fireEvent.click(within(region("note")!).getByRole("button", { name: "Drop" }))
    })

    expect(calls).toEqual([["drop", "billing", "proposal-1"]])
  })

  test("Spawn a Tendy in a Tendy's garden offers every role with an agent, starts the Tendy under it for what it is for, and opens the new Tendy's tab", async () => {
    const { view, calls } = opened(LOCKED, (client, call) => {
      if (call[0] === "start") client.publish(ready(withSprout(2, BILLING_IS_HOME)))
    })

    spawnFromTendy()
    const dialog = view.getByRole("dialog", { name: "Spawn a Tendy in Billing rewrite" })
    expect(within(dialog).getByRole("button", { name: "Workers" })).toBeDefined()
    expect((within(dialog).getByRole("button", { name: /^Spawn/ }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
    expect(within(dialog).getAllByRole("button").every((press) => press.querySelector("svg") !== null)).toBe(true)
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: /^Spawn/ }))
    })

    expect(calls).toEqual([["start", "workers", "Add the products test", "billing"]])
    expect(view.queryByRole("dialog")).toBeNull()
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Add the products test")
    expect(region("tendy")!.textContent).toContain("in Billing rewrite")
  })

  test("the tab strip's + starts a Tendy in the garden on screen: on Home it offers every role a Tendy can be started in, under Home", async () => {
    const { view, calls } = opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)

    fireEvent.click(within(view.getByRole("tablist")).getByRole("button", { name: "Spawn a Tendy" }))
    const dialog = view.getByRole("dialog", { name: "Spawn a Tendy in Home" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Workers" }))
    expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Workers"])
    fireEvent.input(within(dialog).getByRole("textbox", { name: "What it is for" }), { target: { value: "Tidy the README" } })
    await act(async () => {
      fireEvent.keyDown(within(dialog).getByRole("textbox", { name: "What it is for" }), { key: "Enter", metaKey: true })
    })
    expect(calls).toEqual([["start", "workers", "Tidy the README", "home"]])
  })

  test("a row's menu acts on the Tendy through the daemon's own verbs, and Rename asks for the new name first", async () => {
    const { view, calls } = opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)
    unfold(region("tendies")!)
    const row = () => region("tendies")!.querySelector('[data-tendy="billing"]') as HTMLElement
    const pressed = async (verb: string) => {
      await act(async () => {
        openMenu(within(row()).getByRole("button", { name: "More" }))
        await frame()
      })
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: verb }))
        await frame()
      })
    }

    await pressed("Rename")
    const dialog = view.getByRole("dialog", { name: "Rename session" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Session name" }), { target: { value: "Billing, take two" } })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    })
    await pressed("Start over")
    await pressed("Archive")
    await act(async () => {
      openMenu(within(row()).getByRole("button", { name: "More" }))
      await frame()
    })
    await act(async () => {
      fireEvent.mouseDown(view.getByRole("menuitem", { name: /^Role/ }), { button: 0 })
      await frame()
      await frame()
    })
    await act(async () => {
      fireEvent.click(view.getByRole("menuitemradio", { name: "Workers" }))
      await frame()
    })

    expect(calls).toEqual([
      ["rename", "billing", "Billing, take two", "0"],
      ["restart", "billing"],
      ["archive", "billing"],
      ["move", "billing", "workers"],
    ])
    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("⌘K opens the command palette: it finds a Tendy's garden by name and opens it, ⌘K again closes it, and the jump box opens it to start a Tendy in the garden on screen", async () => {
    const { view } = opened(LOCKED, () => {})
    const rows = () => [...document.querySelectorAll('[data-palette] [role="option"]')].map((row) => row.textContent)

    fireEvent.click(document.querySelector('[role="tab"]')!)
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(rows()).toEqual(["Spawn a Tendyin Home", "ArchiveRestore or delete what was archived", "Home1 Tendy", "Billing rewriteLeads · in Home"])
    fireEvent.input(view.getByRole("combobox"), { target: { value: "billing" } })
    expect(rows()).toEqual(["Billing rewriteLeads · in Home"])
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" })
    expect(document.querySelector("[data-palette]")).toBeNull()
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Billing rewrite")

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(document.querySelector("[data-palette]")).not.toBeNull()
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(document.querySelector("[data-palette]")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: /Jump to a garden or a Tendy/ }))
    fireEvent.click(document.querySelector('[data-palette] [role="option"]')!)
    expect(document.querySelector("[data-palette]")).toBeNull()
    expect(view.getByRole("dialog", { name: "Spawn a Tendy in Billing rewrite" })).toBeDefined()
  })

  test("⌘K puts what was run before first, and restores an archived Tendy and opens it", async () => {
    const { view, calls } = opened(LOCKED, () => {})
    const rows = () => [...document.querySelectorAll('[data-palette] [role="option"]')].map((row) => row.textContent)
    const openPalette = async () => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true })
      await act(frame)
    }

    await openPalette()
    fireEvent.input(view.getByRole("combobox"), { target: { value: "billing" } })
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" })
    await act(frame)

    await openPalette()
    expect(rows()).toEqual(["Billing rewriteLeads · in Home", "Spawn a Tendyin Billing rewrite", "ArchiveRestore or delete what was archived", "Home1 Tendy"])

    fireEvent.input(view.getByRole("combobox"), { target: { value: "retired" } })
    expect(rows()).toEqual(["Retired ideaArchived · restore and open"])
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" })
    await act(frame)

    expect(calls).toEqual([["restore", "retired"]])
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Retired idea")
  })

  test("⌘K opens the archive in a tab; it lists what was archived, and Restore brings a Tendy back and opens it", async () => {
    const { view, calls } = opened(LOCKED, () => {})

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    await act(frame)
    fireEvent.input(view.getByRole("combobox"), { target: { value: "> archive" } })
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" })
    await act(frame)

    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Archive")
    const row = document.querySelector('[data-archive-row="session:retired"]') as HTMLElement
    expect(row.textContent).toContain("Retired idea")
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Restore" }))
    })
    await act(frame)

    expect(calls).toEqual([["restore", "retired"]])
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Retired idea")
  })

  test("a machine whose checks are off says so above the board, and its press turns them back on", async () => {
    const calls: (readonly [string, string])[] = []
    const safe = snapshotWith(LOCKED, 1)
    const client = createFakeTendClient(
      ready({ ...safe, stations: safe.stations.map((station) => (station.id === "workers" ? { ...station, checker: { offSince: "2026-11-11T09:10:00.000Z" } } : station)) }),
      {
        switchChecks: async (stationId, checks) => {
          calls.push([stationId, checks])
        },
      },
    )
    const view = render(<GardenApp client={client} opening={HOME_OPENING} />)

    expect(document.querySelector('[data-checks-off="workers"]')!.textContent).toContain("Workers is off")
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Turn Workers back on" }))
    })
    expect(calls).toEqual([["workers", "on"]])

    await act(async () => {
      client.publish(ready(safe))
    })
    expect(document.querySelector("[data-checks-off]")).toBeNull()
    view.unmount()
  })

  test("a canvas region on a Tendy's board draws that Tendy's canvas with what is on it", async () => {
    await preloadBoardCanvas()
    const client = createFakeTendClient(ready(withCanvasDrawn()))
    const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)
    await act(frame)

    expect(region("canvas")!.querySelector('[data-canvas="billing"] [data-shape="intake"]')).not.toBeNull()
    view.unmount()
  })

  test("an answered ask stays until the snapshot drops it, then leaves Needs you and the Tendy leaves the Needs you plate", async () => {
    const { client, responses } = opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)

    await act(async () => {
      fireEvent.click(within(region("asks")!).getByRole("button", { name: "A · Yes" }))
    })
    expect(responses).toEqual([["billing", "request-3", { kind: "choice", value: "yes" }]])
    expect(region("asks")!.textContent).toContain("Ship it on Friday?")

    await act(async () => {
      client.publish(ready(answered(2)))
    })
    expect(region("asks")!.textContent).not.toContain("Ship it on Friday?")
    expect(within(region("tendies")!).queryByRole("button", { name: /^Needs you/ })).toBeNull()
  })

  test("a Tend ask is listed in Needs you; its option answers it through answerAsk, and Open on an ask about a thing opens its Tendy's canvas on that board, focused there, with the ask beside it", async () => {
    await preloadBoardCanvas()
    const boards = {
      notes: { name: "Notes", revision: 1, shapes: [{ id: "scratch", kind: "rect", x: 0, y: 0, w: 200, h: 60, text: "Scratch" }] },
      plan: { name: "Plan", revision: 1, shapes: [{ id: "intake", kind: "rect", x: 0, y: 0, w: 200, h: 60, text: "Intake" }] },
    } satisfies BoardsRecord
    const snapshot = gardenOf(1, [billing(WITH_CANVAS, { ...working("Planning"), boards })], BILLING_IS_HOME)
    const ask: SessionAsk = {
      id: "ask:intake",
      askedAt: "2026-11-11T10:00:00.000Z",
      raisedBy: { kind: "agent" },
      context: "Planning intake",
      questions: [{ question: "Split intake in two?", options: [{ label: "Split", consequence: "" }, { label: "Keep one", consequence: "" }], answer: { kind: "words" } }],
      wait: { waits: true },
      answer: null,
      about: { board: "plan", shape: "intake", element: null },
    }
    const answered: unknown[] = []
    const base = createFakeTendClient(ready(snapshot))
    const client = createFakeTendClient(ready(snapshot), {
      sessions: {
        ...base.sessions,
        openAsks: async () => ({ hosts: [{ machine: "local", local: true, sessions: [{ id: "billing", displayName: "Billing rewrite", stationId: "leads", stationTitle: "Leads", asks: [ask] }] }], unreachable: [] }),
        answerAsk: async (id, input) => {
          answered.push([id, input])
        },
      },
    })
    render(<GardenApp client={client} opening={HOME_OPENING} />)
    await act(frame)

    const card = () => region("asks")!.querySelector("[data-ask]") as HTMLElement
    expect(card().textContent).toContain("Split intake in two?")
    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "A · Split" }))
    })
    expect(answered).toEqual([["billing", { ask: "ask:intake", values: ["Split"], source: { kind: "verb" } }]])

    await act(async () => {
      fireEvent.click(within(card()).getByRole("button", { name: "Open Billing rewrite" }))
    })
    await act(frame)
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Billing rewrite")
    const canvas = region("canvas")!
    expect(within(canvas).getByRole("img", { name: "Plan" })).toBeDefined()
    expect(canvas.querySelector('[data-board-focus="shape"]')).not.toBeNull()
    expect(canvas.querySelector("[data-board-note]")!.textContent).toContain("Split intake in two?")
  })

  test("Needs you waits for Tend's questions before it says nothing waits, says when they could not be read, and Retry reads them again", async () => {
    const reads: string[] = []
    const base = createFakeTendClient(ready(answered(1)))
    const pending: { release: () => void } = { release: () => {} }
    const client = createFakeTendClient(ready(answered(1)), {
      sessions: {
        ...base.sessions,
        openAsks: async () => {
          reads.push("read")
          if (reads.length > 1) return { hosts: [], unreachable: [] }
          await new Promise<void>((resolve) => { pending.release = resolve })
          throw new Error("the daemon did not answer")
        },
      },
    })
    render(<GardenApp client={client} opening={HOME_OPENING} />)
    await act(frame)
    expect(region("asks")!.textContent).not.toContain("Nothing waits on you.")

    await act(async () => pending.release())
    await act(frame)
    expect(region("asks")!.textContent).toContain("Tend's questions could not be read: the daemon did not answer")
    expect(region("asks")!.textContent).not.toContain("Nothing waits on you.")

    await act(async () => {
      fireEvent.click(within(region("asks")!).getByRole("button", { name: "Retry" }))
    })
    await act(frame)
    expect(reads).toEqual(["read", "read"])
    expect(region("asks")!.textContent).toContain("Nothing waits on you.")
    expect(region("asks")!.textContent).not.toContain("could not be read")
  })

  test("a press on an asking Tendy's row opens its garden, where its conversation holds the question", () => {
    const client = createFakeTendClient(ready(snapshotWith(LOCKED, 1)))
    render(<GardenApp client={client} opening={HOME_OPENING} />)

    fireEvent.click(region("tendies")!.querySelector('[data-tendy-mark="billing"]')!)
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe("Billing rewrite")
    expect(document.querySelector('[data-conversation="billing"]')).not.toBeNull()
  })

  test("an option pressed on an ask answers the Tendy's request with the option's exact value", async () => {
    const { responses } = opened(LOCKED, () => {})

    await act(async () => {
      fireEvent.click(within(region("asks")!).getByRole("button", { name: "B · Wait for Monday" }))
    })
    expect(responses).toEqual([["billing", "request-3", { kind: "choice", value: "monday" }]])
  })

  test("Home's floating Tendy opens on Home's Tendy's conversation", () => {
    opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)

    fireEvent.click(document.querySelector('[aria-label="Talk to Billing rewrite"]')!)
    const talking = document.querySelector('[data-chat-tray] [data-tray-conversation="billing"]')
    expect(talking).not.toBeNull()
    expect(talking!.childElementCount).toBeGreaterThan(0)
  })

  test("the canvas takes its keys only while focus is in its pane or on nothing: a key pressed on a board button reaches the button alone", async () => {
    await preloadBoardCanvas()
    const client = createFakeTendClient(ready(withCanvasDrawn()))
    const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)
    await act(frame)
    const pressedTool = () => region("canvas")!.querySelector('button[aria-pressed="true"]')?.getAttribute("aria-label")
    expect(pressedTool()).toBe("Select")
    const newTendy = boardTendy()

    await act(async () => {
      newTendy.focus()
    })
    fireEvent.keyDown(newTendy, { key: "r" })
    await act(frame)
    expect(pressedTool()).toBe("Select")

    await act(async () => {
      newTendy.blur()
    })
    fireEvent.keyDown(document.body, { key: "r" })
    await act(frame)
    expect(pressedTool()).toBe("Rectangle")
    view.unmount()
  })

  test("the Spawn a Tendy dialog closes when the garden it was opened for leaves, and stays closed when it comes back", async () => {
    const { view, client, calls } = opened(LOCKED, () => {})

    spawnFromTendy()
    expect(view.getByRole("dialog", { name: "Spawn a Tendy in Billing rewrite" })).toBeDefined()
    await act(async () => {
      client.publish(ready(gardenOf(2, [], BILLING_IS_HOME)))
    })
    expect(view.queryByRole("dialog")).toBeNull()
    await act(async () => {
      client.publish(ready(snapshotWith(LOCKED, 3)))
    })
    expect(view.queryByRole("dialog")).toBeNull()
    expect(calls).toEqual([])
  })

  test("⌘K's Spawn a Tendy clears the refusal strip, as the Tendy's Spawn a Tendy does", async () => {
    const state = ready(snapshotWith(LOCKED, 1))
    const reads: string[] = []
    const read = async () => {
      reads.push("read")
      if (reads.length === 1) throw new Error("What was run before could not be read.")
      return NO_PALETTE_HISTORY
    }
    const client = createFakeTendClient(state, { paletteHistory: { read, record: async () => {} } })
    const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    await act(frame)
    expect(document.querySelector("[data-board-refusal]")!.textContent).toContain("What was run before could not be read.")
    fireEvent.input(view.getByRole("combobox"), { target: { value: "> new" } })
    fireEvent.keyDown(view.getByRole("combobox"), { key: "Enter" })
    await act(frame)

    expect(view.getByRole("dialog", { name: "Spawn a Tendy in Billing rewrite" })).toBeDefined()
    expect(document.querySelector("[data-board-refusal]")).toBeNull()
    view.unmount()
  })

  test("⌘K lists what every machine archived", async () => {
    const state = ready(snapshotWith(LOCKED, 1))
    const here = { stationId: "workers", id: "retired", callsign: "called-retired", displayName: "Retired idea" }
    const far = { stationId: "workers", id: "far-retired", callsign: "called-far", displayName: "Retired far away" }
    const client = createFakeTendClient(state, {
      sessions: { ...createFakeTendClient(state).sessions, archived: async () => [here], archiveListing: async () => ({ sessions: [here, far], unreachable: [] }) },
    })
    const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    await act(frame)
    fireEvent.input(view.getByRole("combobox"), { target: { value: "retir" } })
    expect([...document.querySelectorAll('[data-palette] [role="option"]')].map((row) => row.textContent)).toEqual(["Retired ideaArchived · restore and open", "Retired far awayArchived · restore and open"])
    view.unmount()
  })

  test("⌘K stays quiet when what was archived cannot be read", async () => {
    const state = ready(snapshotWith(LOCKED, 1))
    const client = createFakeTendClient(state, { sessions: { ...createFakeTendClient(state).sessions, archived: () => Promise.reject(new Error("The archive could not be read.")) } })
    const view = render(<GardenApp client={client} opening={{ open: [BILLING_TAB], active: BILLING_TAB }} />)

    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    await act(frame)
    expect(document.querySelector("[data-palette]")).not.toBeNull()
    expect(document.querySelector("[data-board-refusal]")).toBeNull()
    view.unmount()
  })

  test("⌘K jumps from the garden on screen, wherever focus is", () => {
    opened(LOCKED, () => {})
    const rows = () => [...document.querySelectorAll('[data-palette] [role="option"]')].map((row) => row.textContent)

    fireEvent.keyDown(document.body, { key: "k" })
    expect(document.querySelector("[data-palette]")).toBeNull()
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(rows()[0]).toBe("Spawn a Tendyin Billing rewrite")
  })

  test("⌘K from a tab whose Tendy has left acts on Home", async () => {
    const { client } = opened(LOCKED, () => {})
    const rows = () => [...document.querySelectorAll('[data-palette] [role="option"]')].map((row) => row.textContent)

    await act(async () => {
      client.publish(ready(gardenOf(2, [], BILLING_IS_HOME)))
    })
    expect(document.querySelector('[role="tabpanel"]')!.textContent).toContain("Billing rewrite is no longer here.")
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })
    expect(rows()[0]).toBe("Spawn a Tendyin Home")
  })

  test("⌘K holds still while it repeats, once another handler took it, and while a modal dialog is open; the jump palette's own dialog still takes it", () => {
    opened(LOCKED, () => {})
    const press = (more: Record<string, unknown>) => fireEvent.keyDown(document.body, { key: "k", metaKey: true, ...more })
    const taken = (event: KeyboardEvent) => event.preventDefault()
    const jumped = () => document.querySelector('[data-palette] [role="option"]') !== null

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
      expect(jumped()).toBe(false)

      palette.setAttribute("data-palette", "")
      document.body.appendChild(palette).appendChild(modal)
      press({})
      expect(jumped()).toBe(true)
    } finally {
      modal.remove()
      palette.remove()
    }
  })

  test("⌘K holds still while the Spawn a Tendy dialog is open", () => {
    const { view } = opened(LOCKED, () => {})

    spawnFromTendy()
    fireEvent.keyDown(document.body, { key: "k", metaKey: true })

    expect(document.querySelector("[data-palette]")).toBeNull()
    expect(view.getByRole("dialog", { name: "Spawn a Tendy in Billing rewrite" })).toBeDefined()
  })

  test("when Home's Tendy changes under an open tray, the tray's conversation starts afresh for the new Tendy", async () => {
    const { client } = opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)
    fireEvent.click(document.querySelector('[aria-label="Talk to Billing rewrite"]')!)
    const before = document.querySelector("[data-chat-tray] [data-session-surface]")
    expect(before?.getAttribute("data-session-surface")).toBe("billing")

    await act(async () => {
      client.publish(ready(withSprout(2, { kind: "tendy", id: "sprout" })))
    })
    const after = document.querySelector("[data-chat-tray] [data-session-surface]")

    expect(after?.getAttribute("data-session-surface")).toBe("sprout")
    expect(after).not.toBe(before)
  })

  test("Rename keeps the name the person saw: a rename landing while the dialog is open is checked against it, and a Tendy that leaves takes the dialog with it", async () => {
    const { view, client, calls } = opened(LOCKED, () => {})
    fireEvent.click(document.querySelector('[role="tab"]')!)
    unfold(region("tendies")!)
    const rename = async () => {
      await act(async () => {
        openMenu(within(region("tendies")!.querySelector('[data-tendy="billing"]') as HTMLElement).getByRole("button", { name: "More" }))
        await frame()
      })
      await act(async () => {
        fireEvent.click(view.getByRole("menuitem", { name: "Rename" }))
        await frame()
      })
    }
    const renamedTo = (snapshot: TendBoardSnapshot, displayName: string): TendBoardSnapshot => ({
      ...snapshot,
      stations: snapshot.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => ({ ...session, displayName, identityRevision: 1 })) })),
    })

    await rename()
    await act(async () => {
      client.publish(ready(renamedTo(snapshotWith(LOCKED, 2), "Billing v2")))
    })
    const dialog = view.getByRole("dialog", { name: "Rename session" })
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Session name" }), { target: { value: "Billing, take two" } })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
    })
    expect(calls).toEqual([["rename", "billing", "Billing, take two", "0"]])

    await rename()
    await act(async () => {
      client.publish(ready(gardenOf(3, [], BILLING_IS_HOME)))
    })
    expect(view.queryByRole("dialog", { name: "Rename session" })).toBeNull()
    await act(async () => {
      client.publish(ready(snapshotWith(LOCKED, 4)))
    })
    expect(view.queryByRole("dialog", { name: "Rename session" })).toBeNull()
  })

  test("Spawn a Tendy falls back to the first role offered when the role it had leaves the offer", async () => {
    const roles = (...offered: readonly string[]) => offered.map((value) => ({ value, label: value }))
    const started: string[] = []
    const dialog = (offered: readonly { readonly value: string; readonly label: string }[]) => (
      <SpawnTendyDialog
        garden="Home"
        roles={offered}
        onStart={async (role) => {
          started.push(role)
        }}
        onCancel={() => {}}
      />
    )
    const view = render(dialog(roles("Reviewers", "Workers")))
    view.rerender(dialog(roles("Workers")))
    const shown = view.getByRole("dialog", { name: "Spawn a Tendy in Home" })

    expect(within(shown).getByRole("button", { name: "Workers" })).toBeDefined()
    fireEvent.input(within(shown).getByRole("textbox", { name: "What it is for" }), { target: { value: "Tidy the README" } })
    await act(async () => {
      fireEvent.click(within(shown).getByRole("button", { name: /^Spawn/ }))
    })
    expect(started).toEqual(["Workers"])
  })

  test("with no Tendy set for Home, Home's floating Tendy offers the Tendies on the board, and the one pressed becomes Home's Tendy", async () => {
    const { client, calls } = opened(LOCKED, () => {})
    await act(async () => {
      client.publish(ready(gardenOf(2, [billing(LOCKED, SHIP_IT)], { kind: "none" })))
    })
    fireEvent.click(document.querySelector('[role="tab"]')!)

    fireEvent.click(document.querySelector('[aria-label="Talk to Home"]')!)
    await act(async () => {
      fireEvent.click(within(document.querySelector("[data-chat-tray]") as HTMLElement).getByRole("button", { name: "Billing rewrite" }))
    })
    expect(calls).toEqual([["home-tendy", "billing"]])
  })
})
