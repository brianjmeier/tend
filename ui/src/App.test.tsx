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
  type RenderResult,
} from "@testing-library/react"

import { TendApp } from "./App"
import {
  readBoardPreferences,
  reloadBoardPreferences,
  setBoardZoom,
  setContextColumnWidth,
} from "./board-preferences"
import { installBoardZoomPort } from "./use-board-zoom"
import { installExternalLinkPort } from "./external-links"
import {
  createFakeTendClient,
  type TendArchivedSession,
  type TendBoardContext,
  type TendBoardMachinePin,
  type TendBoardSession,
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
  contextOrder?: string[]
} => JSON.parse(window.localStorage.getItem("tend.board") ?? "{}")

/** What a previous run left behind, ready for the next render. */
const boardLeftAs = (document: {
  appearance?: string
  collapsed?: string[]
  orders?: Record<string, string[]>
  contextOrder?: string[]
  workspace?: unknown
}) => {
  window.localStorage.setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

/** A previous run that gathered every context into one tile — the hand's
    shape, the only one whose tiles carry a tab strip. */
const gatheredTreeLeftAs = (ids: readonly string[]) => {
  boardLeftAs({
    workspace: {
      active: ids[0]!,
      tree: { kind: "tile", tabs: ids, active: ids[0]! },
    },
  })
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

const sessionNamesIn = (region: Element) =>
  Array.from(region.querySelectorAll(".session-card__title")).map(
    (title) => title.textContent,
  )

const search = (view: RenderResult, query: string) => {
  fireEvent.input(view.getByRole("searchbox", { name: "Search board" }), {
    target: { value: query },
  })
}

const waitForReloadToLeave = (view: RenderResult) =>
  waitFor(() => {
    if (
      view.queryByRole("button", { name: "Reload all contexts" }) !== null
    ) {
      throw new Error("The reload action is still waiting for presentation.")
    }
  })

describe("opening", () => {
  test("says it is opening while it connects", () => {
    const view = render(
      <TendApp client={createFakeTendClient({ status: "connecting" })} />,
    )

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

    render(<TendApp client={client} />)

    await waitFor(() => expect(started).toBe(1))
  })

  test("ignores the settings chord until the client has served some", () => {
    const view = render(
      <TendApp client={createFakeTendClient({ status: "connecting" })} />,
    )

    fireEvent.keyDown(window, { key: ",", metaKey: true })
    expect(view.queryByRole("dialog", { name: "Settings" })).toBeNull()
  })
})

describe("the board", () => {
  test("gives every context in the snapshot its own region, in order", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          ready([
            aContext("pr-babysitters", "PR Babysitters", [
              aSession("sess-15", "PR #15 · registro auth"),
            ]),
            aContext("workers", "Workers", [
              aSession("sess-w1", "TICKET-114 · wheel focus ring"),
            ]),
            aContext("planner", "Planner"),
          ]),
        )}
      />,
    )

    expect(regionIds(view)).toEqual(["pr-babysitters", "workers", "planner"])
    const heading = view.getByRole("heading", { name: "PR Babysitters" })
    const header = regionOf(view, "pr-babysitters").querySelector(
      ".context-region__header",
    )
    expect(header?.contains(heading)).toBe(true)
    expect(view.getByText("TICKET-114 · wheel focus ring")).toBeDefined()
    expect(view.getByRole("heading", { name: "Planner" })).toBeDefined()
  })

  test("redraws when the client publishes a new snapshot", () => {
    const client = createFakeTendClient(
      ready([aContext("workers", "Workers", [aSession("sess-w1", "First")])]),
    )
    const view = render(<TendApp client={client} />)

    expect(view.getByText("First")).toBeDefined()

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

    expect(regionIds(view)).toEqual(["workers", "planner"])
    expect(view.getByText("Second")).toBeDefined()
    expect(view.getByText("2 sessions")).toBeDefined()
  })

  test("a session that leaves the snapshot leaves the screen", () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [
          aSession("sess-w1", "First"),
          aSession("sess-w2", "Second"),
        ]),
      ]),
    )
    const view = render(<TendApp client={client} />)

    act(() =>
      client.publish(
        ready([aContext("workers", "Workers", [aSession("sess-w1", "First")])]),
      ),
    )

    expect(view.queryByText("Second")).toBeNull()
    expect(view.getByText("1 session")).toBeDefined()
  })

  test("an empty board says where contexts come from", () => {
    const view = render(<TendApp client={createFakeTendClient(ready([]))} />)

    expect(view.getByText("No contexts yet.")).toBeDefined()
    expect(regionIds(view)).toEqual([])
  })

  test("keeps the last board standing behind an outage", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "daemon-unavailable",
            message: "Tend lost its local service connection.",
          },
          settings: someSettings,
          snapshot: { revision: 7, contexts: [aContext("workers", "Workers")] },
        })}
      />,
    )

    expect(regionIds(view)).toEqual(["workers"])
    expect(view.getByRole("alert").textContent).toContain(
      "Tend lost its local service connection.",
    )
  })

  test("without a snapshot to fall back on, it says the board is missing", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "protocol-unavailable",
            message: "Tend could not read the board.",
          },
        })}
      />,
    )

    expect(view.getByText("The board could not be loaded.")).toBeDefined()
  })
})

describe("the workspace tree", () => {
  const workspaceContexts = () =>
    ready([
      aContext("workers", "Workers"),
      aContext("reviewers", "Reviewers"),
      aContext("planner", "Planner"),
    ])

  test("opens as the flattened Board — one tile per context, no strip", () => {
    const view = render(
      <TendApp client={createFakeTendClient(workspaceContexts())} />,
    )

    expect(view.container.querySelectorAll(".workspace-tile")).toHaveLength(3)
    expect(view.queryByRole("tablist")).toBeNull()
    expect(
      view.container.querySelectorAll("[data-workspace-tab-id]"),
    ).toHaveLength(0)
    expect(regionIds(view)).toEqual(["workers", "reviewers", "planner"])
  })

  test("activates a tab within its tile without changing the workspace shape", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = render(
      <TendApp client={createFakeTendClient(workspaceContexts())} />,
    )

    expect(view.container.querySelectorAll(".workspace-tile")).toHaveLength(1)
    expect(
      view.container.querySelector(
        '[data-workspace-region-id="workers"]',
      )?.classList.contains("workspace-tile__region--active"),
    ).toBe(true)

    fireEvent.click(
      view.container.querySelector(
        '[data-workspace-tab-id="reviewers"]',
      ) as HTMLElement,
    )
    expect(
      view.container.querySelector(
        '[data-workspace-region-id="reviewers"]',
      )?.classList.contains("workspace-tile__region--active"),
    ).toBe(true)
    expect(readBoardPreferences().workspace?.active).toBe("reviewers")
    expect(view.container.querySelectorAll(".workspace-tile")).toHaveLength(1)
  })

  test("dropping a tab on a roomy tile edge authors a split", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = render(
      <TendApp client={createFakeTendClient(workspaceContexts())} />,
    )
    const tile = view.container.querySelector(".workspace-tile") as HTMLElement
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
    expect(
      view.container.parentElement?.querySelector(
        '[data-workspace-drop-edge="left"]',
      ),
    ).not.toBeNull()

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
    expect(view.container.querySelectorAll(".workspace-tile")).toHaveLength(2)
  })
})

describe("context ordering", () => {
  const contexts = [
    { ...aContext("intake", "Intake"), updatedRevision: 2 },
    { ...aContext("prove", "Prove"), updatedRevision: 9 },
    { ...aContext("done", "Done"), updatedRevision: 9 },
  ]

  test("the Board is deterministic: the daemon's own order, and no chooser", () => {
    const view = render(
      <TendApp client={createFakeTendClient(ready(contexts))} />,
    )

    /* Revisions bump all day; the columns hold still. Dragging is the one
       way to change the order, so no select offers policies any more. */
    expect(regionIds(view)).toEqual(["intake", "prove", "done"])
    expect(view.queryByRole("combobox", { name: "Order contexts" })).toBeNull()
  })

  test("freezes the visible order from pointer-down through drag cancellation", () => {
    const session = aSession("sess-1", "Worker one")
    const initial = [
      aContext("intake", "Intake", [session]),
      aContext("done", "Done"),
    ]
    const client = createFakeTendClient(ready(initial))
    const view = render(<TendApp client={client} />)
    const card = view.getByText("Worker one").closest("article") as HTMLElement

    fireEvent.pointerDown(card, {
      pointerId: 23,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    /* The daemon re-lists the contexts the other way around mid-drag: the
       frozen order holds the floor under the pointer... */
    act(() => {
      client.publish(ready([initial[1]!, initial[0]!]))
    })
    expect(regionIds(view)).toEqual(["intake", "done"])

    /* ...and only letting go follows the served order again. */
    fireEvent.pointerCancel(window, { pointerId: 23 })
    expect(regionIds(view)).toEqual(["done", "intake"])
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
    const view = render(<TendApp client={client} />)

    /* Until the bundle lands, the region stands on the default interior. */
    expect(view.getByText("TICKET-114")).toBeDefined()

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-workers-view]"),
      ).not.toBeNull(),
    )
    /* The view owns the whole interior — the default card gave way — while
       the chrome around it (the title, the count) stays the shell's. */
    expect(view.getByText("one card, 1 session")).toBeDefined()
    expect(view.queryByText("TICKET-114")).toBeNull()
    expect(view.getByRole("heading", { name: "Workers" })).toBeDefined()
    expect(regionOf(view, "workers").textContent).toContain("1 session")
    /* The view-less region beside it renders the default interior as ever. */
    expect(view.getByText("Q3 roadmap")).toBeDefined()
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
    const view = render(<TendApp client={client} />)
    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    const view = render(<TendApp client={client} />)

    const action = view.getByRole("button", { name: "Reload all contexts" })
    expect(action.textContent).toContain("Reload all contexts")
    expect(action.getAttribute("title")).toBe("Reload all contexts")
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
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("old revision")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    const view = render(<TendApp client={client} />)
    await waitFor(() =>
      expect(view.getByText(/no longer serves this view bundle/)).toBeDefined(),
    )

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("before outage")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
    await waitFor(() =>
      expect(
        (view.getByRole("button", {
          name: "Reload all contexts",
        }) as HTMLButtonElement).disabled,
      ).toBe(true),
    )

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
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
    act(() =>
      client.publish({
        ...ready([]),
        snapshot: { revision: 2, contexts: [] },
      }),
    )
    await act(async () => finishRpc())

    await waitForReloadToLeave(view)
    expect(view.getByText("No contexts yet.")).toBeDefined()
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
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
    act(() =>
      client.publish({
        ...ready([newerPending]),
        snapshot: { revision: 2, contexts: [newerPending] },
      }),
    )
    await act(async () => finishRpc())

    await waitFor(() =>
      expect(
        (view.getByRole("button", {
          name: "Reload all contexts",
        }) as HTMLButtonElement).disabled,
      ).toBe(false),
    )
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("coalesced old")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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

    await waitFor(() =>
      expect(
        (view.getByRole("button", {
          name: "Reload all contexts",
        }) as HTMLButtonElement).disabled,
      ).toBe(false),
    )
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
      const view = render(<TendApp client={client} />)

      fireEvent.click(
        view.getByRole("button", { name: "Reload all contexts" }),
      )
      await waitFor(() =>
        expect(calls).toEqual([{ contextId, expectedFingerprint: "prototype-next" }]),
      )
      act(() =>
        client.publish({
          ...ready([newContext]),
          snapshot: { revision: 2, contexts: [newContext] },
        }),
      )

      await waitFor(() =>
        expect(
          view.queryByRole("button", { name: "Reload all contexts" }),
        ).toBeNull(),
      )
    },
  )

  test.each(["before click", "during RPC", "after receipt"] as const)(
    "a target filtered %s acknowledges the committed default presentation",
    async (phase) => {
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
          if (phase !== "after receipt" || contextId === "planner") {
            await held
          }
          return { fingerprint: `${contextId}-next`, revision: 2 }
        },
      })
      const view = render(<TendApp client={client} />)
      if (phase === "before click") search(view, "planner")

      fireEvent.click(
        view.getByRole("button", { name: "Reload all contexts" }),
      )
      await waitFor(() => expect(started.size).toBe(2))
      if (phase !== "before click") search(view, "planner")

      act(() =>
        client.publish({
          ...ready(newContexts),
          snapshot: { revision: 2, contexts: newContexts },
        }),
      )
      await act(async () => releaseHeld())

      await waitFor(() =>
        expect(
          view.queryByRole("button", { name: "Reload all contexts" }),
        ).toBeNull(),
      )
      expect(view.queryByRole("heading", { name: "Workers next" })).toBeNull()
      expect(view.getByRole("heading", { name: "Planner next" })).toBeDefined()
    },
  )

  test("a filtered custom target settles only on the exact fingerprint and remounts from the new href", async () => {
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("old hidden control")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
    await act(async () => {
      await receiptCalled
      await Bun.sleep(0)
    })
    search(view, "planner")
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
    expect(
      view.getByRole("button", { name: "Reload all contexts" }),
    ).toBeDefined()

    await act(async () =>
      client.publish({
        ...ready([newContext, aContext("planner", "Planner")]),
        snapshot: {
          revision: 3,
          contexts: [newContext, aContext("planner", "Planner")],
        },
      }),
    )

    await waitFor(() =>
      expect(
        view.queryByRole("button", { name: "Reload all contexts" }),
      ).toBeNull(),
    )
    expect(view.queryByText("old hidden control")).toBeNull()
    search(view, "")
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
    view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("old A")).toBeDefined())

    fireEvent.click(view.getByText("old A"))
    await waitFor(() => expect(dispatched).toEqual(["old-action"]))
    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )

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
    const view = render(
      <TendApp
        client={createFakeTendClient(ready([context]), {
          reloadContext: async () => {
            throw new Error("The context could not be reloaded.")
          },
        })}
      />,
    )

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe(
        "The context could not be reloaded.",
      ),
    )
    expect(
      (view.getByRole("button", {
        name: "Reload all contexts",
      }) as HTMLButtonElement).disabled,
    ).toBe(false)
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("old retry view")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    expect(
      (view.getByRole("button", {
        name: "Reload all contexts",
      }) as HTMLButtonElement).disabled,
    ).toBe(true)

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
    expect(
      view.queryByRole("button", { name: "Reload all contexts" }),
    ).toBeNull()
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
    const view = render(<TendApp client={client} />)
    await waitFor(() => expect(view.getByText("old bounded view")).toBeDefined())

    fireEvent.click(
      view.getByRole("button", { name: "Reload all contexts" }),
    )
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
    expect(
      view.queryByRole("button", { name: "Reload all contexts" }),
    ).toBeNull()
  })
})

describe("searching the board", () => {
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

  test("keeps the regions whose title matches", () => {
    const view = render(<TendApp client={busyClient()} />)

    search(view, "workers")

    expect(regionIds(view)).toEqual(["workers"])
  })

  test("keeps a region for a matching session, showing only that session", () => {
    const view = render(<TendApp client={busyClient()} />)

    search(view, "netlify")

    expect(regionIds(view)).toEqual(["pr-babysitters"])
    expect(sessionNamesIn(view.container)).toEqual(["PR #16 · netlify move"])
  })

  test("search filters the default shell without truncating a custom view's props or tend/ui runtime", async () => {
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
    const view = render(<TendApp client={client} />)
    await waitFor(() =>
      expect(
        view.container.querySelector("[data-custom-runtime-names]"),
      ).not.toBeNull(),
    )

    search(view, "netlify")

    expect(regionIds(view)).toEqual(["pr-babysitters"])
    expect(regionOf(view, "pr-babysitters").textContent).toContain("1 session")
    const allNames = sessions.map((session) => session.displayName).join(" | ")
    expect(
      view.container.querySelector("[data-custom-prop-names]")?.textContent,
    ).toBe(allNames)
    expect(
      view.container.querySelector("[data-custom-runtime-names]")?.textContent,
    ).toBe(allNames)
  })

  test("says so when nothing matches, and restores the board when cleared", () => {
    const view = render(<TendApp client={busyClient()} />)

    search(view, "nothing here")
    expect(view.getByText("No matching contexts or sessions.")).toBeDefined()
    expect(regionIds(view)).toEqual([])

    search(view, "")
    expect(regionIds(view)).toEqual(["pr-babysitters", "workers"])
  })

  test("ignores case and surrounding space", () => {
    const view = render(<TendApp client={busyClient()} />)

    search(view, "  WORKERS  ")

    expect(regionIds(view)).toEqual(["workers"])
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
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain(
      "Tend lost its local service connection. Retry to reconnect.",
    )
    fireEvent.click(view.getByRole("button", { name: "Retry connection" }))

    await waitFor(() => expect(retries).toBe(1))
  })

  test("offers no retry for a daemon of a different build", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "daemon-build-skew",
            message:
              "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.",
          },
          settings: someSettings,
        })}
      />,
    )

    expect(view.getByRole("alert").textContent).toContain(
      "Quit Tend and open it again to replace it.",
    )
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
  })

  test("stays out of the way while the board is healthy", () => {
    const view = render(
      <TendApp client={createFakeTendClient(ready([aContext("w", "Workers")]))} />,
    )

    expect(view.queryByRole("alert")).toBeNull()
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
  })
})

describe("a region's frame", () => {
  test("grays the interior of a failing loop", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          ready([
            aContext(
              "pr-babysitters",
              "PR Babysitters",
              [aSession("sess-15", "PR #15")],
              { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
            ),
            aContext("workers", "Workers", [aSession("sess-w1", "TICKET-114")]),
          ]),
        )}
      />,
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
    const view = render(
      <TendApp
        client={createFakeTendClient(
          ready([
            aContext("shared", "shared", [], {
              kind: "duplicate-id",
              detail: 'Directories alpha and beta both declare "shared".',
            }),
          ]),
        )}
      />,
    )

    expect(regionOf(view, "shared").className).toContain(
      "context-region--error",
    )
  })

  test("leaves the region alone for a frame that is merely news", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          ready([
            aContext("remote", "Remote", [], {
              kind: "provisioning",
              detail: "Uploading the Tend daemon to dev-brian…",
            }),
          ]),
        )}
      />,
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
  const openSettings = (view: RenderResult) => {
    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    return view.getByRole("dialog", { name: "Settings" })
  }

  test("opens from the app bar with the served settings in it", () => {
    const view = render(<TendApp client={createFakeTendClient(ready([]))} />)

    expect(view.queryByRole("dialog")).toBeNull()
    openSettings(view)

    expect(
      (view.getByLabelText("Contexts directory") as HTMLInputElement).value,
    ).toBe("/Users/sample/.config/tend/contexts")
    expect(view.queryByLabelText("Repository path")).toBeNull()
    const [light, dark] = view.getAllByRole("radio") as HTMLInputElement[]
    expect(light?.checked).toBe(true)
    expect(dark?.checked).toBe(false)
  })

  test("closes on Done", () => {
    const view = render(<TendApp client={createFakeTendClient(ready([]))} />)
    openSettings(view)

    fireEvent.click(view.getByRole("button", { name: "Done" }))

    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("saves the appearance as soon as it is chosen", async () => {
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([]), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
    })
    const view = render(<TendApp client={client} />)
    openSettings(view)

    fireEvent.click(view.getByRole("radio", { name: "Dark" }))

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
    const view = render(<TendApp client={client} />)
    openSettings(view)

    const field = view.getByLabelText("Contexts directory")
    fireEvent.input(field, { target: { value: "/Users/sample/contexts" } })
    fireEvent.blur(field)

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.contextsDirectory).toBe("/Users/sample/contexts")
  })

  test("Cancel puts back the settings the dialog opened with", async () => {
    const saved: TendSettings[] = []
    const client = createFakeTendClient(ready([]), {
      updateSettings: async (settings) => {
        saved.push(settings)
      },
    })
    const view = render(<TendApp client={client} />)
    openSettings(view)

    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    await waitFor(() => expect(saved).toHaveLength(1))
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    })

    expect(view.queryByRole("dialog")).toBeNull()
    expect(saved.at(-1)).toEqual(someSettings)
  })

  test("says so when the settings could not be saved", async () => {
    const client = createFakeTendClient(ready([]), {
      updateSettings: () =>
        Promise.reject(new Error("The contexts directory is unavailable.")),
    })
    const view = render(<TendApp client={client} />)
    openSettings(view)

    await act(async () => {
      fireEvent.click(view.getByRole("radio", { name: "Dark" }))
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

    render(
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
    const view = render(<TendApp client={client} />)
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
    const view = render(<TendApp client={client} />)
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
    const view = render(<TendApp client={client} />)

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
    const view = render(<TendApp client={client} />)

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

  test("clicking the title opens the fold — the session takes the stage", async () => {
    /* A quiet attachment port so the stage's terminal can attach. */
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        attachment: {
          attach: async () => {},
          write: async () => {},
          resize: async () => {},
          detach: async () => {},
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const open = view.getByRole("button", { name: "Open Worker one" })
    await act(async () => {
      fireEvent.click(open)
    })
    /* Focus: the Board folds into the rail, the session takes the stage
       with its live terminal — no window opens. */
    expect(
      view.container.querySelector(".board-scroll--focus"),
    ).not.toBeNull()
    const stage = view.container.querySelector(".stage")
    expect(stage).not.toBeNull()
    expect(stage?.querySelector(".terminal-panel")).not.toBeNull()
    expect(view.queryByRole("dialog", { name: "Session Worker one" })).toBeNull()
    /* The rail's copy of the staged session wears the selection. */
    expect(
      view.container.querySelector(
        '.context-board [data-session-id="sess-w1"].session-card--staged',
      ),
    ).not.toBeNull()

    /* The way back is the rail's first row, and it folds the stage away. */
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Back to the Board" }))
    })
    expect(view.container.querySelector(".board-scroll--focus")).toBeNull()
    expect(view.container.querySelector(".stage")).toBeNull()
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
    const view = render(<TendApp client={client} />)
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
      view.container.querySelector(".stage .terminal-panel"),
    ).not.toBeNull()
    expect(view.queryByRole("button", { name: "Wake" })).toBeNull()
  })

  test("search that empties the rail leaves the stage standing", async () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        attachment: {
          attach: async () => {},
          write: async () => {},
          resize: async () => {},
          detach: async () => {},
        },
      },
    )
    const view = render(<TendApp client={client} />)
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    })
    expect(view.container.querySelector(".stage")).not.toBeNull()

    /* No context matches; the rail says so, the stage and its terminal
       stay — unmounting here would detach a live attachment. */
    search(view, "no such session anywhere")
    expect(view.container.querySelector(".stage")).not.toBeNull()
    expect(
      view.container.querySelector(".stage .terminal-panel"),
    ).not.toBeNull()
    expect(
      view.container.querySelector(".context-board .board-state")?.textContent,
    ).toBe("No matching contexts or sessions.")
  })

  test("the stage is the terminal alone, with the tab workspace folded aside", async () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        attachment: {
          attach: async () => {},
          write: async () => {},
          resize: async () => {},
          detach: async () => {},
        },
      },
    )
    const view = render(<TendApp client={client} />)
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    })
    /* The terminal is the main character: no card strip, mailbox, or
       application toolbar shares the room with it. */
    expect(view.container.querySelector(".stage .terminal-panel")).not.toBeNull()
    expect(view.container.querySelector(".stage .session-card")).toBeNull()
    expect(view.queryByRole("button", { name: "Pop out" })).toBeNull()
    expect(view.getByRole("region", { name: "Worker one on stage" })).toBeDefined()
    expect(view.getByRole("button", { name: "Back to the Board" })).toBeDefined()
  })

  test("Esc returns to the tab workspace", async () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
      {
        attachment: {
          attach: async () => {},
          write: async () => {},
          resize: async () => {},
          detach: async () => {},
        },
      },
    )
    const view = render(<TendApp client={client} />)
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Open Worker one" }))
    })
    expect(view.container.querySelector(".stage")).not.toBeNull()
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" })
    })
    expect(view.container.querySelector(".stage")).toBeNull()
    expect(view.queryByRole("button", { name: "Back to the Board" })).toBeNull()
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
      const view = render(<TendApp client={client} />)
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
      const view = render(<TendApp client={client} />)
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
      const view = render(<TendApp client={client} />)
      const card = view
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

describe("the Session-history drawer", () => {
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
    const view = render(<TendApp client={client} />)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archive Worker one" }))
    })

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    })
    const drawer = view.getByRole("dialog", { name: "Archived sessions" })
    expect(drawer.textContent).toContain("Session history")
    expect(drawer.textContent).toContain("Worker one")

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Restore Worker one" }))
    })

    expect(restored).toEqual(["sess-w1"])
    /* Restore refreshes the drawer from the archive — now empty. */
    expect(
      view.getByRole("dialog", { name: "Archived sessions" }).textContent,
    ).toContain("No archived sessions.")
  })

  test("says so when the archive cannot be read, and offers Retry", async () => {
    const client = createFakeTendClient(ready([]), {
      sessions: sessionVerbs({
        archived: async () => {
          throw new Error("There is no daemon behind this board.")
        },
      }),
    })
    const view = render(<TendApp client={client} />)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    })

    const drawer = view.getByRole("dialog", { name: "Archived sessions" })
    expect(drawer.textContent).toContain(
      "There is no daemon behind this board.",
    )
    expect(view.getByRole("button", { name: "Retry" })).toBeDefined()
  })

  test("closes from its own X", async () => {
    const client = createFakeTendClient(ready([]))
    const view = render(<TendApp client={client} />)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    })
    expect(
      view.getByRole("dialog", { name: "Archived sessions" }).textContent,
    ).toContain("No archived sessions.")

    fireEvent.click(
      view.getByRole("button", { name: "Close archived sessions" }),
    )
    expect(
      view.queryByRole("dialog", { name: "Archived sessions" }),
    ).toBeNull()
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
    const view = render(<TendApp client={client} />)
    const card = view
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
    const view = render(<TendApp client={client} />)
    const card = view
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

describe("closing a context into its title bar", () => {
  const aDrawnSession = (
    id: string,
    displayName: string,
    tone: string,
  ): TendBoardSession => ({
    ...aSession(id, displayName),
    card: { context: { title: displayName, tone }, agent: null },
  })

  const foldSlotOf = (view: RenderResult, contextId: string) =>
    regionOf(view, contextId).querySelector(
      ".context-region__fold-slot",
    ) as HTMLElement

  test("the fold seals the interior, keeps the title, and is remembered for next time", () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
      ]),
    )
    const view = render(<TendApp client={client} />)

    expect(foldSlotOf(view, "workers").hasAttribute("inert")).toBe(false)
    fireEvent.click(view.getByRole("button", { name: "Stack Workers" }))

    /* The title bar is what is left, and the cards are sealed rather than
       removed — a closed context still receives every snapshot. */
    expect(view.getByRole("heading", { name: "Workers" })).toBeDefined()
    expect(view.getByText("1 session")).toBeDefined()
    expect(foldSlotOf(view, "workers").hasAttribute("inert")).toBe(true)
    expect(foldSlotOf(view, "workers").getAttribute("aria-hidden")).toBe("true")
    expect(view.getByText("Worker one").closest("[inert]")).not.toBeNull()
    expect(regionOf(view, "workers").className).toContain(
      "context-region--collapsed",
    )
    expect(rememberedBoard().collapsed).toEqual(["workers"])

    fireEvent.click(view.getByRole("button", { name: "Unstack Workers" }))
    expect(foldSlotOf(view, "workers").hasAttribute("inert")).toBe(false)
    expect(rememberedBoard().collapsed).toEqual([])
  })

  test("a context closed in an earlier run opens closed", () => {
    boardLeftAs({ collapsed: ["workers"] })
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [aSession("sess-w1", "Worker one")]),
        aContext("reviewers", "Reviewers"),
      ]),
    )
    const view = render(<TendApp client={client} />)

    expect(foldSlotOf(view, "workers").hasAttribute("inert")).toBe(true)
    expect(view.getByRole("button", { name: "Unstack Workers" })).toBeDefined()
    /* One context's preference is its own. */
    expect(foldSlotOf(view, "reviewers").hasAttribute("inert")).toBe(false)
  })

  test("the strongest fire rides the title, open or closed — a column scrolls, the header stays", () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [
          aDrawnSession("sess-w1", "Worker one", "warning"),
          aDrawnSession("sess-w2", "Worker two", "critical"),
        ]),
      ]),
    )
    const view = render(<TendApp client={client} />)

    /* Open, a burning card may sit below the column's own scroll — the
       header is the one line always in view, so the fire rides it. */
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-fire]")
        ?.getAttribute("data-region-fire"),
    ).toBe("critical")
    fireEvent.click(view.getByRole("button", { name: "Stack Workers" }))
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-fire]")
        ?.getAttribute("data-region-fire"),
    ).toBe("critical")
  })

  test("a calm context's title carries no fire", () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [
          aDrawnSession("sess-w1", "Worker one", "active"),
        ]),
      ]),
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Stack Workers" }))
    expect(regionOf(view, "workers").querySelector("[data-region-fire]")).toBeNull()
  })

  test("search cannot hide a closed context's alarm — the whole context answers", () => {
    const client = createFakeTendClient(
      ready([
        aContext("workers", "Workers", [
          aDrawnSession("sess-calm", "Calm worker", "active"),
          aDrawnSession("sess-loud", "Broken worker", "critical"),
        ]),
      ]),
    )
    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Stack Workers" }))

    /* The query matches only the calm session; the narrowed copy is what the
       region renders, but the fire still speaks for what search hid. */
    search(view, "Calm")
    expect(
      regionOf(view, "workers")
        .querySelector("[data-region-fire]")
        ?.getAttribute("data-region-fire"),
    ).toBe("critical")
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

  test("a cancelled trip across a tab keeps the strip unchanged", async () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)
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
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)

    fireEvent.pointerDown(tabOf(view, "planner"), {
      pointerId: 41,
      button: 0,
      clientX: 700,
      clientY: 40,
    })
    await act(async () => {
      fireEvent.pointerMove(tabOf(view, "workers"), {
        pointerId: 41,
        clientX: 100,
        clientY: 24,
      })
    })
    await act(async () => {
      fireEvent.pointerUp(window, {
        pointerId: 41,
        clientX: 100,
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
    const nextRun = render(
      <TendApp client={createFakeTendClient(threeContexts())} />,
    )
    expect(tabIds(nextRun)).toEqual(["planner", "workers", "reviewers"])
  })

  test("the tab and the title bar are drag handles; the fold keeps its pointer", () => {
    gatheredTreeLeftAs(["workers", "reviewers", "planner"])
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)

    const taken = fireEvent.pointerDown(tabOf(view, "workers"), {
      pointerId: 45,
      button: 0,
      cancelable: true,
      clientX: 100,
      clientY: 40,
    })
    expect(taken).toBe(false)

    fireEvent.pointerCancel(window, { pointerId: 45 })
    /* The title bar is a lone tile's only handle, so it takes the drag
       too — cancelling the pointerdown the same way. */
    const header = regionOf(view, "workers").querySelector(
      ".context-region__header",
    ) as HTMLElement
    expect(
      fireEvent.pointerDown(header, {
        pointerId: 46,
        button: 0,
        cancelable: true,
      }),
    ).toBe(false)
    fireEvent.pointerCancel(window, { pointerId: 46 })
    const fold = view.getByRole("button", { name: "Stack Workers" })
    expect(
      fireEvent.pointerDown(fold, {
        pointerId: 47,
        button: 0,
        cancelable: true,
        clientX: 300,
        clientY: 40,
      }),
    ).toBe(true)
  })

  test("the fold toggle never starts a workspace drag", async () => {
    const view = render(<TendApp client={createFakeTendClient(threeContexts())} />)
    const fold = view.getByRole("button", { name: "Stack Workers" })

    fireEvent.pointerDown(fold, {
      pointerId: 42,
      button: 0,
      clientX: 300,
      clientY: 40,
    })
    fireEvent.pointerMove(window, { pointerId: 42, clientX: 500, clientY: 60 })
    await act(async () => {
      fireEvent.pointerUp(regionOf(view, "reviewers"), {
        pointerId: 42,
        clientX: 500,
        clientY: 60,
      })
    })

    expect(readBoardPreferences().workspace?.tree).toBeUndefined()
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
    view.getByText(name).closest("article") as HTMLElement

  test("a drop on another card takes that card's slot, and the order is remembered", async () => {
    const moves: string[] = []
    const client = createFakeTendClient(twoWorkers(), {
      sessions: sessionVerbs({
        move: async (id) => {
          moves.push(id)
        },
      }),
    })
    const view = render(<TendApp client={client} />)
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
    const view = render(<TendApp client={createFakeTendClient(twoWorkers())} />)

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
    const view = render(<TendApp client={createFakeTendClient(twoWorkers())} />)

    expect(sessionNamesIn(regionOf(view, "workers"))).toEqual([
      "Worker two",
      "Worker one",
    ])
  })

  test("a drop on the region's own empty ground leaves the order alone", async () => {
    const view = render(<TendApp client={createFakeTendClient(twoWorkers())} />)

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
    const view = render(<TendApp client={client} />)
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
    const view = render(<TendApp client={createFakeTendClient(twoWorkers())} />)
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
    const view = render(<TendApp client={client} />)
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
    const view = render(<TendApp client={createFakeTendClient(twoWorkers())} />)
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
    const view = render(
      <TendApp
        client={createFakeTendClient(
          board([
            aSession("sess-a", "Alpha", false),
            aSession("sess-b", "Bravo"),
            aSession("sess-c", "Charlie", false),
            aSession("sess-d", "Delta"),
          ]),
        )}
      />,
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
    const view = render(<TendApp client={client} />)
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
    const bravo = view.getByText("Bravo").closest("article") as HTMLElement
    expect(bravo.className).toContain("session-card--resting")
  })

  test("a newcomer joins the living or lands at the back, by its own state", () => {
    const client = createFakeTendClient(
      board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo", false)]),
    )
    const view = render(<TendApp client={client} />)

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
    render(<TendApp client={client} />)

    act(() => client.publish(board([aSession("sess-b", "Bravo")])))

    expect(rememberedBoard().orders).toEqual({ workers: ["sess-b"] })
  })

  test("a drag outranks the tiers, and keeps outranking them", () => {
    boardLeftAs({ orders: { workers: ["sess-b", "sess-a"] } })
    const client = createFakeTendClient(
      board([aSession("sess-a", "Alpha"), aSession("sess-b", "Bravo")]),
    )
    const view = render(<TendApp client={client} />)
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
    const view = render(
      <TendApp client={createFakeTendClient(ready([withLinks()]))} />,
    )

    const [github, linear] = view.getAllByRole("link", { name: "Open" })
    expect(fireEvent.click(github as HTMLElement)).toBe(false)
    expect(fireEvent.click(linear as HTMLElement)).toBe(false)

    expect(opened).toEqual([
      "https://github.com/michiadas/tend/pull/40",
      "https://linear.app/registro/issue/REG-12",
    ])
  })

  test("are left to the browser when no shell is behind the board", () => {
    const view = render(
      <TendApp client={createFakeTendClient(ready([withLinks()]))} />,
    )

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

    render(<TendApp client={client} />)

    expect(document.documentElement.dataset.appearance).toBe("light")
  })

  test("the appearance the shell serves is what the next launch remembers", () => {
    const client = createFakeTendClient(
      ready([], { ...someSettings, appearance: "dark" }),
    )
    const applied: string[] = []

    render(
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

    render(<TendApp client={client} />)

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

  const machineNamesIn = (region: Element) =>
    Array.from(region.querySelectorAll(".machine-pin__machine")).map(
      (chip) => chip.textContent,
    )

  test("prints one machine as a plain chip when the ledger and the definition agree", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          pinnedBoard(
            [aContext("workers", "Workers")],
            [{ contextId: "workers", pinned: "local", declared: "local" }],
          ),
        )}
      />,
    )

    expect(machineNamesIn(regionOf(view, "workers"))).toEqual(["local"])
    /* One machine is a fact, not a choice — no dropdown. */
    expect(
      view.queryByRole("combobox", { name: "Machine for Workers" }),
    ).toBeNull()
  })

  test("a disagreeing pin becomes a dropdown holding exactly both machines", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          pinnedBoard(
            [aContext("workers", "Workers")],
            [{ contextId: "workers", pinned: "dev-brian", declared: "local" }],
          ),
        )}
      />,
    )

    const machine = view.getByRole("combobox", {
      name: "Machine for Workers",
    }) as HTMLSelectElement
    expect(machine.value).toBe("dev-brian")
    expect(
      Array.from(machine.options).map((option) => option.value),
    ).toEqual(["dev-brian", "local"])
    expect(machine.className).toContain("tend-chip--warning")
  })

  test("choosing the declared machine asks the daemon; a refusal stands on the board", async () => {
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
    const view = render(<TendApp client={client} />)

    const machine = view.getByRole("combobox", {
      name: "Machine for Workers",
    })
    fireEvent.change(machine, { target: { value: "local" } })
    expect(released).toEqual(["workers"])
    await waitFor(() => {
      expect(
        regionOf(view, "workers").querySelector(".machine-pin__refusal")
          ?.textContent,
      ).toContain("still has 2 live sessions on dev-brian")
    })

    refuse = false
    fireEvent.change(machine, { target: { value: "local" } })
    expect(released).toEqual(["workers", "workers"])
    await waitFor(() => {
      expect(
        regionOf(view, "workers").querySelector(".machine-pin__refusal"),
      ).toBeNull()
    })
  })

  test("a machine still running sessions keeps its dropdown shut", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          pinnedBoard(
            [aContext("workers", "Workers", [aSession("s-1", "Worker 1")])],
            [{ contextId: "workers", pinned: "dev-brian", declared: "local" }],
          ),
        )}
      />,
    )

    expect(
      view
        .getByRole("combobox", { name: "Machine for Workers" })
        .hasAttribute("disabled"),
    ).toBe(true)
  })

  test("a board carrying no pins draws no machines", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(ready([aContext("workers", "Workers")]))}
      />,
    )

    expect(machineNamesIn(regionOf(view, "workers"))).toEqual([])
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
    render(
      <TendApp
        client={createFakeTendClient(ready([aContext("workers", "Workers")]))}
      />,
    )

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
    render(
      <TendApp
        client={createFakeTendClient(ready([aContext("workers", "Workers")]))}
      />,
    )
    expect(applied).toEqual([1.2])
  })

  test("a plain minus keeps typing, and without a shell nothing listens", () => {
    const applied = withZoomPort()
    render(
      <TendApp
        client={createFakeTendClient(ready([aContext("workers", "Workers")]))}
      />,
    )
    fireEvent.keyDown(window, { key: "-" })
    expect(applied).toEqual([])
    expect(readBoardPreferences().zoom).toBeUndefined()
  })
})


describe("what a column is worth", () => {
  const boardWith = (
    contexts: readonly TendBoardContext[],
    machinePins: readonly TendBoardMachinePin[] = [],
  ): TendClientState => ({
    status: "ready",
    settings: someSettings,
    snapshot: { revision: 1, contexts, machinePins },
  })

  const unreachable = {
    kind: "reconnecting",
    detail: 'The machine "dev-brian" is unreachable.',
  } as const

  test("live work earns the wider column; a resting history does not", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith([
            aContext("workers", "Workers", [aSession("s-1", "Worker 1")]),
            aContext("attic", "Attic", [
              aSession("s-2", "Last month", false),
              aSession("s-3", "The month before", false),
            ]),
            aContext("planner", "Planner"),
          ]),
        )}
      />,
    )

    expect(regionOf(view, "workers").className).toContain(
      "context-region--wide",
    )
    expect(regionOf(view, "attic").className).not.toContain(
      "context-region--wide",
    )
    expect(regionOf(view, "planner").className).not.toContain(
      "context-region--wide",
    )
  })

  test("a machine out of reach with nothing running gives its column back", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith(
            [
              aContext(
                "toolwrights",
                "Toolwrights",
                [aSession("s-9", "Yesterday's shell", false)],
                unreachable,
              ),
            ],
            [
              {
                contextId: "toolwrights",
                pinned: "dev-brian",
                declared: "dev-brian",
              },
            ],
          ),
        )}
      />,
    )

    const region = regionOf(view, "toolwrights")
    expect(region.className).toContain("context-region--stub")
    /* Closed, like any stacked context — so the unreachable sentence is
       sealed away with the rest of the interior rather than printed. */
    expect(region.className).toContain("context-region--collapsed")
    const slot = region.querySelector(".context-region__fold-slot")
    expect(slot?.getAttribute("aria-hidden")).toBe("true")
    expect(slot?.querySelector("[data-frame-kind='reconnecting']")).not.toBeNull()
    /* What is left standing says it instead: the name and the dimmed pin. */
    expect(view.getByRole("heading", { name: "Toolwrights" })).toBeDefined()
    expect(
      region.querySelector(".machine-pin__machine")?.className,
    ).toContain("machine-pin__machine--unreachable")
  })

  test("the stub's own caret gives the column back, and folding takes it again", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith([
            aContext("toolwrights", "Toolwrights", [], unreachable),
          ]),
        )}
      />,
    )

    fireEvent.click(view.getByRole("button", { name: "Unstack Toolwrights" }))
    const opened = regionOf(view, "toolwrights")
    expect(opened.className).not.toContain("context-region--stub")
    expect(opened.className).not.toContain("context-region--collapsed")

    fireEvent.click(view.getByRole("button", { name: "Stack Toolwrights" }))
    expect(regionOf(view, "toolwrights").className).toContain(
      "context-region--stub",
    )
  })

  test("work still running on a machine out of reach keeps its column", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith(
            [
              aContext(
                "workers",
                "Workers",
                [aSession("s-1", "Worker 1"), aSession("s-2", "Worker 2", false)],
                unreachable,
              ),
            ],
            [{ contextId: "workers", pinned: "dev-brian", declared: "dev-brian" }],
          ),
        )}
      />,
    )

    const region = regionOf(view, "workers")
    expect(region.className).not.toContain("context-region--stub")
    expect(region.className).toContain("context-region--wide")
    /* The reach is still gone, and the pin still says so. */
    expect(
      region.querySelector(".machine-pin__machine")?.className,
    ).toContain("machine-pin__machine--unreachable")
  })

  test("a machine within reach wears no dimming", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith(
            [aContext("workers", "Workers")],
            [{ contextId: "workers", pinned: "dev-brian", declared: "dev-brian" }],
          ),
        )}
      />,
    )

    expect(
      regionOf(view, "workers").querySelector(".machine-pin__machine")
        ?.className,
    ).not.toContain("machine-pin__machine--unreachable")
  })

  test("an empty region prints no session count", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          boardWith([
            aContext("planner", "Planner"),
            aContext("workers", "Workers", [aSession("s-1", "Worker 1")]),
          ]),
        )}
      />,
    )

    expect(
      regionOf(view, "planner").querySelector(".context-region__count"),
    ).toBeNull()
    expect(
      regionOf(view, "workers").querySelector(".context-region__count")
        ?.textContent,
    ).toBe("1 session")
  })
})

describe("the hand on a column's edge", () => {
  const twoContexts = () =>
    ready([aContext("prs", "Pull Requests"), aContext("workers", "Workers")])

  const gripOf = (view: RenderResult, contextId: string) =>
    regionOf(view, contextId).querySelector(
      ".context-region__grip",
    ) as HTMLElement | null

  test("every open column wears a grip; a stub wears none — its width IS the law", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient(
          ready([
            aContext("prs", "Pull Requests"),
            aContext("attic", "Attic", [], {
              kind: "reconnecting",
              detail: 'The machine "dev-brian" is unreachable.',
            }),
          ]),
        )}
      />,
    )
    expect(gripOf(view, "prs")).not.toBeNull()
    expect(gripOf(view, "attic")).toBeNull()
  })

  test("a drag pins the column and writes the width once, on release", async () => {
    const view = render(<TendApp client={createFakeTendClient(twoContexts())} />)
    const grip = gripOf(view, "prs") as HTMLElement

    fireEvent.pointerDown(grip, { pointerId: 7, button: 0, clientX: 500 })
    await act(async () => {
      fireEvent.pointerMove(window, { pointerId: 7, clientX: 800 })
    })
    /* Mid-drag the column is already pinned, but nothing is written yet. */
    expect(regionOf(view, "prs").classList.contains("context-region--hand")).toBe(true)
    expect(readBoardPreferences().columnWidths.has("prs")).toBe(false)

    await act(async () => {
      fireEvent.pointerUp(window, { pointerId: 7, clientX: 800 })
    })
    /* JSDOM measures the region at 0, so the start is the clamp floor:
       280 + 300 of travel = 580. */
    expect(readBoardPreferences().columnWidths.get("prs")).toBe(580)
    expect(
      (regionOf(view, "prs") as HTMLElement).style.getPropertyValue(
        "--hand-width",
      ),
    ).toBe("580px")
  })

  test("the hand cannot drag a column past its bounds", async () => {
    const view = render(<TendApp client={createFakeTendClient(twoContexts())} />)
    fireEvent.pointerDown(gripOf(view, "prs") as HTMLElement, {
      pointerId: 8,
      button: 0,
      clientX: 100,
    })
    await act(async () => {
      fireEvent.pointerMove(window, { pointerId: 8, clientX: 9999 })
      fireEvent.pointerUp(window, { pointerId: 8, clientX: 9999 })
    })
    expect(readBoardPreferences().columnWidths.get("prs")).toBe(720)
  })

  test("a press that never travels writes nothing", async () => {
    const view = render(<TendApp client={createFakeTendClient(twoContexts())} />)
    fireEvent.pointerDown(gripOf(view, "prs") as HTMLElement, {
      pointerId: 9,
      button: 0,
      clientX: 500,
    })
    await act(async () => {
      fireEvent.pointerMove(window, { pointerId: 9, clientX: 501 })
      fireEvent.pointerUp(window, { pointerId: 9, clientX: 501 })
    })
    expect(readBoardPreferences().columnWidths.has("prs")).toBe(false)
    expect(regionOf(view, "prs").classList.contains("context-region--hand")).toBe(false)
  })

  test("a double press on the grip hands the column back to the law", async () => {
    setContextColumnWidth("prs", 500)
    const view = render(<TendApp client={createFakeTendClient(twoContexts())} />)
    expect(regionOf(view, "prs").classList.contains("context-region--hand")).toBe(true)

    await act(async () => {
      fireEvent.doubleClick(gripOf(view, "prs") as HTMLElement)
    })
    expect(readBoardPreferences().columnWidths.has("prs")).toBe(false)
    expect(regionOf(view, "prs").classList.contains("context-region--hand")).toBe(false)
  })
})
