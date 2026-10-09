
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
import { TimersContext } from "../../../kit/src/clock"
import { testClock } from "../../../protocol/src/test-clock"
import {
  readBoardPreferences,
  reloadBoardPreferences,
  setBoardZoom,
} from "../boards/board-preferences"
import { installBoardZoomPort } from "../boards/use-board-zoom"
import { installExternalLinkPort } from "../platform/external-links"
import { installUpdatesPort, type UpdateSnapshot } from "../platform/updates"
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
afterEach(() => {
  window.localStorage.clear()
  reloadBoardPreferences()
})
afterEach(() => installExternalLinkPort())

const rememberedBoard = (): {
  appearance?: string
  collapsed?: string[]
  orders?: Record<string, string[]>
} => JSON.parse(window.localStorage.getItem("tend.board") ?? "{}")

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

const gatheredTreeLeftAs = (ids: readonly string[]) => {
  boardLeftAs({
    ...rememberedBoard(),
    workspace: {
      active: ids[0]!,
      tree: { kind: "tile", tabs: ids, active: ids[0]! },
    },
  })
}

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

const renderBoard = (client: ReturnType<typeof createFakeTendClient>) => {
  gatherBoard(client)
  return render(<TendApp client={client} />)
}

const renderBoardOnClock = (client: ReturnType<typeof createFakeTendClient>) => {
  gatherBoard(client)
  const { view, clock, advanceSettled } = renderOnClock(<TendApp client={client} />)
  const passBackoff = () => advanceSettled(5_000)
  return { view, clock, advanceSettled, passBackoff }
}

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
  callsign: `called-${id}`,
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

const headerHostOf = (view: RenderResult, stationId: string) => {
  const host = view.container.querySelector(`[data-title-actions-for="${stationId}"]`)
  if (host === null) throw new Error(`No page header for "${stationId}" on screen`)
  return host
}

const inRegion = (view: RenderResult, stationId: string) =>
  within(regionOf(view, stationId) as HTMLElement)

const sectionCountOf = (view: RenderResult, stationId: string): string | null =>
  view.container.querySelector(`[data-sidebar-section="${stationId}"] [data-count]`)?.textContent ??
  null

const tabIdsOf = (view: RenderResult) =>
  Array.from(view.container.querySelectorAll<HTMLElement>("[data-workspace-tab-id]")).map(
    (tab) => tab.dataset.workspaceTabId,
  )

const jump = (view: RenderResult, query: string) => {
  if (view.queryByRole("dialog", { name: "Jump to" }) === null) {
    fireEvent.keyDown(window, { key: "k", metaKey: true })
  }
  fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), {
    target: { value: query },
  })
}

const reloadAll = (view: RenderResult) => {
  jump(view, "reload")
  fireEvent.click(view.getByRole("option", { name: /Reload stations/ }))
}

const reloadStanding = (view: RenderResult): boolean =>
  view.container.querySelector("[data-shell][data-reloading]") !== null ||
  view.queryAllByText("outdated").length > 0
const reloadInFlight = (view: RenderResult): boolean =>
  view.container.querySelector("[data-shell][data-reloading]") !== null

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

const headerMore = (view: RenderResult) => within(view.container.querySelector("[role='tabpanel']:not([hidden]) [data-page-header]") as HTMLElement).getByRole("button", { name: "More" })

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
    const heading = view.getByRole("heading", { name: "PR Babysitters" })
    expect(regionOf(view, "pr-babysitters").contains(heading)).toBe(true)
    expect(inRegion(view, "workers").getByText("TICKET-114 · wheel focus ring")).toBeDefined()
    expect(view.getByRole("heading", { name: "Planner", hidden: true })).toBeDefined()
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

  test("the strip's + opens ⌘K scoped to the pane; what it opens joins the pane as a kept tab", () => {
    gatheredTreeLeftAs(["workers"])
    const view = render(<TendApp client={createFakeTendClient(workspaceStations())} />)

    fireEvent.click(view.getByRole("button", { name: "New tab" }))
    fireEvent.input(view.getByRole("combobox", { name: "Jump to" }), {
      target: { value: "reviewers" },
    })
    fireEvent.click(view.getByRole("option", { name: /^Reviewers/ }))

    expect(readBoardPreferences().workspace?.tree).toEqual({
      kind: "tile",
      tabs: ["workers", "reviewers"],
      active: "reviewers",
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
      view.container.querySelector<HTMLElement>(`[data-pane-body="${id}"]`)?.hidden === false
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

    expect(inRegion(view, "workers").getByText("TICKET-114")).toBeDefined()

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-workers-view]"),
      ).not.toBeNull(),
    )
    expect(view.getByText("one card, 1 session")).toBeDefined()
    expect(inRegion(view, "workers").queryByText("TICKET-114")).toBeNull()
    expect(view.getByRole("heading", { name: "Workers" })).toBeDefined()
    expect(sectionCountOf(view, "workers")).toBe("1")
    expect(inRegion(view, "planner").getByText("Q3 roadmap")).toBeDefined()
  })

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
    fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
    await waitFor(() => expect(view.getByRole("menuitemradio", { name: "Codex" }).getAttribute("aria-disabled")).toBe("true"))
    expect(view.getByRole("menu", { name: "Provider" }).textContent).toContain("Codex is not installed.")
  })
})

describe("a station's desk", () => {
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
    fork: async () => ({ cancelled: false, text: "", id: "forked-session" }),
    abort: async () => {},
    withdraw: async () => ({ withdrawn: [] }),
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
    expect(written).toEqual(["older"])

    held[0]!()
    await waitFor(() => expect(written).toEqual(["older", "newer"]))
    held[1]!()
    await waitFor(() => expect(written.at(-1)).toBe("newer"))
    expect(addressed).toEqual(["sess-c1", "sess-c1"])
  })

  test("closing the desk and reopening it does not start a second queue: an older write still in flight cannot land over the newer one", async () => {
    gatheredTreeLeftAs(["d:reviews/#7"])
    const written: Array<string | null> = []
    const held: Array<() => void> = []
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

    first.unmount()
    const second = renderBoard(client)
    await waitFor(() => expect(second.container.querySelector("[data-remembering-desk]")).not.toBeNull())
    fireEvent.click(second.getByRole("button", { name: "Settle newer" }))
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
    await waitFor(() =>
      expect(desk.querySelector("[data-composer]")).not.toBeNull(),
    )
    expect(view.getByRole("tab", { name: /#7/ }).getAttribute("aria-selected")).toBe("true")
    expect(view.getByRole("region", { name: "Reviews · #7 on stage" })).toBeDefined()
    expect(
      view.container.querySelector("[data-reviews-view]")!.getAttribute("data-stage-key"),
    ).toBe("#7")
    expect(
      view.container.querySelector("[data-planner-view]")!.getAttribute("data-stage-key"),
    ).toBe("none")
    expect(view.container.querySelector(".session-card--staged")).toBeNull()
  })

  test("a view opens another station's desk through the stage's openDesk — beside when asked (L1)", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.container.querySelector("[data-planner-view]")).not.toBeNull())
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () =>
      ({ left: 244, top: 0, width: 1196, height: 900, right: 1440, bottom: 900, x: 244, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.click(view.getByRole("tab", { name: /Planner/ }))

    fireEvent.click(view.getByRole("button", { name: "Open the review beside" }))

    await waitFor(() => expect(view.container.querySelector("[data-reviews-desk]")).not.toBeNull())
    expect(view.container.querySelector("[data-reviews-desk]")!.getAttribute("data-reviews-desk")).toBe("#7")
    expect(view.getByRole("region", { name: "Reviews · #7 on stage" })).toBeDefined()
    expect(view.container.querySelectorAll("[data-pane-path]").length).toBe(2)
    expect(view.container.querySelector("[data-planner-view]")).not.toBeNull()
  })

  test("a view opens another station's page through the stage's openStation; a station not on the board is refused in words", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.container.querySelector("[data-planner-view]")).not.toBeNull())
    ;(view.container.querySelector("[data-pane-path]") as HTMLElement).getBoundingClientRect = () =>
      ({ left: 244, top: 0, width: 1196, height: 900, right: 1440, bottom: 900, x: 244, y: 0, toJSON: () => ({}) }) as DOMRect

    fireEvent.click(view.getByRole("tab", { name: /Planner/ }))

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
    fireEvent.click(view.getByRole("tab", { name: /Planner/ }))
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
    fireEvent.click(view.getByRole("tab", { name: /^Reviews/ }))
    fireEvent.click(view.getByRole("button", { name: "Leave the desk" }))
    await gone()
  })


  test("a view with no Desk of its own answers a key naming a session with the session itself", async () => {
    gatheredTreeLeftAs(["d:planner/session:sess-p1"])
    const view = renderBoard(deskClient())
    await waitFor(() => expect(view.getByRole("region", { name: /Q3 roadmap/ })).toBeDefined())
    expect(view.queryByText(/exports no desk/i)).toBeNull()
    expect(view.getByRole("tab", { name: /Q3 roadmap/ })).toBeDefined()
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
      fireEvent.click(view.getByRole("tab", { name: /Planner/ }))
      fireEvent.click(view.getByRole("button", { name: "Open #9" }))
      expect(view.container.querySelector(".stage")).toBeNull()
      expect(warnings.some((args) => String(args[0]).includes("exports no Desk"))).toBe(true)
      expect(warnings.some((args) => String(args[0]).includes("#9"))).toBe(true)
    } finally {
      console.warn = warn
    }
  })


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
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-asked-desk='session:sess-c1']")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
    await waitFor(() => expect(desk.getAttribute("data-board-requests")).toBe("1"))
    expect(patches).toEqual([])
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect(desk.getAttribute("data-board-requests")).toBe("1")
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
    openBoardFrom(sidebarRow(view, /^Fixing #7/), view)
    await waitFor(() => expect(pending.has("/v1/views/reviews/deskgone")).toBe(true))
    expect(view.container.querySelector("[data-asked-desk]")).toBeNull()
    client.publish(ready([{ ...reviews, sessions: [] }]))
    await waitFor(() => expect(within(view.getByRole("complementary", { name: "Sidebar" })).queryByRole("button", { name: /^Fixing #7/ })).toBeNull())
    client.publish(ready([reviews]))
    await waitFor(() => expect(sidebarRow(view, /^Fixing #7/)).toBeDefined())
    pending.get("/v1/views/reviews/deskgone")!(boardAskedSource)
    fireEvent.click(sidebarRow(view, /^Fixing #7/))
    const desk = await waitFor(() => {
      const drawn = view.container.querySelector("[data-asked-desk='session:sess-c1']")
      expect(drawn).not.toBeNull()
      return drawn as HTMLElement
    })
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
    boardLeftAs({ closedBoardSessions: ["sess-p1"], workspace: { active: "planner", tree: { kind: "tile", tabs: ["planner"], active: "planner" } } })
    const view = renderBoard(
      createFakeTendClient(
        ready([{ ...aStation("planner", "Planner", [drawn]), view: { href: "/v1/views/planner/deskfp2", fingerprint: "deskfp2" } }]),
        { chat, fetchViewBundle: async () => plannerSource },
      ),
    )
    await waitFor(() => expect(sidebarRow(view, /^Q3 roadmap/)).toBeDefined())
    openBoardFrom(sidebarRow(view, /^Q3 roadmap/), view)
    expect(await view.findByRole("region", { name: "Board" })).toBeDefined()
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
    openBoardFrom(sidebarRow(view, /^Q3 roadmap/), view)
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
    expect(readBoardPreferences().closedBoardSessionIds.size).toBe(0)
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
    fireEvent.click(view.getByRole("button", { name: "Close Workers" }))

    act(() =>
      client.publish({
        ...ready(newStations),
        snapshot: { revision: 2, stations: newStations },
      }),
    )
    await act(async () => releaseHeld())

    await waitForReloadToLeave(view)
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
    jump(view, "Workers next")
    fireEvent.click(view.getByRole("option", { name: /^Workers next/ }))
    await waitFor(() => expect(view.getByText("new hidden control")).toBeDefined())
    expect(fetched).toEqual([
      "/v1/views/workers/hidden-a",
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

    await waitFor(() =>
      expect(view.getByText("The station could not be reloaded.").closest("[role='status']")).not.toBeNull(),
    )
    expect(reloadInFlight(view)).toBe(false)
    expect(reloadStanding(view)).toBe(true)
  })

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

    jump(view, "netlify")
    expect(view.getByRole("option", { name: /PR #16 · netlify move/ })).toBeDefined()

    jump(view, "PR Babysitters")
    fireEvent.click(view.getByRole("option", { name: /^PR Babysitters/ }))

    expect(regionIds(view)).toEqual(["workers", "pr-babysitters"])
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

    const [light, dark] = view.getAllByRole("radio")
    expect(light?.getAttribute("aria-checked")).toBe("true")
    expect(dark?.getAttribute("aria-checked")).toBe("false")
    expect((view.container.querySelector("[data-settings-measure]") as HTMLElement).style.maxWidth).toBe("560px")
    fireEvent.click(view.getByRole("button", { name: "Stations" }))
    expect(
      ((await view.findByLabelText("Stations directory")) as HTMLInputElement).value,
    ).toBe("/Users/sample/dev/stations")
    expect(view.queryByLabelText("Repository path")).toBeNull()
  })

  test("a prepared build stands on the board's status line with the same words as its Settings row, and the press installs it once", async () => {
    const staged: UpdateSnapshot = { revision: 2, phase: "staged", currentVersion: "0.0.1-alpha.85", version: "0.0.1-alpha.86", token: "staged-86", staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false } }
    const installs: string[] = []
    const published: string[] = []
    installUpdatesPort({
      state: async () => staged,
      install: async token => { installs.push(token); return { ...staged, revision: 3, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: null } } },
      switchNow: async () => staged,
      retry: async () => staged,
      subscribe: async () => () => {},
      publish: async line => { published.push(line) },
    })
    try {
      const view = renderBoard(createFakeTendClient(ready([])))
      const slot = await view.findByRole("status", { name: "Update" })
      expect(slot.textContent).toContain("alpha.86 ready")
      openSettings(view)
      fireEvent.click(view.getByRole("button", { name: "Updates" }))
      const row = view.container.querySelector("[data-update-row]") as HTMLElement
      await waitFor(() => expect(row.textContent).toContain("alpha.86 ready"))
      expect(within(slot).getByText("alpha.86 ready").textContent).toBe(within(row).getByText("alpha.86 ready").textContent)
      fireEvent.click(within(slot).getByRole("button", { name: "Refresh to install" }))
      await waitFor(() => expect(within(view.getByRole("status", { name: "Update" })).getByText("alpha.86 waits: 1 conversation")).toBeTruthy())
      expect(installs).toEqual(["staged-86"])
      expect(published[0]).toBe("alpha.86 ready")
    } finally {
      installUpdatesPort()
    }
  })

  test("the kept build shows only while the daemon crashed, never for a plain lost connection", async () => {
    const fresh: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "0.0.1-alpha.86", kept: "0.0.1-alpha.85" }
    installUpdatesPort({
      state: async () => fresh,
      install: async () => fresh,
      switchNow: async () => fresh,
      retry: async () => fresh,
      subscribe: async () => () => {},
      publish: async () => {},
    })
    try {
      const client = createFakeTendClient(ready([]))
      const view = renderBoard(client)
      act(() => client.publish({ status: "unavailable", issue: { code: "daemon-unavailable", message: "Tend lost its local service connection. Retry to reconnect." }, settings: someSettings }))
      await waitFor(() => expect(view.getByRole("alert").textContent).toContain("daemon lost"))
      await act(async () => {})
      expect(view.queryByRole("status", { name: "Update" })).toBeNull()
      expect(view.queryByText("alpha.85 is kept: tend rollback")).toBeNull()
      act(() => client.publish({ status: "unavailable", issue: { code: "daemon-crashed", message: "The Tend daemon stopped twice within a minute and was not restarted. Read daemon.log." }, settings: someSettings }))
      expect((await view.findByRole("status", { name: "Update" })).textContent).toBe("alpha.85 is kept: tend rollback")
    } finally {
      installUpdatesPort()
    }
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
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("dark"))
    expect(applied).toEqual(["system"])
    expect(rememberedBoard().appearance).toBe("dark")

    os.set(false)
    await waitFor(() => expect(document.documentElement.dataset.appearance).toBe("light"))
    expect(applied).toEqual(["system"])
    expect(rememberedBoard().appearance).toBe("light")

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

    const stage = view.container.querySelector("[data-resting-shell]")
    expect(stage).not.toBeNull()
    expect(stage?.querySelector("[data-terminal]")).toBeNull()
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Revive" }))
    })
    expect(revived).toEqual(["sess-r1"])
    expect(view.container.querySelector("[data-resting-shell]")).toBeNull()
    expect(view.container.querySelector("[data-terminal-stage][data-waking] [data-terminal-state='connecting']")).not.toBeNull()
    expect(view.getByRole("status").textContent).toContain("opening")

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
              callsign: `called-${id}`,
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

    fireEvent.click(view.getAllByRole("button", { name: /^Worker one/ })[0]!)
    fireEvent.click(headerMore(view))
    await act(async () => {
      fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    })
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive" }))
    })
    const row = await view.findByText("Worker one", { selector: "[data-pane-body='p:archive'] span" })

    await act(async () => {
      fireEvent.click(within(row.parentElement as HTMLElement).getByRole("button", { name: "Restore" }))
    })

    expect(restored).toEqual(["sess-w1"])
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


describe("session drag clock handoff", () => {
  const trip = async () => {
    const first = testClock({ startsAt: 0, settle: () => {} })
    const next = testClock({ startsAt: 0, settle: () => {} })
    const station = { ...aStation("workers", "Workers", [aSession("drag-worker", "Dragging worker")]), view: { href: "/v1/views/workers/drag-fixture", fingerprint: "drag-fixture" } }
    const client = createFakeTendClient(ready([station]), {
      attachment: noAttachment,
      fetchViewBundle: async () => [
        'const react = globalThis[Symbol.for("tend.view.react")]',
        'const kit = globalThis[Symbol.for("tend.view.tend/kit")]',
        'export default props => {',
        '  const affordances = kit.useRuntime().affordances',
        '  return react.createElement("div", {className: "session-grid"}, props.sessions.map(session => react.createElement("button", {',
        '    key: session.id, "data-session-id": session.id,',
        '    onPointerDown: event => affordances.onPointerDown(event, session),',
        '    onClick: () => affordances.takeOver(session),',
        '  }, session.displayName)))',
        '}',
      ].join("\n"),
    })
    gatherBoard(client)
    const onClock = (clock: typeof first) => <TimersContext.Provider value={clock}><TendApp client={client} /></TimersContext.Provider>
    const view = render(onClock(first))
    const button = () => inRegion(view, "workers").getByRole("button", { name: "Dragging worker" })
    await waitFor(() => expect(button()).toBeDefined())
    const begin = () => {
      fireEvent.pointerDown(button(), { pointerId: 61, button: 0, clientX: 20, clientY: 20 })
      fireEvent.pointerMove(button(), { pointerId: 61, clientX: 100, clientY: 100 })
      expect(view.getByRole("status", { name: "Moving Dragging worker" })).toBeDefined()
    }
    const drop = () => fireEvent.pointerUp(button(), { pointerId: 61, clientX: 100, clientY: 100 })
    const click = () => act(async () => { fireEvent.click(button()) })
    const opened = () => view.queryByRole("tab", { name: /Dragging worker/ })
    return { view, first, next, begin, drop, click, opened, handoff: () => view.rerender(onClock(next)) }
  }

  test("a clock handoff during a session drag keeps its release click from opening the session", async () => {
    const f = await trip()
    f.begin()
    f.handoff()
    f.drop()
    await f.click()
    expect(f.opened()).toBeNull()
  })

  test("the retired clock cannot release a session drag's click fence after handoff", async () => {
    const f = await trip()
    f.begin()
    f.drop()
    f.handoff()
    await act(async () => { await f.first.advance(0) })
    await f.click()
    expect(f.opened()).toBeNull()
  })

  test("the new clock releases a completed session drag for a later intentional click", async () => {
    const f = await trip()
    f.begin()
    f.drop()
    f.handoff()
    await act(async () => { await f.next.advance(0) })
    await f.click()
    expect(f.opened()).not.toBeNull()
  })

  test("unmount releases session drag timer resources", async () => {
    const f = await trip()
    f.begin()
    f.drop()
    f.view.unmount()
    expect(f.first.pending()).toEqual([])
    await act(async () => { await f.first.advance(1_000) })
    expect(f.first.pending()).toEqual([])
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

  test("a completed tab drag keeps a sidebar session click fenced when the clock changes", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const client = createFakeTendClient(ready([
      aStation("workers", "Workers", [aSession("tab-worker", "Tab worker")]),
      aStation("reviewers", "Reviewers"),
      aStation("planner", "Planner"),
    ]), { attachment: noAttachment })
    const first = testClock({ startsAt: 0, settle: () => {} })
    const next = testClock({ startsAt: 0, settle: () => {} })
    const onClock = (clock: typeof first) => <TimersContext.Provider value={clock}><TendApp client={client} /></TimersContext.Provider>
    const view = render(onClock(first))
    layOutStrip(view)
    fireEvent.pointerDown(tabOf(view, "planner"), { pointerId: 62, button: 0, clientX: 700, clientY: 24 })
    fireEvent.pointerMove(tabOf(view, "workers"), { pointerId: 62, clientX: 30, clientY: 24 })
    fireEvent.pointerUp(window, { pointerId: 62, clientX: 30, clientY: 24 })
    expect(readBoardPreferences().workspace?.active).toBe("planner")
    view.rerender(onClock(next))
    const row = () => within(view.getByRole("complementary", { name: "Sidebar" })).getByRole("button", { name: /Tab worker/ })
    fireEvent.click(row())
    expect(readBoardPreferences().workspace?.active).toBe("planner")
    await act(async () => { await next.advance(0) })
    await act(async () => { fireEvent.click(row()) })
    expect(view.getByRole("tab", { name: /Tab worker/ })).toBeDefined()
  })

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




describe("links that leave Tend", () => {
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
    expect(readBoardPreferences().workspace).toEqual(twoTabs)

    client.publish(
      ready([aStation("workers", "Workers"), aStation("planner", "Planner")]),
    )
    await waitFor(() => {
      expect(tabIdsOf(view)).toEqual(["workers", "planner"])
    })
    expect(
      view.container.querySelector<HTMLElement>('[data-pane-body="planner"]')?.hidden,
    ).toBe(false)
    expect(readBoardPreferences().workspace).toEqual(twoTabs)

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
