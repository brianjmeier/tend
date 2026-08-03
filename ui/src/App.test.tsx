/**
 * The app, from the outside: a client port goes in and a canvas comes out.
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
  createFakeTendClient,
  type TendArchivedSession,
  type TendCanvasContext,
  type TendCanvasSession,
  type TendClientState,
  type TendSessionVerbsPort,
  type TendSettings,
} from "./client"

afterEach(cleanup)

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
  archived: async () => [],
  ...overrides,
})

const someSettings: TendSettings = {
  appearance: "light",
  contextsDirectory: "/Users/sample/.config/tend/contexts",
  repositoryPath: "/Users/sample/dev",
}

const aSession = (
  id: string,
  displayName: string,
  alive = true,
): TendCanvasSession => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  card: { context: null, agent: null },
})

const aContext = (
  id: string,
  title: string,
  sessions: readonly TendCanvasSession[] = [],
  frame: TendCanvasContext["frame"] = null,
): TendCanvasContext => ({
  id,
  title,
  draw: null,
  view: null,
  sessions,
  frame,
})

const ready = (
  contexts: readonly TendCanvasContext[],
  settings: TendSettings = someSettings,
): TendClientState => ({
  status: "ready",
  settings,
  snapshot: { revision: 1, contexts },
})

/** The regions on screen, in the order the canvas laid them out. */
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
  fireEvent.input(view.getByRole("searchbox", { name: "Search canvas" }), {
    target: { value: query },
  })
}

describe("opening", () => {
  test("says it is opening while it connects", () => {
    const view = render(
      <TendApp client={createFakeTendClient({ status: "connecting" })} />,
    )

    expect(view.getByRole("status").textContent).toBe("Opening Tend…")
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

  test("offers no settings until the client has served some", () => {
    const view = render(
      <TendApp client={createFakeTendClient({ status: "connecting" })} />,
    )

    expect(
      (view.getByRole("button", { name: "Settings" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })
})

describe("the canvas", () => {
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
    expect(view.getByRole("heading", { name: "PR Babysitters" })).toBeDefined()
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

  test("an empty canvas says where contexts come from", () => {
    const view = render(<TendApp client={createFakeTendClient(ready([]))} />)

    expect(view.getByText("No contexts yet.")).toBeDefined()
    expect(regionIds(view)).toEqual([])
  })

  test("keeps the last canvas standing behind an outage", () => {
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

  test("without a snapshot to fall back on, it says the canvas is missing", () => {
    const view = render(
      <TendApp
        client={createFakeTendClient({
          status: "unavailable",
          issue: {
            code: "protocol-unavailable",
            message: "Tend could not read the canvas.",
          },
        })}
      />,
    )

    expect(view.getByText("The canvas could not be loaded.")).toBeDefined()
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

describe("searching the canvas", () => {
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
    const context: TendCanvasContext = {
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

  test("says so when nothing matches, and restores the canvas when cleared", () => {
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

  test("stays out of the way while the canvas is healthy", () => {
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
    expect(
      (view.getByLabelText("Repository path") as HTMLInputElement).value,
    ).toBe("/Users/sample/dev")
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
      repositoryPath: "/Users/sample/dev",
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

  test("clicking the title is the take-over — a window opens for the session", async () => {
    /* A quiet attachment port: the fake's default rejects every attach and
       a failed attachment closes the window it just opened. */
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
    /* The attachment window mounts with the session's title. */
    expect(
      view.getAllByText("Worker one").length,
    ).toBeGreaterThanOrEqual(2)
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
      fireEvent.click(
        view.getByRole("button", { name: "Archived sessions" }),
      )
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
          throw new Error("There is no daemon behind this canvas.")
        },
      }),
    })
    const view = render(<TendApp client={client} />)

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    })

    const drawer = view.getByRole("dialog", { name: "Archived sessions" })
    expect(drawer.textContent).toContain(
      "There is no daemon behind this canvas.",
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
