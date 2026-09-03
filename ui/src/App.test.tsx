/**
 * The app, from the outside: a client port goes in and a board comes out.
 * Every test here drives the fake client the way the real one behaves — it
 * publishes whole states — and reads the screen the way a person does.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
  type RenderResult,
} from "@testing-library/react"

import { TendApp } from "./App"
import {
  readBoardPreferences,
  reloadBoardPreferences,
  setBoardZoom,
} from "./board-preferences"
import { installBoardZoomPort } from "./use-board-zoom"
import { installExternalLinkPort } from "./external-links"
import {
  createFakeTendClient,
  type TendArchivedBoard,
  type TendArchivedSession,
  type TendBoardContext,
  type TendBoardMachinePin,
  type TendBoardSession,
  type TendChatPort,
  type TendClientState,
  type TendSessionVerbsPort,
  type TendSettings,
} from "./client"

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
}) => {
  window.localStorage.setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

/** A previous run that gathered every context into one tile — the hand's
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

/** Render with every context the client currently holds placed as tabs of
    one tile: the standing most region-level tests read the screen
    through. Tests of placement itself seed by hand instead. */
const renderBoard = (client: ReturnType<typeof createFakeTendClient>) => {
  const state = client.getState()
  /* Only a fresh memory gets the gathered default: a test that seeded a
     tree of its own keeps it. */
  if (
    readBoardPreferences().workspace?.tree === undefined &&
    state.snapshot !== undefined &&
    state.snapshot.contexts.length > 0
  ) {
    gatheredTreeLeftAs(state.snapshot.contexts.map((context) => context.id))
  }
  return render(<TendApp client={client} />)
}

/** A whole verbs port from the overrides a test cares about. */
const sessionVerbs = (
  overrides: Partial<TendSessionVerbsPort> = {},
): TendSessionVerbsPort => ({
  kill: async () => {},
  revive: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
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
  contextsDirectory: "/Users/sample/.config/tend/contexts",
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
  card: { context: null, agent: null },
})

const aContext = (
  id: string,
  title: string,
  sessions: readonly TendBoardSession[] = [],
  frame: TendBoardContext["frame"] = null,
): TendBoardContext => ({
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
  contexts: readonly TendBoardContext[],
  settings: TendSettings = someSettings,
): TendClientState => ({
  status: "ready",
  settings,
  snapshot: { revision: 1, contexts },
})

/** The regions on screen, in the order the board laid them out. */
const regionIds = (view: RenderResult) =>
  Array.from(view.container.querySelectorAll("[data-context-id]")).map(
    (region) => region.getAttribute("data-context-id"),
  )

const regionOf = (view: RenderResult, contextId: string) => {
  const region = view.container.querySelector(
    `[data-context-id="${contextId}"]`,
  )
  if (region === null) throw new Error(`No region for "${contextId}" on screen`)
  return region
}

/* The context page's header slot the view's + portals into. */
const headerHostOf = (view: RenderResult, contextId: string) => {
  const host = view.container.querySelector(`[data-title-actions-for="${contextId}"]`)
  if (host === null) throw new Error(`No page header for "${contextId}" on screen`)
  return host
}

/* Queries scoped to one region: a session's name also stands in the
   sidebar, so the region's copy is asked for by place. */
const inRegion = (view: RenderResult, contextId: string) =>
  within(regionOf(view, contextId) as HTMLElement)

/* The sidebar section's count. */
const sectionCountOf = (view: RenderResult, contextId: string): string | null =>
  view.container.querySelector(`[data-sidebar-section="${contextId}"] [data-count]`)?.textContent ??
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

/* Reload every pending context through ⌘K's verb. */
const reloadAll = (view: RenderResult) => {
  jump(view, "reload")
  fireEvent.click(view.getByRole("option", { name: /Reload contexts/ }))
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
  test("gives every context in the snapshot its own region, in order", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers", "planner"])
    const view = renderBoard(createFakeTendClient(
          ready([
            aContext("pr-babysitters", "PR Babysitters", [
              aSession("sess-15", "PR #15 · registro auth"),
            ]),
            aContext("workers", "Workers", [
              aSession("sess-w1", "TICKET-114 · wheel focus ring"),
            ]),
            aContext("planner", "Planner"),
        ]),
      ),
    )

    expect(regionIds(view)).toEqual(["pr-babysitters", "workers", "planner"])
    /* On Home the tab names the region; the region keeps a heading for
       assistive tech only and prints no title bar. */
    const heading = view.getByRole("heading", { name: "PR Babysitters" })
    expect(regionOf(view, "pr-babysitters").contains(heading)).toBe(true)
    expect(
      regionOf(view, "pr-babysitters").querySelector(".context-region__header"),
    ).toBeNull()
    expect(inRegion(view, "workers").getByText("TICKET-114 · wheel focus ring")).toBeDefined()
    expect(view.getByRole("heading", { name: "Planner" })).toBeDefined()
  })

  test("redraws when the client publishes a new snapshot", () => {
    gatheredTreeLeftAs(["workers"])
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [aSession("sess-w1", "First")])]),
    )
    const view = renderBoard(client)

    expect(inRegion(view, "workers").getByText("First")).toBeDefined()

    act(() =>
      client.publish(
        ready([
          aContext("workers", "Workers", [
            aSession("sess-w1", "First"),
            aSession("sess-w2", "Second"),
          ]),
          aContext("planner", "Planner"),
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

  test("a context the snapshot gained waits in the picker; it takes no tile", () => {
    gatheredTreeLeftAs(["workers"])
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [aSession("sess-w1", "First")])]),
    )
    const view = renderBoard(client)

    act(() =>
      client.publish(
        ready([
          aContext("workers", "Workers", [
            aSession("sess-w1", "First"),
            aSession("sess-w2", "Second"),
          ]),
          aContext("planner", "Planner"),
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
        aContext("workers", "Workers", [
          aSession("sess-w1", "First"),
          aSession("sess-w2", "Second"),
        ]),
      ]),
    )
    const view = renderBoard(client)

    act(() =>
      client.publish(
        ready([aContext("workers", "Workers", [aSession("sess-w1", "First")])]),
      ),
    )

    expect(view.queryByText("Second")).toBeNull()
    expect(sectionCountOf(view, "workers")).toBe("1")
  })

  test("an empty board offers Add a context, with nothing to add yet", () => {
    const view = renderBoard(createFakeTendClient(ready([])))

    fireEvent.click(view.getByRole("button", { name: "Add a context" }))
    expect(view.getByRole("menuitem", { name: "No contexts yet" })).toBeDefined()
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
          snapshot: { revision: 7, contexts: [aContext("workers", "Workers")] },
      }),
    )

    expect(regionIds(view)).toEqual(["workers"])
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
  })

  test("keeps a stale board visible but prevents its actions until the connection returns", async () => {
    const context: TendBoardContext = {
      ...aContext("workers", "Workers"),
      view: {
        href: "/v1/views/workers/stale-action",
        fingerprint: "stale-action",
      },
    }
    const dispatched: string[] = []
    const client = createFakeTendClient(ready([context]), {
      fetchViewBundle: async () =>
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default (props) => runtime.createElement("button", {`,
          `  onClick: () => props.dispatch("ship", {}),`,
          `}, "Ship")`,
        ].join("\n"),
      dispatchAction: async (_contextId, action) => {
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
        snapshot: { revision: 1, contexts: [context] },
      }),
    )
    expect(view.getByText("Ship")).toBeDefined()
    expect(view.getByRole("alert").textContent).toContain("daemon lost")
    fireEvent.click(view.getByText("Ship"))
    expect(dispatched).toEqual([])

    act(() => client.publish(ready([context])))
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
  const workspaceContexts = () =>
    ready([
      aContext("workers", "Workers"),
      aContext("reviewers", "Reviewers"),
      aContext("planner", "Planner"),
    ])

  test("a fresh workspace is empty: Add a context stands where the panes would", () => {
    const view = render(<TendApp client={createFakeTendClient(workspaceContexts())} />)

    expect(view.container.querySelectorAll("[data-pane-path]")).toHaveLength(0)
    expect(regionIds(view)).toEqual([])
    expect(view.getByRole("button", { name: "Add a context" })).toBeDefined()
  })

  test("Add a context places the first page as the first pane", () => {
    const view = render(<TendApp client={createFakeTendClient(workspaceContexts())} />)

    fireEvent.click(view.getByRole("button", { name: "Add a context" }))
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
    const view = render(<TendApp client={createFakeTendClient(workspaceContexts())} />)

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
    const view = render(<TendApp client={createFakeTendClient(workspaceContexts())} />)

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
    const view = renderBoard(createFakeTendClient(workspaceContexts()))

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
    expect(view.getByRole("button", { name: "Add a context" })).toBeDefined()
  })

  test("activates a tab within its tile without changing the workspace shape", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(workspaceContexts()))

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
    const view = renderBoard(createFakeTendClient(workspaceContexts()))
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

describe("context ordering", () => {
  const contexts = [
    { ...aContext("intake", "Intake"), updatedRevision: 2 },
    { ...aContext("prove", "Prove"), updatedRevision: 9 },
    { ...aContext("done", "Done"), updatedRevision: 9 },
  ]

  test("the Board is deterministic: the daemon's own order, and no chooser", () => {
    const view = renderBoard(createFakeTendClient(ready(contexts)))

    /* Revisions bump all day; the columns hold still. Dragging is the one
       way to change the order, so no select offers policies any more. */
    expect(regionIds(view)).toEqual(["intake", "prove", "done"])
    expect(view.queryByRole("combobox", { name: "Order contexts" })).toBeNull()
  })

  test("the placed order holds through a re-listing and a cancelled drag", () => {
    const session = aSession("sess-1", "Worker one")
    const initial = [
      aContext("intake", "Intake", [session]),
      aContext("done", "Done"),
    ]
    const client = createFakeTendClient(ready(initial))
    const view = renderBoard(client)
    const card = inRegion(view, "intake").getByText("Worker one").closest("article") as HTMLElement

    fireEvent.pointerDown(card, {
      pointerId: 23,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    /* The daemon re-lists the contexts the other way around mid-drag:
       placement is explicit, so the tiles hold still. */
    act(() => {
      client.publish(ready([initial[1]!, initial[0]!]))
    })
    expect(regionIds(view)).toEqual(["intake", "done"])

    fireEvent.pointerCancel(window, { pointerId: 23 })
    expect(regionIds(view)).toEqual(["intake", "done"])
  })
})

describe("a context's own view", () => {
  test("a snapshot carrying a view renders the context's React as the interior", async () => {
    const client = createFakeTendClient(
      ready([
        {
          ...aContext("workers", "Workers", [aSession("sess-w1", "TICKET-114")]),
          view: { href: "/v1/views/workers/appfp1", fingerprint: "appfp1" },
        },
        aContext("planner", "Planner", [aSession("sess-p1", "Q3 roadmap")]),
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
  test("a view's + rides the page's header as a worded press, and opens its panel there", async () => {
    const client = createFakeTendClient(
      ready([
        {
          ...aContext("planner", "Planner", []),
          view: { href: "/v1/views/planner/addfp", fingerprint: "addfp" },
        },
      ]),
      {
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/ui")]`,
            `export default () => runtime.createElement("div", { "data-planner-view": "" },`,
            `  runtime.createElement(ui.RegionAdd, { label: "New plan" }, () => runtime.createElement("p", null, "choices")))`,
          ].join("\n"),
      },
    )
    const view = renderBoard(client)
    await waitFor(() =>
      expect(view.getByRole("button", { name: "New plan" })).toBeDefined(),
    )
    const add = view.getByRole("button", { name: "New plan" })
    expect(headerHostOf(view, "planner").contains(add)).toBe(true)
    expect(add.className).toContain("action-button")
    expect(
      regionOf(view, "planner").querySelector(".context-region__header"),
    ).toBeNull()
    fireEvent.click(add)
    expect(view.getByRole("dialog", { name: "New plan" })).toBeDefined()
    expect(view.getByText("choices")).toBeDefined()
  })
})

describe("a context's desk", () => {
  /* Two authored views: one exporting a Desk, one not. Both print what the
     shell lends them — whether they stand as the rail, and which of their
     keys is on the stage. */
  const reviewsSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div",`,
    `  { "data-reviews-view": "", "data-rail": String(props.rail), "data-stage-key": props.stage.key ?? "none" },`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.open("#7") }, "Open #7"),`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.close() }, "Leave the desk"))`,
    `export const Desk = (props) => runtime.createElement("div",`,
    `  { "data-reviews-desk": props.staged, "data-desk-rail": String(props.rail), "data-desk-key": props.stage.key },`,
    `  runtime.createElement(props.Conversation, { sessionId: "sess-c1",`,
    `    attach: () => "[tend selection]\\n#7 finding 2 · major" }))`,
  ].join("\n")
  const plannerSource = [
    `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
    `export default (props) => runtime.createElement("div",`,
    `  { "data-planner-view": "", "data-rail": String(props.rail), "data-stage-key": props.stage.key ?? "none" },`,
    `  runtime.createElement("button", { type: "button", onClick: () => props.stage.open("#9") }, "Open #9"))`,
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
    subscribe: () => () => {},
    transcript: async () => ({}),
    draft: async () => {},
    prompt: async (_sessionId, input) => {
      spoken.push(input.message)
    },
    fork: async () => ({ cancelled: false, text: "" }),
    abort: async () => {},
    respond: async () => {},
    configure: async () => {},
    agentInfo: async () => ({}),
  }
  const deskClient = () =>
    createFakeTendClient(
      ready([
        {
          ...aContext("reviews", "Reviews", [conversation]),
          view: { href: "/v1/views/reviews/deskfp1", fingerprint: "deskfp1" },
        },
        {
          ...aContext("planner", "Planner", [aSession("sess-p1", "Q3 roadmap")]),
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

  test("a region's key takes the stage as its module's Desk, the conversation lent in", async () => {
    const view = renderBoard(deskClient())
    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-view]")).not.toBeNull(),
    )
    const region = view.container.querySelector("[data-reviews-view]")!
    expect(region.getAttribute("data-rail")).toBe("false")
    expect(region.getAttribute("data-stage-key")).toBe("none")

    fireEvent.click(view.getByRole("button", { name: "Open #7" }))

    await waitFor(() =>
      expect(view.container.querySelector("[data-reviews-desk]")).not.toBeNull(),
    )
    const desk = view.container.querySelector("[data-reviews-desk]")!
    expect(desk.getAttribute("data-reviews-desk")).toBe("#7")
    expect(desk.closest(".stage")?.classList.contains("stage--desk")).toBe(true)
    expect(desk.getAttribute("data-desk-rail")).toBe("true")
    expect(desk.getAttribute("data-desk-key")).toBe("#7")
    /* The shell's chat surface, placed where the desk put it. */
    await waitFor(() =>
      expect(desk.querySelector(".chat-panel")).not.toBeNull(),
    )
    /* The desk is a tab of its own, beside the page it opened from. */
    expect(view.getByRole("tab", { name: /#7/ }).getAttribute("aria-selected")).toBe("true")
    expect(view.getByRole("region", { name: "Reviews · #7 on stage" })).toBeDefined()
    /* Nothing is a rail any more; only the opener holds the key. */
    expect(
      view.container.querySelector("[data-reviews-view]")!.getAttribute("data-rail"),
    ).toBe("false")
    expect(
      view.container.querySelector("[data-reviews-view]")!.getAttribute("data-stage-key"),
    ).toBe("#7")
    expect(
      view.container.querySelector("[data-planner-view]")!.getAttribute("data-rail"),
    ).toBe("false")
    expect(
      view.container.querySelector("[data-planner-view]")!.getAttribute("data-stage-key"),
    ).toBe("none")
    /* No card wears the staged mark — a desk is not a session. */
    expect(view.container.querySelector(".session-card--staged")).toBeNull()
  })

  test("a desk conversation streams an ordinary session owned by another context", async () => {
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
    const contexts = () => [
      {
        ...aContext("reviews", "Reviews"),
        view: { href: "/v1/views/reviews/cross-context", fingerprint: "cross-context" },
      },
      aContext("workers", "Workers", [conversation]),
    ]
    const client = createFakeTendClient(
      ready(contexts()),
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
      expect(view.container.querySelector("[data-reviews-desk] .chat-panel")).not.toBeNull(),
    )
    await waitFor(() => expect(subscriptions).toBe(1))

    act(() => client.publish(ready(contexts())))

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
      expect(
        view.container.querySelector("[data-reviews-view]")!.getAttribute("data-rail"),
      ).toBe("false")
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
})

describe("explicit reload", () => {
  test("unmount aborts an in-flight reload publication wait", async () => {
    let started = false
    let aborted = false
    const context: TendBoardContext = {
      ...aContext("workers", "Workers"),
      pendingVersion: { fingerprint: "next" },
    }
    const client = createFakeTendClient(ready([context]), {
      reloadContext: async (_contextId, _expectedFingerprint, signal) => {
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

  test("one global action names the approved words and reloads every pending context", async () => {
    const reloaded: Array<{
      contextId: string
      expectedFingerprint: string
    }> = []
    const pending = (id: string, title: string): TendBoardContext => ({
      ...aContext(id, title),
      pendingVersion: { fingerprint: `${id}-next` },
    })
    const client = createFakeTendClient(
      ready([
        pending("workers", "Workers"),
        aContext("planner", "Planner"),
        pending("reviews", "Reviews"),
      ]),
      {
        reloadContext: async (contextId, expectedFingerprint) => {
          reloaded.push({ contextId, expectedFingerprint })
          return { fingerprint: `${contextId}-next`, revision: 1 }
        },
      },
    )
    const view = renderBoard(client)

    jump(view, "reload")
    const action = view.getByRole("option", { name: /Reload contexts/ })
    expect(action.textContent).toContain("Reload contexts")
    expect(action.textContent).toContain("2 outdated")
    fireEvent.click(action)

    await waitFor(() =>
      expect(reloaded).toEqual([
        { contextId: "workers", expectedFingerprint: "workers-next" },
        { contextId: "reviews", expectedFingerprint: "reviews-next" },
      ]),
    )

    act(() => client.publish(ready([aContext("planner", "Planner")])))
    await waitForReloadToLeave(view)
  })

  test("a committed default view settles even when its receipt names a later revision", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-next" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      pendingVersion: null,
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldContext]), {
      reloadContext: async () => {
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
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("a committed custom view settles even when its receipt names a later revision", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      view: {
        href: "/v1/views/workers/revision-a",
        fingerprint: "revision-a",
      },
      pendingVersion: { fingerprint: "revision-b" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      view: {
        href: "/v1/views/workers/revision-b",
        fingerprint: "revision-b",
      },
      pendingVersion: null,
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldContext]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("revision-a") ? "old revision" : "new revision",
        )})`,
      ].join("\n"),
      reloadContext: async () => {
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
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await waitFor(() => expect(view.getByText("new revision")).toBeDefined())
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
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
    const stalled: TendBoardContext = {
      ...aContext("reviewers", "PR Reviewers", [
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
      reloadContext: async () => ({ fingerprint: "revision-b", revision: 2 }),
    })
    const view = renderBoard(client)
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
          snapshot: { revision, contexts: [stalled] },
        }),
      )
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 700))
      })
    }

    await waitFor(
      () =>
        expect(
          regionOf(view, "reviewers")
            .querySelector(".context-region__interior")!
            .hasAttribute("inert"),
        ).toBe(false),
      { timeout: 4_000 },
    )
  })

  test("a committed reload keeps its presentation fence across a stream outage", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      view: {
        href: "/v1/views/workers/outage-a",
        fingerprint: "outage-a",
      },
      pendingVersion: { fingerprint: "outage-b" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      view: {
        href: "/v1/views/workers/outage-b",
        fingerprint: "outage-b",
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldContext]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("outage-a") ? "before outage" : "after recovery",
        )})`,
      ].join("\n"),
      reloadContext: async () => ({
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
        snapshot: { revision: 1, contexts: [oldContext] },
      }),
    )
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(true)

    act(() =>
      client.publish({
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await waitFor(() => expect(view.getByText("after recovery")).toBeDefined())
    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("a removed reload target settles without a later board revision", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-next" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldContext]), {
      reloadContext: async () => {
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
        snapshot: { revision: 2, contexts: [] },
      }),
    )
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(view.getByRole("button", { name: "Add a context" })).toBeDefined()
  })

  test("a newer pending default version does not strand the accepted reload", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      pendingVersion: { fingerprint: "workers-two" },
    }
    const newerPending: TendBoardContext = {
      ...oldContext,
      pendingVersion: { fingerprint: "workers-three" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldContext]), {
      reloadContext: async () => {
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
        snapshot: { revision: 2, contexts: [newerPending] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() => expect(reloadInFlight(view)).toBe(false))
    expect(reloadStanding(view)).toBe(true)
  })

  test("a newer pending custom version does not strand the presented reload", async () => {
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      view: {
        href: "/v1/views/workers/coalesced-a",
        fingerprint: "coalesced-a",
      },
      pendingVersion: { fingerprint: "coalesced-b" },
    }
    const newerPending: TendBoardContext = {
      ...oldContext,
      view: {
        href: "/v1/views/workers/coalesced-b",
        fingerprint: "coalesced-b",
      },
      pendingVersion: { fingerprint: "coalesced-c" },
    }
    let finishRpc!: () => void
    const client = createFakeTendClient(ready([oldContext]), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("p", null, ${JSON.stringify(
          href.endsWith("coalesced-a") ? "coalesced old" : "coalesced accepted",
        )})`,
      ].join("\n"),
      reloadContext: async () => {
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
        snapshot: { revision: 2, contexts: [newerPending] },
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
    "prototype-named context id %s owns its exact reload presentation fence",
    async (contextId) => {
      const oldContext: TendBoardContext = {
        ...aContext(contextId, "Prototype context"),
        pendingVersion: { fingerprint: "prototype-next" },
      }
      const newContext = {
        ...oldContext,
        pendingVersion: null,
      }
      const calls: Array<{ contextId: string; expectedFingerprint: string }> = []
      const client = createFakeTendClient(ready([oldContext]), {
        reloadContext: async (id, expectedFingerprint) => {
          calls.push({ contextId: id, expectedFingerprint })
          return { fingerprint: expectedFingerprint, revision: 2 }
        },
      })
      const view = renderBoard(client)

      reloadAll(view)
      await waitFor(() =>
        expect(calls).toEqual([{ contextId, expectedFingerprint: "prototype-next" }]),
      )
      act(() =>
        client.publish({
          ...ready([newContext]),
          snapshot: { revision: 2, contexts: [newContext] },
        }),
      )

      await waitForReloadToLeave(view)
    },
    /* Three whole-app renders each, at the end of a 58-file run: the
       default 5s budget is wall clock, not a claim about the code. */
    20_000,
  )

  test("an unplaced target acknowledges the committed default presentation once settled", async () => {
    const pending = (id: string, title: string): TendBoardContext => ({
      ...aContext(id, title),
      pendingVersion: { fingerprint: `${id}-next` },
    })
    const oldContexts = [
      pending("workers", "Workers"),
      pending("planner", "Planner"),
    ]
    const newContexts = [
      aContext("workers", "Workers next"),
      aContext("planner", "Planner next"),
    ]
    const started = new Set<string>()
    let releaseHeld!: () => void
    const held = new Promise<void>((resolve) => {
      releaseHeld = resolve
    })
    const client = createFakeTendClient(ready(oldContexts), {
      reloadContext: async (contextId) => {
        started.add(contextId)
        if (contextId === "workers") await held
        return { fingerprint: `${contextId}-next`, revision: 2 }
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
        ...ready(newContexts),
        snapshot: { revision: 2, contexts: newContexts },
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
    ): TendBoardContext => ({
      ...aContext(id, title),
      view: {
        href: `/v1/views/${id}/${fingerprint}-old`,
        fingerprint: `${fingerprint}-old`,
      },
      pendingVersion: { fingerprint },
    })
    const oldContexts = [
      pending("workers", "Workers", "workers-next"),
      pending("planner", "Planner", "planner-next"),
    ]
    const newContexts: TendBoardContext[] = [
      {
        ...oldContexts[0]!,
        view: {
          href: "/v1/views/workers/workers-next",
          fingerprint: "workers-next",
        },
        pendingVersion: null,
      },
      {
        ...oldContexts[1]!,
        view: {
          href: "/v1/views/planner/planner-newer",
          fingerprint: "planner-newer",
        },
        pendingVersion: null,
      },
    ]
    const client = createFakeTendClient(ready(oldContexts), {
      fetchViewBundle: async (href) => [
        `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
        `export default () => runtime.createElement("button", null, ${JSON.stringify(
          href,
        )})`,
      ].join("\n"),
      reloadContext: async (_contextId, expectedFingerprint) => ({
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
        ...ready(newContexts),
        snapshot: { revision: 2, contexts: newContexts },
      }),
    )

    await waitFor(() =>
      expect(view.getByText("/v1/views/workers/workers-next")).toBeDefined(),
    )
    await waitForReloadToLeave(view)
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(false)
  })

  test("an unplaced custom target releases after commit and remounts from the current href", async () => {
    let receiptStarted!: () => void
    let releaseReceipt!: () => void
    const receiptCalled = new Promise<void>((resolve) => {
      receiptStarted = resolve
    })
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      view: {
        href: "/v1/views/workers/hidden-a",
        fingerprint: "hidden-a",
      },
      pendingVersion: { fingerprint: "hidden-b" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      title: "Workers next",
      view: {
        href: "/v1/views/workers/hidden-b",
        fingerprint: "hidden-b",
      },
      pendingVersion: null,
    }
    const mismatchedContext: TendBoardContext = {
      ...newContext,
      title: "Workers mismatch",
      view: {
        href: "/v1/views/workers/hidden-c",
        fingerprint: "hidden-c",
      },
    }
    const fetched: string[] = []
    const client = createFakeTendClient(
      ready([oldContext, aContext("planner", "Planner")]),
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
        reloadContext: async () => {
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
        ...ready([mismatchedContext, aContext("planner", "Planner")]),
        snapshot: {
          revision: 2,
          contexts: [mismatchedContext, aContext("planner", "Planner")],
        },
      }),
    )
    await act(async () => releaseReceipt())
    /* Nothing from this context is mounted, so the committed receipt is the
       whole fence. The intermediate fingerprint may be coalesced away before
       this tab is opened again. */
    await waitForReloadToLeave(view)

    await act(async () =>
      client.publish({
        ...ready([newContext, aContext("planner", "Planner")]),
        snapshot: {
          revision: 3,
          contexts: [newContext, aContext("planner", "Planner")],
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
      "/v1/views/workers/hidden-b",
    ])
  })

  test("commits inert interiors before the RPC and keeps old controls inert through the published handoff", async () => {
    let finishRpc!: () => void
    let finishBundle!: (source: string) => void
    let actionWasCommittedBeforeRpc = false
    const dispatched: string[] = []
    const oldContext: TendBoardContext = {
      ...aContext("workers", "Workers"),
      draw: { version: "A" },
      view: { href: "/v1/views/workers/ui-gap-a", fingerprint: "ui-gap-a" },
      pendingVersion: { fingerprint: "ui-gap-b" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      draw: { version: "B" },
      view: { href: "/v1/views/workers/ui-gap-b", fingerprint: "ui-gap-b" },
      pendingVersion: null,
    }
    let view: RenderResult
    const client = createFakeTendClient(ready([oldContext]), {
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
      dispatchAction: async (_contextId, action) => {
        dispatched.push(action)
        return {}
      },
      reloadContext: async () => {
        actionWasCommittedBeforeRpc = regionOf(view, "workers")
          .querySelector(".context-region__interior")!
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
    const oldInterior = regionOf(view, "workers").querySelector(
      ".context-region__interior",
    )!
    expect(oldInterior.getAttribute("aria-busy")).toBe("true")
    fireEvent.click(view.getByText("old A"))
    expect(dispatched).toEqual(["old-action"])

    act(() =>
      client.publish({
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await act(async () => finishRpc())
    expect(view.getByText("old A")).toBeDefined()
    expect(
      regionOf(view, "workers")
        .querySelector(".context-region__interior")!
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
          .querySelector(".context-region__interior")!
          .hasAttribute("inert"),
      ).toBe(false),
    )
    fireEvent.click(view.getByText("new B"))
    await waitFor(() =>
      expect(dispatched).toEqual(["old-action", "new-action"]),
    )
  })

  test("a refused reload leaves the action available and says why", async () => {
    const context: TendBoardContext = {
      ...aContext("workers", "Workers"),
      pendingVersion: { fingerprint: "next" },
    }
    const view = renderBoard(createFakeTendClient(ready([context]), {
          reloadContext: async () => {
            throw new Error("The context could not be reloaded.")
          },
      }),
    )

    reloadAll(view)

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "The context could not be reloaded.",
      ),
    )
    expect(reloadInFlight(view)).toBe(false)
    expect(reloadStanding(view)).toBe(true)
  })

  test("a replacement bundle failure keeps the barrier and retries until that view presents", async () => {
    let finishRpc!: () => void
    let replacementFetches = 0
    const oldContext: TendBoardContext = {
      ...aContext("retry-view", "Retry view"),
      view: {
        href: "/v1/views/retry-view/retry-a",
        fingerprint: "retry-a",
      },
      pendingVersion: { fingerprint: "retry-b" },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      view: {
        href: "/v1/views/retry-view/retry-b",
        fingerprint: "retry-b",
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldContext]), {
      fetchViewBundle: async (href) => {
        if (href.endsWith("retry-a")) {
          return [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `export default () => runtime.createElement("p", null, "old retry view")`,
          ].join("\n")
        }
        replacementFetches += 1
        if (replacementFetches === 1) throw new Error("the bridge blinked")
        return [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `export default () => runtime.createElement("p", null, "new retry view")`,
        ].join("\n")
      },
      reloadContext: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: "retry-b", revision: 2 }
      },
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("old retry view")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "This context’s view failed — the bridge blinked",
      ),
    )
    expect(
      regionOf(view, "retry-view")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(true)
    expect(reloadInFlight(view)).toBe(true)

    await waitFor(
      () => expect(view.getByText("new retry view")).toBeDefined(),
      { timeout: 1_500 },
    )
    expect(replacementFetches).toBe(2)
    expect(
      regionOf(view, "retry-view")
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(false)
    expect(reloadStanding(view)).toBe(false)
  })

  test.each([
    [
      "a permanent module failure",
      "module" as const,
      "This context’s view failed — The view module does not default-export a React component.",
    ],
    [
      "repeated bundle fetch failure",
      "fetch" as const,
      "This context’s view failed — the bridge stays down",
    ],
  ])("%s settles into the existing fallback after bounded retries", async (_, mode, message) => {
    let finishRpc!: () => void
    let replacementFetches = 0
    const oldContext: TendBoardContext = {
      ...aContext(`bounded-${mode}`, `Bounded ${mode}`),
      view: {
        href: `/v1/views/bounded-${mode}/bounded-${mode}-a`,
        fingerprint: `bounded-${mode}-a`,
      },
      pendingVersion: { fingerprint: `bounded-${mode}-b` },
    }
    const newContext: TendBoardContext = {
      ...oldContext,
      view: {
        href: `/v1/views/bounded-${mode}/bounded-${mode}-b`,
        fingerprint: `bounded-${mode}-b`,
      },
      pendingVersion: null,
    }
    const client = createFakeTendClient(ready([oldContext]), {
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
      reloadContext: async () => {
        await new Promise<void>((resolve) => {
          finishRpc = resolve
        })
        return { fingerprint: `bounded-${mode}-b`, revision: 2 }
      },
    })
    const view = renderBoard(client)
    await waitFor(() => expect(view.getByText("old bounded view")).toBeDefined())

    reloadAll(view)
    act(() =>
      client.publish({
        ...ready([newContext]),
        snapshot: { revision: 2, contexts: [newContext] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() => expect(view.getByRole("alert").textContent).toBe(message))
    expect(
      regionOf(view, newContext.id)
        .querySelector(".context-region__interior")!
        .hasAttribute("inert"),
    ).toBe(true)
    await waitFor(
      () =>
        expect(
          regionOf(view, newContext.id)
            .querySelector(".context-region__interior")!
            .hasAttribute("inert"),
        ).toBe(false),
      { timeout: 2_000 },
    )
    expect(replacementFetches).toBe(3)
    expect(view.getByRole("alert").textContent).toBe(message)
    expect(reloadStanding(view)).toBe(false)
  })
})

describe("⌘K jumps to contexts and sessions", () => {
  const busyClient = () =>
    createFakeTendClient(
      ready([
        aContext("pr-babysitters", "PR Babysitters", [
          aSession("sess-15", "PR #15 · registro auth"),
          aSession("sess-16", "PR #16 · netlify move"),
        ]),
        aContext("workers", "Workers", [
          aSession("sess-w1", "TICKET-114 · wheel focus ring"),
        ]),
      ]),
    )

  test("typing lists matching contexts, and choosing one stands its tab in front", () => {
    gatheredTreeLeftAs(["pr-babysitters", "workers"])
    const view = renderBoard(busyClient())

    jump(view, "workers")
    fireEvent.click(view.getByRole("option", { name: /^Workers/ }))

    expect(regionIds(view)).toEqual(["pr-babysitters", "workers"])
    expect(
      view.getByRole("tab", { name: /Workers/ }).getAttribute("aria-selected"),
    ).toBe("true")
  })

  test("choosing a context that was never placed lands it in the first tile", () => {
    gatheredTreeLeftAs(["workers"])
    const view = renderBoard(busyClient())

    /* A session's name answers in the Sessions section; a context's in
       Contexts. */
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

  test("an authored view keeps whole props and the tend/ui runtime through an ordinary visit", async () => {
    const sessions = [
      aSession("sess-15", "PR #15 · registro auth"),
      aSession("sess-16", "PR #16 · netlify move"),
    ]
    const context: TendBoardContext = {
      ...aContext("pr-babysitters", "PR Babysitters", sessions),
      view: {
        href: "/v1/views/pr-babysitters/search-whole",
        fingerprint: "search-whole",
      },
    }
    const client = createFakeTendClient(ready([context]), {
      fetchViewBundle: async () =>
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `const tendUi = globalThis[globalThis.Symbol.for("tend.view.tend/ui")]`,
          `export default (props) => runtime.createElement(`,
          `  "div",`,
          `  null,`,
          `  runtime.createElement("p", { "data-custom-prop-names": "" }, props.sessions.map((session) => session.displayName).join(" | ")),`,
          `  runtime.createElement("p", { "data-custom-runtime-names": "" }, tendUi.useContextView().sessions.map((session) => session.displayName).join(" | ")),`,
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
    const view = renderBoard(createFakeTendClient(ready([aContext("w", "Workers")])))

    expect(view.queryByRole("alert")).toBeNull()
    expect(view.queryByRole("button", { name: "Retry" })).toBeNull()
  })
})

describe("a region's frame", () => {
  test("grays the interior of a failing loop", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aContext(
              "pr-babysitters",
              "PR Babysitters",
              [aSession("sess-15", "PR #15")],
              { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
            ),
            aContext("workers", "Workers", [aSession("sess-w1", "TICKET-114")]),
        ]),
      ),
    )

    const failing = regionOf(view, "pr-babysitters").querySelector(
      ".context-region__interior",
    )
    const healthy = regionOf(view, "workers").querySelector(
      ".context-region__interior",
    )

    expect(failing?.className).toContain("context-region__interior--failing")
    expect(healthy?.className).not.toContain("context-region__interior--failing")
    expect(view.getByText("poll: gh timeout after 20s")).toBeDefined()
  })

  test("marks the whole region when the frame is critical", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aContext("shared", "shared", [], {
              kind: "duplicate-id",
              detail: 'Directories alpha and beta both declare "shared".',
            }),
        ]),
      ),
    )

    expect(regionOf(view, "shared").className).toContain(
      "context-region--error",
    )
  })

  test("leaves the region alone for a frame that is merely news", () => {
    const view = renderBoard(createFakeTendClient(
          ready([
            aContext("remote", "Remote", [], {
              kind: "provisioning",
              detail: "Uploading the Tend daemon to dev-brian…",
            }),
        ]),
      ),
    )

    const region = regionOf(view, "remote")
    expect(region.className).not.toContain("context-region--error")
    expect(
      region.querySelector(".context-region__interior")?.className,
    ).not.toContain("context-region__interior--failing")
    expect(view.getByText("Uploading the Tend daemon to dev-brian…")).toBeDefined()
  })
})

describe("settings", () => {
  /* The sidebar's foot opens Settings as a page tab (h6). */
  const openSettings = (view: RenderResult) => {
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    return view.getByRole("tab", { name: /Settings/ })
  }

  test("opens from the sidebar's foot as a page, with the served settings in it", () => {
    const view = renderBoard(createFakeTendClient(ready([])))

    expect(view.queryByRole("tab", { name: /Settings/ })).toBeNull()
    openSettings(view)

    /* One section at a time (page 5 G15 A): Appearance opens first. */
    const [light, dark] = view.getAllByRole("radio") as HTMLInputElement[]
    expect(light?.checked).toBe(true)
    expect(dark?.checked).toBe(false)
    fireEvent.click(view.getByRole("button", { name: "Contexts" }))
    expect(
      (view.getByLabelText("Contexts directory") as HTMLInputElement).value,
    ).toBe("/Users/sample/.config/tend/contexts")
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
      contextsDirectory: "/Users/sample/.config/tend/contexts",
    })
  })

  test("saves a path when focus leaves the field", async () => {
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([]), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
    })
    const view = renderBoard(client)
    openSettings(view)
    fireEvent.click(view.getByRole("button", { name: "Contexts" }))

    const field = view.getByLabelText("Contexts directory")
    fireEvent.input(field, { target: { value: "/Users/sample/contexts" } })
    fireEvent.blur(field)

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.contextsDirectory).toBe("/Users/sample/contexts")
  })

  test("says so when the settings could not be saved", async () => {
    const client = createFakeTendClient(ready([]), {
      updateSettings: () =>
        Promise.reject(new Error("The contexts directory is unavailable.")),
    })
    const view = renderBoard(client)
    openSettings(view)

    await act(async () => {
      fireEvent.click(view.getByRole("radio", { name: /dark/i }))
    })

    expect(view.getByRole("alert").textContent).toBe(
      "The contexts directory is unavailable.",
    )
  })
})

describe("appearance", () => {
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
})

describe("session affordances", () => {
  test("Kill reaches the client's verb; a refusal prints on the card", async () => {
    const killed: string[] = []
    let refuse = false
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          kill: async (id) => {
            killed.push(id)
            if (refuse) throw new Error("The session does not exist.")
          },
        }),
      },
    )
    const view = renderBoard(client)
    const kill = view.getByRole("button", { name: "Kill Worker one" })
    await act(async () => {
      fireEvent.click(kill)
    })
    expect(killed).toEqual(["sess-w1"])
    expect(view.queryByRole("alert")).toBeNull()

    refuse = true
    await act(async () => {
      fireEvent.click(kill)
    })
    expect(view.getByRole("alert").textContent).toBe(
      "The session does not exist.",
    )
  })

  test("Archive reaches the client's verb; a refusal prints on the card", async () => {
    const archived: string[] = []
    let refuse = false
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          archive: async (id) => {
            archived.push(id)
            if (refuse) throw new Error("The session is already archived.")
          },
        }),
      },
    )
    const view = renderBoard(client)
    const archive = view.getByRole("button", { name: "Archive Worker one" })
    await act(async () => {
      fireEvent.click(archive)
    })
    expect(archived).toEqual(["sess-w1"])
    expect(view.queryByRole("alert")).toBeNull()

    refuse = true
    await act(async () => {
      fireEvent.click(archive)
    })
    expect(view.getByRole("alert").textContent).toBe(
      "The session is already archived.",
    )
  })

  test("the pencil renames through the client's verb", async () => {
    const renames: Array<{ id: string; displayName: string }> = []
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          rename: async (id, displayName) => {
            renames.push({ id, displayName })
          },
        }),
      },
    )
    const view = renderBoard(client)

    fireEvent.click(view.getByRole("button", { name: "Rename Worker one" }))
    const input = view.getByLabelText("Session display name") as HTMLInputElement
    expect(input.value).toBe("Worker one")
    fireEvent.input(input, { target: { value: "Worker prime" } })
    await act(async () => {
      fireEvent.click(
        view.getByRole("button", { name: "Save session display name" }),
      )
    })

    expect(renames).toEqual([{ id: "sess-w1", displayName: "Worker prime" }])
    /* The form closed; the card waits for the snapshot to say the new name. */
    expect(view.queryByLabelText("Session display name")).toBeNull()
  })

  test("a rename refusal prints inside the form, and the form stays open", async () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          rename: async () => {
            throw new Error("A session with that name already exists.")
          },
        }),
      },
    )
    const view = renderBoard(client)

    fireEvent.click(view.getByRole("button", { name: "Rename Worker one" }))
    await act(async () => {
      fireEvent.click(
        view.getByRole("button", { name: "Save session display name" }),
      )
    })

    expect(view.getByRole("alert").textContent).toBe(
      "A session with that name already exists.",
    )
    expect(view.getByLabelText("Session display name")).toBeDefined()
  })

  test("a card's title opens the session as a tab of the focused pane, under its header", async () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      { attachment: noAttachment },
    )
    const view = renderBoard(client)
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    })
    /* The page stays beside the session it opened (h2). */
    expect(tabIdsOf(view)).toEqual(["s:sess-w1", "workers"])
    expect(view.getByRole("tab", { name: /Worker one/ }).getAttribute("aria-selected")).toBe("true")
    const stage = view.container.querySelector("[data-terminal-stage]")
    expect(stage).not.toBeNull()
    expect(stage?.querySelector("[data-terminal]")).not.toBeNull()
    /* A shell has no board: no sheet toggle (page 5 G7, g-q9). */
    expect(view.queryByRole("button", { name: "Board · B" })).toBeNull()
    expect(view.getByRole("button", { name: "More" })).toBeDefined()
    /* The sidebar's row wears the selection. */
    expect(
      view.container.querySelector('[aria-current="true"]')?.textContent,
    ).toContain("Worker one")

    /* ⌘W closes it; the page stands alone again. */
    fireEvent.keyDown(window, { key: "w", metaKey: true })
    expect(tabIdsOf(view)).toEqual(["workers"])
    expect(view.container.querySelector(".stage")).toBeNull()
  })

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
      createFakeTendClient(ready([aContext("workers", "Workers", [worker])])),
    )
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))

    const toggle = await view.findByRole("button", { name: "Board · B" })
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()

    fireEvent.click(toggle)
    expect(view.queryByRole("region", { name: "Board" })).toBeNull()
    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual(["sess-w1"])

    /* B from outside a field toggles it back. */
    fireEvent.keyDown(window, { key: "b" })
    expect(view.getByRole("region", { name: "Board" })).toBeDefined()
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
      createFakeTendClient(ready([aContext("workers", "Workers", [worker])]), {
        patchBoard: async (input) => {
          patches.push(input)
        },
      }),
    )
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    const toggle = await view.findByRole("button", { name: "Board · B" })

    fireEvent.click(toggle)
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ session: "sess-w1", ops: [{ op: "clear" }, { op: "rename", name: "Board 1" }] })
  })

  test("the header renames inline: R opens the field, Enter saves, Esc cancels", async () => {
    const renames: Array<{ id: string; displayName: string }> = []
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      {
        sessions: sessionVerbs({
          rename: async (id, displayName) => {
            renames.push({ id, displayName })
          },
        }),
        attachment: noAttachment,
      },
    )
    const view = renderBoard(client)
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))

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

  test("the header's ⋯ archives the session and closes its tab; Kill asks first", async () => {
    const archived: string[] = []
    const killed: string[] = []
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
      {
        sessions: sessionVerbs({
          archive: async (id) => {
            archived.push(id)
          },
          kill: async (id) => {
            killed.push(id)
          },
        }),
        attachment: noAttachment,
      },
    )
    const view = renderBoard(client)
    fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))

    fireEvent.click(view.getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Kill" }))
    expect(killed).toEqual([])
    expect(view.getByRole("alertdialog", { name: "Kill Worker one?" })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    expect(killed).toEqual([])

    fireEvent.click(view.getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: "Kill" }))
    fireEvent.click(view.getByRole("button", { name: "Kill" }))
    await waitFor(() => expect(killed).toEqual(["sess-w1"]))

    fireEvent.click(view.getByRole("button", { name: "More" }))
    fireEvent.click(view.getByRole("menuitem", { name: /Archive/ }))
    await waitFor(() => expect(archived).toEqual(["sess-w1"]))
    await waitFor(() => expect(tabIdsOf(view)).toEqual(["workers"]))
  })

  test("a resting session's stage offers Wake, and the terminal follows the revive", async () => {
    const revived: string[] = []
    const client = createFakeTendClient(
      ready([
        aContext("pr-reviewers", "PR Reviewers", [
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
      fireEvent.click(view.getByRole("button", { name: "Open Reviewer one" }))
    })

    /* Resting: no terminal, no apology — the one thing to do is Wake. */
    const stage = view.container.querySelector(".stage")
    expect(stage).not.toBeNull()
    expect(stage?.querySelector(".terminal-panel")).toBeNull()
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Wake" }))
    })
    expect(revived).toEqual(["sess-r1"])
    /* The wait wears the leaf until the snapshot answers. */
    expect(view.getByRole("status", { name: "Waking…" })).toBeDefined()

    /* The snapshot flips alive: the stage attaches on the same render. */
    await act(async () => {
      client.publish(
        ready([
          aContext("pr-reviewers", "PR Reviewers", [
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

})

describe("session move continuity", () => {
  test("animates one ordinary session from its old context to its new context", () => {
    const session = aSession("sess-w1", "Worker one")
    const client = createFakeTendClient(
      ready([
        aContext("intake", "Intake", [session]),
        aContext("done", "Done"),
      ]),
    )
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.hasAttribute("data-session-id")) {
        const contextId = this.closest("[data-context-id]")?.getAttribute(
          "data-context-id",
        )
        const left = contextId === "intake" ? 80 : 680
        return {
          x: left,
          y: 180,
          left,
          top: 180,
          right: left + 320,
          bottom: 260,
          width: 320,
          height: 80,
          toJSON: () => ({}),
        } as DOMRect
      }
      return originalRect.call(this)
    }

    try {
      const view = renderBoard(client)
      act(() => {
        client.publish({
          ...ready([
            aContext("intake", "Intake"),
            aContext("done", "Done", [session]),
          ]),
          snapshot: {
            revision: 2,
            contexts: [
              aContext("intake", "Intake"),
              aContext("done", "Done", [session]),
            ],
          },
        })
      })

      expect(view.getByRole("status").textContent).toBe(
        "Worker one moved from Intake to Done",
      )
      const movement = document.querySelector(
        ".session-move-flight",
      ) as HTMLElement
      expect(movement).toBeTruthy()
      expect(movement.getAttribute("aria-hidden")).toBe("true")
      fireEvent.animationEnd(movement)
      expect(document.querySelector(".session-move-flight")).toBeNull()
    } finally {
      HTMLElement.prototype.getBoundingClientRect = originalRect
    }
  })

  test("leaves a moved session still when reduced motion is requested", () => {
    const session = aSession("sess-w1", "Worker one")
    const client = createFakeTendClient(
      ready([
        aContext("intake", "Intake", [session]),
        aContext("done", "Done"),
      ]),
    )
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    })) as typeof window.matchMedia

    try {
      const view = renderBoard(client)
      act(() => {
        client.publish({
          ...ready([
            aContext("intake", "Intake"),
            aContext("done", "Done", [session]),
          ]),
          snapshot: {
            revision: 2,
            contexts: [
              aContext("intake", "Intake"),
              aContext("done", "Done", [session]),
            ],
          },
        })
      })

      expect(view.getByRole("status").textContent).toBe(
        "Worker one moved from Intake to Done",
      )
      expect(document.querySelector(".session-move-flight")).toBeNull()
      expect(view.getByRole("button", { name: "Open Worker one" })).toBeTruthy()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })

  test("does not replay the move animation after the user's own drag preview", async () => {
    const session = aSession("sess-w1", "Worker one")
    const client = createFakeTendClient(
      ready([
        aContext("intake", "Intake", [session]),
        aContext("done", "Done"),
      ]),
      { sessions: sessionVerbs({ move: async () => {} }) },
    )
    const originalRect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.hasAttribute("data-session-id")) {
        const contextId = this.closest("[data-context-id]")?.getAttribute(
          "data-context-id",
        )
        const left = contextId === "intake" ? 80 : 680
        return {
          x: left,
          y: 180,
          left,
          top: 180,
          right: left + 320,
          bottom: 260,
          width: 320,
          height: 80,
          toJSON: () => ({}),
        } as DOMRect
      }
      return originalRect.call(this)
    }

    try {
      const view = renderBoard(client)
      const card = inRegion(view, "intake")
        .getByText("Worker one")
        .closest("article") as HTMLElement
      const destination = view.getByRole("region", { name: "Done" })
      fireEvent.pointerDown(card, {
        pointerId: 17,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, {
        pointerId: 17,
        clientX: 140,
        clientY: 140,
      })
      await act(async () => {
        fireEvent.pointerUp(destination, {
          pointerId: 17,
          clientX: 140,
          clientY: 140,
        })
      })
      act(() => {
        client.publish({
          ...ready([
            aContext("intake", "Intake"),
            aContext("done", "Done", [session]),
          ]),
          snapshot: {
            revision: 2,
            contexts: [
              aContext("intake", "Intake"),
              aContext("done", "Done", [session]),
            ],
          },
        })
      })

      expect(document.querySelector(".session-move-flight")).toBeNull()
      expect(view.getByRole("status").textContent).toBe("")
    } finally {
      HTMLElement.prototype.getBoundingClientRect = originalRect
    }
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
      ready([aContext("workers", "Workers", [worker])]),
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
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        sessions: sessionVerbs({
          archive: async (id) => {
            shelf.push({
              contextId: "workers",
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

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive Worker one" }))
    })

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

describe("dragging a session between regions", () => {
  test("a drop on another region dispatches the move; a refusal prints on the card", async () => {
    const moves: Array<{ id: string; contextId: string }> = []
    let refuse = false
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
        aContext("reviewers", "Reviewers"),
      ]),
      {
        sessions: sessionVerbs({
          move: async (id, contextId) => {
            moves.push({ id, contextId })
            if (refuse) throw new Error("The contexts declare different terminals.")
          },
        }),
      },
    )
    const view = renderBoard(client)
    const card = inRegion(view, "workers")
      .getByText("Worker one")
      .closest("article") as HTMLElement
    const destination = view.getByRole("region", { name: "Reviewers" })

    fireEvent.pointerDown(card, {
      pointerId: 9,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 130, clientY: 130 })
    expect(view.getByRole("status", { name: "Moving Worker one" })).toBeDefined()
    expect(card.className).toContain("session-card--dragging")
    fireEvent.pointerEnter(destination, { pointerId: 9 })
    expect(destination.className).toContain("context-region--drop-target")
    await act(async () => {
      fireEvent.pointerUp(destination, {
        pointerId: 9,
        clientX: 140,
        clientY: 140,
      })
    })

    expect(moves).toEqual([{ id: "sess-w1", contextId: "reviewers" }])
    expect(view.queryByRole("status", { name: "Moving Worker one" })).toBeNull()
    expect(destination.className).not.toContain("context-region--drop-target")
    expect(view.queryByRole("alert")).toBeNull()

    refuse = true
    fireEvent.pointerDown(card, {
      pointerId: 10,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, { pointerId: 10, clientX: 130, clientY: 130 })
    await act(async () => {
      fireEvent.pointerUp(destination, {
        pointerId: 10,
        clientX: 140,
        clientY: 140,
      })
    })
    expect(view.getByRole("alert").textContent).toBe(
      "The contexts declare different terminals.",
    )
  })

  test("a short press is a click, never a move", async () => {
    const moves: string[] = []
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
        aContext("reviewers", "Reviewers"),
      ]),
      {
        sessions: sessionVerbs({
          move: async (id) => {
            moves.push(id)
          },
        }),
      },
    )
    const view = renderBoard(client)
    const card = inRegion(view, "workers")
      .getByText("Worker one")
      .closest("article") as HTMLElement

    fireEvent.pointerDown(card, {
      pointerId: 11,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    /* Under the movement threshold: no drag begins. */
    fireEvent.pointerMove(window, { pointerId: 11, clientX: 103, clientY: 103 })
    expect(view.queryByRole("status", { name: "Moving Worker one" })).toBeNull()
    await act(async () => {
      fireEvent.pointerUp(card, { pointerId: 11, clientX: 103, clientY: 103 })
    })

    expect(moves).toEqual([])
  })
})

describe("dragging a workspace tab", () => {
  const threeContexts = () =>
    ready([
      aContext("workers", "Workers"),
      aContext("reviewers", "Reviewers"),
      aContext("planner", "Planner"),
    ])

  const tabOf = (view: RenderResult, contextId: string) =>
    view.container.querySelector(
      `[data-workspace-tab-id="${contextId}"]`,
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
    const view = renderBoard(createFakeTendClient(threeContexts()))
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
    const view = renderBoard(createFakeTendClient(threeContexts()))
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
    const nextRun = renderBoard(createFakeTendClient(threeContexts()))
    expect(tabIds(nextRun)).toEqual(["planner", "workers", "reviewers"])
  })

  test("the tab is the one drag handle; the page prints no title bar of its own", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = renderBoard(createFakeTendClient(threeContexts()))

    const taken = fireEvent.pointerDown(tabOf(view, "workers"), {
      pointerId: 45,
      button: 0,
      cancelable: true,
      clientX: 100,
      clientY: 40,
    })
    expect(taken).toBe(false)

    fireEvent.pointerCancel(window, { pointerId: 45 })
    expect(
      regionOf(view, "workers").querySelector(".context-region__header"),
    ).toBeNull()
    expect(view.queryByRole("button", { name: "Stack Workers" })).toBeNull()
  })

})

describe("dragging a card inside its own region", () => {
  const twoWorkers = () =>
    ready([
      aContext("workers", "Workers", [
        aSession("sess-w1", "Worker one"),
        aSession("sess-w2", "Worker two"),
      ]),
      aContext("reviewers", "Reviewers"),
    ])

  const cardOf = (view: RenderResult, name: string) =>
    inRegion(view, "workers").getByText(name).closest("article") as HTMLElement

  test("a drop on another card takes that card's slot, and the order is remembered", async () => {
    const moves: string[] = []
    const client = createFakeTendClient(twoWorkers(), {
      sessions: sessionVerbs({
        move: async (id) => {
          moves.push(id)
        },
      }),
    })
    const view = renderBoard(client)
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker one",
      "Worker two",
    ])

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 31,
      button: 0,
      clientX: 100,
      clientY: 200,
    })
    fireEvent.pointerMove(window, { pointerId: 31, clientX: 100, clientY: 150 })
    await act(async () => {
      fireEvent.pointerUp(cardOf(view, "Worker one"), {
        pointerId: 31,
        clientX: 100,
        clientY: 120,
      })
    })

    /* A drop inside the card's own region is a placement, never a move. */
    expect(moves).toEqual([])
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker two",
      "Worker one",
    ])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w2", "sess-w1"],
    })
  })

  test("taking a card cancels the pointerdown, so no text selection can start under the drag", () => {
    const view = renderBoard(createFakeTendClient(twoWorkers()))

    expect(
      fireEvent.pointerDown(cardOf(view, "Worker one"), {
        pointerId: 33,
        button: 0,
        cancelable: true,
        clientX: 100,
        clientY: 200,
      }),
    ).toBe(false)
  })

  test("the order a previous run left is the order the cards open in", () => {
    boardLeftAs({ orders: { workers: ["sess-w2", "sess-w1"] } })
    const view = renderBoard(createFakeTendClient(twoWorkers()))

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker two",
      "Worker one",
    ])
  })

  test("a drop on the region's own empty ground leaves the order alone", async () => {
    const view = renderBoard(createFakeTendClient(twoWorkers()))

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 32,
      button: 0,
      clientX: 100,
      clientY: 200,
    })
    fireEvent.pointerMove(window, { pointerId: 32, clientX: 100, clientY: 150 })
    await act(async () => {
      fireEvent.pointerUp(regionOf(view, "workers"), {
        pointerId: 32,
        clientX: 100,
        clientY: 150,
      })
    })

    /* The region's standing is remembered from the moment it is drawn; a
       drop on nothing is a drop that changed none of it. */
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w1", "sess-w2"],
    })
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker one",
      "Worker two",
    ])
  })

  /* A view is how a context draws its sessions, not a claim that the person
     may not say which one sits on top: the sessions an authored view is
     handed already stand in this person's order, so the placement lands
     there exactly as it lands in the default interior — and the move out of
     the region still stands. */
  test("a region with its own view takes the placement, and the move too", async () => {
    const authored = (): TendBoardContext => ({
      ...aContext("workers", "Workers", [
        aSession("sess-w1", "Worker one"),
        aSession("sess-w2", "Worker two"),
      ]),
      view: { href: "/v1/views/workers/own", fingerprint: "own" },
    })
    const moves: Array<[string, string]> = []
    const client = createFakeTendClient(
      ready([authored(), aContext("reviewers", "Reviewers")]),
      {
        sessions: sessionVerbs({
          move: async (id, contextId) => {
            moves.push([id, contextId])
          },
        }),
        fetchViewBundle: async () =>
          [
            `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
            `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/ui")]`,
            `export default (props) =>`,
            `  runtime.createElement("div", { "data-own-view": "" },`,
            `    props.sessions.map((session) =>`,
            `      runtime.createElement(ui.SessionCard, { key: session.id, session })))`,
          ].join("\n"),
      },
    )
    const view = renderBoard(client)
    await waitFor(() =>
      expect(
        regionOf(view, "workers").querySelector("[data-own-view]"),
      ).not.toBeNull(),
    )

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 41,
      button: 0,
      clientX: 100,
      clientY: 200,
    })
    fireEvent.pointerMove(window, { pointerId: 41, clientX: 100, clientY: 150 })
    await act(async () => {
      fireEvent.pointerUp(cardOf(view, "Worker one"), {
        pointerId: 41,
        clientX: 100,
        clientY: 120,
      })
    })

    expect(moves).toEqual([])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w2", "sess-w1"],
    })
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker two",
      "Worker one",
    ])

    /* The same drag, out of the region: still a move. */
    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 42,
      button: 0,
      clientX: 100,
      clientY: 200,
    })
    fireEvent.pointerMove(window, { pointerId: 42, clientX: 400, clientY: 150 })
    await act(async () => {
      fireEvent.pointerUp(regionOf(view, "reviewers"), {
        pointerId: 42,
        clientX: 400,
        clientY: 150,
      })
    })

    expect(moves).toEqual([["sess-w2", "reviewers"]])
  })

  /* The rehearsal reads real rectangles, and a test DOM lays nothing out —
     so the geometry is given to it: a region tall enough to hold the drag,
     and two cards stacked down it with midpoints to cross. */
  const layOut = (element: Element, top: number, height: number) => {
    const box = {
      top,
      bottom: top + height,
      height,
      left: 0,
      right: 300,
      width: 300,
      x: 0,
      y: top,
      toJSON: () => ({}),
    } as DOMRect
    ;(element as HTMLElement).getBoundingClientRect = () => box
  }

  test("crossing a neighbour sorts under the hand, and letting go keeps it", async () => {
    const view = renderBoard(createFakeTendClient(twoWorkers()))
    const region = regionOf(view, "workers")
    layOut(region, 0, 400)
    layOut(cardOf(view, "Worker one"), 100, 40)
    layOut(cardOf(view, "Worker two"), 150, 40)

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 51,
      button: 0,
      clientX: 100,
      clientY: 170,
    })
    await act(async () => {
      /* Past the upper card's midpoint, travelling up. */
      fireEvent.pointerMove(window, {
        pointerId: 51,
        clientX: 100,
        clientY: 115,
      })
    })

    /* The picture stands rehearsed before the hand has let go — and nothing
       is remembered yet, because a drag is remembered when it lands. */
    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w1", "sess-w2"],
    })

    await act(async () => {
      fireEvent.pointerUp(region, {
        pointerId: 51,
        clientX: 100,
        clientY: 115,
      })
    })

    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w2", "sess-w1"],
    })
  })

  /* On a wide stage the list packs tiles side by side, so a neighbour can
     stand beside the dragged card. The crossing then reads left to right —
     past the neighbour's horizontal midpoint — and a card in the same
     vertical band but another column is never mistaken for it. */
  test("crossing a neighbour beside the card reads left to right", async () => {
    const view = renderBoard(createFakeTendClient(twoWorkers()))
    const region = regionOf(view, "workers")
    layOut(region, 0, 400)
    const layOutBeside = (element: Element, left: number) => {
      const box = {
        top: 100,
        bottom: 140,
        height: 40,
        left,
        right: left + 300,
        width: 300,
        x: left,
        y: 100,
        toJSON: () => ({}),
      } as DOMRect
      ;(element as HTMLElement).getBoundingClientRect = () => box
    }
    layOutBeside(cardOf(view, "Worker one"), 0)
    layOutBeside(cardOf(view, "Worker two"), 320)

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 52,
      button: 0,
      clientX: 400,
      clientY: 120,
    })
    /* Over the neighbour but not yet past its midpoint: nothing moves. */
    await act(async () => {
      fireEvent.pointerMove(window, { pointerId: 52, clientX: 200, clientY: 120 })
    })
    expect(sessionNamesIn(region)).toEqual(["Worker one", "Worker two"])
    /* Past it, travelling left: the cards trade places. */
    await act(async () => {
      fireEvent.pointerMove(window, { pointerId: 52, clientX: 120, clientY: 120 })
    })
    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])
    await act(async () => {
      fireEvent.pointerUp(region, { pointerId: 52, clientX: 120, clientY: 120 })
    })
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w2", "sess-w1"],
    })
  })

  /* The whole point of un-gating: every context Brian runs draws its own
     view, so the rehearsal has to be visible through one — the sessions an
     authored view is handed stand in the order under the hand, frozen and
     all, without the view knowing there is such a thing. */
  test("a region with its own view rehearses under the hand too", async () => {
    const authored: TendBoardContext = {
      ...aContext("workers", "Workers", [
        aSession("sess-w1", "Worker one"),
        aSession("sess-w2", "Worker two"),
      ]),
      view: { href: "/v1/views/workers/own", fingerprint: "own" },
    }
    const client = createFakeTendClient(ready([authored]), {
      sessions: sessionVerbs(),
      fetchViewBundle: async () =>
        [
          `const runtime = globalThis[globalThis.Symbol.for("tend.view.react")]`,
          `const ui = globalThis[globalThis.Symbol.for("tend.view.tend/ui")]`,
          `export default (props) =>`,
          `  runtime.createElement("div", { className: "session-grid" },`,
          `    props.sessions.map((session) =>`,
          `      runtime.createElement(ui.SessionCard, { key: session.id, session })))`,
        ].join("\n"),
    })
    const view = renderBoard(client)
    await waitFor(() => expect(cardOf(view, "Worker two")).not.toBeNull())
    const region = regionOf(view, "workers")
    layOut(region, 0, 400)
    layOut(cardOf(view, "Worker one"), 100, 40)
    layOut(cardOf(view, "Worker two"), 150, 40)

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 53,
      button: 0,
      clientX: 100,
      clientY: 170,
    })
    await act(async () => {
      fireEvent.pointerMove(window, {
        pointerId: 53,
        clientX: 100,
        clientY: 115,
      })
    })

    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])

    await act(async () => {
      fireEvent.pointerUp(region, {
        pointerId: 53,
        clientX: 100,
        clientY: 115,
      })
    })

    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w2", "sess-w1"],
    })
  })

  test("a cancelled drag puts the rehearsal back", async () => {
    const view = renderBoard(createFakeTendClient(twoWorkers()))
    const region = regionOf(view, "workers")
    layOut(region, 0, 400)
    layOut(cardOf(view, "Worker one"), 100, 40)
    layOut(cardOf(view, "Worker two"), 150, 40)

    fireEvent.pointerDown(cardOf(view, "Worker two"), {
      pointerId: 52,
      button: 0,
      clientX: 100,
      clientY: 170,
    })
    await act(async () => {
      fireEvent.pointerMove(window, {
        pointerId: 52,
        clientX: 100,
        clientY: 115,
      })
    })
    expect(sessionNamesIn(region)).toEqual(["Worker two", "Worker one"])

    await act(async () => {
      fireEvent.pointerCancel(window, { pointerId: 52 })
    })

    expect(sessionNamesIn(region)).toEqual(["Worker one", "Worker two"])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-w1", "sess-w2"],
    })
  })
})

/* ————— the standing itself ————— */

describe("the standing a region's cards keep", () => {
  const board = (sessions: readonly TendBoardSession[]) =>
    ready([aContext("workers", "Workers", sessions)])

  test("the tiers are the standing a region opens in", () => {
    const view = renderBoard(createFakeTendClient(
          board([
            aSession("sess-a", "Alpha", false),
            aSession("sess-b", "Bravo"),
            aSession("sess-c", "Charlie", false),
            aSession("sess-d", "Delta"),
        ]),
      ),
    )

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Bravo",
      "Delta",
      "Alpha",
      "Charlie",
    ])
    expect(rememberedBoard().orders).toEqual({
      workers: ["sess-b", "sess-d", "sess-a", "sess-c"],
    })
  })

  /* The one thing Brian asked for by name: a card that goes to rest greys
     where it stands. A card that moved the moment its agent stopped would
     leave the person hunting for where it went. */
  test("a session going to rest keeps the slot it was standing in", () => {
    const client = createFakeTendClient(
      board([
        aSession("sess-a", "Alpha"),
        aSession("sess-b", "Bravo"),
        aSession("sess-c", "Charlie"),
      ]),
    )
    const view = renderBoard(client)
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
    ])

    act(() =>
      client.publish(
        board([
          aSession("sess-a", "Alpha"),
          aSession("sess-b", "Bravo", false),
          aSession("sess-c", "Charlie"),
        ]),
      ),
    )

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
    ])
    const bravo = inRegion(view, "workers").getByText("Bravo").closest("article") as HTMLElement
    expect(bravo.className).toContain("session-card--resting")
  })

  test("a newcomer joins the living or lands at the back, by its own state", () => {
    const client = createFakeTendClient(
      board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo", false)]),
    )
    const view = renderBoard(client)

    act(() =>
      client.publish(
        board([
          aSession("sess-a", "Alpha"),
          aSession("sess-b", "Bravo", false),
          aSession("sess-c", "Charlie"),
          aSession("sess-d", "Delta", false),
        ]),
      ),
    )

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Alpha",
      "Charlie",
      "Bravo",
      "Delta",
    ])
  })

  test("a session that leaves the board leaves the standing with it", () => {
    const client = createFakeTendClient(
      board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo")]),
    )
    renderBoard(client)

    act(() => client.publish(board([aSession("sess-b", "Bravo")])))

    expect(rememberedBoard().orders).toEqual({ workers: ["sess-b"] })
  })

  test("a drag outranks the tiers, and keeps outranking them", () => {
    boardLeftAs({ orders: { workers: ["sess-b", "sess-a"] } })
    const client = createFakeTendClient(
      board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo")]),
    )
    const view = renderBoard(client)
    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Bravo",
      "Alpha",
    ])

    /* Bravo rests; the order this person dragged into is still the order. */
    act(() =>
      client.publish(
        board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo", false)]),
      ),
    )

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Bravo",
      "Alpha",
    ])
  })
})

describe("links that leave Tend", () => {
  /* The default draw's own object rows carry the links a context knows —
     a pull request on GitHub, an issue on Linear. */
  const withLinks = (): TendBoardContext => ({
    ...aContext("pr-babysitters", "PR Babysitters"),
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
    contexts: readonly TendBoardContext[],
    machinePins: readonly TendBoardMachinePin[],
  ): TendClientState => ({
    status: "ready",
    settings: someSettings,
    snapshot: { revision: 1, contexts, machinePins },
  })

  const openContextMenu = (view: RenderResult) => {
    fireEvent.click(view.getByRole("button", { name: "Context menu" }))
  }

  test("prints the machine on the section; agreeing, the ⋯ carries no Machine row (verbs only)", () => {
    const view = renderBoard(createFakeTendClient(
          pinnedBoard(
            [aContext("workers", "Workers")],
            [{ contextId: "workers", pinned: "local", declared: "local" }],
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
            [aContext("workers", "Workers")],
            [{ contextId: "workers", pinned: "dev-brian", declared: "local" }],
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
        [aContext("workers", "Workers")],
        [{ contextId: "workers", pinned: "dev-brian", declared: "local" }],
      ),
      {
        releaseContext: async (contextId) => {
          released.push(contextId)
          if (refuse) {
            throw new Error(
              'The context "workers" still has 2 live sessions on dev-brian.',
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
            [aContext("workers", "Workers", [aSession("s-1", "Worker 1")])],
            [{ contextId: "workers", pinned: "dev-brian", declared: "local" }],
        ),
      ),
    )

    openContextMenu(view)
    const release = view.getByRole("menuitem", { name: /Release from dev-brian/ })
    expect(release.hasAttribute("disabled")).toBe(true)
    expect(release.getAttribute("title")).toContain("1 live")
  })

  test("a board carrying no pins draws no machines", () => {
    const view = renderBoard(createFakeTendClient(ready([aContext("workers", "Workers")])))

    expect(view.container.querySelector('[data-sidebar-section="workers"] .font-mono.text-stamp')).toBeNull()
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
    renderBoard(createFakeTendClient(ready([aContext("workers", "Workers")])))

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
    renderBoard(createFakeTendClient(ready([aContext("workers", "Workers")])))
    expect(applied).toEqual([1.2])
  })

  test("a plain minus keeps typing, and without a shell nothing listens", () => {
    const applied = withZoomPort()
    renderBoard(createFakeTendClient(ready([aContext("workers", "Workers")])))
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
      ready([aContext("workers", "Workers"), aContext("planner", "Planner")]),
    )
    await waitFor(() => {
      expect(tabIdsOf(view)).toEqual(["workers", "planner"])
    })
    expect(
      view.container.querySelector('[data-pane-body="planner"]')?.classList.contains("hidden"),
    ).toBe(false)
    expect(readBoardPreferences().workspace).toEqual(twoTabs)

    /* A context that truly departed is pruned, and the pruning is written. */
    client.publish(ready([aContext("workers", "Workers")]))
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
      ready([aContext("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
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
      ready([aContext("workers", "Workers", [aSession("sess-w1", "Worker one")])]),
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
    expect(view.getByRole("button", { name: "Open Worker one" })).toBeDefined()
  })
})
