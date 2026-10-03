/**
 * The app, from the outside: a client port goes in and a board comes out.
 * Every test here drives the fake client the way the real one behaves — it
 * publishes whole states — and reads the screen the way a person does.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
  type RenderResult,
} from "../../test-support/render"

import { TendApp } from "./App"
import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import {
  readBoardPreferences,
  reloadBoardPreferences,
  setBoardZoom,
} from "../boards/board-preferences"
import { installBoardZoomPort } from "../boards/use-board-zoom"
import { installExternalLinkPort } from "../platform/external-links"
import {
  createFakeTendClient,
  type TendArchivedBoard,
  type TendArchivedSession,
  type TendBoardStation,
  type TendBoardMachinePin,
  type TendBoardSession,
  type TendChatPort,
  type TendClientState,
  type TendSessionVerbsPort,
  type TendSettings,
} from "../../../protocol/src/client"

afterEach(cleanup)
/* The board preferences are this renderer's own memory; no test inherits
   another's folded regions or card order. */
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
})
/* And the shell's door out is the shell's: no test inherits another's. */
afterEach(() => installExternalLinkPort())

/** The one board-preferences document, as storage holds it. */
const rememberedBoard = (): {
  appearance?: string
  collapsed?: string[]
  orders?: Record<string, string[]>
} => JSON.parse(window.localStorage.getItem("tend.board") ?? "{}")

/** What a previous run left behind, ready for the next render. */
const boardLeftAs = (document: {
  appearance?: string
  collapsed?: string[]
  orders?: Record<string, string[]>
  workspace?: unknown
  focus?: unknown
  closedBoardSessions?: string[]
}) => {
  window.localStorage.setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

/** A previous run that gathered every station into one tile — the hand's
    shape. Merges into whatever else the earlier run left behind. */
const gatheredTreeLeftAs = (ids: readonly string[]) => {
  boardLeftAs({
    ...rememberedBoard(),
    workspace: {
      active: ids[0]!,
      tree: { kind: "tile", tabs: ids, active: ids[0]! },
    },
  })
}

/** Every station the client currently holds placed as tabs of one tile:
    the standing most region-level tests read the screen through. Only a
    fresh memory gets the gathered default: a test that seeded a tree of
    its own keeps it. Tests of placement itself seed by hand instead. */
const gatherBoard = (client: ReturnType<typeof createFakeTendClient>) => {
  const state = client.getState()
  if (
    readBoardPreferences().workspace?.tree === undefined &&
    state.snapshot !== undefined &&
    state.snapshot.stations.length > 0
  ) {
    gatheredTreeLeftAs(state.snapshot.stations.map((station) => station.id))
  }
}

/** The app on the gathered board. */
const renderBoard = (client: ReturnType<typeof createFakeTendClient>) => {
  gatherBoard(client)
  return render(<TendApp client={client} />)
}

/** The board on a clock the test steps (kit clock.ts): a region's reload
 *  backoff — 250 ms, doubling, capped at 5 s; the third failure settles —
 *  runs on it, so a test that waits the retries out advances the clock
 *  rather than the wall. */
const renderBoardOnClock = (client: ReturnType<typeof createFakeTendClient>) => {
  gatherBoard(client)
  const { view, clock, advanceSettled } = renderOnClock(<TendApp client={client} />)
  /* Past every backoff there is, for a test whose claim is not the delay:
     the longest is 5 s. The bounded-retries test steps the exact delays. */
  const passBackoff = () => advanceSettled(5_000)
  return { view, clock, advanceSettled, passBackoff }
}

/** A whole verbs port from the overrides a test cares about. */
const sessionVerbs = (
  overrides: Partial<TendSessionVerbsPort> = {},
): TendSessionVerbsPort => ({
  revive: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, skipped: 0 }),
  desk: async () => {},
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({
    messages: [],
    nextRevision: afterRevision,
  }),
  archived: async () => [],
  ...overrides,
})

const someSettings: TendSettings = {
  appearance: "light",
  stationsDirectory: "/Users/sample/.config/tend/stations",
}

const aSession = (
  id: string,
  displayName: string,
  alive = true,
): TendBoardSession => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
})

const aStation = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  frame: TendBoardStation["frame"] = null,
): TendBoardStation => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame,
})

const ready = (
  stations: readonly TendBoardStation[],
  settings: TendSettings = someSettings,
): TendClientState => ({
  status: "ready",
  settings,
  snapshot: { revision: 1, stations },
})

/** The regions on screen, in the order the board laid them out. */
const regionIds = (view: RenderResult) =>
  Array.from(view.container.querySelectorAll("[data-station-id]")).map(
    (region) => region.getAttribute("data-station-id"),
  )

const regionOf = (view: RenderResult, stationId: string) => {
  const region = view.container.querySelector(
    `[data-station-id="${stationId}"]`,
  )
  if (region === null) throw new Error(`No region for "${stationId}" on screen`)
  return region
}

/* The station page's header slot the view's + portals into. */
const headerHostOf = (view: RenderResult, stationId: string) => {
  const host = view.container.querySelector(`[data-title-actions-for="${stationId}"]`)
  if (host === null) throw new Error(`No page header for "${stationId}" on screen`)
  return host
}

/* Queries scoped to one region: a session's name also stands in the
   sidebar, so the region's copy is asked for by place. */
const inRegion = (view: RenderResult, stationId: string) =>
  within(regionOf(view, stationId) as HTMLElement)

/* The sidebar section's count. */
const sectionCountOf = (view: RenderResult, stationId: string): string | null =>
  view.container.querySelector(`[data-sidebar-section="${stationId}"] [data-count]`)?.textContent ??
  null

const tabIdsOf = (view: RenderResult) =>
  Array.from(view.container.querySelectorAll<HTMLElement>("[data-workspace-tab-id]")).map(
    (tab) => tab.dataset.workspaceTabId,
  )

/* ⌘K: open the palette and type. */
const jump = (view: RenderResult, query: string) => {
  if (view.queryByRole("dialog", { name: "Jump to" }) === null) {
    fireEvent.keyDown(window, { key: "k", metaKey: true })
  }
  fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), {
    target: { value: query },
  })
}

/* Reload every pending station through ⌘K's verb. */
const reloadAll = (view: RenderResult) => {
  jump(view, "reload")
  fireEvent.click(view.getByRole("option", { name: /Reload stations/ }))
}

/* A reload stands while a batch is in flight or a version still waits. */
const reloadStanding = (view: RenderResult): boolean =>
  view.container.querySelector("[data-shell][data-reloading]") !== null ||
  view.queryAllByText("outdated").length > 0
const reloadInFlight = (view: RenderResult): boolean =>
  view.container.querySelector("[data-shell][data-reloading]") !== null

/* A terminal seam that answers everything and does nothing — enough for a
   session to be opened so every region stands as the rail. */
const noAttachment = {
  attach: async () => {},
  write: async () => {},
  resize: async () => {},
  detach: async () => {},
}


const sessionNamesIn = (region: Element) =>
  Array.from(region.querySelectorAll(".session-card__title")).map(
    (title) => title.textContent,
  )

const waitForReloadToLeave = (view: RenderResult) =>
  waitFor(() => {
    if (reloadStanding(view)) {
      throw new Error("The reload is still waiting for presentation.")
    }
  })

/** The session header's ⋯ (a row in the page carries one too). */
const headerMore = (view: RenderResult) => within(view.container.querySelector("[data-page-header]") as HTMLElement).getByRole("button", { name: "More" })

describe("opening", () => {
  test("says it is opening while it connects", () => {
    const view = renderBoard(createFakeTendClient({ status: "connecting" }))

    expect(view.getByText("Opening Tend…").textContent).toBe("Opening Tend…")
  })

  test("starts the client it was handed", async () => {
    let started = 0
    const client = createFakeTendClient(
      { status: "connecting" },
      {
        start: async () => {
          started += 1
        },
      },
    )

    renderBoard(client)

    await waitFor(() => expect(started).toBe(1))
  })

})

describe("the board", () => {
  test("gives every station in the snapshot its own region, in order", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers", "planner"])
    const view = renderBoard(createFakeTendClient(
          ready([
            aStation("pr-babysitters", "PR Babysitters", [
              aSession("sess-15", "PR #15 · registro auth"),
            ]),
            aStation("workers", "Workers", [
              aSession("sess-w1", "TICKET-114 · wheel focus ring"),
            ]),
            aStation("planner", "Planner"),
        ]),
      ),
    )

    expect(regionIds(view)).toEqual(["pr-babysitters", "workers", "planner"])
    /* On Home the tab names the region; the region keeps a heading for
       assistive tech only and prints no title bar. */
    const heading = view.getByRole("heading", { name: "PR Babysitters" })
    expect(regionOf(view, "pr-babysitters").contains(heading)).toBe(true)
    expect(inRegion(view, "workers").getByText("TICKET-114 · wheel focus ring")).toBeDefined()
    expect(view.getByRole("heading", { name: "Planner" })).toBeDefined()
  })

  test("redraws when the client publishes a new snapshot", () => {
    gatheredTreeLeftAs(["workers"])
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "First")])]),
    )
    const view = renderBoard(client)

    expect(inRegion(view, "workers").getByText("First")).toBeDefined()

    act(() =>
      client.publish(
        ready([
          aStation("workers", "Workers", [
            aSession("sess-w1", "First"),
            aSession("sess-w2", "Second"),
          ]),
          aStation("planner", "Planner"),
        ]),
      ),
    )

    expect(regionIds(view)).toEqual(["workers"])
    expect(inRegion(view, "workers").getByText("Second")).toBeDefined()
    /* The sidebar's section counts the sessions; the page's subtitle
       prints the facts (h5). */
    expect(sectionCountOf(view, "workers")).toBe("2")
    expect(view.getByText("2 sessions · 2 live")).toBeDefined()
  })

  test("a station the snapshot gained waits in the picker; it takes no tile", () => {
    gatheredTreeLeftAs(["workers"])
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "First")])]),
    )
    const view = renderBoard(client)

    act(() =>
      client.publish(
        ready([
          aStation("workers", "Workers", [
            aSession("sess-w1", "First"),
            aSession("sess-w2", "Second"),
          ]),
          aStation("planner", "Planner"),
        ]),
      ),
    )

    expect(regionIds(view)).toEqual(["workers"])
    /* It waits in the sidebar, a section of its own. */
    expect(view.getByRole("button", { name: "Planner" })).toBeDefined()
    expect(tabIdsOf(view)).toEqual(["workers"])
  })

  test("a session that leaves the snapshot leaves the screen", () => {
    gatheredTreeLeftAs(["workers"])
    const client = createFakeTendClient(
      ready([
        aStation("workers", "Workers", [
          aSession("sess-w1", "First"),
          aSession("sess-w2", "Second"),
        ]),
      ]),
    )
    const view = renderBoard(client)

    act(() =>
      client.publish(
        ready([aStation("workers", "Workers", [aSession("sess-w1", "First")])]),
      ),
    )

    expect(view.queryByText("Second")).toBeNull()
    expect(sectionCountOf(view, "workers")).toBe("1")
  })

  test("an empty board says no stations yet; New station… goes to Settings › Stations, where the shipped builder is offered as a copy (CB-01)", () => {
    const view = renderBoard(createFakeTendClient(ready([])))

    expect(view.getByText("No stations yet")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "New station…" }))
    expect(view.container.querySelector("[data-settings-section='stations']")).not.toBeNull()
    /* Nothing was added: the press waits for the template's directory (TDA-04). */
    expect(view.container.querySelector("[data-new-station='absent']")).not.toBeNull()
    expect((view.getByRole("button", { name: "New station…" }) as HTMLButtonElement).disabled).toBe(true)
    expect(regionIds(view)).toEqual([])
  })

  test("keeps the last board standing behind an outage", () => {
    gatheredTreeLeftAs(["workers"])
    const view = renderBoard(createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "daemon-unavailable",
            message: "Tend lost its local service connection.",
          },
          settings: someSettings,
          snapshot: { revision: 7, stations: [aStation("workers", "Workers")] },
      }),
    )

    expect(regionIds(view)).toEqual(["workers"])
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
  })

  test("keeps a stale board visible but prevents its actions until the connection returns", async () => {
    const station: TendBoardStation = {
      ...aStation("workers", "Workers"),
      view: {
        href: "/v1/views/workers/stale-action",
        fingerprint: "stale-action",
      },
    }
    const dispatched: string[] = []
    const client = createFakeTendClient(ready([station]), {
      fetchViewBundle: async () =>
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default (props) => runtime.createElement("button", {`,
          `  onClick: () => props.dispatch("ship", {}),`,
          `}, "Ship")`,
        ].join("\n"),
      dispatchAction: async (_stationId, action) => {
        dispatched.push(action)
        return {}
      },
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("Ship")).toBeDefined())

    act(() =>
      client.publish({
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "Tend could not be reached. Reconnecting…",
        },
        settings: someSettings,
        snapshot: { revision: 1, stations: [station] },
      }),
    )
    expect(view.getByText("Ship")).toBeDefined()
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    fireEvent.click(view.getByText("Ship"))
    expect(dispatched).toEqual([])

    act(() => client.publish(ready([station])))
    fireEvent.click(view.getByText("Ship"))
    await waitFor(() => expect(dispatched).toEqual(["ship"]))
  })

  test("without a snapshot to fall back on, it says the board is missing", () => {
    const view = renderBoard(createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "protocol-unavailable",
            message: "Tend could not read the board.",
          },
      }),
    )

    /* No centred sentence: the banner alone over the empty ground (h8). */
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    expect(view.queryByText("The board could not be loaded")).toBeNull()
  })
})

describe("the workspace tree", () => {
  const workspaceStations = () =>
    ready([
      aStation("workers", "Workers"),
      aStation("reviewers", "Reviewers"),
      aStation("planner", "Planner"),
    ])

  test("a fresh workspace is empty: Home layout and Open a station stand where the panes would (TDA-04)", () => {
    const view = render(<TendApp client={createFakeTendClient(workspaceStations())} />)

    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(0)
    expect(regionIds(view)).toEqual([])
    expect(view.getByRole("button", { name: "Home layout" })).toBeDefined()
    expect(view.getByRole("button", { name: "Open a station" })).toBeDefined()
    expect(view.queryByRole("button", { name: /Add a station/ })).toBeNull()
  })

  test("Open a station places the first page as the first pane", () => {
    const view = render(<TendApp client={createFakeTendClient(workspaceStations())} />)

    fireEvent.click(view.getByRole("button", { name: "Open a station" }))
    fireEvent.click(view.getByRole("menuitem", { name: /Reviewers/ }))

    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(1)
    /* The pane's trail records what it showed (G21). */
    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["reviewers"],
      active: "reviewers",
      history: { entries: ["reviewers"], at: 0 },
    })
  })

  test("every pane wears its strip — one lone tab included; the rest wait in the sidebar", () => {
    gatheredTreeLeftAs(["workers"])
    const view = render(<TendApp client={createFakeTendClient(workspaceStations())} />)

    expect(view.queryByRole("tablist")).not.toBeNull()
    expect(tabIdsOf(view)).toEqual(["workers"])
    expect(
      view.getByRole("tab", { name: /Workers/ }).getAttribute("aria-selected"),
    ).toBe("true")
    expect(view.getByRole("button", { name: "Reviewers" })).toBeDefined()
    expect(view.getByRole("button", { name: "Planner" })).toBeDefined()
  })

  test("the strip's + opens ⌘K scoped to the pane; a page joins beside the page it opened from", () => {
    gatheredTreeLeftAs(["workers"])
    const view = render(<TendApp client={createFakeTendClient(workspaceStations())} />)

    fireEvent.click(view.getByRole("button", { name: "New tab" }))
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), {
      target: { value: "reviewers" },
    })
    fireEvent.click(view.getByRole("option", { name: /^Reviewers/ }))

    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["reviewers", "workers"],
      active: "reviewers",
      /* The pane's trail: what it showed before the palette, then the newcomer. */
      history: { entries: ["workers", "reviewers"], at: 1 },
    })
    expect(view.queryByRole("dialog", { name: "Jump to" })).toBeNull()
  })

  test("closing a tab remembers the departure; the last close empties the workspace", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(workspaceStations()))

    fireEvent.click(
      view.getByRole("button", { name: "Close Workers" }),
    )
    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["reviewers", "planner"],
      active: "reviewers",
    })
    expect(view.queryByRole("heading", { name: "Workers" })).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Close Reviewers" }))
    fireEvent.click(view.getByRole("button", { name: "Close Planner" }))
    expect(readBoardPreferences().workspace?.tree).toBeUndefined()
    expect(view.getByRole("button", { name: "Open a station" })).toBeDefined()
  })

  test("activates a tab within its tile without changing the workspace shape", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(workspaceStations()))

    const shown = (id: string) =>
      !view.container.querySelector(`[data-pane-body="${id}"]`)?.classList.contains("hidden")
    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(1)
    expect(shown("workers")).toBe(true)
    expect(shown("reviewers")).toBe(false)

    fireEvent.click(
      view.container.querySelector('[data-workspace-tab-id="reviewers"]') as HTMLElement,
    )
    expect(shown("reviewers")).toBe(true)
    expect(readBoardPreferences().workspace?.active).toBe("reviewers")
    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(1)
  })

  test("dropping a tab on a roomy tile edge authors a split", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(workspaceStations()))
    const tile = view.container.querySelector("[data-pane-path]") as HTMLElement
    tile.getBoundingClientRect = () =>
      ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 1200,
        bottom: 800,
        width: 1200,
        height: 800,
        toJSON: () => ({}),
      }) as DOMRect
    const reviewersTab = view.container.querySelector(
      '[data-workspace-tab-id="reviewers"]',
    ) as HTMLElement

    fireEvent.pointerDown(reviewersTab, {
      pointerId: 71,
      button: 0,
      clientX: 600,
      clientY: 30,
    })
    await act(async () => {
      fireEvent.pointerMove(tile, {
        pointerId: 71,
        clientX: 8,
        clientY: 400,
      })
    })
    expect(view.container.querySelector('[data-drop-edge="left"]')).not.toBeNull()

    await act(async () => {
      fireEvent.pointerUp(window, {
        pointerId: 71,
        clientX: 8,
        clientY: 400,
      })
    })
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind).toBe("split")
    expect(tree?.kind === "split" ? tree.direction : null).toBe("row")
    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(2)
  })
})

describe("station ordering", () => {
  const stations = [
    { ...aStation("intake", "Intake"), updatedRevision: 2 },
    { ...aStation("prove", "Prove"), updatedRevision: 9 },
    { ...aStation("done", "Done"), updatedRevision: 9 },
  ]

  test("the Board is deterministic: the daemon's own order, and no chooser", () => {
    const view = renderBoard(createFakeTendClient(ready(stations)))

    /* Revisions bump all day; the columns hold still. Dragging is the one
       way to change the order, so no select offers policies any more. */
    expect(regionIds(view)).toEqual(["intake", "prove", "done"])
    expect(view.queryByRole("combobox", { name: "Order stations" })).toBeNull()
  })

})

describe("a station's own view", () => {
  test("a snapshot carrying a view renders the station's React as the interior", async () => {
    const client = createFakeTendClient(
      ready([
        {
          ...aStation("workers", "Workers", [aSession("sess-w1", "TICKET-114")]),
          view: { href: "/v1/views/workers/appfp1", fingerprint: "appfp1" },
        },
        aStation("planner", "Planner", [aSession("sess-p1", "Q3 roadmap")]),
      ]),
      {
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default (props) =>`,
            `  runtime.createElement("p", { "data-workers-view": "" },`,
            `    "one card, " + props.sessions.length + " session")`,
          ].join("\n"),
      },
    )
    const view = renderBoard(client)

    /* Until the bundle lands, the region stands on the default interior. */
    expect(inRegion(view, "workers").getByText("TICKET-114")).toBeDefined()

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-workers-view]"),
      ).not.toBeNull(),
    )
    /* The view owns the whole interior — the default card gave way — while
       the chrome around it stays the shell's: the heading still names the
       region for assistive tech, and the tab carries the count. */
    expect(view.getByText("one card, 1 session")).toBeDefined()
    expect(inRegion(view, "workers").queryByText("TICKET-114")).toBeNull()
    expect(view.getByRole("heading", { name: "Workers" })).toBeDefined()
    expect(sectionCountOf(view, "workers")).toBe("1")
    /* The view-less region beside it renders the default interior as ever. */
    expect(inRegion(view, "planner").getByText("Q3 roadmap")).toBeDefined()
  })

  /* The region's own + lands on the page's header, worded — the strip's +
     makes a tab and looks like one; this one makes a plan and says so. */
  test("a view's + rides the page's header as a worded press, and opens its panel there — with the provider picker when the station declares an agent (AG-03)", async () => {
    const client = createFakeTendClient(
      ready([
        {
          ...aStation("planner", "Planner", []),
          agent: "pi",
          agentLabel: "Pi",
          view: { href: "/v1/views/planner/addfp", fingerprint: "addfp" },
        },
      ]),
      {
        stationPrograms: async () => ({
          currentProgram: "pi",
          programs: [
            { id: "pi", label: "Pi", state: "ready", available: true },
            { id: "codex", label: "Codex", state: "missing", available: false, reason: "Codex is not installed." },
          ],
        }),
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]`,
            `export default () => runtime.createElement("div", { "data-planner-view": "" },`,
            `  runtime.createElement(ui.RegionIntake, { label: "New plan", submitLabel: "Plan", onSubmit: () => Promise.resolve({}) }, runtime.createElement("p", null, "choices")))`,
          ].join("\n"),
      },
    )
    const view = renderBoard(client)
    await waitFor(() =>
      expect(view.getByRole("button", { name: "New plan" })).toBeDefined(),
    )
    const add = view.getByRole("button", { name: "New plan" })
    expect(headerHostOf(view, "planner").contains(add)).toBe(true)
        fireEvent.click(add)
    expect(view.getByRole("dialog", { name: "New plan" })).toBeDefined()
    expect(view.getByText("choices")).toBeDefined()
    /* The same picker a conversation has, wearing the station's agent by
       its name from the snapshot; the missing program is blocked with its
       reason. */
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    await waitFor(() => expect(view.getByRole("menuitemradio", { name: "Codex" }).getAttribute("aria-disabled")).toBe("true"))
    expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("Codex is not installed.")
  })
})

describe("a station's desk", () => {
  /* Two authored views: one exporting a Desk, one not. Both print what the
     shell lends them — whether they stand as the rail, and which of their
     keys is on the stage. */
  const reviewsSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div",`,
    `  { "data-reviews-view": "", "data-stage-key": props.stage.key ?? "none" },`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.open("#7") }, "Open #7"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.close() }, "Leave the desk"))`,
    `export const Desk = (props) => runtime.createElement("div",`,
    `  { "data-reviews-desk": props.staged, "data-desk-rail": String(props.rail), "data-desk-key": props.stage.key },`,
    `  runtime.createElement(props.Conversation, { sessionId: "sess-c1",`,
    `    attach: () => "[tend selection]\\n#7 finding 2 · major" }))`,
  ].join("\n")
  /* A desk that writes its arrangement on demand, so a test can settle it
     twice and control when each write commits (DK-08). */
  const rememberingSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div", { "data-reviews-view": "" })`,
    `export const Desk = (props) => runtime.createElement("div", { "data-remembering-desk": props.staged },`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.rememberDesk("sess-c1", "older") }, "Settle older"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.rememberDesk("sess-c1", "newer") }, "Settle newer"))`,
  ].join("\n")
  const plannerSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div",`,
    `  { "data-planner-view": "", "data-stage-key": props.stage.key ?? "none" },`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.open("#9") }, "Open #9"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.openDesk({ station: "reviews", desk: "#7" }, "beside") }, "Open the review beside"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.openStation("reviews", "beside") }, "Open Reviews beside"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.openStation("nowhere") }, "Open nowhere"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.dispatchStation("reviews", "close", { pr: 7, confirmed: true }) }, "Close #7 in Reviews"))`,
  ].join("\n")
  const conversation: TendBoardSession = {
    ...aSession("sess-c1", "Fixing #7"),
    conversation: {
      program: "pi",
      status: "idle",
      revision: 0,
      epoch: 0,
      pendingRequests: 0,
    },
  }
  const spoken: string[] = []
  const chat: TendChatPort = {
    subscribe: (_sessionId, handlers) => {
      let active = true
      queueMicrotask(() => {
        if (!active) return
        handlers.onLine({ kind: "hello", epoch: 1 })
        handlers.onLine({ kind: "snapshot", state: { epoch: 1, revision: 1, status: "idle", draft: "", items: [] } })
      })
      return () => { active = false }
    },
    transcript: async () => ({}),
    draft: async () => {},
    prompt: async (_sessionId, input) => {
      spoken.push(input.message)
    },
    fork: async () => ({ cancelled: false, text: "" }),
    abort: async () => {},
    respond: async () => {},
    configure: async () => {},
    programs: async () => ({ currentProgram: "", programs: [] }),
  }
  const deskClient = () =>
    createFakeTendClient(
      ready([
        {
          ...aStation("reviews", "Reviews", [conversation]),
          view: { href: "/v1/views/reviews/deskfp1", fingerprint: "deskfp1" },
        },
        {
          ...aStation("planner", "Planner", [aSession("sess-p1", "Q3 roadmap")]),
          view: { href: "/v1/views/planner/deskfp2", fingerprint: "deskfp2" },
        },
      ]),
      {
        chat,
        machineFiles: {
          upload: async (machine, input) => ({
            type: "file",
            machine,
            id: "fixture-file",
            ...input,
          }),
          discard: async () => {},
        },
        fetchViewBundle: async (href) =>
          href.includes("/reviews/") ? reviewsSource : plannerSource,
      },
    )

  test("two settles in flight cannot land out of order: the desk written last is the desk that is kept", async () => {
    gatheredTreeLeftAs(["d:reviews/session:sess-c1"])
    const written: Array<string | null> = []
    const addressed: string[] = []
    const held: Array<() => void> = []
    const view = renderBoard(
      createFakeTendClient(
        ready([
          {
            ...aStation("reviews", "Reviews", [conversation]),
            /* Its own fingerprint: the view module is cached by href, and
               this fixture must not be handed to the tests below. */
            view: { href: "/v1/views/reviews/deskremember", fingerprint: "deskremember" },
          },
        ]),
        {
          chat,
          fetchViewBundle: async () => rememberingSource,
          sessions: sessionVerbs({
            desk: async (id: string, desk: string | null) => {
              addressed.push(id)
              written.push(desk)
              /* The first write is held open; the second must wait for it
                 rather than racing it to the daemon. */
              await new Promise<void>((release) => held.push(release))
            },
          }),
        },
      ),
    )
    await waitFor(() => expect(view.container.querySelector("[data-remembering-desk]")).not.toBeNull())

    fireEvent.click(view.getByRole("button", { name: "Settle older" }))
    await waitFor(() => expect(written).toEqual(["older"]))
    fireEvent.click(view.getByRole("button", { name: "Settle newer" }))
    /* Nothing more was sent while the first was in flight. */
    expect(written).toEqual(["older"])

    held[0]!()
    await waitFor(() => expect(written).toEqual(["older", "newer"]))
    held[1]!()
    /* The last write to reach the daemon is the newer arrangement, not the
       older one arriving late over the top of it. */
    await waitFor(() => expect(written.at(-1)).toBe("newer"))
    expect(addressed).toEqual(["sess-c1", "sess-c1"])
  })

  test("closing the desk and reopening it does not start a second queue: an older write still in flight cannot land over the newer one", async () => {
    gatheredTreeLeftAs(["d:reviews/#7"])
    const written: Array<string | null> = []
    const held: Array<() => void> = []
    /* ONE client across both mounts, as the shell has: the queue has to
       belong to it rather than to whichever desk happens to be standing. */
    const client = createFakeTendClient(
      ready([
        {
          ...aStation("reviews", "Reviews", [conversation]),
          view: { href: "/v1/views/reviews/deskremount", fingerprint: "deskremount" },
        },
      ]),
      {
        chat,
        fetchViewBundle: async () => rememberingSource,
        sessions: sessionVerbs({
          desk: async (_id: string, desk: string | null) => {
            written.push(desk)
            await new Promise<void>((release) => held.push(release))
          },
        }),
      },
    )
    const first = renderBoard(client)
    await waitFor(() => expect(first.container.querySelector("[data-remembering-desk]")).not.toBeNull())
    fireEvent.click(first.getByRole("button", { name: "Settle older" }))
    await waitFor(() => expect(written).toEqual(["older"]))

    /* The desk closes while its write is still in flight, and the same
       Worker is opened again. */
    first.unmount()
    const second = renderBoard(client)
    await waitFor(() => expect(second.container.querySelector("[data-remembering-desk]")).not.toBeNull())
    fireEvent.click(second.getByRole("button", { name: "Settle newer" }))
    /* The new desk's settle waits behind the old desk's write, rather than
       racing it down a queue of its own. */
    expect(written).toEqual(["older"])

    held[0]!()
    await waitFor(() => expect(written).toEqual(["older", "newer"]))
    held[1]!()
    await waitFor(() => expect(written.at(-1)).toBe("newer"))
  })

  test("a region's key takes the stage as its module's Desk, the conversation lent in", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull(),
    )
    const region = view.container.querySelector("[data-reviews-view]")!
    expect(region.getAttribute("data-stage-key")).toBe("none")

    fireEvent.click(view.getByRole("button", { name: "Open #7" }))

    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-desk]")).not.toBeNull(),
    )
    const desk = view.container.querySelector("[data-reviews-desk]")!
    expect(desk.getAttribute("data-reviews-desk")).toBe("#7")
    expect(desk.closest("[data-desk]")).not.toBeNull()
    expect(desk.getAttribute("data-desk-key")).toBe("#7")
    /* The shell's chat surface, placed where the desk put it. */
    await waitFor(() =>
      expect(desk.querySelector("[data-composer]")).not.toBeNull(),
    )
    /* The desk is a tab of its own, beside the page it opened from. */
    expect(view.getByRole("tab", { name: /#7/ }).getAttribute("aria-selected")).toBe("true")
    expect(view.getByRole("region", { name: "Reviews · #7 on stage" })).toBeDefined()
    /* Nothing is a rail any more; only the opener holds the key. */
    expect(
      view.container.querySelector("[data-reviews-view]")!.getAttribute("data-stage-key"),
    ).toBe("#7")
    expect(
      view.container.querySelector("[data-planner-view]")!.getAttribute("data-stage-key"),
    ).toBe("none")
    /* No card wears the staged mark — a desk is not a session. */
    expect(view.container.querySelector(".session-card--staged")).toBeNull()
  })

  test("a view opens another station's desk through the stage's openDesk — beside when asked (L1)", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.container.querySelector("[data-planner-view]")).not.toBeNull())
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () =>
      ({ left: 244, top: 0, width: 1196, height: 900, right: 1440, bottom: 900, x: 244, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.click(view.getByRole("button", { name: "Open the review beside" }))

    await waitFor(() => expect(view.container.querySelector("[data-reviews-desk]")).not.toBeNull())
    expect(view.container.querySelector("[data-reviews-desk]")!.getAttribute("data-reviews-desk")).toBe("#7")
    expect(view.getByRole("region", { name: "Reviews · #7 on stage" })).toBeDefined()
    /* Beside: the planner's page still stands in its own pane. */
    expect(view.container.querySelectorAll("[data-pane-path]").length).toBe(2)
    expect(view.container.querySelector("[data-planner-view]")).not.toBeNull()
  })

  test("a view opens another station's page through the stage's openStation; a station not on the board is refused in words", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.container.querySelector("[data-planner-view]")).not.toBeNull())
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () =>
      ({ left: 244, top: 0, width: 1196, height: 900, right: 1440, bottom: 900, x: 244, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.click(view.getByRole("button", { name: "Open nowhere" }))
    await waitFor(() => expect(view.getByText('No station "nowhere" is on the board.').closest("[role='status']")).not.toBeNull())
    expect(view.container.querySelectorAll("[data-pane-path]").length).toBe(1)

    fireEvent.click(view.getByRole("button", { name: "Open Reviews beside" }))
    await waitFor(() => expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull())
    expect(view.container.querySelectorAll("[data-pane-path]").length).toBe(2)
    expect(view.container.querySelector("[data-planner-view]")).not.toBeNull()
  })

  test("a view presses another station's action as the person through the stage's dispatchStation", async () => {
    const pressed: unknown[] = []
    const view = renderBoard({ ...deskClient(), dispatchAction: async (stationId, action, input) => { pressed.push({ stationId, action, input }); return {} } })
    await waitFor(() => expect(view.container.querySelector("[data-planner-view]")).not.toBeNull())
    fireEvent.click(view.getByRole("button", { name: "Close #7 in Reviews" }))
    await waitFor(() => expect(pressed).toEqual([{ stationId: "reviews", action: "close", input: { pr: 7, confirmed: true } }]))
  })

  test("a desk conversation streams an ordinary session owned by another station", async () => {
    let subscriptions = 0
    let disposals = 0
    const streamingChat: TendChatPort = {
      ...chat,
      subscribe: () => {
        subscriptions += 1
        return () => {
          disposals += 1
        }
      },
    }
    const stations = () => [
      {
        ...aStation("reviews", "Reviews"),
        view: { href: "/v1/views/reviews/cross-station", fingerprint: "cross-station" },
      },
      aStation("workers", "Workers", [conversation]),
    ]
    const client = createFakeTendClient(
      ready(stations()),
      {
        chat: streamingChat,
        fetchViewBundle: async () => reviewsSource,
      },
    )
    const view = renderBoard(client)
    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull(),
    )

    fireEvent.click(view.getByRole("button", { name: "Open #7" }))

    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-desk] [data-composer]")).not.toBeNull(),
    )
    await waitFor(() => expect(subscriptions).toBe(1))

    act(() => client.publish(ready(stations())))

    expect(subscriptions).toBe(1)
    expect(disposals).toBe(0)
  })

  test("what the desk attaches rides the words it sends, ahead of the board delta", async () => {
    /* A parked message stands in for typing: this DOM never fires a
       controlled textarea's change, and the stash restores through a press. */
    window.localStorage.setItem("tend.chat.stash.sess-c1", JSON.stringify(["soften 2"]))
    const view = renderBoard(deskClient())
    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull(),
    )
    fireEvent.click(view.getByRole("button", { name: "Open #7" }))
    await waitFor(() =>
      expect(view.getByRole("button", { name: "stashed · soften 2" })).toBeDefined(),
    )
    fireEvent.click(view.getByRole("button", { name: "stashed · soften 2" }))
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(spoken.length).toBe(1))
    expect(spoken[0]).toBe("soften 2\n\n[tend selection]\n#7 finding 2 · major")
  })

  test("⌘W, the tab's × and the region's own close all leave the desk", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull(),
    )
    const open = async () => {
      fireEvent.click(view.getByRole("button", { name: "Open #7" }))
      await waitFor(() =>
        expect(view.container.querySelector("[data-reviews-desk]")).not.toBeNull(),
      )
    }
    const gone = async () => {
      await waitFor(() =>
        expect(view.container.querySelector("[data-reviews-desk]")).toBeNull(),
      )
      expect(view.container.querySelector(".stage")).toBeNull()
      expect(view.queryByRole("tab", { name: /#7/ })).toBeNull()
    }

    await open()
    fireEvent.keyDown(window, { key: "w", metaKey: true })
    await gone()

    await open()
    fireEvent.click(view.getByRole("button", { name: "Close #7" }))
    await gone()

    await open()
    fireEvent.click(view.getByRole("button", { name: "Leave the desk" }))
    await gone()
  })

  /* ————— DK-09: a desk key that names a session ————— */

  test("a view with no Desk of its own answers a key naming a session with the session itself", async () => {
    gatheredTreeLeftAs(["d:planner/session:sess-p1"])
    const view = renderBoard(deskClient())
    /* Not the refusal note: the session, with the header that carries every
       verb, and its surface under it. */
    await waitFor(() => expect(view.getByRole("region", { name: /Q3 roadmap/ })).toBeDefined())
    expect(view.queryByText(/exports no desk/i)).toBeNull()
    expect(view.getByRole("tab", { name: /Q3 roadmap/ })).toBeDefined()
    /* The header's own verbs are here, on a desk. */
    expect(view.getAllByRole("button", { name: "More" }).length).toBeGreaterThan(0)
  })

  test("a view that will not load does not take the session with it: a broken authored view still opens the Worker", async () => {
    gatheredTreeLeftAs(["d:planner/session:sess-p1"])
    const view = renderBoard(
      createFakeTendClient(
        ready([
          {
            ...aStation("planner", "Planner", [aSession("sess-p1", "Q3 roadmap")]),
            view: { href: "/v1/views/planner/deskfp2", fingerprint: "deskfp2" },
          },
        ]),
        {
          chat,
          fetchViewBundle: async () => {
            throw new Error("the bundle did not build")
          },
        },
      ),
    )
    /* Opening a Worker is this route now (DK-09), so the view's fault must
       not cost the session its conversation, its verbs or its terminal. */
    await waitFor(() => expect(view.getByRole("region", { name: /Q3 roadmap/ })).toBeDefined())
    expect(view.queryByText(/desk failed/i)).toBeNull()
  })

  test("the note survives for a key that names nothing: no session, and no desk to put one on", async () => {
    gatheredTreeLeftAs(["d:planner/#9"])
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.getByText("This station’s view exports no desk.")).toBeDefined())
  })

  test("a desk keyed by a session that left the board leaves with it (DK-13)", async () => {
    gatheredTreeLeftAs(["d:planner/session:sess-gone"])
    const view = renderBoard(deskClient())
    /* The tab is that session's own desk, so it is pruned with the session
       rather than kept as a pane with a note where a name should be. */
    await waitFor(() => expect(view.queryByText("This session left the board.")).toBeNull())
    expect(view.container.querySelector("[data-tab-id='d:planner/session:sess-gone']")).toBeNull()
  })

  test("a view without a Desk export is told so and nothing moves", async () => {
    const warnings: unknown[][] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => {
      warnings.push(args)
    }
    try {
      const view = renderBoard(deskClient())
      await waitFor(() =>
        expect(view.container.querySelector("[data-planner-view]")).not.toBeNull(),
      )
      fireEvent.click(view.getByRole("button", { name: "Open #9" }))
      expect(view.container.querySelector(".stage")).toBeNull()
      expect(warnings.some((args) => String(args[0]).includes("exports no Desk"))).toBe(true)
      expect(warnings.some((args) => String(args[0]).includes("#9"))).toBe(true)
    } finally {
      console.warn = warn
    }
  })

  /* ————— DK-09: `⋯ → Open board` from outside the session's pane ————— */

  /* A view whose desk draws its own board region. It keeps every request
     the shell ever handed it, by id, so both halves show: the request
     landing once, and the shell handing it over only once — the desk's own
     answer is its business (`worker-desk.test.tsx`). */
  const boardAskedSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div", { "data-asked-view": "" })`,
    `export const Desk = (props) => {`,
    `  const [handed, setHanded] = runtime.useState([])`,
    `  const id = props.boardRequest === undefined ? undefined : props.boardRequest.id`,
    `  runtime.useEffect(() => { if (id !== undefined) setHanded((held) => [...held, id]) }, [id])`,
    `  return runtime.createElement("div", { "data-asked-desk": props.staged, "data-board-requests": handed.join(",") })`,
    `}`,
  ].join("\n")
  const sidebarRow = (view: RenderResult, name: RegExp) =>
    within(view.getByRole("complementary", { name: "Sidebar" })).getByRole("button", { name })
  const openBoardFrom = (row: HTMLElement, view: RenderResult) => {
    fireEvent.contextMenu(row)
    fireEvent.click(view.getByRole("menuitem", { name: /^Open board/ }))
  }

  test("⋯ → Open board on a row whose view draws its own desk asks THAT desk for its board, and never toggles the shell's sheet (DK-09)", async () => {
    const patches: unknown[] = []
    gatheredTreeLeftAs(["reviews"])
    const view = renderBoard(
      createFakeTendClient(
        ready([{ ...aStation("reviews", "Reviews", [conversation]), view: { href: "/v1/views/reviews/deskasked", fingerprint: "deskasked" } }]),
        {
          chat,
          fetchViewBundle: async () => boardAskedSource,
          patchBoard: async (input) => {
            patches.push(input)
          },
        },
      ),
    )
    await waitFor(() => expect(sidebarRow(view, /^Fixing #7/)).toBeDefined())
    openBoardFrom(sidebarRow(view, /^Fixing #7/), view)
    /* The verb opened the session's desk — the view's own — and the request
       landed on it, having arrived before the desk mounted. */
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-asked-desk='session:sess-c1']")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
    await waitFor(() => expect(desk.getAttribute("data-board-requests")).toBe("1"))
    /* The shell started no sheet board of its own: the desk answers, not
       the pane's sheet, which this desk never reads. */
    expect(patches).toEqual([])
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    /* Handed over once: the shell has let go of it, so the desk's later
       renders — a snapshot arriving — bring no second copy. */
    expect(desk.getAttribute("data-board-requests")).toBe("1")
    /* Asked again, from the tab's own ⋯ this time: a new request, never the
       old one repeated. */
    openBoardFrom(view.getByRole("tab", { name: /Fixing #7/ }), view)
    await waitFor(() => expect(desk.getAttribute("data-board-requests")).toBe("1,2"))
  })

  test("a request for a session that leaves the board before its desk is drawn goes with it — the session restored later is not handed a press made for a desk that is gone (DK-09)", async () => {
    const pending = new Map<string, (source: string) => void>()
    const reviews = { ...aStation("reviews", "Reviews", [conversation]), view: { href: "/v1/views/reviews/deskgone", fingerprint: "deskgone" } }
    const client = createFakeTendClient(ready([reviews]), {
      chat,
      fetchViewBundle: (href) => new Promise<string>((resolve) => pending.set(href, resolve)),
    })
    gatheredTreeLeftAs(["reviews"])
    const view = renderBoard(client)
    await waitFor(() => expect(sidebarRow(view, /^Fixing #7/)).toBeDefined())
    /* Open board while the view is still loading: the desk is not drawn,
       so the request stands. */
    openBoardFrom(sidebarRow(view, /^Fixing #7/), view)
    await waitFor(() => expect(pending.has("/v1/views/reviews/deskgone")).toBe(true))
    expect(view.container.querySelector("[data-asked-desk]")).toBeNull()
    /* The session is archived — it leaves the board — and comes back. */
    client.publish(ready([{ ...reviews, sessions: [] }]))
    await waitFor(() => expect(within(view.getByRole("complementary", { name: "Sidebar" })).queryByRole("button", { name: /^Fixing #7/ })).toBeNull())
    client.publish(ready([reviews]))
    await waitFor(() => expect(sidebarRow(view, /^Fixing #7/)).toBeDefined())
    /* Opened again, plainly, once the view is here: the desk is handed no
       request — the press was for a desk that left with the session. */
    pending.get("/v1/views/reviews/deskgone")!(boardAskedSource)
    fireEvent.click(sidebarRow(view, /^Fixing #7/))
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-asked-desk='session:sess-c1']")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
    /* And a fresh press reaches it, so the desk is not merely deaf. */
    openBoardFrom(view.getByRole("tab", { name: /Fixing #7/ }), view)
    await waitFor(() => expect(desk.getAttribute("data-board-requests")).toBe("2"))
  })

  test("⋯ → Open board on a row whose view has no desk lands on the session surface, which opens its sheet — and leaves one already open alone (DK-09)", async () => {
    const drawn: TendBoardSession = {
      ...aSession("sess-p1", "Q3 roadmap"),
      conversation: {
        program: "pi",
        status: "idle",
        revision: 1,
        epoch: 1,
        pendingRequests: 0,
        boards: { priorities: { name: "priorities", revision: 1, shapes: [] } },
      },
    }
    /* Left with the sheet closed, on the station's page. */
    boardLeftAs({ closedBoardSessions: ["sess-p1"], workspace: { active: "planner", tree: { kind: "tile", tabs: ["planner"], active: "planner" } } })
    const view = renderBoard(
      createFakeTendClient(
        ready([{ ...aStation("planner", "Planner", [drawn]), view: { href: "/v1/views/planner/deskfp2", fingerprint: "deskfp2" } }]),
        { chat, fetchViewBundle: async () => plannerSource },
      ),
    )
    await waitFor(() => expect(sidebarRow(view, /^Q3 roadmap/)).toBeDefined())
    openBoardFrom(sidebarRow(view, /^Q3 roadmap/), view)
    /* The session's desk is the shell's session surface here, and its sheet
       is the board the verb names. */
    expect(await view.findByRole("region", { name: "Board" })).toBeDefined()
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
    /* Open board is not a toggle: asked again, the sheet stays. The press
       is answered in the pane's effect, which the click's `act` has
       flushed by the time it returns — a toggle would already have closed
       the sheet and written the session into the closed set. */
    openBoardFrom(sidebarRow(view, /^Q3 roadmap/), view)
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
    /* And the pane's own toggle still closes it — the verb above is not a
       toggle because it asks, not because the sheet cannot close. */
    fireEvent.click(view.getByRole("button", { name: "Board · B" }))
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual(["sess-p1"])
  })
})

describe("explicit reload", () => {
  test("unmount aborts an in-flight reload publication wait", async () => {
    let started = false
    let aborted = false
    const station: TendBoardStation = {
      ...aStation("workers", "Workers"),
      pendingVersion: { fingerprint: "next" },
    }
    const client = createFakeTendClient(ready([station]), {
      reloadStation: async (_stationId, _expectedFingerprint, signal) => {
        started = true
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener(
            "abort",
            () => {
              aborted = true
              const error = new Error("The reload wait was aborted.")
              error.name = "AbortError"
              reject(error)
            },
            { once: true },
          )
        })
        return { fingerprint: "next", revision: 2 }
      },
    })
    const view = renderBoard(client)
    reloadAll(view)
    await waitFor(() => expect(started).toBe(true))

    view.unmount()
    await waitFor(() => expect(aborted).toBe(true))
  })

  test("one global action names the approved words and reloads every pending station", async () => {
    const reloaded: Array<{
      stationId: string
      expectedFingerprint: string
    }> = []
    const pending = (id: string, title: string): TendBoardStation => ({
      ...aStation(id, title),
      pendingVersion: { fingerprint: `${id}-next` },
    })
    const client = createFakeTendClient(
      ready([
        pending("workers", "Workers"),
        aStation("planner", "Planner"),
        pending("reviews", "Reviews"),
      ]),
      {
        reloadStation: async (stationId, expectedFingerprint) => {
          reloaded.push({ stationId, expectedFingerprint })
          return { fingerprint: `${stationId}-next`, revision: 1 }
        },
      },
    )
    const view = renderBoard(client)

    jump(view, "reload")
    const action = view.getByRole("option", { name: /Reload stations/ })
    expect(action.textContent).toContain("Reload stations")
    expect(action.textContent).toContain("2 outdated")
    fireEvent.click(action)

    await waitFor(() =>
      expect(reloaded).toEqual([
        { stationId: "workers", expectedFingerprint: "workers-next" },
        { stationId: "reviews", expectedFingerprint: "reviews-next" },
      ]),
    )

    act(() => client.publish(ready([aStation("planner", "Planner")])))
    await waitForReloadToLeave(view)
  })

  test("a committed default view settles even when its receipt names a later revision", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-next" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      pendingVersion: null,
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldStation]), {
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "workers-next", revision: 40 }
      },
    })
    const view = renderBoard(client)

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("a committed custom view settles even when its receipt names a later revision", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      view: {
        href: "/v1/views/workers/revision-a",
        fingerprint: "revision-a",
      },
      pendingVersion: { fingerprint: "revision-b" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      view: {
        href: "/v1/views/workers/revision-b",
        fingerprint: "revision-b",
      },
      pendingVersion: null,
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("revision-a") ? "old revision" : "new revision",
        )})`,
      ].join("\n"),
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "revision-b", revision: 40 }
      },
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("old revision")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await waitFor(() => expect(view.getByText("new revision")).toBeDefined())
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("a receipt the snapshot never honors releases the region once its view settles", async () => {
    /* The remote case observed live (2026-08-16): reload answers a receipt
       for the next fingerprint, but the machine's snapshot stream stalls, so
       the board keeps standing on the old fingerprint — whose bundle the
       daemon no longer serves. The region must not stay inert forever on a
       presentation that can no longer happen: once the view it actually has
       settles (here: its failure, after bounded retries) and further
       snapshots arrive without the receipt's fingerprint, the person gets
       their sessions back. */
    const stalled: TendBoardStation = {
      ...aStation("reviewers", "PR Reviewers", [
        aSession("s-review", "reviewing"),
      ]),
      view: {
        href: "/v1/views/reviewers/revision-a",
        fingerprint: "revision-a",
      },
      pendingVersion: { fingerprint: "revision-b" },
    }
    const client = createFakeTendClient(ready([stalled]), {
      fetchViewBundle: async () => {
        throw new Error(
          "The Tend daemon no longer serves this view bundle. The board catches up on its next snapshot.",
        )
      },
      reloadStation: async () => ({ fingerprint: "revision-b", revision: 2 }),
    })
    const { view, passBackoff } = renderBoardOnClock(client)
    await waitFor(() =>
      expect(view.getByText(/no longer serves this view bundle/)).toBeDefined(),
    )

    reloadAll(view)
    /* The stream still ticks — sessions keep resting and running — but no
       snapshot ever carries revision-b. The first ticks land while the
       view's bounded retries are still settling its failure; the later
       ones are the revisions that prove the presentation is not coming. */
    for (const revision of [2, 3, 4, 5, 6]) {
      act(() =>
        client.publish({
          ...ready([stalled]),
          snapshot: { revision, stations: [stalled] },
        }),
      )
      await passBackoff()
    }

    await waitFor(() =>
      expect(
        regionOf(view, "reviewers")
          .querySelector("[data-region-interior]")!
          .hasAttribute("inert"),
      ).toBe(false),
    )
  })

  test("a committed reload keeps its presentation fence across a stream outage", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      view: {
        href: "/v1/views/workers/outage-a",
        fingerprint: "outage-a",
      },
      pendingVersion: { fingerprint: "outage-b" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      view: {
        href: "/v1/views/workers/outage-b",
        fingerprint: "outage-b",
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("outage-a") ? "before outage" : "after recovery",
        )})`,
      ].join("\n"),
      reloadStation: async () => ({
        fingerprint: "outage-b",
        revision: 40,
      }),
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("before outage")).toBeDefined())

    reloadAll(view)
    await waitFor(() => expect(reloadInFlight(view)).toBe(true))

    act(() =>
      client.publish({
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "Tend lost its local service connection. Retry to reconnect.",
        },
        settings: someSettings,
        snapshot: { revision: 1, stations: [oldStation] },
      }),
    )
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(true)

    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await waitFor(() => expect(view.getByText("after recovery")).toBeDefined())
    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("a removed reload target settles without a later board revision", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-next" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldStation]), {
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "workers-next", revision: 40 }
      },
    })
    const view = renderBoard(client)

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([]),
        snapshot: { revision: 2, stations: [] },
      }),
    )
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    /* No station is left: the resting stage says so, not 'open one'. */
    expect(view.getByText("No stations yet")).toBeDefined()
    expect(view.getByRole("button", { name: "New station…" })).toBeDefined()
  })

  test("a newer pending default version does not strand the accepted reload", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-two" },
    }
    const newerPending: TendBoardStation = {
      ...oldStation,
      pendingVersion: { fingerprint: "workers-three" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldStation]), {
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "workers-two", revision: 40 }
      },
    })
    const view = renderBoard(client)

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newerPending]),
        snapshot: { revision: 2, stations: [newerPending] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() => expect(reloadInFlight(view)).toBe(false))
    expect(reloadStanding(view)).toBe(true)
  })

  test("a newer pending custom version does not strand the presented reload", async () => {
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      view: {
        href: "/v1/views/workers/coalesced-a",
        fingerprint: "coalesced-a",
      },
      pendingVersion: { fingerprint: "coalesced-b" },
    }
    const newerPending: TendBoardStation = {
      ...oldStation,
      view: {
        href: "/v1/views/workers/coalesced-b",
        fingerprint: "coalesced-b",
      },
      pendingVersion: { fingerprint: "coalesced-c" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("coalesced-a") ? "coalesced old" : "coalesced accepted",
        )})`,
      ].join("\n"),
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "coalesced-b", revision: 40 }
      },
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("coalesced old")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newerPending]),
        snapshot: { revision: 2, stations: [newerPending] },
      }),
    )
    await waitFor(() =>
      expect(view.getByText("coalesced accepted")).toBeDefined(),
    )
    await act(async () => finishRpc())

    await waitFor(() => expect(reloadInFlight(view)).toBe(false))
    expect(reloadStanding(view)).toBe(true)
  })

  test.each(["toString", "constructor", "__proto__"])(
    "prototype-named station id %s owns its exact reload presentation fence",
    async (stationId) => {
      const oldStation: TendBoardStation = {
        ...aStation(stationId, "Prototype station"),
        pendingVersion: { fingerprint: "prototype-next" },
      }
      const newStation = {
        ...oldStation,
        pendingVersion: null,
      }
      const calls: Array<{ stationId: string; expectedFingerprint: string }> = []
      const client = createFakeTendClient(ready([oldStation]), {
        reloadStation: async (id, expectedFingerprint) => {
          calls.push({ stationId: id, expectedFingerprint })
          return { fingerprint: expectedFingerprint, revision: 2 }
        },
      })
      const view = renderBoard(client)

      reloadAll(view)
      await waitFor(() =>
        expect(calls).toEqual([{ stationId, expectedFingerprint: "prototype-next" }]),
      )
      act(() =>
        client.publish({
          ...ready([newStation]),
          snapshot: { revision: 2, stations: [newStation] },
        }),
      )

      await waitForReloadToLeave(view)
    },
    /* Three whole-app renders each, at the end of a 58-file run: the
       default 5s budget is wall clock, not a claim about the code. */
    20_000,
  )

  test("an unplaced target acknowledges the committed default presentation once settled", async () => {
    const pending = (id: string, title: string): TendBoardStation => ({
      ...aStation(id, title),
      pendingVersion: { fingerprint: `${id}-next` },
    })
    const oldStations = [
      pending("workers", "Workers"),
      pending("planner", "Planner"),
    ]
    const newStations = [
      aStation("workers", "Workers next"),
      aStation("planner", "Planner next"),
    ]
    const started = new Set<string>()
    let releaseHeld!: () => void
    const held = new Promise<void>((resolve) => {
      releaseHeld = resolve
    })
    const client = createFakeTendClient(ready(oldStations), {
      reloadStation: async (stationId) => {
        started.add(stationId)
        if (stationId === "workers") await held
        return { fingerprint: `${stationId}-next`, revision: 2 }
      },
    })
    gatheredTreeLeftAs(["workers", "planner"])
    const view = render(<TendApp client={client} />)

    reloadAll(view)
    await waitFor(() => expect(started.size).toBe(2))
    /* Closing the tab takes the region off the board mid-reload: the
       target is now somewhere nobody can present it. */
    fireEvent.click(view.getByRole("button", { name: "Close Workers" }))

    act(() =>
      client.publish({
        ...ready(newStations),
        snapshot: { revision: 2, stations: newStations },
      }),
    )
    await act(async () => releaseHeld())

    await waitForReloadToLeave(view)
    /* The unplaced target settles through the snapshot, not through a
       mounted region; the placed one presents and stands in front. */
    expect(view.queryByRole("heading", { name: "Workers next" })).toBeNull()
    expect(view.getByRole("heading", { name: "Planner next" })).toBeDefined()
  })

  test("a superseded unplaced target cannot strand the visible workspace", async () => {
    const pending = (
      id: string,
      title: string,
      fingerprint: string,
    ): TendBoardStation => ({
      ...aStation(id, title),
      view: {
        href: `/v1/views/${id}/${fingerprint}-old`,
        fingerprint: `${fingerprint}-old`,
      },
      pendingVersion: { fingerprint },
    })
    const oldStations = [
      pending("workers", "Workers", "workers-next"),
      pending("planner", "Planner", "planner-next"),
    ]
    const newStations: TendBoardStation[] = [
      {
        ...oldStations[0]!,
        view: {
          href: "/v1/views/workers/workers-next",
          fingerprint: "workers-next",
        },
        pendingVersion: null,
      },
      {
        ...oldStations[1]!,
        view: {
          href: "/v1/views/planner/planner-newer",
          fingerprint: "planner-newer",
        },
        pendingVersion: null,
      },
    ]
    const client = createFakeTendClient(ready(oldStations), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("button", null, ${JSON.stringify(
          href,
        )})`,
      ].join("\n"),
      reloadStation: async (_stationId, expectedFingerprint) => ({
        fingerprint: expectedFingerprint,
        revision: 2,
      }),
    })
    gatheredTreeLeftAs(["workers"])
    const view = render(<TendApp client={client} />)
    await waitFor(() =>
      expect(view.getByText("/v1/views/workers/workers-next-old")).toBeDefined(),
    )

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready(newStations),
        snapshot: { revision: 2, stations: newStations },
      }),
    )

    await waitFor(() =>
      expect(view.getByText("/v1/views/workers/workers-next")).toBeDefined(),
    )
    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("an unplaced custom target releases after commit and remounts from the current href", async () => {
    let receiptStarted!: () => void
    let releaseReceipt!: () => void
    const receiptCalled = new Promise<void>((resolve) => {
      receiptStarted = resolve
    })
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      view: {
        href: "/v1/views/workers/hidden-a",
        fingerprint: "hidden-a",
      },
      pendingVersion: { fingerprint: "hidden-b" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      title: "Workers next",
      view: {
        href: "/v1/views/workers/hidden-b",
        fingerprint: "hidden-b",
      },
      pendingVersion: null,
    }
    const mismatchedStation: TendBoardStation = {
      ...newStation,
      title: "Workers mismatch",
      view: {
        href: "/v1/views/workers/hidden-c",
        fingerprint: "hidden-c",
      },
    }
    const fetched: string[] = []
    const client = createFakeTendClient(
      ready([oldStation, aStation("planner", "Planner")]),
      {
        fetchViewBundle: async (href) => {
          fetched.push(href)
          const words = href.endsWith("hidden-a")
            ? "old hidden control"
            : "new hidden control"
          return [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default () => runtime.createElement("button", null, ${JSON.stringify(words)})`,
          ].join("\n")
        },
        reloadStation: async () => {
          receiptStarted()
          await new Promise<void>((resolve) => {
            releaseReceipt = resolve
          })
          return { fingerprint: "hidden-b", revision: 2 }
        },
      },
    )
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("old hidden control")).toBeDefined())

    reloadAll(view)
    await act(async () => {
      await receiptCalled
      await Bun.sleep(0)
    })
    /* Closing the tab takes the target off the board mid-reload. */
    fireEvent.click(view.getByRole("button", { name: "Close Workers" }))
    act(() =>
      client.publish({
        ...ready([mismatchedStation, aStation("planner", "Planner")]),
        snapshot: {
          revision: 2,
          stations: [mismatchedStation, aStation("planner", "Planner")],
        },
      }),
    )
    await act(async () => releaseReceipt())
    /* Nothing from this station is mounted, so the committed receipt is the
       whole fence. The intermediate fingerprint may be coalesced away before
       this tab is opened again. */
    await waitForReloadToLeave(view)

    await act(async () =>
      client.publish({
        ...ready([newStation, aStation("planner", "Planner")]),
        snapshot: {
          revision: 3,
          stations: [newStation, aStation("planner", "Planner")],
        },
      }),
    )

    await waitForReloadToLeave(view)
    expect(view.queryByText("old hidden control")).toBeNull()
    /* Taking the tab again remounts the region from the new href. */
    jump(view, "Workers next")
    fireEvent.click(view.getByRole("option", { name: /^Workers next/ }))
    await waitFor(() => expect(view.getByText("new hidden control")).toBeDefined())
    expect(fetched).toEqual([
      "/v1/views/workers/hidden-a",
      /* Sidebar presentation loads an unplaced station’s current view too. */
      "/v1/views/workers/hidden-c",
      "/v1/views/workers/hidden-b",
    ])
  })

  test("commits inert interiors before the RPC and keeps old controls inert through the published handoff", async () => {
    let finishRpc!: () => void
    let finishBundle!: (source: string) => void
    let actionWasCommittedBeforeRpc = false
    const dispatched: string[] = []
    const oldStation: TendBoardStation = {
      ...aStation("workers", "Workers"),
      draw: { version: "A" },
      view: { href: "/v1/views/workers/ui-gap-a", fingerprint: "ui-gap-a" },
      pendingVersion: { fingerprint: "ui-gap-b" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      draw: { version: "B" },
      view: { href: "/v1/views/workers/ui-gap-b", fingerprint: "ui-gap-b" },
      pendingVersion: null,
    }
    let view: RenderResult
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => {
        const source = [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default (props) => runtime.createElement("button", {`,
          `  onClick: () => props.dispatch(${JSON.stringify(
            href.endsWith("ui-gap-a") ? "old-action" : "new-action",
          )}, {}),`,
          `}, ${JSON.stringify(href.endsWith("ui-gap-a") ? "old A" : "new B")})`,
        ].join("\n")
        return href.endsWith("ui-gap-a")
          ? source
          : new Promise<string>((resolve) => {
              finishBundle = resolve
            })
      },
      dispatchAction: async (_stationId, action) => {
        dispatched.push(action)
        return {}
      },
      reloadStation: async () => {
        actionWasCommittedBeforeRpc = regionOf(view, "workers")
          .querySelector("[data-region-interior]")!
          .hasAttribute("inert")
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "ui-gap-b", revision: 2 }
      },
    })
    view = renderBoard(client)
    await waitFor(() => expect(view.getByText("old A")).toBeDefined())

    fireEvent.click(view.getByText("old A"))
    await waitFor(() => expect(dispatched).toEqual(["old-action"]))
    reloadAll(view)

    await waitFor(() => expect(actionWasCommittedBeforeRpc).toBe(true))
    const oldInterior = regionOf(view, "workers").querySelector("[data-region-interior]")!
    expect(oldInterior.getAttribute("aria-busy")).toBe("true")
    fireEvent.click(view.getByText("old A"))
    expect(dispatched).toEqual(["old-action"])

    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await act(async () => finishRpc())
    expect(view.getByText("old A")).toBeDefined()
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(true)
    fireEvent.click(view.getByText("old A"))
    expect(dispatched).toEqual(["old-action"])

    await act(async () =>
      finishBundle(
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default (props) => runtime.createElement("button", {`,
          `  onClick: () => props.dispatch("new-action", {}),`,
          `}, "new B")`,
        ].join("\n"),
      ),
    )
    await waitFor(() => expect(view.getByText("new B")).toBeDefined())
    await waitFor(() =>
      expect(
        regionOf(view, "workers")
          .querySelector("[data-region-interior]")!
          .hasAttribute("inert"),
      ).toBe(false),
    )
    fireEvent.click(view.getByText("new B"))
    await waitFor(() =>
      expect(dispatched).toEqual(["old-action", "new-action"]),
    )
  })

  test("a refused reload leaves the action available and says why", async () => {
    const station: TendBoardStation = {
      ...aStation("workers", "Workers"),
      pendingVersion: { fingerprint: "next" },
    }
    const view = renderBoard(createFakeTendClient(ready([station]), {
          reloadStation: async () => {
            throw new Error("The station could not be reloaded.")
          },
      }),
    )

    reloadAll(view)

    /* The refusal is a toast a person can see (h8), not a screen-reader
       line: the chip staying "outdated" comes with its reason. */
    await waitFor(() =>
      expect(view.getByText("The station could not be reloaded.").closest("[role='status']")).not.toBeNull(),
    )
    expect(reloadInFlight(view)).toBe(false)
    expect(reloadStanding(view)).toBe(true)
  })

  /* UX-09 (TDA-01): a failed view is named in the header's state slot —
     which failure, and the sentence behind its word. */
  const viewFailureOf = () => {
    const slot = document.querySelector("[data-view-failure]")
    return slot === null
      ? null
      : {
          kind: slot.getAttribute("data-view-failure"),
          sentence: slot.querySelector("[data-header-state-detail]")?.textContent ?? null,
        }
  }

  test("a replacement bundle failure keeps the barrier and retries until that view presents", async () => {
    let finishRpc!: () => void
    let replacementFetches = 0
    /* The retry's success is the test's to release: the barrier is
       asserted while the failure still stands, so a fast retry must not
       present the view before the assertion reads the interior. */
    let releaseRetry!: () => void
    const retryReleased = new Promise<void>((resolve) => {
      releaseRetry = resolve
    })
    const oldStation: TendBoardStation = {
      ...aStation("retry-view", "Retry view"),
      view: {
        href: "/v1/views/retry-view/retry-a",
        fingerprint: "retry-a",
      },
      pendingVersion: { fingerprint: "retry-b" },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      view: {
        href: "/v1/views/retry-view/retry-b",
        fingerprint: "retry-b",
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => {
        if (href.endsWith("retry-a")) {
          return [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default () => runtime.createElement("p", null, "old retry view")`,
          ].join("\n")
        }
        replacementFetches += 1
        if (replacementFetches === 1) throw new Error("the bridge blinked")
        await retryReleased
        return [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default () => runtime.createElement("p", null, "new retry view")`,
        ].join("\n")
      },
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "retry-b", revision: 2 }
      },
    })
    const { view, passBackoff } = renderBoardOnClock(client)
    await waitFor(() => expect(view.getByText("old retry view")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() =>
      expect(viewFailureOf()).toEqual({ kind: "fetch", sentence: "the bridge blinked" }),
    )
    expect(
      regionOf(view, "retry-view")
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(true)
    expect(reloadInFlight(view)).toBe(true)

    releaseRetry()
    await passBackoff()
    await waitFor(
      () => expect(view.getByText("new retry view")).toBeDefined(),
      { timeout: 1_500 },
    )
    expect(replacementFetches).toBe(2)
    /* The barrier lifts on the update after the view presents (the reload
       settles once the fetched module is installed); it is asserted, not
       assumed to land in the same commit. */
    await waitFor(() =>
      expect(
        regionOf(view, "retry-view")
          .querySelector("[data-region-interior]")!
          .hasAttribute("inert"),
      ).toBe(false),
    )
    expect(reloadStanding(view)).toBe(false)
  })

  test.each([
    [
      "a permanent module failure",
      "module" as const,
      { kind: "module", sentence: "The view module does not default-export a React component." },
    ],
    [
      "repeated bundle fetch failure",
      "fetch" as const,
      { kind: "fetch", sentence: "the bridge stays down" },
    ],
  ])("%s settles into the existing fallback after bounded retries", async (_, mode, failure) => {
    let finishRpc!: () => void
    let replacementFetches = 0
    const oldStation: TendBoardStation = {
      ...aStation(`bounded-${mode}`, `Bounded ${mode}`),
      view: {
        href: `/v1/views/bounded-${mode}/bounded-${mode}-a`,
        fingerprint: `bounded-${mode}-a`,
      },
      pendingVersion: { fingerprint: `bounded-${mode}-b` },
    }
    const newStation: TendBoardStation = {
      ...oldStation,
      view: {
        href: `/v1/views/bounded-${mode}/bounded-${mode}-b`,
        fingerprint: `bounded-${mode}-b`,
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldStation]), {
      fetchViewBundle: async (href) => {
        if (href.endsWith("-a")) {
          return [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default () => runtime.createElement("p", null, "old bounded view")`,
          ].join("\n")
        }
        replacementFetches += 1
        if (mode === "fetch") throw new Error("the bridge stays down")
        return "export default 42"
      },
      reloadStation: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: `bounded-${mode}-b`, revision: 2 }
      },
    })
    const { view, clock, advanceSettled } = renderBoardOnClock(client)
    await waitFor(() => expect(view.getByText("old bounded view")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newStation]),
        snapshot: { revision: 2, stations: [newStation] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() => expect(viewFailureOf()).toEqual(failure))
    expect(
      regionOf(view, newStation.id)
        .querySelector("[data-region-interior]")!
        .hasAttribute("inert"),
    ).toBe(true)
    /* Three attempts. The first two failures back off the product's own
       delays, 250 then 500 ms, and not a millisecond sooner; the third
       failure settles and arms nothing more. */
    for (const [attempt, delayMs] of [[1, 250], [2, 500]] as const) {
      await waitFor(() => expect(replacementFetches).toBe(attempt))
      await waitFor(() => expect(clock.pending()).toEqual([delayMs]))
      await advanceSettled(delayMs - 1)
      expect(replacementFetches).toBe(attempt)
      await advanceSettled(1)
    }
    await waitFor(() => expect(replacementFetches).toBe(3))
    await waitFor(() =>
      expect(
        regionOf(view, newStation.id)
          .querySelector("[data-region-interior]")!
          .hasAttribute("inert"),
      ).toBe(false),
    )
    expect(clock.pending()).toEqual([])
    expect(replacementFetches).toBe(3)
    expect(viewFailureOf()).toEqual(failure)
    expect(reloadStanding(view)).toBe(false)
  })
})

describe("⌘K jumps to stations and sessions", () => {
  const busyClient = () =>
    createFakeTendClient(
      ready([
        aStation("pr-babysitters", "PR Babysitters", [
          aSession("sess-15", "PR #15 · registro auth"),
          aSession("sess-16", "PR #16 · netlify move"),
        ]),
        aStation("workers", "Workers", [
          aSession("sess-w1", "TICKET-114 · wheel focus ring"),
        ]),
      ]),
    )

  test("typing lists matching stations, and choosing one stands its tab in front", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers"])
    const view = renderBoard(busyClient())

    jump(view, "workers")
    fireEvent.click(view.getByRole("option", { name: /^Workers/ }))

    expect(regionIds(view)).toEqual(["pr-babysitters", "workers"])
    expect(
      view.getByRole("tab", { name: /Workers/ }).getAttribute("aria-selected"),
    ).toBe("true")
  })

  test("choosing a station that was never placed lands it in the first tile", () => {
    gatheredTreeLeftAs(["workers"])
    const view = renderBoard(busyClient())

    /* A session's name answers in the Sessions section; a station's in
       Stations. */
    jump(view, "netlify")
    expect(view.getByRole("option", { name: /PR #16 · netlify move/ })).toBeDefined()

    jump(view, "PR Babysitters")
    fireEvent.click(view.getByRole("option", { name: /^PR Babysitters/ }))

    /* It joins the focused pane in front of the page that stood there. */
    expect(regionIds(view)).toEqual(["pr-babysitters", "workers"])
    expect(
      view
        .getByRole("tab", { name: /PR Babysitters/ })
        .getAttribute("aria-selected"),
    ).toBe("true")
  })

  test("the jump never disturbs the workspace when closed without a choice", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers"])
    const view = renderBoard(busyClient())

    jump(view, "nothing here")
    expect(view.queryByRole("option")).toBeNull()
    expect(view.getByText("No matches")).toBeDefined()

    fireEvent.keyDown(view.getByRole("combobox", { name: "Jump to" }), { key: "Escape" })
    expect(view.queryByRole("dialog", { name: "Jump to" })).toBeNull()
    expect(regionIds(view)).toEqual(["pr-babysitters", "workers"])
  })

  test("ignores case and surrounding space", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers"])
    const view = renderBoard(busyClient())

    jump(view, "  WORKERS  ")

    expect(view.getAllByRole("option").length).toBeGreaterThan(0)
    expect(view.getByRole("option", { name: /^Workers/ })).toBeDefined()
  })

  test("an authored view keeps whole props and the tend/kit runtime through an ordinary visit", async () => {
    const sessions = [
      aSession("sess-15", "PR #15 · registro auth"),
      aSession("sess-16", "PR #16 · netlify move"),
    ]
    const station: TendBoardStation = {
      ...aStation("pr-babysitters", "PR Babysitters", sessions),
      view: {
        href: "/v1/views/pr-babysitters/search-whole",
        fingerprint: "search-whole",
      },
    }
    const client = createFakeTendClient(ready([station]), {
      fetchViewBundle: async () =>
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `const tendUi = globalThis[globalThis.Symbol.for("tend.view.tend/kit")]`,
          `export default (props) => runtime.createElement(`,
          `  "div",`,
          `  null,`,
          `  runtime.createElement("p", { "data-custom-prop-names": "" }, props.sessions.map((session) => session.displayName).join(" | ")),`,
          `  runtime.createElement("p", { "data-custom-runtime-names": "" }, tendUi.useStationView().sessions.map((session) => session.displayName).join(" | ")),`,
          `)`,
        ].join("\n"),
    })
    gatheredTreeLeftAs(["pr-babysitters"])
    const view = renderBoard(client)
    await waitFor(() =>
      expect(
        view.container.querySelector("[data-custom-runtime-names]"),
      ).not.toBeNull(),
    )

    const allNames = sessions.map((session) => session.displayName).join(" | ")
    expect(
      view.container.querySelector("[data-custom-prop-names]")?.textContent,
    ).toBe(allNames)
    expect(
      view.container.querySelector("[data-custom-runtime-names]")?.textContent,
    ).toBe(allNames)
  })
})

describe("the connection banner", () => {
  test("shows the issue and retries when asked", async () => {
    let retries = 0
    const client = createFakeTendClient(
      {
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "Tend lost its local service connection. Retry to reconnect.",
        },
        settings: someSettings,
      },
      {
        retry: async () => {
          retries += 1
        },
      },
    )
    const view = renderBoard(client)

    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    fireEvent.click(view.getByRole("button", { name: "Retry" }))

    await waitFor(() => expect(retries).toBe(1))
  })

  test("offers no retry for a daemon of a different build", () => {
    const view = renderBoard(createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "daemon-build-skew",
            message:
              "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.",
          },
          settings: someSettings,
      }),
    )

    expect(view.getByRole("alert").textContent).toContain("build skew")
    expect(view.getByRole("alert").getAttribute("title")).toContain("Quit Tend and open it again to replace it.")
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
  })

  test("stays out of the way while the board is healthy", () => {
    const view = renderBoard(createFakeTendClient(ready([aStation("w", "Workers")])))

    expect(view.queryByRole("alert")).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
  })
})

describe("a region's frame", () => {
  test("grays the interior of a failing loop", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aStation(
              "pr-babysitters",
              "PR Babysitters",
              [aSession("sess-15", "PR #15")],
              { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
            ),
            aStation("workers", "Workers", [aSession("sess-w1", "TICKET-114")]),
        ]),
      ),
    )

    const failing = regionOf(view, "pr-babysitters").querySelector("[data-region-interior]")
    const healthy = regionOf(view, "workers").querySelector("[data-region-interior]")

    expect(failing?.hasAttribute("data-failing")).toBe(true)
    expect(healthy?.hasAttribute("data-failing")).toBe(false)
    /* The shell's banner says the word; the sentence is its tooltip (h1). */
    expect(view.getByRole("alert")).toBeDefined()
  })

  test("marks the whole region when the frame is critical", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aStation("shared", "shared", [], {
              kind: "duplicate-id",
              detail: 'Directories alpha and beta both declare "shared".',
            }),
        ]),
      ),
    )

    expect(view.getByRole("alert")).toBeDefined()
  })

  test("leaves the region alone for a frame that is merely news", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aStation("remote", "Remote", [], {
              kind: "provisioning",
              detail: "Uploading the Tend daemon to dev-brian…",
            }),
        ]),
      ),
    )

    const region = regionOf(view, "remote")
    expect(region.querySelector("[data-region-interior]")?.hasAttribute("data-failing")).toBe(false)
    expect(view.queryByRole("alert")).toBeNull()
  })
})

describe("settings", () => {
  /* The sidebar's foot opens Settings as a page tab (h6). */
  const openSettings = (view: RenderResult) => {
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    return view.getByRole("tab", { name: /Settings/ })
  }

  test("opens from the sidebar's foot as a page, with the served settings and the daemon's stations directory in it", async () => {
    const view = renderBoard(createFakeTendClient(ready([]), {
      listStations: async () => ({ directory: "/Users/sample/dev/stations", stations: [] }),
    }))

    expect(view.queryByRole("tab", { name: /Settings/ })).toBeNull()
    openSettings(view)

    /* One section at a time (page 5 G15 A): Appearance opens first — Light
       · Dark as one choice, the chosen one washed (TDA-20 / TDA-40). */
    const [light, dark] = view.getAllByRole("radio")
    expect(light?.getAttribute("aria-checked")).toBe("true")
    expect(dark?.getAttribute("aria-checked")).toBe("false")
    /* Every section reads inside the same 560px measure (TDA-20). */
    expect((view.container.querySelector("[data-settings-measure]") as HTMLElement).style.maxWidth).toBe("560px")
    fireEvent.click(view.getByRole("button", { name: "Stations" }))
    expect(
      ((await view.findByLabelText("Stations directory")) as HTMLInputElement).value,
    ).toBe("/Users/sample/dev/stations")
    expect(view.queryByLabelText("Repository path")).toBeNull()
  })

  test("closes like any tab, with ⌘W", () => {
    const view = renderBoard(createFakeTendClient(ready([])))
    openSettings(view)

    fireEvent.keyDown(window, { key: "w", metaKey: true })

    expect(view.queryByRole("tab", { name: /Settings/ })).toBeNull()
  })

  test("saves the appearance as soon as it is chosen", async () => {
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([]), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
    })
    const view = renderBoard(client)
    openSettings(view)

    fireEvent.click(view.getByRole("radio", { name: /dark/i }))

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]).toEqual({
      appearance: "dark",
      stationsDirectory: "/Users/sample/.config/tend/stations",
    })
  })

  test("saves a path when focus leaves the field", async () => {
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([]), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
      listStations: async () => ({ directory: "/Users/sample/.config/tend/stations", stations: [] }),
    })
    const view = renderBoard(client)
    openSettings(view)
    fireEvent.click(view.getByRole("button", { name: "Stations" }))

    const field = await view.findByLabelText("Stations directory")
    fireEvent.input(field, { target: { value: "/Users/sample/stations" } })
    fireEvent.blur(field)

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.stationsDirectory).toBe("/Users/sample/stations")
  })

  test("says so when the settings could not be saved", async () => {
    const client = createFakeTendClient(ready([]), {
      updateSettings: () =>
        Promise.reject(new Error("The stations directory is unavailable.")),
    })
    const view = renderBoard(client)
    openSettings(view)

    await act(async () => {
      fireEvent.click(view.getByRole("radio", { name: /dark/i }))
    })

    expect(view.getByRole("alert").textContent).toBe(
      "The stations directory is unavailable.",
    )
  })
})

describe("appearance", () => {
  /** The OS's colour scheme, under the test's hand: one list for the dark
   *  query that answers `dark` and tells its listeners when that changes;
   *  every other query keeps the screen's own answer. */
  let restoreMatchMedia: () => void = () => {}
  const installColorScheme = (dark: boolean) => {
    const base = window.matchMedia
    restoreMatchMedia = () => {
      window.matchMedia = base
    }
    const listeners = new Set<() => void>()
    const list = {
      matches: dark,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }
    window.matchMedia = ((query: string) => (query === "(prefers-color-scheme: dark)" ? list : base(query))) as typeof window.matchMedia
    return {
      set: (next: boolean) => {
        list.matches = next
        act(() => {
          for (const listener of listeners) listener()
        })
      },
    }
  }
  afterEach(() => restoreMatchMedia())

  test("System resolves to the OS's face, follows the OS while chosen, and stays the saved choice", async () => {
    const os = installColorScheme(true)
    const applied: string[] = []
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([], { ...someSettings, appearance: "system" }), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
    })
    const view = render(
      <TendApp
        client={client}
        nativeAppearance={{
          apply: async (appearance) => {
            applied.push(appearance)
          },
        }}
      />,
    )
    /* The document and the board's memory get the resolved face — never the
       word "system". The native window hears the preference itself, once:
       System hands the shell back to the OS, and the OS's later changes are
       the shell's to follow, not something the board relays. */
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("dark"))
    expect(applied).toEqual(["system"])
    expect(rememberedBoard().appearance).toBe("dark")

    os.set(false)
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("light"))
    expect(applied).toEqual(["system"])
    expect(rememberedBoard().appearance).toBe("light")

    /* Settings still shows System chosen, and choosing it again saves the
       preference, not a colour. */
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    expect(view.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true")
    fireEvent.click(view.getByRole("radio", { name: "Light" }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.appearance).toBe("light")
  })

  test("an explicit Light or Dark ignores the OS, before and after a spell of System", async () => {
    const os = installColorScheme(false)
    const client = createFakeTendClient(ready([], { ...someSettings, appearance: "dark" }))
    render(<TendApp client={client} />)
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("dark"))
    os.set(true)
    expect(document.documentElement.dataset.appearance).toBe("dark")

    /* Served System follows the OS (now dark); served Light lets it go. */
    act(() => client.publish(ready([], { ...someSettings, appearance: "system" })))
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("dark"))
    os.set(false)
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("light"))
    act(() => client.publish(ready([], { ...someSettings, appearance: "light" })))
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("light"))
    os.set(true)
    expect(document.documentElement.dataset.appearance).toBe("light")
  })

  test("dresses the document and the native window in the served appearance", async () => {
    const applied: string[] = []
    const client = createFakeTendClient(
      ready([], { ...someSettings, appearance: "dark" }),
    )

    const view = render(
      <TendApp
        client={client}
        nativeAppearance={{
          apply: async (appearance) => {
            applied.push(appearance)
          },
        }}
      />,
    )

    await waitFor(() =>
      expect(document.documentElement.dataset.appearance).toBe("dark"),
    )
    expect(applied).toEqual(["dark"])

    act(() => client.publish(ready([], { ...someSettings, appearance: "light" })))

    await waitFor(() =>
      expect(document.documentElement.dataset.appearance).toBe("light"),
    )
    expect(applied).toEqual(["dark", "light"])
  })

  test("choosing System releases the native pin even while the face stays the same, and an explicit choice pins again", async () => {
    /* No hand on the OS here: the explicit choice starts on the very face
       the screen answers for the dark query, so entering System changes
       nothing the board can see — only what the shell is told. This is the
       transition a face-keyed native update would miss: the shell would keep
       the explicit pin and never hear that the OS is in charge again. */
    const osFace = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    const otherFace = osFace === "dark" ? "light" : "dark"
    const applied: string[] = []
    const client = createFakeTendClient(ready([], { ...someSettings, appearance: osFace }))
    render(
      <TendApp
        client={client}
        nativeAppearance={{
          apply: async (preference) => {
            applied.push(preference)
          },
        }}
      />,
    )
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe(osFace))
    expect(applied).toEqual([osFace])
    expect(rememberedBoard().appearance).toBe(osFace)

    act(() => client.publish(ready([], { ...someSettings, appearance: "system" })))
    await waitFor(() => expect(applied).toEqual([osFace, "system"]))
    /* The rendered face and the board's memory stay concrete and unchanged. */
    expect(document.documentElement.dataset.appearance).toBe(osFace)
    expect(rememberedBoard().appearance).toBe(osFace)

    act(() => client.publish(ready([], { ...someSettings, appearance: otherFace })))
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe(otherFace))
    expect(applied).toEqual([osFace, "system", otherFace])
    expect(rememberedBoard().appearance).toBe(otherFace)
  })
})

describe("session affordances", () => {





  test("the header's sheet toggle opens today's board beside the chat and remembers it closed", async () => {
    const worker: TendBoardSession = {
      ...aSession("sess-w1", "Worker one"),
      conversation: {
        program: "pi",
        status: "idle",
        revision: 1,
        epoch: 1,
        pendingRequests: 0,
        boards: { priorities: { name: "priorities", revision: 1, shapes: [] } },
      },
    }
    const view = renderBoard(
      createFakeTendClient(ready([aStation("workers", "Workers", [worker])])),
    )
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)

    const toggle = await view.findByRole("button", { name: "Board · B" })
    expect(await view.findByRole("region", { name: "Board" })).toBeDefined()

    fireEvent.click(toggle)
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual(["sess-w1"])

    /* B from outside a field toggles it back. */
    fireEvent.keyDown(window, { key: "b" })
    expect(await view.findByRole("region", { name: "Board" })).toBeDefined()
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
  })

  test("the same toggle starts a first board when the conversation has none", async () => {
    const patches: unknown[] = []
    const worker: TendBoardSession = {
      ...aSession("sess-w1", "Worker one"),
      conversation: {
        program: "pi",
        status: "idle",
        revision: 1,
        epoch: 1,
        pendingRequests: 0,
      },
    }
    const view = renderBoard(
      createFakeTendClient(ready([aStation("workers", "Workers", [worker])]), {
        patchBoard: async (input) => {
          patches.push(input)
        },
      }),
    )
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)
    const toggle = await view.findByRole("button", { name: "Board · B" })

    fireEvent.click(toggle)
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ session: "sess-w1", ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] })
  })

  test("the header renames inline: R opens the field, Enter saves, Esc cancels", async () => {
    const renames: Array<{ id: string; displayName: string }> = []
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      {
        sessions: sessionVerbs({
          rename: async (id, identity) => {
            renames.push({ id, displayName: identity.displayName })
          },
        }),
        attachment: noAttachment,
      },
    )
    const view = renderBoard(client)
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)

    fireEvent.keyDown(window, { key: "r" })
    const field = view.getByLabelText("Session name") as HTMLInputElement
    expect(field.value).toBe("Worker one")
    fireEvent.keyDown(field, { key: "Escape" })
    expect(view.queryByLabelText("Session name")).toBeNull()
    expect(renames).toEqual([])

    fireEvent.keyDown(window, { key: "r" })
    const again = view.getByLabelText("Session name") as HTMLInputElement
    fireEvent.input(again, { target: { value: "Worker prime" } })
    fireEvent.keyDown(again, { key: "Enter" })
    await waitFor(() => expect(renames).toEqual([{ id: "sess-w1", displayName: "Worker prime" }]))
    expect(view.queryByLabelText("Session name")).toBeNull()
  })

  test("the ordinary conversation title starts editing on the first click of a double-click", async () => {
    const renames: Array<{ id: string; displayName: string }> = []
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      {
        sessions: sessionVerbs({
          rename: async (id, identity) => { renames.push({ id, displayName: identity.displayName }) },
        }),
        attachment: noAttachment,
      },
    )
    const view = renderBoard(client)
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)
    fireEvent.click(view.getByRole("button", { name: "Worker one" }), { detail: 1 })
    const field = view.getByRole("textbox", { name: "Session name" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "Worker two" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(renames).toEqual([{ id: "sess-w1", displayName: "Worker two" }]))
  })

  test("the header's ⋯ archives the session and closes its tab", async () => {
    const archived: string[] = []
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      {
        sessions: sessionVerbs({
          archive: async (id) => {
            archived.push(id)
          },
        }),
        attachment: noAttachment,
      },
    )
    const view = renderBoard(client)
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)

    fireEvent.click(headerMore(view))
    fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    await waitFor(() => expect(archived).toEqual(["sess-w1"]))
    await waitFor(() => expect(tabIdsOf(view)).toEqual(["workers"]))
  })

  test("a resting session's stage offers Wake, and the terminal follows the revive", async () => {
    const revived: string[] = []
    const client = createFakeTendClient(
      ready([
        aStation("pr-reviewers", "PR Reviewers", [
          aSession("sess-r1", "Reviewer one", false),
        ]),
      ]),
      {
        sessions: sessionVerbs({
          revive: async (id) => {
            revived.push(id)
          },
        }),
        attachment: {
          attach: async () => {},
          write: async () => {},
          resize: async () => {},
          detach: async () => {},
        },
      },
    )
    const view = renderBoard(client)
    await act(async () => {
      fireEvent.click(view.getAllByRole("button", { name: /^Reviewer one/ })[0]!)
    })

    /* Resting: no terminal, no apology — the one thing to do is Wake. */
    const stage = view.container.querySelector("[data-resting-shell]")
    expect(stage).not.toBeNull()
    expect(stage?.querySelector("[data-terminal]")).toBeNull()
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Revive" }))
    })
    expect(revived).toEqual(["sess-r1"])
    /* The pane opens at the press, in the terminal's opening state, and
       the resting stage is gone before the snapshot answers. */
    expect(view.container.querySelector("[data-resting-shell]")).toBeNull()
    expect(view.container.querySelector("[data-terminal-stage][data-waking] [data-terminal-state='connecting']")).not.toBeNull()
    expect(view.getByRole("status").textContent).toContain("opening")

    /* The snapshot flips alive: the stage attaches on the same render. */
    await act(async () => {
      client.publish(
        ready([
          aStation("pr-reviewers", "PR Reviewers", [
            aSession("sess-r1", "Reviewer one", true),
          ]),
        ]),
      )
    })
    expect(
      view.container.querySelector("[data-terminal-stage] [data-terminal]"),
    ).not.toBeNull()
    expect(view.queryByRole("button", { name: "Wake" })).toBeNull()
  })

  test("a refused revive puts the resting stage back with the reason", async () => {
    const client = createFakeTendClient(
      ready([
        aStation("pr-reviewers", "PR Reviewers", [
          aSession("sess-r1", "Reviewer one", false),
        ]),
      ]),
      {
        sessions: sessionVerbs({
          revive: async () => {
            throw new Error("The machine is away.")
          },
        }),
      },
    )
    const view = renderBoard(client)
    await act(async () => {
      fireEvent.click(view.getAllByRole("button", { name: /^Reviewer one/ })[0]!)
    })
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Revive" }))
    })
    expect(view.container.querySelector("[data-resting-shell]")).not.toBeNull()
    expect(view.getByRole("alert").textContent).toBe("The machine is away.")
  })

})


describe("the Archive page", () => {
  test("lists closed boards with their owner and restores them", async () => {
    const worker: TendBoardSession = {
      ...aSession("sess-w1", "Worker one"),
      conversation: {
        program: "pi",
        status: "idle",
        revision: 1,
        epoch: 1,
        pendingRequests: 0,
      },
    }
    const shelf: TendArchivedBoard[] = [
      {
        sessionId: worker.id,
        boardId: "cycle-26-priorities",
        name: "Cycle 26 Priorities",
      },
    ]
    const restored: Array<{ sessionId: string; boardId: string }> = []
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [worker])]),
      {
        boardArchive: {
          archived: async (sessionId) =>
            shelf.filter((board) => board.sessionId === sessionId),
          restore: async (sessionId, boardId) => {
            restored.push({ sessionId, boardId })
            const index = shelf.findIndex(
              (board) =>
                board.sessionId === sessionId && board.boardId === boardId,
            )
            if (index !== -1) shelf.splice(index, 1)
          },
          delete: async () => {},
        },
      },
    )
    const view = renderBoard(client)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive" }))
    })

    const page = view.getByRole("tab", { name: /Archive/ })
    expect(page).toBeDefined()
    const row = await view.findByText("Cycle 26 Priorities")
    expect(view.getByText("Boards · Worker one")).toBeDefined()

    await act(async () => {
      fireEvent.click(within(row.parentElement as HTMLElement).getByRole("button", { name: "Restore" }))
    })

    expect(restored).toEqual([
      { sessionId: "sess-w1", boardId: "cycle-26-priorities" },
    ])
    await waitFor(() => expect(view.getByText("Nothing archived")).toBeDefined())
  })

  test("archive and restore round-trip through the drawer", async () => {
    const shelf: TendArchivedSession[] = []
    const restored: string[] = []
    const client = createFakeTendClient(
      ready([
        aStation("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          archive: async (id) => {
            shelf.push({
              stationId: "workers",
              id,
              displayName: "Worker one",
            })
          },
          archived: async () => [...shelf],
          restore: async (id) => {
            restored.push(id)
            const index = shelf.findIndex((entry) => entry.id === id)
            if (index !== -1) shelf.splice(index, 1)
          },
        }),
      },
    )
    const view = renderBoard(client)

    /* The verb lives on the session's header ⋯ (h3); the row opens it. */
    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)
    fireEvent.click(headerMore(view))
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    })
    /* The sidebar's foot opens the Archive page. */
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive" }))
    })
    const row = await view.findByText("Worker one", { selector: "[data-pane-body='p:archive'] span" })

    await act(async () => {
      fireEvent.click(within(row.parentElement as HTMLElement).getByRole("button", { name: "Restore" }))
    })

    expect(restored).toEqual(["sess-w1"])
    /* Restore reads the archive again — now empty. */
    await waitFor(() => expect(view.getByText("Nothing archived")).toBeDefined())
  })

  test("says so when the archive cannot be read, and offers Retry", async () => {
    const client = createFakeTendClient(ready([]), {
      sessions: sessionVerbs({
        archived: async () => {
          throw new Error("There is no daemon behind this board.")
        },
      }),
    })
    const view = renderBoard(client)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive" }))
    })

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "There is no daemon behind this board.",
      ),
    )
    expect(view.getByRole("button", { name: "Retry" })).toBeDefined()
  })

  test("closes from its tab's ×", async () => {
    const client = createFakeTendClient(ready([]))
    const view = renderBoard(client)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive" }))
    })
    await waitFor(() => expect(view.getByText("Nothing archived")).toBeDefined())

    fireEvent.click(view.getByRole("button", { name: "Close Archive" }))
    expect(view.queryByRole("tab", { name: /Archive/ })).toBeNull()
  })
})


describe("dragging a workspace tab", () => {
  const threeStations = () =>
    ready([
      aStation("workers", "Workers"),
      aStation("reviewers", "Reviewers"),
      aStation("planner", "Planner"),
    ])

  const tabOf = (view: RenderResult, stationId: string) =>
    view.container.querySelector(
      `[data-workspace-tab-id="${stationId}"]`,
    ) as HTMLElement
  const tabIds = (view: RenderResult) =>
    Array.from(
      view.container.querySelectorAll<HTMLElement>("[data-workspace-tab-id]"),
    ).map((tab) => tab.dataset.workspaceTabId)

  /* A test DOM lays nothing out, so the strip's geometry is given to it:
     one pane, its strip along the top, three tabs across it. */
  const layOutStrip = (view: RenderResult) => {
    const box = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
    const pane = view.container.querySelector("[data-pane-path]") as HTMLElement
    pane.getBoundingClientRect = () => box(0, 0, 1200, 800)
    const strip = view.container.querySelector("[data-pane-strip]") as HTMLElement
    strip.getBoundingClientRect = () => box(0, 0, 1200, 40)
    view.container.querySelectorAll<HTMLElement>("[data-tab-id]").forEach((tab, index) => {
      tab.getBoundingClientRect = () => box(8 + index * 120, 8, 110, 32)
    })
  }

  test("a cancelled trip across a tab keeps the strip unchanged", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(threeStations()))
    layOutStrip(view)
    expect(tabIds(view)).toEqual(["workers", "reviewers", "planner"])

    fireEvent.pointerDown(tabOf(view, "planner"), {
      pointerId: 44,
      button: 0,
      clientX: 700,
      clientY: 40,
    })
    await act(async () => {
      fireEvent.pointerMove(tabOf(view, "workers"), {
        pointerId: 44,
        clientX: 100,
        clientY: 24,
      })
    })
    await act(async () => {
      fireEvent.pointerCancel(window, { pointerId: 44 })
    })
    expect(tabIds(view)).toEqual(["workers", "reviewers", "planner"])
    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["workers", "reviewers", "planner"],
      active: "workers",
    })
  })

  test("dropping before a tab reorders the strip and the next run keeps it", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(threeStations()))
    layOutStrip(view)

    fireEvent.pointerDown(tabOf(view, "planner"), {
      pointerId: 41,
      button: 0,
      clientX: 700,
      clientY: 24,
    })
    await act(async () => {
      fireEvent.pointerMove(tabOf(view, "workers"), {
        pointerId: 41,
        clientX: 30,
        clientY: 24,
      })
    })
    await act(async () => {
      fireEvent.pointerUp(window, {
        pointerId: 41,
        clientX: 30,
        clientY: 24,
      })
    })

    expect(tabIds(view)).toEqual(["planner", "workers", "reviewers"])
    const tree = readBoardPreferences().workspace?.tree
    expect(tree?.kind === "tile" ? tree.tabs : null).toEqual([
      "planner",
      "workers",
      "reviewers",
    ])

    view.unmount()
    const nextRun = renderBoard(createFakeTendClient(threeStations()))
    expect(tabIds(nextRun)).toEqual(["planner", "workers", "reviewers"])
  })

  test("the tab is the one drag handle; the page prints no title bar of its own", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(threeStations()))

    const taken = fireEvent.pointerDown(tabOf(view, "workers"), {
      pointerId: 45,
      button: 0,
      cancelable: true,
      clientX: 100,
      clientY: 40,
    })
    expect(taken).toBe(false)

    fireEvent.pointerCancel(window, { pointerId: 45 })
    expect(view.queryByRole("button", { name: "Stack Workers" })).toBeNull()
  })

})


/* ————— the standing itself ————— */


describe("links that leave Tend", () => {
  /* The default draw's own object rows carry the links a station knows —
     a pull request on GitHub, an issue on Linear. */
  const withLinks = (): TendBoardStation => ({
    ...aStation("pr-babysitters", "PR Babysitters"),
    draw: {
      sections: [
        {
          label: "Open",
          items: [
            {
              key: "pr-40",
              title: "PR #40 · the fold",
              href: "https://github.com/michiadas/tend/pull/40",
            },
            {
              key: "REG-12",
              title: "REG-12 · wheel picker snaps",
              href: "https://linear.app/registro/issue/REG-12",
            },
          ],
        },
      ],
    },
  })

  test("go to the shell's opener — GitHub and Linear alike", () => {
    const opened: string[] = []
    installExternalLinkPort({
      open: async (href) => {
        opened.push(href)
      },
    })
    const view = renderBoard(createFakeTendClient(ready([withLinks()])))

    const [github, linear] = view.getAllByRole("link", { name: "Open" })
    expect(fireEvent.click(github as HTMLElement)).toBe(false)
    expect(fireEvent.click(linear as HTMLElement)).toBe(false)

    expect(opened).toEqual([
      "https://github.com/michiadas/tend/pull/40",
      "https://linear.app/registro/issue/REG-12",
    ])
  })

  test("are left to the browser when no shell is behind the board", () => {
    const view = renderBoard(createFakeTendClient(ready([withLinks()])))

    expect(
      fireEvent.click(view.getAllByRole("link", { name: "Open" })[0] as HTMLElement),
    ).toBe(true)
  })
})

describe("the appearance across a restart", () => {
  test("the board opens in the ramp it last stood in, before the shell answers", () => {
    boardLeftAs({ appearance: "light" })
    /* No settings yet — exactly the frame a launch paints before bootstrap
       comes back. Without the memory this is Tend's default dark. */
    const client = createFakeTendClient({ status: "connecting" })

    renderBoard(client)

    expect(document.documentElement.dataset.appearance).toBe("light")
  })

  test("the appearance the shell serves is what the next launch remembers", () => {
    const client = createFakeTendClient(
      ready([], { ...someSettings, appearance: "dark" }),
    )
    const applied: string[] = []

    const view = render(
      <TendApp
        client={client}
        nativeAppearance={{
          apply: async (appearance) => {
            applied.push(appearance)
          },
        }}
      />,
    )

    expect(document.documentElement.dataset.appearance).toBe("dark")
    expect(applied).toEqual(["dark"])
    expect(rememberedBoard().appearance).toBe("dark")
  })

  test("the settings document still outranks the memory", () => {
    boardLeftAs({ appearance: "dark" })
    const client = createFakeTendClient(
      ready([], { ...someSettings, appearance: "light" }),
    )

    renderBoard(client)

    expect(document.documentElement.dataset.appearance).toBe("light")
    expect(rememberedBoard().appearance).toBe("light")
  })
})

describe("the machine pin", () => {
  const pinnedBoard = (
    stations: readonly TendBoardStation[],
    machinePins: readonly TendBoardMachinePin[],
  ): TendClientState => ({
    status: "ready",
    settings: someSettings,
    snapshot: { revision: 1, stations, machinePins },
  })

  const openContextMenu = (view: RenderResult) => {
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
  }

  test("prints the machine on the section; agreeing, the ⋯ carries no Machine row (verbs only)", () => {
    const view = renderBoard(createFakeTendClient(
          pinnedBoard(
            [aStation("workers", "Workers")],
            [{ stationId: "workers", pinned: "local", declared: "local" }],
        ),
      ),
    )

    expect(view.container.querySelector('[data-sidebar-section="workers"]')?.textContent).toContain("local")
    openContextMenu(view)
    /* A menu row is a verb (Brian, notes 3): the machine is the section's
       fact, never a menu row, until the pin is adrift. */
    expect(view.queryByRole("menuitem", { name: /^Machine/ })).toBeNull()
    expect(view.queryByRole("menuitem", { name: /Release from/ })).toBeNull()
  })

  test("a disagreeing pin offers Release, naming the declared machine", () => {
    const view = renderBoard(createFakeTendClient(
          pinnedBoard(
            [aStation("workers", "Workers")],
            [{ stationId: "workers", pinned: "dev-brian", declared: "local" }],
        ),
      ),
    )

    openContextMenu(view)
    const release = view.getByRole("menuitem", { name: /Release from dev-brian/ })
    expect(release.textContent).toContain("local")
    expect(release.hasAttribute("disabled")).toBe(false)
  })

  test("Release asks the daemon; a refusal is a toast", async () => {
    const released: string[] = []
    let refuse = true
    const client = createFakeTendClient(
      pinnedBoard(
        [aStation("workers", "Workers")],
        [{ stationId: "workers", pinned: "dev-brian", declared: "local" }],
      ),
      {
        releaseStation: async (stationId) => {
          released.push(stationId)
          if (refuse) {
            throw new Error(
              'The station "workers" still has 2 live sessions on dev-brian.',
            )
          }
        },
      },
    )
    const view = renderBoard(client)

    openContextMenu(view)
    fireEvent.click(view.getByRole("menuitem", { name: /Release from dev-brian/ }))
    expect(released).toEqual(["workers"])
    await waitFor(() => {
      expect(
        view.getAllByRole("status").map((entry) => entry.textContent).join(" "),
      ).toContain("still has 2 live sessions on dev-brian")
    })

    refuse = false
    openContextMenu(view)
    fireEvent.click(view.getByRole("menuitem", { name: /Release from dev-brian/ }))
    expect(released).toEqual(["workers", "workers"])
  })

  test("a machine still running sessions keeps Release shut, with the reason", () => {
    const view = renderBoard(createFakeTendClient(
          pinnedBoard(
            [aStation("workers", "Workers", [aSession("s-1", "Worker 1")])],
            [{ stationId: "workers", pinned: "dev-brian", declared: "local" }],
        ),
      ),
    )

    openContextMenu(view)
    const release = view.getByRole("menuitem", { name: /Release from dev-brian/ })
    expect(release.hasAttribute("disabled")).toBe(true)
    expect(release.getAttribute("title")).toContain("1 live")
  })

  test("a board carrying no pins draws no machines", () => {
    const view = renderBoard(createFakeTendClient(ready([aStation("workers", "Workers")])))

    expect(view.container.querySelector('[data-sidebar-section="workers"] [data-machine]')).toBeNull()
    openContextMenu(view)
    expect(view.queryByRole("menuitem", { name: /^Machine/ })).toBeNull()
  })
})

describe("the board zoom", () => {
  const withZoomPort = () => {
    const applied: number[] = []
    installBoardZoomPort({
      apply: async (factor) => {
        applied.push(factor)
      },
    })
    return applied
  }

  afterEach(() => {
    installBoardZoomPort()
  })

  test("⌘− and ⌘+ hand the shell a factor; ⌘0 stands it back up", () => {
    const applied = withZoomPort()
    renderBoard(createFakeTendClient(ready([aStation("workers", "Workers")])))

    fireEvent.keyDown(window, { key: "-", metaKey: true })
    expect(applied).toEqual([0.9])
    expect(readBoardPreferences().zoom).toBe(0.9)

    fireEvent.keyDown(window, { key: "=", metaKey: true })
    fireEvent.keyDown(window, { key: "=", metaKey: true })
    expect(applied).toEqual([0.9, 1, 1.1])
    expect(readBoardPreferences().zoom).toBe(1.1)

    fireEvent.keyDown(window, { key: "0", metaKey: true })
    expect(applied).toEqual([0.9, 1, 1.1, 1])
    /* Standing scale is no preference at all — the document forgets it. */
    expect(readBoardPreferences().zoom).toBeUndefined()
  })

  test("a remembered scale is applied at mount, once", () => {
    setBoardZoom(1.2)
    const applied = withZoomPort()
    renderBoard(createFakeTendClient(ready([aStation("workers", "Workers")])))
    expect(applied).toEqual([1.2])
  })

  test("a plain minus keeps typing, and without a shell nothing listens", () => {
    const applied = withZoomPort()
    renderBoard(createFakeTendClient(ready([aStation("workers", "Workers")])))
    fireEvent.keyDown(window, { key: "-" })
    expect(applied).toEqual([])
    expect(readBoardPreferences().zoom).toBeUndefined()
  })
})


describe("the board as it was left", () => {
  const quietAttachment = {
    attachment: {
      attach: async () => {},
      write: async () => {},
      resize: async () => {},
      detach: async () => {},
    },
  }
  const twoTabs = {
    active: "planner",
    tree: { kind: "tile" as const, tabs: ["workers", "planner"], active: "planner" },
  }

  test("nothing is forgotten before the board has looked: the tabs wait for the first snapshot, then stand", async () => {
    boardLeftAs({ collapsed: [], orders: {}, workspace: twoTabs })
    const client = createFakeTendClient({ status: "connecting" })
    const view = render(<TendApp client={client} />)
    expect(view.getByText("Opening Tend…")).toBeDefined()
    /* Still remembered — a launch has not yet seen a collection to prune
       against. */
    expect(readBoardPreferences().workspace).toEqual(twoTabs)

    client.publish(
      ready([aStation("workers", "Workers"), aStation("planner", "Planner")]),
    )
    await waitFor(() => {
      expect(tabIdsOf(view)).toEqual(["workers", "planner"])
    })
    expect(
      view.container.querySelector('[data-pane-body="planner"]')?.classList.contains("hidden"),
    ).toBe(false)
    expect(readBoardPreferences().workspace).toEqual(twoTabs)

    /* A station that truly departed is pruned, and the pruning is written. */
    client.publish(ready([aStation("workers", "Workers")]))
    await waitFor(() => {
      expect(tabIdsOf(view)).toEqual(["workers"])
    })
    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["workers"],
      active: "workers",
    })
  })

  test("a session tab comes back with the pane it stood in", async () => {
    boardLeftAs({
      collapsed: [],
      orders: {},
      workspace: {
        active: "s:sess-w1",
        tree: { kind: "tile", tabs: ["s:sess-w1", "workers"], active: "s:sess-w1" },
      },
    })
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      quietAttachment,
    )
    const view = render(<TendApp client={client} />)
    await waitFor(() => {
      expect(view.container.querySelector("[data-terminal-stage]")).not.toBeNull()
    })
    expect(tabIdsOf(view)).toEqual(["s:sess-w1", "workers"])
    expect(view.getByRole("tab", { name: /Worker one/ }).getAttribute("aria-selected")).toBe("true")
  })

  test("a remembered session tab whose session is gone is pruned, not restored", async () => {
    boardLeftAs({
      collapsed: [],
      orders: {},
      workspace: {
        active: "workers",
        tree: { kind: "tile", tabs: ["workers", "s:sess-gone"], active: "workers" },
      },
    })
    const client = createFakeTendClient(
      ready([aStation("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      quietAttachment,
    )
    const view = render(<TendApp client={client} />)
    await waitFor(() => {
      expect(readBoardPreferences().workspace?.tree).toEqual({
        kind: "tile",
        tabs: ["workers"],
        active: "workers",
      })
    })
    expect(tabIdsOf(view)).toEqual(["workers"])
    expect(view.container.querySelector(".stage")).toBeNull()
    expect(view.getAllByRole("button", { name: /^Worker one/ })[0]!).toBeDefined()
  })
})
