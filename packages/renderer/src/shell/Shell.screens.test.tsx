
import "../../test-support/test-dom"
import { setScreenWidth } from "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within, type RenderResult } from "../../test-support/render"

import { TendApp } from "../app/App"
import { readBoardPreferences, reloadBoardPreferences } from "../boards/board-preferences"
import {
  createFakeTendClient,
  type TendAttachmentPort,
  type TendBoardStation,
  type TendBoardSession,
  type TendChatPort,
  type TendClientState,
  type TendSessionVerbsPort,
} from "../../../protocol/src/client"
import { installMachineFileLinkPort } from "../platform/machine-file-links"
import { standKit } from "../../../kit/test-support/render-on-clock"

afterEach(cleanup)
afterEach(() => {
  installMachineFileLinkPort()
  window.localStorage.clear()
  reloadBoardPreferences()
  setScreenWidth(1440)
  delete document.documentElement.dataset.shell
})

const session = (id: string, displayName: string): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: true,
  machine: "dev-brian",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
})

const station = (id: string, title: string, sessions: readonly TendBoardSession[] = []): TendBoardStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})

const world = (): TendClientState => ({
  status: "ready",
  settings: { appearance: "light", stationsDirectory: "/Users/sample/.config/tend/stations" },
  snapshot: {
    revision: 1,
    stations: [station("workers", "Workers", [session("w1", "Extract Sprint"), session("w2", "Assess Deadline")]), station("planner", "Planner")],
    machinePins: [{ stationId: "workers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "dev-brian" }],
  },
})

const leftAs = (workspace: unknown) => {
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace }))
  reloadBoardPreferences()
}

const wordsChat = (text: string): TendChatPort => ({
  subscribe: (_sessionId, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: {
          epoch: 1,
          revision: 1,
          status: "idle",
          draft: "",
          model: { name: "Kimi K3" },
          thinkingLevel: "high",
          items: [{ item: { role: "agent", parts: [{ kind: "text", text }] } }],
        },
      })
    })
    return () => {}
  },
  transcript: async () => ({}),
  draft: async () => {},
  prompt: async () => ({ turn: "started" }),
  fork: async () => ({ cancelled: false, text: "", id: "forked-session" }),
  abort: async () => {},
  withdraw: async () => ({ withdrawn: [] }), recall: async () => ({ stopping: false, withdrawn: [] }), steer: async () => {},
  respond: async () => {},
  configure: async () => {},
  programs: async () => ({ currentProgram: "", programs: [] }),
})

const mount = () => render(standKit(<TendApp client={createFakeTendClient(world())} />, { tipDelay: 0 }))
const movingSessions = (moved: [string, string][]): TendSessionVerbsPort => ({
  revive: async () => {},
  restart: async () => {},
  move: async (id, stationId) => {
    moved.push([id, stationId])
  },
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  pin: async () => {},
  unpin: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => ({ hosts: [], unreachable: [] }),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  archivedSince: async () => ({ sessions: [] }),
})
const tap = (element: Element) => {
  fireEvent.pointerDown(element, { pointerType: "touch", isPrimary: true })
  fireEvent.click(element)
}
const sheet = () => document.querySelector("[data-menu-sheet]") as HTMLElement | null
const home = (view: RenderResult) => view.container.querySelector("[data-phone-home]")
const header = (view: RenderResult) => view.container.querySelector("[role='tabpanel']:not([hidden]) [data-page-header]") as HTMLElement
const back = (view: RenderResult) => within(header(view)).getByRole("button", { name: "Back" })
const forward = (view: RenderResult) => within(header(view)).getByRole("button", { name: "Forward" })
const rowOf = (view: RenderResult, name: string) => view.getAllByRole("button", { name: new RegExp(`^${name}( |$)`) })[0]!

const tipTexts = () => [...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent)
const hover = async (element: Element) => {
  await act(async () => {
    fireEvent.pointerEnter(element, { pointerType: "mouse" })
    fireEvent.mouseEnter(element)
    fireEvent.mouseMove(element)
  })
}

describe("the phone (390px)", () => {
  test("Home is the sidebar as a screen; a row opens the page under its bar with ‹ ›; ‹ walks back and lands on Home", async () => {
    setScreenWidth(390)
    const view = mount()
    expect(home(view)).not.toBeNull()
    expect(view.container.querySelector("[data-pane-path]")).toBeNull()
    expect(rowOf(view, "Extract Sprint").className).toContain("h-11")
    expect(view.getByRole("button", { name: "Archive" })).toBeDefined()

    fireEvent.click(rowOf(view, "Extract Sprint"))
    expect(home(view)).toBeNull()
    expect(view.container.querySelector("[data-pane-strip]")).toBeNull()
    expect(header(view).textContent).toContain("Extract Sprint")
    await hover(back(view))
    expect(tipTexts()).toContain("Home · ⌘[")
    expect((forward(view) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(back(view))
    expect(home(view)).not.toBeNull()
    fireEvent.click(rowOf(view, "Assess Deadline"))
    await hover(back(view))
    expect(tipTexts()).toContain("Home · ⌘[")
    fireEvent.click(back(view))
    expect(home(view)).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Jump to…" }))
    expect(view.container.querySelector("[data-home-page]")).not.toBeNull()
    expect(view.getByRole("combobox", { name: "Jump to" })).toBeDefined()
  })

  test("a file link on the phone says where it opens, naming the pin's holder rather than its declaration", async () => {
    setScreenWidth(390)
    installMachineFileLinkPort()
    const base = world()
    const client = createFakeTendClient(
      {
        ...base,
        snapshot: {
          ...base.snapshot!,
          stations: [station("workers", "Workers", [{ ...session("w1", "Extract Sprint"), machine: "brian@10.0.0.7" }])],
          machinePins: [{ stationId: "workers", machineId: "dev-brian", isThisMachine: false, pinned: "dev-brian", declared: "local" }],
        },
      },
      { chat: wordsChat("[worker](/home/brian/tend/src/worker.ts:42)") },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(rowOf(view, "Extract Sprint"))
    const link = await view.findByRole("link", { name: "worker" })
    expect(link.hasAttribute("data-file-link")).toBe(true)
    expect(link.className).toContain("font-mono")
    expect(fireEvent.click(link)).toBe(false)
    await waitFor(() =>
      expect(view.getByText("Opens on dev-brian from the desktop")).toBeDefined(),
    )
  })

  test("the phone's Home with no station says so, and its one press lands on Settings › Stations, where the shipped builder is offered as a copy (TDA-04, CB-01)", () => {
    setScreenWidth(390)
    const state = world()
    const view = render(<TendApp client={createFakeTendClient({ ...state, snapshot: { ...state.snapshot!, stations: [], machinePins: [] } })} />)
    const screen = home(view) as HTMLElement
    expect(screen).not.toBeNull()
    expect(within(screen).getByText("No stations yet")).toBeDefined()
    expect(within(screen).getByRole("button", { name: "Settings" })).toBeDefined()
    fireEvent.click(within(screen).getByRole("button", { name: "New station…" }))
    expect(home(view)).toBeNull()
    expect(readBoardPreferences().workspace?.active).toBe("p:settings/stations")
    const offer = view.container.querySelector("[data-new-station='absent']") as HTMLElement
    expect(within(offer).getByRole("combobox", { name: "Shipped template" })).toBeDefined()
    const press = within(offer).getByRole("button", { name: "New station…" }) as HTMLButtonElement
    expect(press.disabled).toBe(true)
    expect(press.className).toContain("h-9")
    fireEvent.click(back(view))
    expect(home(view)).not.toBeNull()
  })

  test("the phone's first connect is the Home's bar with the M leaf and one 'Opening Tend…' under it — never an empty Home, never a second bar (UX-10, TDA-26, Loaders row 02)", () => {
    setScreenWidth(390)
    const client = createFakeTendClient({ status: "connecting" })
    const view = render(<TendApp client={client} />)
    expect(view.getAllByRole("status")).toHaveLength(1)
    expect(view.getByRole("status").textContent).toBe("Opening Tend…")
    expect(home(view)).not.toBeNull()
    expect(view.getAllByRole("button", { name: "Home" })).toHaveLength(1)
    expect(view.queryByRole("button", { name: "Inbox" })).toBeNull()
    const wait = view.container.querySelector("[data-opening='phone']") as HTMLElement
    expect(wait).not.toBeNull()
    expect(wait.querySelector("[data-loader]")?.getAttribute("data-loader")).toBe("md")
    expect(view.container.querySelector("[data-opening='']")).toBeNull()
    expect(view.container.querySelector("[data-phone-home-empty]")).toBeNull()
    client.publish(world())
    return waitFor(() => {
      expect(home(view)).not.toBeNull()
      expect(view.queryByText("Opening Tend…")).toBeNull()
      expect(view.container.querySelector("[data-opening]")).toBeNull()
    })
  })

  test("a sidebar frame row waits with the S leaf in amber beside its word, in its 28px row (Loaders rows 05/16)", () => {
    setScreenWidth(1440)
    const provisioning = { ...world(), snapshot: { ...world().snapshot!, stations: [{ ...station("remote", "Remote"), frame: { kind: "provisioning" as const, detail: "Uploading the Tend daemon to dev-brian…" } }] } }
    const view = render(<TendApp client={createFakeTendClient(provisioning)} />)
    const row = view.container.querySelector("[data-sidebar-section='remote'] [role='status']") as HTMLElement
    expect(row).not.toBeNull()
    expect(row.className).toContain("h-7")
    const leaf = row.querySelector("[data-busy] [data-loader]") as HTMLElement
    expect(leaf.getAttribute("data-loader")).toBe("sm")
    expect(leaf.parentElement?.className).toContain("text-amber")
    expect(row.textContent).toContain("Provisioning")
  })

  test("the desktop's first connect keeps the full-page L wait (Loaders row 01)", () => {
    setScreenWidth(1440)
    const client = createFakeTendClient({ status: "connecting" })
    const view = render(<TendApp client={client} />)
    expect(view.getAllByRole("status")).toHaveLength(1)
    const wait = view.container.querySelector("[data-opening='']") as HTMLElement
    expect(wait.querySelector("[data-loader]")?.getAttribute("data-loader")).toBe("lg")
  })

  test("every open is in place: no split press, one pane, and the pane's ⋯ is a sheet", () => {
    setScreenWidth(390)
    const view = mount()
    fireEvent.click(rowOf(view, "Extract Sprint"))
    fireEvent.click(back(view))
    fireEvent.click(rowOf(view, "Assess Deadline"))
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind).toBe("tile")
    expect(view.queryByRole("button", { name: "Split right" })).toBeNull()
    fireEvent.click(within(header(view)).getByRole("button", { name: "More" }))
    expect(document.querySelector("[data-menu-sheet]")).not.toBeNull()
  })

  test("the pane's ⋯ → Move to… lists the other stations in the sheet, and a tap on one sends the move (UX-20)", async () => {
    setScreenWidth(390)
    const moved: [string, string][] = []
    const view = render(<TendApp client={createFakeTendClient(world(), { sessions: movingSessions(moved) })} />)
    fireEvent.click(rowOf(view, "Extract Sprint"))
    const more = within(header(view)).getByRole("button", { name: "More" })
    tap(more)
    expect(sheet()).not.toBeNull()
    expect(within(sheet()!).getByRole("menuitem", { name: "Move to…" })).toBeDefined()
    expect(within(sheet()!).queryByText("· Move to…")).toBeNull()

    tap(within(sheet()!).getByRole("menuitem", { name: "Move to…" }))
    expect(sheet()).not.toBeNull()
    expect(within(sheet()!).getByText("· Move to…")).toBeDefined()
    expect(within(sheet()!).getByRole("menuitem", { name: "Planner" })).toBeDefined()
    expect(document.activeElement).toBe(within(sheet()!).getByRole("menuitem", { name: "Planner" }))
    expect(within(sheet()!).queryByRole("menuitem", { name: "Workers" })).toBeNull()
    expect(within(sheet()!).queryByRole("menuitem", { name: "Move to…" })).toBeNull()

    tap(within(sheet()!).getByRole("menuitem", { name: "Planner" }))
    await waitFor(() => expect(moved).toEqual([["w1", "planner"]]))
    expect(sheet()).toBeNull()
  })

  test("the pane's ⋯ → Move to… with no other station says so in the sheet (UX-20)", () => {
    setScreenWidth(390)
    const state = world()
    const alone: TendClientState = {
      ...state,
      snapshot: { ...state.snapshot!, stations: [station("workers", "Workers", [session("w1", "Extract Sprint")])] },
    }
    const view = render(<TendApp client={createFakeTendClient(alone)} />)
    fireEvent.click(rowOf(view, "Extract Sprint"))
    tap(within(header(view)).getByRole("button", { name: "More" }))
    tap(within(sheet()!).getByRole("menuitem", { name: "Move to…" }))
    const none = within(sheet()!).getByRole("menuitem", { name: "No other station" })
    expect((none as HTMLButtonElement).disabled).toBe(true)
  })

  test("the station page's ⋯ → History opens the change log in place of the sheet's rows (UX-20)", async () => {
    setScreenWidth(390)
    const asked: string[] = []
    const view = render(
      <TendApp
        client={createFakeTendClient(world(), {
          stationHistory: async (stationId) => {
            asked.push(stationId)
            return []
          },
        })}
      />,
    )
    fireEvent.click(within(view.container.querySelector("[data-sidebar-section='workers']") as HTMLElement).getByRole("button", { name: "Workers" }))
    expect(home(view)).toBeNull()
    tap(within(header(view)).getByRole("button", { name: "Context menu" }))
    expect(sheet()).not.toBeNull()
    expect(view.container.contains(sheet())).toBe(false)

    tap(within(sheet()!).getByRole("menuitem", { name: "History" }))
    expect(asked).toEqual(["workers"])
    expect(view.getByRole("menu", { name: "History" })).toBeDefined()
    expect(view.queryByRole("menuitem", { name: "History" })).toBeNull()
    await view.findByText("No in-place change yet")
  })
})

describe("the tablet's portrait (820px)", () => {
  test("the installed mobile shell keeps the stage and slide-over below iOS's status bar", () => {
    document.documentElement.dataset.shell = "mobile"
    setScreenWidth(820)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()

    const shell = view.container.querySelector("[data-shell]") as HTMLElement
    expect(shell.className).toContain("pt-[max(env(safe-area-inset-top),var(--system-inset-top,0px))]")
    expect(shell.className).toContain("pb-[max(env(safe-area-inset-bottom),var(--system-inset-bottom,0px))]")
    fireEvent.click(view.getByRole("button", { name: "Sidebar" }))
    expect(view.getByRole("complementary", { name: "Sidebar" }).className).toContain(
      "top-[max(env(safe-area-inset-top),var(--system-inset-top,0px))]",
    )
  })

  test("one pane with its strip; the sidebar slides over from its handle and closes on a row", () => {
    setScreenWidth(820)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    expect(view.getByRole("button", { name: "Sidebar" }).closest("[data-pane-strip]")).not.toBeNull()
    expect(view.queryByRole("complementary", { name: "Sidebar" })?.tagName).toBeUndefined()
    fireEvent.click(view.getByRole("button", { name: "Sidebar" }))
    const sidebar = view.getByRole("complementary", { name: "Sidebar" })
    expect(sidebar.getAttribute("data-slide-over")).toBe("")
    fireEvent.click(within(sidebar).getByRole("button", { name: /^Extract Sprint/ }))
    expect(view.queryByRole("complementary", { name: "Sidebar" })?.tagName).toBeUndefined()
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")
  })
})

describe("the compact desktop (1180px)", () => {
  test("the sidebar folds to the rail as soon as a session pane opens (T1)", () => {
    setScreenWidth(1180)
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    expect(view.getByRole("complementary", { name: "Sidebar" }).getAttribute("data-rail")).toBeNull()
    fireEvent.click(view.getAllByRole("button", { name: /^Extract Sprint/ })[0]!)
    expect(view.getByRole("complementary", { name: "Sidebar" }).getAttribute("data-rail")).toBe("")
  })
})

describe("the window's chrome under ⌘ zoom (the Tauri shell)", () => {
  const stored = (zoom: number) => {
    window.localStorage.setItem(
      "tend.board",
      JSON.stringify({ zoom, rail: "folded", workspace: { active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } } }),
    )
    reloadBoardPreferences()
  }
  const inset = (view: RenderResult) => (view.container.querySelector("[data-window-inset]") as HTMLElement).style.height
  const rail = (view: RenderResult) => view.getByRole("complementary", { name: "Sidebar" }).style.width

  test("zoomed out, the lights' strip and the folded rail keep their 38 × 84 physical px", () => {
    document.documentElement.dataset.shell = "tauri"
    stored(0.5)
    const view = mount()
    expect(inset(view)).toBe("76px")
    expect(rail(view)).toBe("168px")
  })

  test("zoomed in, the strip shrinks in CSS px to the same physical height and the rail keeps its 84", () => {
    document.documentElement.dataset.shell = "tauri"
    stored(2)
    const view = mount()
    expect(inset(view)).toBe("19px")
    expect(rail(view)).toBe("84px")
  })

  test("the harness reserves nothing at any zoom", () => {
    stored(0.5)
    const view = mount()
    expect(view.container.querySelector("[data-window-inset]")).toBeNull()
    expect(rail(view)).toBe("84px")
  })
})

describe("the pane's trail (G21)", () => {
  test("‹ › in the strip walk what the pane showed; ⌘[ ⌘] too; the trail persists with the tree", async () => {
    leftAs({ active: "workers", tree: { kind: "tile", tabs: ["workers"], active: "workers" } })
    const view = mount()
    const strip = () => view.container.querySelector("[data-pane-strip]") as HTMLElement
    const stripBack = () => within(strip()).getByRole("button", { name: "Back" }) as HTMLButtonElement
    const stripForward = () => within(strip()).getByRole("button", { name: "Forward" }) as HTMLButtonElement
    expect(stripBack().disabled).toBe(true)

    fireEvent.click(view.getAllByRole("button", { name: /^Extract Sprint/ })[0]!)
    fireEvent.click(view.getAllByRole("button", { name: /^Assess Deadline/ })[0]!)
    expect(stripBack().disabled).toBe(false)
    await hover(stripBack())
    expect(tipTexts()).toContain("Extract Sprint · ⌘[")
    fireEvent.click(stripBack())
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w1")
    await hover(stripForward())
    expect(tipTexts()).toContain("Assess Deadline · ⌘]")
    fireEvent.keyDown(window, { key: "]", metaKey: true })
    expect(readBoardPreferences().workspace?.active).toBe("d:workers/session:w2")
    fireEvent.keyDown(window, { key: "[", metaKey: true })
    fireEvent.keyDown(window, { key: "[", metaKey: true })
    expect(readBoardPreferences().workspace?.active).toBe("workers")
    expect(stripBack().disabled).toBe(true)
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind === "tile" ? tree.history : null).toEqual({ entries: ["workers", "d:workers/session:w1", "d:workers/session:w2"], at: 0 })
  })
})

const popstate = (state: unknown): Event => Object.assign(new window.Event("popstate"), { state })

describe("the phone's mirrors and budgets (slice 5 review, ledger 243 / 247 / 252 / 257)", () => {
  test("every step is pushed into the browser's history with the shell's stamp; a pop walks the trail back to Home", async () => {
    setScreenWidth(390)
    const pushed: unknown[] = []
    const prototype = Object.getPrototypeOf(window.history) as Record<string, unknown>
    const original = Object.getOwnPropertyDescriptor(prototype, "pushState")
    Object.defineProperty(prototype, "pushState", { configurable: true, writable: true, value: (state: unknown) => void pushed.push(state) })
    try {
      const view = mount()
      fireEvent.click(rowOf(view, "Extract Sprint"))
      expect(pushed).toHaveLength(1)
      const first = pushed[0] as { readonly tend: number; readonly shell: string }
      expect(first.tend).toBe(1)
      expect(typeof first.shell).toBe("string")
      window.dispatchEvent(popstate({ tend: 0, shell: first.shell }))
      await waitFor(() => expect(home(view)).not.toBeNull())
      fireEvent.click(rowOf(view, "Assess Deadline"))
      expect(pushed).toHaveLength(2)
      window.dispatchEvent(popstate({ tend: 7, shell: "someone-else" }))
      await waitFor(() => expect(home(view)).not.toBeNull())
    } finally {
      if (original !== undefined) Object.defineProperty(prototype, "pushState", original)
    }
  })

  test("Home shows four top-level rows and '+ N more' on the phone (h2, M2), six on the desktop", () => {
    const many = station("workers", "Workers", ["a", "b", "c", "d", "e", "f"].map((id) => session(id, `Goal ${id}`)))
    const state: TendClientState = { ...world(), snapshot: { ...world().snapshot!, stations: [many] } }
    setScreenWidth(390)
    const phone = render(<TendApp client={createFakeTendClient(state)} />)
    expect(phone.queryByRole("button", { name: /^Goal d/ })).toBeDefined()
    expect(phone.queryByRole("button", { name: /^Goal e/ })).toBeNull()
    expect(phone.getByRole("button", { name: "+ 2 more" })).toBeDefined()
    cleanup()
    setScreenWidth(1440)
    const desktop = render(<TendApp client={createFakeTendClient(state)} />)
    expect(desktop.getByRole("button", { name: /^Goal f/ })).toBeDefined()
    expect(desktop.queryByRole("button", { name: /more$/ })).toBeNull()
  })

  test("a Settings section is a tab on the trail: the index, a section under its bar, ‹ back to the index (G16)", () => {
    setScreenWidth(390)
    const view = mount()
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    expect(readBoardPreferences().workspace?.active).toBe("p:settings")
    expect(view.container.querySelector("[data-settings-index]")).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: /^Appearance/ }))
    expect(readBoardPreferences().workspace?.active).toBe("p:settings/appearance")
    expect(header(view).textContent).toContain("Appearance")
    expect(view.container.querySelector("[data-settings-section='appearance']")).not.toBeNull()
    fireEvent.click(back(view))
    expect(readBoardPreferences().workspace?.active).toBe("p:settings")
    expect(view.container.querySelector("[data-settings-index]")).not.toBeNull()
  })

  test("the phone's Settings › Stations lists the stations with Open, and offers New station… (TDA-18, CB-01)", () => {
    setScreenWidth(390)
    const view = mount()
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.click(view.getByRole("button", { name: /^Stations/ }))
    expect(readBoardPreferences().workspace?.active).toBe("p:settings/stations")
    expect((view.getByRole("button", { name: "New station…" }) as HTMLButtonElement).disabled).toBe(true)
    expect(view.container.querySelector("[data-new-station='absent']")).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open Planner" }))
    expect(readBoardPreferences().workspace?.active).toBe("planner")
    expect(header(view).textContent).toContain("Planner")
  })

  test("the phone's machines foot opens Settings › Machines as its own tab, one row per machine", () => {
    setScreenWidth(390)
    const view = mount()
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.click(view.getByRole("button", { name: /^Machines/ }))
    expect(readBoardPreferences().workspace?.active).toBe("p:settings/machines")
    expect([...view.container.querySelectorAll<HTMLElement>("[data-machine-row]")].map((row) => row.dataset.machineRow)).toEqual(["dev-brian"])
  })

  test("a shell whose attach fails wears red 'lost' on its tab and header, over the kept scrollback (G8, ledger 247)", async () => {
    setScreenWidth(1440)
    const shell: TendBoardSession = { ...session("sh1", "Shell"), conversation: undefined } as unknown as TendBoardSession
    const { conversation: _gone, ...bare } = shell
    const state: TendClientState = { ...world(), snapshot: { ...world().snapshot!, stations: [station("shells", "Shells", [bare as TendBoardSession])] } }
    const lostPort: TendAttachmentPort = {
      attach: async ({ onEvent }) => {
        onEvent({ kind: "chunk", bytes: [...new TextEncoder().encode("$ tail -f log")] })
        onEvent({ kind: "failed", issue: { code: "attachment-unavailable", message: "The relay closed." } })
      },
      write: async () => {},
      resize: async () => {},
      detach: async () => {},
    }
    const view = render(<TendApp client={createFakeTendClient(state, { attachment: lostPort })} />)
    fireEvent.click(rowOf(view, "Shell"))
    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("attach failed"))
    const tab = view.container.querySelector("[data-tab-id='d:shells/session:sh1']") as HTMLElement
    expect(tab.querySelector("[data-state]")?.getAttribute("data-state")).toBe("lost")
    expect(within(header(view)).getByText("lost")).toBeDefined()
    expect(view.getByRole("log", { name: "Live session terminal" }).className).toContain("opacity-50")
  })
})

test("shrinking an empty desktop workspace to phone keeps Home reachable", () => {
  setScreenWidth(1440)
  const client = createFakeTendClient(world())
  const view = render(<TendApp client={client} />)
  expect(home(view)).toBeNull()
  setScreenWidth(390)
  view.rerender(<TendApp client={client} />)
  expect(home(view)).not.toBeNull()
  expect(rowOf(view, "Extract Sprint")).toBeDefined()
})
