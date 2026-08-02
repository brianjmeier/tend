import "./test-dom"

import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"

import { TendApp } from "./App"
import type { NativeAppearancePort } from "./appearance"
import {
  asProductionRepublishes,
  createFakeTendClient,
  type FakeTendClientOptions,
  TendMutationError,
  type TendArtifactDocument,
  type TendArtifactView,
  type TendCanvasSnapshot,
  type TendClientState,
} from "./client"
import type { MainWindowVisibilityPort } from "./main-window-visibility"

/* This harness publishes snapshots itself instead of going through the fake, so
   the fake's rebuild-and-freeze did not reach it: every test driven from here
   was still being handed the very object it had written, unfrozen, sharing
   every untouched context with the publish before it. Production shares nothing
   across a publish and freezes what it hands over, so these six tests now get
   the same treatment from the same helper — one implementation, not a second
   round trip that can drift from the first. */
const createSnapshotPublishingClient = (
  initialState: TendClientState,
  options: FakeTendClientOptions = {},
) => {
  let state =
    initialState.snapshot === undefined
      ? initialState
      : { ...initialState, snapshot: asProductionRepublishes(initialState.snapshot) }
  const listeners = new Set<() => void>()
  const baseClient = createFakeTendClient(initialState, options)

  return {
    client: {
      ...baseClient,
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    publishSnapshot: (snapshot: TendCanvasSnapshot) => {
      state = { ...state, snapshot: asProductionRepublishes(snapshot) }
      for (const listener of listeners) listener()
    },
  }
}

afterEach(cleanup)

describe("Tend application bootstrap", () => {
  test("starts its injected client when the shell mounts", () => {
    let starts = 0
    const client = createFakeTendClient(
      { status: "connecting" },
      {
        start: async () => {
          starts++
        },
      },
    )

    render(<TendApp client={client} />)

    expect(starts).toBe(1)
  })

  test("filters the canvas by context and active session names without mutating its snapshot", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              { id: "alpha", attachmentId: "attachment-alpha", lifecycle: "alive" },
              {
                id: "beta",
                displayName: "Beta implementation",
                attachmentId: "attachment-beta",
                lifecycle: "alive",
              },
            ],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [
              { id: "review", attachmentId: "attachment-review", lifecycle: "alive" },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.input(view.getByRole("searchbox", { name: "Search canvas" }), {
      target: { value: "BETA" },
    })

    await waitFor(() => {
      expect(view.getByRole("region", { name: "Workers" })).not.toBeNull()
      expect(view.getByText("Beta implementation")).not.toBeNull()
      expect(view.queryByText("alpha")).toBeNull()
      expect(view.queryByRole("region", { name: "Reviewers" })).toBeNull()
    })

    fireEvent.input(view.getByRole("searchbox", { name: "Search canvas" }), {
      target: { value: "" },
    })

    await waitFor(() => {
      expect(view.getByText("alpha")).not.toBeNull()
      expect(view.getByRole("region", { name: "Reviewers" })).not.toBeNull()
    })

    /* "without mutating its snapshot" was in this test's name and in nothing it
       checked: it filtered, cleared, and confirmed what came back on screen. A
       filter that narrowed the snapshot in place failed it only because the
       cleared search then had nothing to restore — the symptom, two steps
       downstream. One that merely stamped a computed field onto a context, which
       renders identically, passed outright.

       The fake now hands over a deeply frozen graph, as production does, so such
       a write throws where it happens. This asserts the same thing from the
       other side, so the claim in the name is checked here too and not only by
       the fake's strictness. */
    const [workers] = client.getState().snapshot!.contexts
    expect(Object.isFrozen(workers)).toBe(true)
    expect(workers!.sessions.map(({ id }) => id)).toEqual(["alpha", "beta"])
  })

  test("keeps a context's active sessions for a context match and announces an empty search", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [{
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            { id: "alpha", attachmentId: "attachment-alpha", lifecycle: "alive" },
            { id: "beta", attachmentId: "attachment-beta", lifecycle: "alive" },
          ],
        }],
      },
    })
    const view = render(<TendApp client={client} />)
    const search = view.getByRole("searchbox", { name: "Search canvas" })

    fireEvent.input(search, { target: { value: "workers" } })
    await waitFor(() => {
      expect(view.getByText("alpha")).not.toBeNull()
      expect(view.getByText("beta")).not.toBeNull()
    })

    fireEvent.input(search, { target: { value: "missing" } })
    await waitFor(() =>
      expect(view.getByRole("status").textContent).toBe(
        "No matching contexts or sessions.",
      ),
    )
  })

  test("keeps session artifacts unseen and isolated until the user chooses one", async () => {
    const inspected: string[] = []
    const base = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 2,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "agent-a",
                displayName: "Implementation agent",
                attachmentId: "attachment-a",
                lifecycle: "alive",
                artifacts: [
                  {
                    artifactId: "plan",
                    title: "Implementation plan",
                    lifecycle: "active",
                    revision: 2,
                    updatedAt: "2026-07-15T12:01:00.000Z",
                  },
                  {
                    artifactId: "future",
                    title: "Future surface",
                    lifecycle: "active",
                    revision: 1,
                    updatedAt: "2026-07-15T12:00:00.000Z",
                  },
                ],
              },
              {
                id: "agent-b",
                attachmentId: "attachment-b",
                lifecycle: "alive",
                artifacts: [
                  {
                    artifactId: "private",
                    title: "Agent B private artifact",
                    lifecycle: "active",
                    revision: 1,
                    updatedAt: "2026-07-15T12:00:00.000Z",
                  },
                ],
              },
            ],
          },
        ],
      },
    })
    const client = {
      ...base,
      inspectArtifacts: async (sessionId: string) => {
        inspected.push(sessionId)
        return [
          {
            sessionId: "agent-a",
            artifactId: "plan",
            title: "Implementation plan",
            lifecycle: "active" as const,
            revision: 2,
            updatedAt: "2026-07-15T12:01:00.000Z",
            document: {
              version: 1 as const,
              rootComponentId: "root",
              components: [
                {
                  id: "root",
                  type: "text-input",
                  properties: { label: "A bounded plan", binding: "plan" },
                },
              ],
              data: {},
            },
          },
          {
            sessionId: "agent-a",
            artifactId: "future",
            title: "Future surface",
            lifecycle: "active" as const,
            revision: 1,
            updatedAt: "2026-07-15T12:00:00.000Z",
            document: {
              version: 1 as const,
              rootComponentId: "root",
              components: [
                {
                  id: "root",
                  type: "future-widget",
                  properties: { secret: "must not be exposed" },
                },
              ],
              data: {},
            },
          },
        ]
      },
    }
    const view = render(<TendApp client={client} />)

    // Each session is inspected in its own right; nothing is fetched twice.
    await waitFor(() =>
      expect([...inspected].sort()).toEqual(["agent-a", "agent-b"]),
    )
    fireEvent.click(
      view.getByRole("button", {
        name: "Open session Implementation agent (agent-a)",
      }),
    )
    fireEvent.click(
      view.getByRole("button", { name: "Maximize Implementation agent" }),
    )
    fireEvent.click(
      view.getByRole("button", {
        name: "Show the board for Implementation agent",
      }),
    )

    const sidebar = await waitFor(() => {
      const found = view.container.querySelector(".session-window__board")
      if (found === null) throw new Error("sidebar not shown")
      return found as HTMLElement
    })
    expect(sidebar.textContent).toContain("Implementation plan")
    expect(sidebar.textContent).toContain("Future surface")
    // Agent B's artifact never reaches Agent A's column.
    expect(sidebar.textContent).not.toContain("Agent B private artifact")

    fireEvent.click(
      within(sidebar).getByRole("button", { name: "Future surface" }),
    )
    expect(view.getByText("Unsupported component: future-widget")).toBeTruthy()
    expect(view.queryByText("must not be exposed")).toBeNull()
  })

  test("routes one explicit artifact action to the owning session", async () => {
    const dispatched: unknown[] = []
    const artifact: TendArtifactView = {
      sessionId: "agent-a",
      artifactId: "plan",
      title: "Implementation plan",
      lifecycle: "active" as const,
      revision: 3,
      updatedAt: "2026-07-15T12:01:00.000Z",
      document: {
        version: 1 as const,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["summary", "apply"] },
          {
            id: "summary",
            type: "text-input",
            properties: { label: "Summary", binding: "summary" },
          },
          {
            id: "apply",
            type: "button",
            properties: { label: "Apply plan", actionId: "apply-plan" },
          },
        ],
        data: { summary: "Draft" },
      },
    }
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 2,
          contexts: [{
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{
              id: "agent-a",
              attachmentId: "attachment-a",
              lifecycle: "alive",
              artifacts: [{
                artifactId: "plan",
                title: "Implementation plan",
                lifecycle: "active",
                revision: 3,
                updatedAt: "2026-07-15T12:01:00.000Z",
              }],
            }],
          }],
        },
      },
      {
        inspectArtifacts: async () => [artifact],
        dispatchArtifactInteraction: async (sessionId, interaction) => {
          dispatched.push({ sessionId, interaction })
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session agent-a" }))
    fireEvent.click(view.getByRole("button", { name: "Maximize agent-a" }))
    // The toggle exists only once the board fetch lands — no board, no chip.
    fireEvent.click(
      await view.findByRole("button", { name: "Show the board for agent-a" }),
    )
    const summary = await view.findByRole("textbox", { name: "Summary" })
    fireEvent.input(summary, { target: { value: "Ready" } })
    expect(dispatched).toEqual([])
    fireEvent.click(view.getByRole("button", { name: "Apply plan" }))

    await waitFor(() => expect(dispatched).toEqual([{
      sessionId: "agent-a",
      interaction: {
        artifactId: "plan",
        artifactRevision: 3,
        componentId: "apply",
        actionId: "apply-plan",
        data: { summary: "Ready" },
      },
    }]))
  })


  test("does not let the startup visibility query overwrite a newer native event", async () => {
    const attachments: string[] = []
    const detaches: string[] = []
    let publishVisibility: (visible: boolean) => void = () => {}
    let finishVisibilityQuery: (visible: boolean) => void = () => {}
    let queryStarted = false
    const visibilityCalls: string[] = []
    const queriedVisibility = new Promise<boolean>((resolve) => {
      finishVisibilityQuery = resolve
    })
    const mainWindowVisibility: MainWindowVisibilityPort = {
      subscribe: async (listener) => {
        visibilityCalls.push("subscribe")
        publishVisibility = listener
        return () => {}
      },
      getVisible: () => {
        visibilityCalls.push("query")
        queryStarted = true
        return queriedVisibility
      },
    }
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "fix-login",
                  attachmentId: "attachment-fix-login",
                  lifecycle: "alive",
                },
              ],
            },
          ],
        },
      },
      {
        attachment: {
          attach: async ({ attachmentId }) => {
            attachments.push(attachmentId)
          },
          write: async () => {},
          resize: async () => {},
          detach: async (attachmentId) => {
            detaches.push(attachmentId)
          },
        },
      },
    )
    const view = render(
      <TendApp
        client={client}
        mainWindowVisibility={mainWindowVisibility}
      />,
    )

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    await waitFor(() => expect(attachments).toEqual(["attachment-fix-login"]))
    await waitFor(() => expect(queryStarted).toBe(true))
    expect(visibilityCalls).toEqual(["subscribe", "query"])

    act(() => publishVisibility(false))
    await waitFor(() => expect(detaches).toEqual(["attachment-fix-login"]))

    await act(async () => finishVisibilityQuery(true))
    expect(attachments).toEqual(["attachment-fix-login"])
  })

  test("shows a calm opening state until the first canvas state arrives", () => {
    const client = createFakeTendClient({ status: "connecting" })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("status").textContent).toContain("Opening Tend")
  })

  test("opens Settings after native bootstrap while the canvas is connecting", () => {
    const client = createFakeTendClient({
      status: "connecting",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))

    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()
  })

  /* `TendHomeView.issue` is decoded, carried through the merge, and asserted in
     `tauri-client.test.ts` — and until now `App.tsx` rendered it nowhere. The
     only `issue.message` sites were the app bar, the session card and the
     context region, so a home's issue was a sentence no person could reach.

     What that cost: a home on a foreign Tend build and a home that is simply
     down were the same row on screen — same dot, same word, same button — which
     is exactly the confusion the build fingerprint exists to end. This asserts
     the general property rather than the skew case, because every home issue
     had the same problem and a skew-only fix would leave the hole open under
     the next code. */
  test("says why a remote home is unreachable, whatever the reason", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
        remoteHomes: ["devbox", "ci-box"],
      },
      homes: [
        {
          id: "ssh:devbox",
          host: "devbox",
          status: "unreachable",
          issue: {
            code: "home-daemon-outdated",
            message:
              "This home runs a different Tend build. Set it up again from Settings to update it.",
          },
        },
        {
          id: "ssh:ci-box",
          host: "ci-box",
          status: "unreachable",
          issue: {
            code: "home-daemon-unreachable",
            message: "Tend could not reach this home’s daemon. Retry to reconnect.",
          },
        },
      ],
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    await act(async () => {})

    // Two homes, both "unreachable", telling the person different things.
    expect(
      view.getByText(
        "This home runs a different Tend build. Set it up again from Settings to update it.",
      ),
    ).toBeTruthy()
    expect(
      view.getByText("Tend could not reach this home’s daemon. Retry to reconnect."),
    ).toBeTruthy()
  })

  test("a connected home carries no issue line at all", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
        remoteHomes: ["devbox"],
      },
      homes: [{ id: "ssh:devbox", host: "devbox", status: "connected" }],
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    await act(async () => {})

    expect(view.container.querySelector(".settings-home__issue")).toBeNull()
  })

  /* Retry re-bootstraps and re-probes, which cannot change which binary is on
     the far end — the same reason the ensure loop correctly stops retrying a
     skewed home. Offering it beside a sentence that says to quit and reopen
     points at the one action that will not work. */
  test("offers no retry for a daemon on a different build", () => {
    const client = createFakeTendClient({
      status: "unavailable",
      issue: {
        code: "daemon-build-skew",
        message:
          "Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it.",
      },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain(
      "Quit Tend and open it again",
    )
    expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull()
  })

  test("still offers retry for a daemon that is merely unavailable", () => {
    const client = createFakeTendClient({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend’s local service could not be reached. Retry to reconnect.",
      },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("button", { name: "Retry connection" })).toBeTruthy()
  })

  test("renders a healthy canvas quietly with the Tend leaf brand", () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByLabelText("Tend").querySelector("svg")).not.toBeNull()
    expect(view.getByRole("main", { name: "Tend canvas" })).toBeTruthy()
    expect(view.queryByText("Connected")).toBeNull()
  })

  /* Locks the composition rather than a fix: the canvas is driven by the
     snapshot alone, with no gate on the client's status. Two separate repairs
     depend on that — remote contexts surviving the merge when there is no local
     snapshot, and remote homes being set up at all when the local daemon is
     unavailable at bootstrap. Both deliver exactly nothing if a
     `status === "ready"` gate ever grows in front of the canvas, and it would
     look entirely reasonable to whoever added it. This passes today; it exists
     so that stops being quiet. */
  test("still shows a remote home's contexts while the local daemon is unavailable", () => {
    const client = createFakeTendClient({
      status: "unavailable",
      issue: {
        code: "daemon-unavailable",
        message: "Tend could not reach its daemon. Your last canvas is still here.",
      },
      snapshot: {
        revision: 4,
        contexts: [
          {
            id: "pr-medics",
            title: "PR Medics",
            availability: "active",
            home: "ssh:devbox",
            sessions: [],
          },
        ],
      },
      homes: [{ id: "ssh:devbox", host: "devbox", status: "connected" }],
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("region", { name: "PR Medics" })).toBeTruthy()
    expect(view.getByRole("alert").textContent).toContain(
      "Tend could not reach its daemon",
    )
  })

  test("offers an actionable retry when Tend cannot reach the daemon", () => {
    let retries = 0
    const client = createFakeTendClient(
      {
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "Tend could not reach its daemon. Your last canvas is still here.",
        },
        snapshot: { revision: 3, contexts: [] },
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
      },
      {
        retry: async () => {
          retries++
        },
      },
    )
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain(
      "Tend could not reach its daemon",
    )
    fireEvent.click(view.getByRole("button", { name: "Retry connection" }))
    expect(retries).toBe(1)
  })

  test("autosaves appearance immediately and a path field when focus leaves it", async () => {
    const nativeAppearances: string[] = []
    const nativeAppearance: NativeAppearancePort = {
      apply: async (appearance) => {
        nativeAppearances.push(appearance)
      },
    }
    const savedSettings: {
      current: {
        appearance: "light" | "dark"
        contextsDirectory: string
        repositoryPath: string
        boardEnabled?: boolean
      } | null
    } = { current: null }
    let state: TendClientState = {
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "dark",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    }
    const listeners = new Set<() => void>()
    const client = {
      ...createFakeTendClient(state),
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      updateSettings: async (settings: NonNullable<TendClientState["settings"]>) => {
        savedSettings.current = settings
        state = { ...state, settings }
        for (const listener of listeners) listener()
      },
    }
    const view = render(
      <TendApp client={client} nativeAppearance={nativeAppearance} />,
    )

    await waitFor(() => expect(nativeAppearances).toEqual(["dark"]))
    expect(document.documentElement.dataset.appearance).toBe("dark")

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const dialog = view.getByRole("dialog", { name: "Settings" })
    // Two path fields, the add-a-remote-home field, and the board's checkbox.
    expect(dialog.querySelectorAll('input:not([type="radio"])')).toHaveLength(4)
    expect(dialog.querySelectorAll('input[type="radio"]')).toHaveLength(2)
    // A toggle commits the moment it is chosen — no Save button involved.
    fireEvent.click(view.getByRole("radio", { name: "Light" }))
    await act(async () => {})
    await waitFor(() => expect(nativeAppearances).toEqual(["dark", "light"]))
    expect(document.documentElement.dataset.appearance).toBe("light")
    expect(savedSettings.current?.appearance).toBe("light")
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()

    // A path field commits when focus leaves it, not on every keystroke.
    const repositoryInput = view.getByLabelText("Repository path")
    fireEvent.input(repositoryInput, {
      target: { value: "/Users/brian/dev/tend-work" },
    })
    expect(savedSettings.current?.repositoryPath).toBe("/Users/brian/dev/project")
    fireEvent.blur(repositoryInput)
    await act(async () => {})
    expect(savedSettings.current).toEqual({
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/tend-work",
      // The board's own checkbox is in the form now, and it is unticked.
      boardEnabled: false,
    })

    // Done keeps everything and closes.
    fireEvent.click(view.getByRole("button", { name: "Done" }))
    await act(async () => {})
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(savedSettings.current?.repositoryPath).toBe("/Users/brian/dev/tend-work")
  })

  test("reverts every change made since the dialog opened when Cancel is used", async () => {
    const saves: NonNullable<TendClientState["settings"]>[] = []
    let state: TendClientState = {
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    }
    const listeners = new Set<() => void>()
    const client = {
      ...createFakeTendClient(state),
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      updateSettings: async (settings: NonNullable<TendClientState["settings"]>) => {
        saves.push(settings)
        state = { ...state, settings }
        for (const listener of listeners) listener()
      },
    }
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    await act(async () => {})
    fireEvent.input(view.getByLabelText("Repository path"), {
      target: { value: "/Users/brian/dev/scratch" },
    })
    fireEvent.blur(view.getByLabelText("Repository path"))
    await act(async () => {})
    fireEvent.input(view.getByLabelText("Add a remote home"), {
      target: { value: "devbox" },
    })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    await act(async () => {})
    expect(state.settings?.appearance).toBe("dark")
    expect(state.settings?.remoteHomes).toEqual(["devbox"])

    fireEvent.click(view.getByRole("button", { name: "Cancel" }))
    await act(async () => {})
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())

    // The pre-open snapshot is what was persisted last, remote homes included.
    expect(saves.at(-1)).toEqual({
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
    })
    expect(state.settings?.remoteHomes).toBeUndefined()
  })

  test("closes with X while keeping the autosaved changes", async () => {
    const saves: NonNullable<TendClientState["settings"]>[] = []
    let state: TendClientState = {
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    }
    const listeners = new Set<() => void>()
    const client = {
      ...createFakeTendClient(state),
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      updateSettings: async (settings: NonNullable<TendClientState["settings"]>) => {
        saves.push(settings)
        state = { ...state, settings }
        for (const listener of listeners) listener()
      },
    }
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    await act(async () => {})
    fireEvent.click(view.getByRole("button", { name: "Close Settings" }))
    await act(async () => {})

    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(state.settings?.appearance).toBe("dark")
    expect(saves).toHaveLength(1)
  })

  test("leaves the caret alone when an autosave lands mid-edit", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const repositoryInput = view.getByLabelText("Repository path")
    fireEvent.input(repositoryInput, {
      target: { value: "/Users/brian/dev/tend-work" },
    })
    repositoryInput.focus()
    // Autosaving replaces the settings draft; the dialog must not treat that
    // as a fresh open and steal focus back to its first control.
    fireEvent.blur(repositoryInput)
    await act(async () => {})
    repositoryInput.focus()
    await act(async () => {})

    expect(document.activeElement).toBe(repositoryInput)
  })

  test("lists remote homes, provisions one, and autosaves an added host", async () => {
    const saved: { current: NonNullable<TendClientState["settings"]> | null } = {
      current: null,
    }
    const client = createFakeTendClient(
      {
        status: "ready",
        snapshot: { revision: 1, contexts: [] },
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
          remoteHomes: ["devbox"],
        },
        homes: [{ id: "ssh:devbox", host: "devbox", status: "connected" }],
      },
      {
        provisionHome: async (host) => ({
          host,
          stages: [
            { id: "probe-ssh", ok: true },
            { id: "detect-arch", ok: true, detail: "x86_64-unknown-linux-gnu" },
            { id: "verify-health", ok: false },
          ],
        }),
        updateSettings: async (settings) => {
          saved.current = settings
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const dialog = view.getByRole("dialog", { name: "Settings" })

    // The configured home is listed with a positive (connected) status dot.
    expect(view.getByText("devbox")).toBeTruthy()
    expect(dialog.querySelector(".status-dot--positive")).not.toBeNull()

    // Provisioning renders machine-voice staged progress inside the dialog.
    fireEvent.click(view.getByRole("button", { name: "Set up" }))
    await act(async () => {})
    expect(view.getByText("probe-ssh ok")).toBeTruthy()
    expect(
      view.getByText("detect-arch ok x86_64-unknown-linux-gnu"),
    ).toBeTruthy()
    expect(view.getByText("verify-health failed")).toBeTruthy()

    // Adding a home commits on the spot — no Save button involved.
    fireEvent.input(view.getByLabelText("Add a remote home"), {
      target: { value: "ci-box" },
    })
    fireEvent.click(view.getByRole("button", { name: "Add" }))
    expect(view.getByText("ci-box")).toBeTruthy()
    await act(async () => {})
    expect(saved.current?.remoteHomes).toEqual(["devbox", "ci-box"])

    // Removing one commits too, and drops that home's provisioning output.
    fireEvent.click(view.getByRole("button", { name: "Remove devbox" }))
    await act(async () => {})
    expect(saved.current?.remoteHomes).toEqual(["ci-box"])
    expect(view.queryByText("probe-ssh ok")).toBeNull()
  })

  test("rejects an invalid remote home with an inline error", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.input(view.getByLabelText("Add a remote home"), {
      target: { value: "user@devbox" },
    })
    fireEvent.click(view.getByRole("button", { name: "Add" }))

    expect(view.getByRole("alert").textContent).toContain("valid host alias")
    expect(view.queryByText("user@devbox")).toBeNull()
  })

  test("suggests directories while editing settings paths", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(
      <TendApp
        client={client}
        directorySuggestions={{
          suggest: async (prefix) =>
            ["/Users/brian/dev/project", "/Users/brian/dev/tend-work"].filter(
              (directory) => directory.startsWith(prefix),
            ),
        }}
      />,
    )

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const repositoryInput = view.getByLabelText("Repository path")
    fireEvent.input(repositoryInput, {
      target: { value: "/Users/brian/dev" },
    })

    await waitFor(() =>
      expect(
        view.getAllByRole("option").map((option) => option.textContent),
      ).toEqual(["/Users/brian/dev/project", "/Users/brian/dev/tend-work"]),
    )

    // Arrow to the second suggestion and pick it with Enter.
    fireEvent.keyDown(repositoryInput, { key: "ArrowDown" })
    fireEvent.keyDown(repositoryInput, { key: "ArrowDown" })
    fireEvent.keyDown(repositoryInput, { key: "Enter" })
    expect((repositoryInput as HTMLInputElement).value).toBe(
      "/Users/brian/dev/tend-work",
    )
    expect(view.queryByRole("listbox")).toBeNull()

    // Escape with an open popover closes the popover, not the dialog.
    fireEvent.input(repositoryInput, {
      target: { value: "/Users/brian/dev" },
    })
    await waitFor(() => expect(view.getByRole("listbox")).toBeTruthy())
    fireEvent.keyDown(repositoryInput, { key: "Escape" })
    expect(view.queryByRole("listbox")).toBeNull()
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()
  })

  test("completes a path suggestion with Tab and keeps the caret in the field", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
    })
    const view = render(
      <TendApp
        client={client}
        directorySuggestions={{
          suggest: async (prefix) =>
            ["/Users/brian/dev/project", "/Users/brian/dev/tend-work"].filter(
              (directory) => directory.startsWith(prefix),
            ),
        }}
      />,
    )

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const repositoryInput = view.getByLabelText(
      "Repository path",
    ) as HTMLInputElement
    repositoryInput.focus()
    fireEvent.input(repositoryInput, { target: { value: "/Users/brian/dev" } })
    await waitFor(() => expect(view.getAllByRole("option")).toHaveLength(2))

    // Shell-style completion: Tab with nothing arrowed to takes the first
    // suggestion, and focus stays put so typing can continue.
    fireEvent.keyDown(repositoryInput, { key: "Tab" })
    expect(repositoryInput.value).toBe("/Users/brian/dev/project")
    expect(view.queryByRole("listbox")).toBeNull()
    expect(document.activeElement).toBe(repositoryInput)

    // Tab after arrowing takes the active suggestion, not the first one.
    fireEvent.input(repositoryInput, { target: { value: "/Users/brian/dev" } })
    await waitFor(() => expect(view.getAllByRole("option")).toHaveLength(2))
    fireEvent.keyDown(repositoryInput, { key: "ArrowDown" })
    fireEvent.keyDown(repositoryInput, { key: "ArrowDown" })
    fireEvent.keyDown(repositoryInput, { key: "Tab" })
    expect(repositoryInput.value).toBe("/Users/brian/dev/tend-work")
    expect(view.queryByRole("listbox")).toBeNull()
    expect(document.activeElement).toBe(repositoryInput)
  })

  test("surfaces a failed autosave and refuses to close until it lands", async () => {
    let attempts = 0
    let finishRetry: (() => void) | undefined
    const client = createFakeTendClient(
      {
        status: "ready",
        snapshot: { revision: 1, contexts: [] },
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
      },
      {
        updateSettings: async () => {
          attempts += 1
          if (attempts === 1) throw new Error("private native path details")
          await new Promise<void>((resolve) => {
            finishRetry = resolve
          })
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))

    expect(
      (await view.findByRole("alert")).textContent,
    ).toContain("Tend could not save these settings")
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()

    // Done retries the failed write rather than closing over an unsaved value.
    fireEvent.click(view.getByRole("button", { name: "Done" }))
    expect(attempts).toBe(2)
    const done = view.getByRole("button", { name: "Done" }) as HTMLButtonElement
    expect(done.disabled).toBe(true)
    const settingsButton = view.getByRole("button", {
      name: "Settings",
    }) as HTMLButtonElement
    expect(settingsButton.disabled).toBe(true)
    fireEvent.click(settingsButton)
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()

    await act(async () => finishRetry?.())
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(attempts).toBe(2)
  })

  test("renders contexts and their sessions as spatial canvas regions", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 7,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              { id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" },
              { id: "review-checkout", attachmentId: "attachment-review-checkout", lifecycle: "starting" },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("region", { name: "Workers" })).toBeTruthy()
    expect(view.getByText("fix-login")).toBeTruthy()
    expect(view.getByText("review-checkout")).toBeTruthy()
    expect(view.queryByText("attachment-fix-login")).toBeNull()
    expect(view.queryByText("attachment-review-checkout")).toBeNull()
    const appBar = view.container.querySelector<HTMLElement>(".app-bar")!
    const createContext = view.getByRole("button", { name: "Create context" })
    const settings = view.getByRole("button", { name: "Settings" })
    expect(appBar.contains(createContext)).toBe(true)
    expect(appBar.contains(settings)).toBe(true)
    expect(createContext.classList.contains("app-bar__action")).toBe(true)
    expect(settings.classList.contains("app-bar__action")).toBe(true)
    expect(window.getComputedStyle(createContext).color).toBe(
      window.getComputedStyle(settings).color,
    )
  })

  test("shows harness-derived activity without overriding lifecycle state", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "session-a",
                attachmentId: "attachment-a",
                lifecycle: "alive",
                activity: "running",
                agentStatus: "Implementing the authenticated status tracer",
              },
              { id: "session-b", attachmentId: "attachment-b", lifecycle: "alive", activity: "idle" },
              { id: "session-c", attachmentId: "attachment-c", lifecycle: "alive", activity: "requires-attention" },
              { id: "session-d", attachmentId: "attachment-d", lifecycle: "starting", activity: "running" },
              { id: "session-e", attachmentId: "attachment-e", lifecycle: "missing", activity: "running" },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)
    const card = (id: string) => view.getByText(id).closest("article")!

    expect(card("session-a").textContent).toContain("running")
    expect(card("session-a").textContent).toContain(
      "Implementing the authenticated status tracer",
    )
    expect(
      view.getByRole("button", {
        name: "Open session session-a",
        description: "Implementing the authenticated status tracer",
      }),
    ).toBeTruthy()
    expect(card("session-b").textContent).toContain("idle")
    expect(card("session-c").textContent).toContain("needs you")
    expect(card("session-d").textContent).toContain("starting")
    expect(card("session-d").textContent).not.toContain("running")
    expect(card("session-e").textContent).toContain("not running")
  })

  test("keeps a missing session visible but disables only its open control", async () => {
    const attachments: string[] = []
    const archives: string[] = []
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "stopped-worker",
                  attachmentId: "attachment-stopped-worker",
                  lifecycle: "missing",
                },
              ],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        archiveSession: async (sessionId) => {
          archives.push(sessionId)
          return {
            id: sessionId,
            attachmentId: "attachment-stopped-worker",
            contextId: "workers",
            archived: true,
          }
        },
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          throw new Error("keep the missing-session fixture in its source context")
        },
        attachment: {
          attach: async ({ attachmentId }) => {
            attachments.push(attachmentId)
          },
          write: async () => undefined,
          resize: async () => undefined,
          detach: async () => undefined,
        },
      },
    )
    const stylesheet = document.createElement("style")
    stylesheet.textContent = await readFile(
      new URL("./styles.css", import.meta.url),
      "utf8",
    )
    document.head.append(stylesheet)
    const view = render(<TendApp client={client} />)

    expect(view.getByText("stopped-worker")).toBeTruthy()
    expect(view.getByText("not running")).toBeTruthy()
    const open = view.getByRole("button", {
      name: "Open session stopped-worker",
    }) as HTMLButtonElement
    expect(open.disabled).toBe(true)
    expect(window.getComputedStyle(open).pointerEvents).toBe("none")
    fireEvent.click(open)
    expect(view.queryByRole("dialog", { name: "Session stopped-worker" })).toBeNull()
    expect(attachments).toEqual([])

    const card = open.closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })
    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => destination
    try {
      // JSDOM does not hit-test. Targeting the article models the browser hit
      // that pointer-events:none on the disabled child produces.
      fireEvent.pointerDown(card, {
        pointerId: 23,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, {
        pointerId: 23,
        clientX: 130,
        clientY: 130,
      })
      fireEvent.pointerUp(window, {
        pointerId: 23,
        clientX: 140,
        clientY: 140,
      })
    } finally {
      document.elementFromPoint = elementFromPoint
    }
    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "stopped-worker", toContextId: "reviewers" },
      ]),
    )

    const archive = view.getByRole("button", {
      name: "Archive stopped-worker",
    }) as HTMLButtonElement
    expect(archive.disabled).toBe(false)
    fireEvent.click(archive)
    await waitFor(() => expect(archives).toEqual(["stopped-worker"]))
    stylesheet.remove()
  })

  /* The button is the promise the landing page makes: nothing you set in motion
     dies with the window that started it. It has to appear for exactly the
     sessions Tend can keep that promise for — a card offering to revive a
     session with no recorded launch would fail every time it was pressed. */
  test("offers Revive only to a stopped session Tend kept a launch for", async () => {
    const revives: string[] = []
    const { client, publishSnapshot } = createSnapshotPublishingClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "revivable-worker",
                  attachmentId: "attachment-revivable",
                  lifecycle: "missing",
                  revivable: true,
                },
                // Started before Tend kept launches: stopped, and staying that way.
                {
                  id: "legacy-worker",
                  attachmentId: "attachment-legacy",
                  lifecycle: "missing",
                },
                // Running: there is nothing to revive.
                {
                  id: "live-worker",
                  attachmentId: "attachment-live",
                  lifecycle: "alive",
                  revivable: true,
                },
              ],
            },
          ],
        },
      },
      {
        reviveSession: async (sessionId) => {
          revives.push(sessionId)
          return {
            id: sessionId,
            attachmentId: "attachment-revivable",
            contextId: "workers",
            archived: false,
            lifecycle: "alive",
            revivable: true,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    expect(
      view.queryByRole("button", { name: "Revive session legacy-worker" }),
    ).toBeNull()
    expect(
      view.queryByRole("button", { name: "Revive session live-worker" }),
    ).toBeNull()

    fireEvent.click(
      view.getByRole("button", { name: "Revive session revivable-worker" }),
    )
    await waitFor(() => expect(revives).toEqual(["revivable-worker"]))

    // The button leaves because the next snapshot says the session is running,
    // not because the click handler decided it should.
    expect(
      view.queryByRole("button", { name: "Revive session revivable-worker" }),
    ).toBeTruthy()
    act(() => {
      publishSnapshot({
        revision: 9,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "revivable-worker",
                attachmentId: "attachment-revivable",
                lifecycle: "alive",
                revivable: true,
              },
              {
                id: "legacy-worker",
                attachmentId: "attachment-legacy",
                lifecycle: "missing",
              },
              {
                id: "live-worker",
                attachmentId: "attachment-live",
                lifecycle: "alive",
                revivable: true,
              },
            ],
          },
        ],
      })
    })
    await waitFor(() =>
      expect(
        view.queryByRole("button", { name: "Revive session revivable-worker" }),
      ).toBeNull(),
    )
  })

  test("a revive that failed says so on the card that failed, and stays pressable", async () => {
    let attempts = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "stopped-worker",
                  attachmentId: "attachment-stopped-worker",
                  lifecycle: "missing",
                  revivable: true,
                },
              ],
            },
          ],
        },
      },
      {
        reviveSession: async () => {
          attempts += 1
          throw new TendMutationError(
            "zellij-unavailable",
            "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
          )
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Revive session stopped-worker" }),
    )

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "The local session engine could not be reached",
      ),
    )
    // A failed revive changes nothing, so pressing again is the whole recovery.
    const retry = view.getByRole("button", {
      name: "Revive session stopped-worker",
    }) as HTMLButtonElement
    expect(retry.disabled).toBe(false)
    fireEvent.click(retry)
    await waitFor(() => expect(attempts).toBe(2))
  })

  test("starts one named Context Builder attachment and keeps it independent of canvas snapshots", async () => {
    let starts = 0
    let finishBuilder:
      | ((session: {
          id: string
          name: string
          attachmentId: string
        }) => void)
      | undefined
    const builderResult = new Promise<{
      id: string
      name: string
      attachmentId: string
    }>((resolve) => {
      finishBuilder = resolve
    })
    const attachments: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "fix-login",
                  attachmentId: "attachment-fix-login",
                  lifecycle: "alive",
                },
              ],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        startContextBuilder: async () => {
          starts++
          return builderResult
        },
        attachment: {
          attach: async ({ attachmentId }) => {
            attachments.push(attachmentId)
          },
          write: async () => undefined,
          resize: async () => undefined,
          detach: async () => undefined,
        },
      },
    )
    const view = render(<TendApp client={client} />)

    const create = view.getByRole("button", { name: "Create context" })
    fireEvent.click(create)
    fireEvent.click(create)

    expect(starts).toBe(1)
    expect((create as HTMLButtonElement).disabled).toBe(true)

    await act(async () => {
      finishBuilder?.({
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "attachment-context-builder",
      })
    })

    await waitFor(() =>
      expect(attachments).toEqual(["attachment-context-builder"]),
    )
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
    expect(
      view.getByRole("heading", { name: "Context Builder" }),
    ).toBeTruthy()

    await act(async () => {
      await client.transferSession("fix-login", "reviewers")
    })
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
  })

  test("keeps the canvas plus and offers a safe retry when the Context Builder cannot start", async () => {
    let starts = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 9, contexts: [] },
      },
      {
        startContextBuilder: async () => {
          starts++
          if (starts === 1) {
            throw new TendMutationError(
              "zellij-unavailable",
              "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
            )
          }
          return {
            id: "context-builder",
            name: "Context Builder",
            attachmentId: "attachment-context-builder",
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Create context" }))

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "The local session engine could not be reached",
      ),
    )
    expect(view.queryByText(/private/i)).toBeNull()
    expect(view.getByRole("button", { name: "Create context" })).toBeTruthy()

    fireEvent.click(
      view.getByRole("button", { name: "Retry Context Builder" }),
    )

    await waitFor(() => expect(starts).toBe(2))
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
    expect(view.queryByRole("alert")).toBeNull()
  })

  test("recovers a deliberately detached Context Builder through the top-bar action", async () => {
    let starts = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 10, contexts: [] },
      },
      {
        startContextBuilder: async () => {
          starts += 1
          return {
            id: "context-builder",
            name: "Context Builder",
            attachmentId: "attachment-context-builder",
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Create context" }))
    await waitFor(() => expect(starts).toBe(1))
    fireEvent.click(
      view.getByRole("button", {
        name: "Close Context Builder window; the session keeps running",
      }),
    )

    fireEvent.click(
      view.getByRole("button", { name: "Resume Context Builder" }),
    )
    await waitFor(() => expect(starts).toBe(2))
    expect(
      view.getByRole("dialog", { name: "Session Context Builder" }),
    ).toBeTruthy()
  })

  test("shows archived sessions only on request and restores one explicitly", async () => {
    const restored: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 11, contexts: [] },
      },
      {
        inspectArchivedSessions: async () => [
          {
            id: "completed-worker",
            displayName: "Completed worker",
            attachmentId: "attachment-completed-worker",
            contextId: "workers",
            archived: true,
          },
        ],
        restoreSession: async (sessionId) => {
          restored.push(sessionId)
          return {
            id: sessionId,
            attachmentId: "attachment-completed-worker",
            contextId: "workers",
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    expect(view.queryByRole("dialog", { name: "Archived sessions" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))

    await waitFor(() =>
      expect(
        view.getByRole("dialog", { name: "Archived sessions" }),
      ).toBeTruthy(),
    )
    expect(view.getByText("Completed worker")).toBeTruthy()
    fireEvent.click(
      view.getByRole("button", { name: "Restore Completed worker" }),
    )
    await waitFor(() => expect(restored).toEqual(["completed-worker"]))
  })

  test("ignores an archived inventory response after the drawer closes", async () => {
    let resolveInventory: ((sessions: readonly never[]) => void) | undefined
    const inventory = new Promise<readonly never[]>((resolve) => {
      resolveInventory = resolve
    })
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 12, contexts: [] },
      },
      { inspectArchivedSessions: async () => inventory },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    fireEvent.click(
      view.getByRole("button", { name: "Close archived sessions" }),
    )
    await act(async () => {
      resolveInventory?.([])
    })

    expect(view.queryByRole("dialog", { name: "Archived sessions" })).toBeNull()
  })

  test("keeps the later archived inventory when an earlier request resolves last", async () => {
    let resolveFirst: ((sessions: readonly { id: string; attachmentId: string; contextId: string; archived: true }[]) => void) | undefined
    let resolveSecond: ((sessions: readonly { id: string; attachmentId: string; contextId: string; archived: true }[]) => void) | undefined
    const first = new Promise<readonly { id: string; attachmentId: string; contextId: string; archived: true }[]>((resolve) => {
      resolveFirst = resolve
    })
    const second = new Promise<readonly { id: string; attachmentId: string; contextId: string; archived: true }[]>((resolve) => {
      resolveSecond = resolve
    })
    let requests = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 13, contexts: [] },
      },
      {
        inspectArchivedSessions: async () => (requests++ === 0 ? first : second),
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    await act(async () => {
      resolveSecond?.([
        { id: "later", attachmentId: "attachment-later", contextId: "workers", archived: true },
      ])
    })
    await act(async () => {
      resolveFirst?.([
        { id: "earlier", attachmentId: "attachment-earlier", contextId: "workers", archived: true },
      ])
    })

    expect(view.getByText("later")).toBeTruthy()
    expect(view.queryByText("earlier")).toBeNull()
  })

  test("does not refresh or reopen a closed drawer after a restore finishes", async () => {
    let resolveRestore: (() => void) | undefined
    const restore = new Promise<void>((resolve) => {
      resolveRestore = resolve
    })
    let inventories = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: { revision: 14, contexts: [] },
      },
      {
        inspectArchivedSessions: async () => {
          inventories += 1
          return [
            {
              id: "completed-worker",
              attachmentId: "attachment-completed-worker",
              contextId: "workers",
              archived: true,
            },
          ]
        },
        restoreSession: async () => {
          await restore
          return {
            id: "completed-worker",
            attachmentId: "attachment-completed-worker",
            contextId: "workers",
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Restore completed-worker" })).toBeTruthy(),
    )
    fireEvent.click(
      view.getByRole("button", { name: "Restore completed-worker" }),
    )
    expect(
      view.getByRole("button", { name: "Archived sessions" }),
    ).toHaveProperty("disabled", true)
    fireEvent.click(
      view.getByRole("button", { name: "Close archived sessions" }),
    )
    await act(async () => {
      resolveRestore?.()
    })

    expect(inventories).toBe(1)
    expect(view.queryByRole("dialog", { name: "Archived sessions" })).toBeNull()
  })

  test("renders context-authored status and actions, never text blocks", async () => {
    let invocations = 0
    let finishAction: (() => void) | undefined
    const action = new Promise<void>((resolve) => {
      finishAction = resolve
    })
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [],
              presentation: {
                revision: 2,
                status: { text: "Ready for review", tone: "positive" },
                text: ["Review the next incoming pull request."],
                actions: [{ id: "review-next", label: "Review next" }],
              },
            },
          ],
        },
      },
      {
        invokeContextAction: async (contextId, actionId) => {
          expect({ contextId, actionId }).toEqual({
            contextId: "workers",
            actionId: "review-next",
          })
          invocations++
          await action
        },
      },
    )
    const view = render(<TendApp client={client} />)

    expect(view.getByText("Ready for review")).toBeTruthy()
    // Explanatory text blocks are deliberately not rendered on the canvas.
    expect(view.queryByText("Review the next incoming pull request.")).toBeNull()
    const reviewNext = view.getByRole("button", { name: "Review next" })
    fireEvent.click(reviewNext)
    fireEvent.click(reviewNext)

    expect(invocations).toBe(1)
    expect((reviewNext as HTMLButtonElement).disabled).toBe(true)
    finishAction?.()
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name: "Review next" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    )
  })

  test("renders a context's own composed surface and answers with its typed data", async () => {
    const dispatched: unknown[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [],
              presentation: {
                revision: 3,
                status: { text: "Ready", tone: "positive" },
                text: [],
                // No label: the author's button carries the copy.
                actions: [{ id: "start-worker" }],
                document: {
                  version: 1,
                  rootComponentId: "root",
                  components: [
                    { id: "root", type: "stack", children: ["c0", "c1"] },
                    {
                      id: "c0",
                      type: "text-input",
                      properties: { label: "what should it do?", binding: "task" },
                    },
                    {
                      id: "c1",
                      type: "button",
                      properties: {
                        label: "Start worker",
                        actionId: "start-worker",
                      },
                    },
                  ],
                  data: {},
                },
              },
            },
          ],
        },
      },
      {
        invokeContextAction: async (contextId, actionId, data) => {
          dispatched.push({ contextId, actionId, data })
        },
      },
    )
    const view = render(<TendApp client={client} />)

    const start = view.getByRole("button", { name: "Start worker" })
    // The context's affordance is rendered in Tend's artifact-action voice,
    // not the generic compact-action Tend imposed on every action before.
    expect(start.className).toBe("artifact-action")
    fireEvent.input(view.getByLabelText("what should it do?"), {
      target: { value: "fix the flaky suite" },
    })
    fireEvent.click(start)

    await waitFor(() =>
      expect(dispatched).toEqual([
        {
          contextId: "workers",
          actionId: "start-worker",
          data: { task: "fix the flaky suite" },
        },
      ]),
    )
  })

  test("keeps authored presentation behind a source recovery state", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 8,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            issue: {
              code: "context-reload-failed",
              message:
                "The latest context update could not be loaded. The last working version is still active.",
            },
            sessions: [],
            presentation: {
              revision: 2,
              status: { text: "Ready for review", tone: "positive" },
              text: ["This must not mask the recovery guidance."],
              actions: [{ id: "review-next", label: "Review next" }],
            },
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain(
      "last working version is still active",
    )
    expect(view.queryByText("Ready for review")).toBeNull()
    expect(view.queryByRole("button", { name: "Review next" })).toBeNull()
  })

  test("marks only the final context wide when an odd context remains", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 8,
        contexts: ["PR Babysitters", "PR Reviewers", "Workers"].map(
          (title, index) => ({
            id: `context-${index}`,
            title,
            availability: "active" as const,
            sessions: [{ id: `Session ${index + 1}`, attachmentId: `attachment-${index + 1}`, lifecycle: "alive" as const }],
          }),
        ),
      },
    })
    const view = render(<TendApp client={client} />)
    const regions = ["PR Babysitters", "PR Reviewers", "Workers"].map((name) =>
      view.getByRole("region", { name }),
    )

    expect(regions[0]?.classList.contains("context-region--wide")).toBe(false)
    expect(regions[1]?.classList.contains("context-region--wide")).toBe(false)
    expect(regions[2]?.classList.contains("context-region--wide")).toBe(true)
  })

  test("explains a context failure and exposes Retry and Open source actions", () => {
    let retries = 0
    const openedSources: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 8,
          contexts: [
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "unavailable",
              issue: {
                code: "context-reload-failed",
                message:
                  "The latest context update could not be loaded. The last working version is still active.",
              },
              sessions: [{ id: "review-login", attachmentId: "attachment-review-login", lifecycle: "alive" }],
            },
          ],
        },
      },
      {
        retry: async () => {
          retries++
        },
        openContextSource: async (contextId) => {
          openedSources.push(contextId)
        },
      },
    )
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain(
      "last working version is still active",
    )
    fireEvent.click(view.getByRole("button", { name: "Retry Reviewers" }))
    fireEvent.click(
      view.getByRole("button", { name: "Open source for Reviewers" }),
    )

    expect(retries).toBe(1)
    expect(openedSources).toEqual(["reviewers"])
    expect(view.getByText("review-login")).toBeTruthy()
  })

  test("explains a session-engine failure without transport-specific language", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 9,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                issue: {
                  code: "zellij-unavailable",
                  message:
                    "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
                },
              },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(
      view.getByText(/local session engine could not be reached/i),
    ).toBeTruthy()
  })

  test("keeps the last canvas visible behind an actionable stream error", () => {
    const client = createFakeTendClient({
      status: "unavailable",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      issue: {
        code: "daemon-unavailable",
        message: "Tend lost its local service connection. Retry to reconnect.",
      },
      snapshot: {
        revision: 10,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByRole("alert").textContent).toContain("Retry to reconnect")
    expect(view.getByRole("region", { name: "Workers" })).toBeTruthy()
    expect(view.getByText("fix-login")).toBeTruthy()
  })

  test("keeps a session visible and prevents duplicate archive requests or drags while pending", async () => {
    let archives = 0
    let finishArchive: (() => void) | undefined
    const archiveResult = new Promise<void>((resolve) => {
      finishArchive = resolve
    })
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 11,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
          ],
        },
      },
      {
        archiveSession: async (sessionId) => {
          archives++
          await archiveResult
          return {
            id: sessionId,
            attachmentId: "attachment-1",
            contextId: "workers",
            archived: true,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    const archive = view.getByRole("button", { name: "Archive fix-login" })
    expect(archive.querySelector("svg")).not.toBeNull()
    fireEvent.click(archive)
    fireEvent.click(archive)

    expect(archives).toBe(1)
    expect((archive as HTMLButtonElement).disabled).toBe(true)
    expect(view.getByText("fix-login")).toBeTruthy()

    const card = view.getByText("fix-login").closest("article")!
    fireEvent.pointerDown(card, {
      pointerId: 22,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 22,
      clientX: 130,
      clientY: 130,
    })
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()

    finishArchive?.()
    await waitFor(() =>
      expect(
        (view.getByRole("button", {
          name: "Waiting to remove fix-login from the canvas",
        }) as HTMLButtonElement).disabled,
      ).toBe(true),
    )
    expect(view.getByText("fix-login")).toBeTruthy()
  })

  test("keeps a failed archive visible with safe copy and an accessible retry", async () => {
    let archives = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 12,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
          ],
        },
      },
      {
        archiveSession: async (sessionId) => {
          archives++
          if (archives === 1) {
            throw new TendMutationError(
              "program-close-failed",
              "Tend could not close the session program. Retry to try again.",
            )
          }
          return {
            id: sessionId,
            attachmentId: "attachment-1",
            contextId: "workers",
            archived: true,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archive fix-login" }))

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "Tend could not close the session program",
      ),
    )
    expect(view.getByText("fix-login")).toBeTruthy()
    expect(view.queryByText(/private/i)).toBeNull()

    fireEvent.click(
      view.getByRole("button", { name: "Retry archive fix-login" }),
    )
    await waitFor(() => expect(archives).toBe(2))
    expect(
      (view.getByRole("button", {
        name: "Waiting to remove fix-login from the canvas",
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  test("removes an archived session after the default client publishes its next canvas", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 13,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archive fix-login" }))

    await waitFor(() => expect(view.queryByText("fix-login")).toBeNull())
  })

  test("rejects a release when the candidate attachment no longer belongs to its source", () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const initialState: TendClientState = {
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 13,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
        ],
      },
    }
    const { client, publishSnapshot } = createSnapshotPublishingClient(
      initialState,
      {
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          return {
            id: sessionId,
            attachmentId: "attachment-fix-login",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })
    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => destination

    try {
      fireEvent.pointerDown(card, {
        pointerId: 6,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, {
        pointerId: 6,
        clientX: 130,
        clientY: 130,
      })
      act(() => {
        publishSnapshot({
          revision: 14,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "replacement-attachment", lifecycle: "alive" }],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        })
      })
      fireEvent.pointerUp(window, {
        pointerId: 6,
        clientX: 140,
        clientY: 140,
      })
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    expect(transfers).toEqual([])

    /* Positive control, in the same test and against the same state: a release
       is only evidence of *rejection* if an unrejected one would have gone
       through. Without this, deleting the drop handler outright leaves this test
       green — nothing transferred, which is exactly what it asked for. The
       session now carries `replacement-attachment`, so a fresh drag matching it
       is the valid case. */
    document.elementFromPoint = () => destination
    try {
      fireEvent.pointerDown(card, {
        pointerId: 7,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, { pointerId: 7, clientX: 130, clientY: 130 })
      fireEvent.pointerUp(window, { pointerId: 7, clientX: 140, clientY: 140 })
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    expect(transfers).toEqual([
      { sessionId: "fix-login", toContextId: "reviewers" },
    ])
  })

  test("validates and transfers a drag through a replacement client", async () => {
    const initialState: TendClientState = {
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 14,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
        ],
      },
    }
    const { client: originalClient, publishSnapshot } =
      createSnapshotPublishingClient(initialState)
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const replacementClient = createFakeTendClient(initialState, {
      transferSession: async (sessionId, toContextId) => {
        transfers.push({ sessionId, toContextId })
        return {
          id: sessionId,
          attachmentId: "attachment-fix-login",
          contextId: toContextId,
          archived: false,
        }
      },
    })
    const view = render(<TendApp client={originalClient} />)
    const card = view.getByText("fix-login").closest("article")!

    fireEvent.pointerDown(card, {
      pointerId: 21,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 21,
      clientX: 130,
      clientY: 130,
    })
    act(() => {
      publishSnapshot({
        ...initialState.snapshot,
        revision: 15,
        contexts: [
          {
            ...initialState.snapshot.contexts[0]!,
            sessions: [{ id: "fix-login", attachmentId: "replacement-attachment", lifecycle: "alive" }],
          },
          initialState.snapshot.contexts[1]!,
        ],
      })
    })
    view.rerender(<TendApp client={replacementClient} />)
    const destination = view.getByRole("region", { name: "Reviewers" })
    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => destination

    try {
      fireEvent.pointerUp(window, {
        pointerId: 21,
        clientX: 140,
        clientY: 140,
      })
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "fix-login", toContextId: "reviewers" },
      ]),
    )
  })

  test("rejects source, unavailable, and issue-bearing release destinations", () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 14,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
            {
              id: "unavailable",
              title: "Unavailable",
              availability: "unavailable",
              sessions: [],
            },
            {
              id: "needs-attention",
              title: "Needs attention",
              availability: "active",
              issue: {
                code: "context-reload-failed",
                message: "The latest context update could not be loaded.",
              },
              sessions: [],
            },
            /* An eligible destination, added for the positive control below.
               Without one this canvas offered nowhere a drop could legally land,
               so "no transfers" was guaranteed by the fixture and told us
               nothing about the three refusals it is named for. */
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          return {
            id: sessionId,
            attachmentId: "attachment-fix-login",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const elementFromPoint = document.elementFromPoint

    try {
      for (const [pointerId, destinationName] of [
        [15, "Workers"],
        [16, "Unavailable"],
        [17, "Needs attention"],
      ] as const) {
        document.elementFromPoint = () =>
          view.getByRole("region", { name: destinationName })
        fireEvent.pointerDown(card, {
          pointerId,
          button: 0,
          clientX: 100,
          clientY: 100,
        })
        fireEvent.pointerMove(window, {
          pointerId,
          clientX: 130,
          clientY: 130,
        })
        fireEvent.pointerUp(window, {
          pointerId,
          clientX: 140,
          clientY: 140,
        })
      }
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    expect(transfers).toEqual([])

    /* Positive control: three refused destinations prove nothing unless an
       eligible one is accepted by the same code on the same card. Deleting the
       drop handler satisfies "no transfers" perfectly, and did. */
    document.elementFromPoint = () =>
      view.getByRole("region", { name: "Reviewers" })
    try {
      fireEvent.pointerDown(card, {
        pointerId: 18,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, { pointerId: 18, clientX: 130, clientY: 130 })
      fireEvent.pointerUp(window, { pointerId: 18, clientX: 140, clientY: 140 })
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    expect(transfers).toEqual([
      { sessionId: "fix-login", toContextId: "reviewers" },
    ])
  })

  test("removes a drop highlight when its destination becomes ineligible", () => {
    const initialState: TendClientState = {
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 15,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
        ],
      },
    }
    const { client, publishSnapshot } = createSnapshotPublishingClient(initialState)
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })

    fireEvent.pointerDown(card, {
      pointerId: 18,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 18,
      clientX: 130,
      clientY: 130,
    })
    fireEvent.pointerEnter(destination, { pointerId: 18 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(
      true,
    )

    act(() => {
      publishSnapshot({
        revision: 16,
        contexts: [
          initialState.snapshot.contexts[0]!,
          {
            ...initialState.snapshot.contexts[1]!,
            issue: {
              code: "context-reload-failed",
              message: "The latest context update could not be loaded.",
            },
          },
        ],
      })
    })

    expect(destination.classList.contains("context-region--drop-target")).toBe(
      false,
    )
  })

  test("keeps a drag for a mismatched cancellation and clears matching cancellation suppression", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 16,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })

    fireEvent.pointerDown(card, {
      pointerId: 19,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 19,
      clientX: 130,
      clientY: 130,
    })
    fireEvent.pointerDown(card, {
      pointerId: 20,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerEnter(destination, { pointerId: 20 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(false)
    fireEvent.pointerEnter(destination, { pointerId: 19 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(true)
    fireEvent.pointerLeave(destination, { pointerId: 20 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(true)
    fireEvent.pointerLeave(destination, { pointerId: 19 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(false)
    fireEvent.pointerCancel(window, { pointerId: 20 })
    expect(view.getByRole("status", { name: "Moving fix-login" })).toBeTruthy()

    fireEvent.pointerCancel(window, { pointerId: 19 })
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    await waitFor(() =>
      expect(view.getByRole("dialog", { name: "Session fix-login" })).toBeTruthy(),
    )
  })

  test("starts a visible session drag only after the movement threshold", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 13,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
          {
            id: "broken",
            title: "Broken context",
            availability: "unavailable",
            sessions: [],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!

    fireEvent.pointerDown(card, {
      pointerId: 7,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: 103,
      clientY: 103,
    })
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()

    fireEvent.pointerMove(window, {
      pointerId: 7,
      clientX: 114,
      clientY: 116,
    })

    expect(view.getByRole("status", { name: "Moving fix-login" })).toBeTruthy()
    expect(card.classList.contains("session-card--dragging")).toBe(true)
    expect(
      view
        .getByRole("region", { name: "Reviewers" })
        .classList.contains("context-region--drop-eligible"),
    ).toBe(true)
    expect(
      view
        .getByRole("region", { name: "Workers" })
        .classList.contains("context-region--drop-eligible"),
    ).toBe(false)
    expect(
      view
        .getByRole("region", { name: "Broken context" })
        .classList.contains("context-region--drop-eligible"),
    ).toBe(false)

    fireEvent.pointerCancel(window, { pointerId: 7 })
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()
    expect(card.classList.contains("session-card--dragging")).toBe(false)
  })

  test("drops on one eligible context exactly once and clears drag affordances", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 14,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          return {
            id: sessionId,
            attachmentId: "attachment-1",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })

    fireEvent.pointerDown(card, {
      pointerId: 9,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 9,
      clientX: 130,
      clientY: 130,
    })
    fireEvent.pointerEnter(destination, { pointerId: 9 })
    expect(destination.classList.contains("context-region--drop-target")).toBe(
      true,
    )
    fireEvent.pointerUp(destination, {
      pointerId: 9,
      clientX: 140,
      clientY: 140,
    })
    fireEvent.pointerUp(window, { pointerId: 9 })

    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "fix-login", toContextId: "reviewers" },
      ]),
    )
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()
    expect(destination.classList.contains("context-region--drop-target")).toBe(
      false,
    )
    expect(view.getByText("fix-login")).toBeTruthy()
    expect(
      (view.getByRole("button", {
        name: "Session move in progress for fix-login",
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  test("drops on an eligible context when it is identified only at release", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 15,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          return {
            id: sessionId,
            attachmentId: "attachment-1",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })

    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => destination
    try {
      fireEvent.pointerDown(card, {
        pointerId: 10,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, {
        pointerId: 10,
        clientX: 130,
        clientY: 130,
      })
      fireEvent.pointerUp(window, {
        pointerId: 10,
        clientX: 140,
        clientY: 140,
      })

      await waitFor(() =>
        expect(transfers).toEqual([
          { sessionId: "fix-login", toContextId: "reviewers" },
        ]),
      )
    } finally {
      document.elementFromPoint = elementFromPoint
    }
  })

  test("does nothing when a session drag ends off target", () => {
    let transfers = 0
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 15,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        transferSession: async (sessionId, toContextId) => {
          transfers++
          return {
            id: sessionId,
            attachmentId: "attachment-1",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)
    const card = view.getByText("fix-login").closest("article")!

    fireEvent.pointerDown(card, {
      pointerId: 11,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, {
      pointerId: 11,
      clientX: 130,
      clientY: 130,
    })
    fireEvent.pointerUp(window, {
      pointerId: 11,
      clientX: 600,
      clientY: 60,
    })

    expect(transfers).toBe(0)

    /* Positive control: "released over nothing" and "the release does nothing"
       are the same observation until a release over something is shown to work.
       This one lands on Reviewers and must transfer. */
    const destination = view.getByRole("region", { name: "Reviewers" })
    const elementFromPoint = document.elementFromPoint
    document.elementFromPoint = () => destination
    try {
      fireEvent.pointerDown(card, {
        pointerId: 12,
        button: 0,
        clientX: 100,
        clientY: 100,
      })
      fireEvent.pointerMove(window, { pointerId: 12, clientX: 130, clientY: 130 })
      fireEvent.pointerUp(window, { pointerId: 12, clientX: 140, clientY: 140 })
    } finally {
      document.elementFromPoint = elementFromPoint
    }

    expect(transfers).toBe(1)
    expect(view.queryByRole("status", { name: "Moving fix-login" })).toBeNull()
    expect(card.classList.contains("session-card--dragging")).toBe(false)
  })

  test("keeps local attachment windows aligned with app and user visibility", async () => {
    const attachments: string[] = []
    const detaches: string[] = []
    let archives = 0
    let subscriptions = 0
    let unsubscriptions = 0
    let publishVisibility: (visible: boolean) => void = () => {}
    const mainWindowVisibility: MainWindowVisibilityPort = {
      subscribe: async (listener) => {
        subscriptions += 1
        publishVisibility = listener
        return () => {
          unsubscriptions += 1
        }
      },
      getVisible: async () => true,
    }
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 16,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                { id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" },
                { id: "review-checkout", attachmentId: "attachment-review-checkout", lifecycle: "alive" },
              ],
            },
          ],
        },
      },
      {
        archiveSession: async (sessionId) => {
          archives += 1
          return {
            id: sessionId,
            attachmentId: `attachment-${sessionId}`,
            contextId: "workers",
            archived: true,
          }
        },
        attachment: {
          attach: async ({ attachmentId }) => {
            attachments.push(attachmentId)
          },
          write: async () => undefined,
          resize: async () => undefined,
          detach: async (attachmentId) => {
            detaches.push(attachmentId)
          },
        },
      },
    )
    const view = render(
      <TendApp
        client={client}
        mainWindowVisibility={mainWindowVisibility}
      />,
    )

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    fireEvent.click(
      view.getByRole("button", { name: "Open session review-checkout" }),
    )

    await waitFor(() => expect(attachments).toEqual([
      "attachment-fix-login",
      "attachment-review-checkout",
    ]))
    expect(view.getByRole("dialog", { name: "Session fix-login" })).toBeTruthy()
    expect(view.getByRole("dialog", { name: "Session review-checkout" })).toBeTruthy()
    expect(view.getByRole("heading", { name: "Workers / fix-login" })).toBeTruthy()

    const windowActions = Array.from(
      view
        .getByRole("dialog", { name: "Session fix-login" })
        .querySelectorAll<HTMLButtonElement>(".session-window__actions button"),
    )
    expect(windowActions.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Return to canvas from fix-login",
      "Maximize fix-login",
      "Close fix-login window; the session keeps running",
    ])
    expect(
      windowActions.map((button) =>
        button.querySelector("svg")?.getAttribute("class"),
      ),
    ).toEqual([
      expect.stringContaining("lucide-minus"),
      expect.stringContaining("lucide-maximize-2"),
      expect.stringContaining("lucide-x"),
    ])

    await waitFor(() => expect(subscriptions).toBe(1))
    act(() => publishVisibility(false))
    await waitFor(() =>
      expect(detaches).toEqual([
        "attachment-fix-login",
        "attachment-review-checkout",
      ]),
    )

    fireEvent.click(
      view.getByRole("button", { name: "Return to canvas from fix-login" }),
    )
    expect(view.queryByRole("dialog", { name: "Session fix-login" })).toBeNull()

    act(() => publishVisibility(true))
    await waitFor(() =>
      expect(attachments).toEqual([
        "attachment-fix-login",
        "attachment-review-checkout",
        "attachment-review-checkout",
      ]),
    )

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    expect(view.getByRole("dialog", { name: "Session fix-login" })).toBeTruthy()
    await waitFor(() =>
      expect(attachments).toEqual([
        "attachment-fix-login",
        "attachment-review-checkout",
        "attachment-review-checkout",
        "attachment-fix-login",
      ]),
    )

    fireEvent.click(
      view.getByRole("button", {
        name: "Close fix-login window; the session keeps running",
      }),
    )
    await waitFor(() =>
      expect(detaches).toEqual([
        "attachment-fix-login",
        "attachment-review-checkout",
        "attachment-fix-login",
      ]),
    )
    expect(view.queryByRole("dialog", { name: "Session fix-login" })).toBeNull()
    expect(view.getByRole("dialog", { name: "Session review-checkout" })).toBeTruthy()
    expect(archives).toBe(0)
    view.unmount()
    expect(unsubscriptions).toBe(1)
  })

  test("updates an open session window when its canvas context changes", async () => {
    const initialState: TendClientState = {
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
          {
            id: "reviewers",
            title: "Reviewers",
            availability: "active",
            sessions: [],
          },
        ],
      },
    }
    const { client, publishSnapshot } =
      createSnapshotPublishingClient(initialState)
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    await waitFor(() =>
      expect(view.getByRole("heading", { name: "Workers / fix-login" })).toBeTruthy(),
    )

    act(() => {
      publishSnapshot({
        revision: 2,
        contexts: [
          { ...initialState.snapshot!.contexts[0]!, sessions: [] },
          {
            ...initialState.snapshot!.contexts[1]!,
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      })
    })

    expect(view.getByRole("heading", { name: "Reviewers / fix-login" })).toBeTruthy()
  })

  test("clamps pointer movement of a session window to the canvas bounds", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      },
    })

    const view = render(<TendApp client={client} />)
    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    await act(async () => {
      await Promise.resolve()
    })
    const sessionWindow = view.getByRole("dialog", {
      name: "Session fix-login",
    })
    const width = Number.parseInt(sessionWindow.style.width, 10)
    const height = Number.parseInt(sessionWindow.style.height, 10)

    const bar = sessionWindow.querySelector<HTMLElement>(
      ".session-window__bar",
    )!
    fireEvent.pointerDown(bar, {
      pointerId: 31,
      button: 0,
      clientX: 450,
      clientY: 150,
    })
    fireEvent.pointerMove(window, {
      pointerId: 31,
      clientX: -1_000,
      clientY: -1_000,
    })
    expect(sessionWindow.style.left).toBe("12px")
    expect(sessionWindow.style.top).toBe("68px")

    fireEvent.pointerMove(window, {
      pointerId: 31,
      clientX: 2_000,
      clientY: 2_000,
    })
    expect(sessionWindow.style.left).toBe(`${window.innerWidth - width - 12}px`)
    expect(sessionWindow.style.top).toBe(`${window.innerHeight - height - 12}px`)
    fireEvent.pointerUp(window, { pointerId: 31 })
    fireEvent.pointerMove(window, {
      pointerId: 31,
      clientX: -1_000,
      clientY: -1_000,
    })
    expect(sessionWindow.style.left).toBe(`${window.innerWidth - width - 12}px`)
  })

  test("renames a session without changing its stable identity or open window", async () => {
    const initialState: TendClientState = {
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      },
    }
    const renames: unknown[] = []
    const { client, publishSnapshot } = createSnapshotPublishingClient(
      initialState,
      {
        setSessionDisplayName: async (sessionId, displayName) => {
          renames.push({ sessionId, displayName })
          return {
            id: sessionId,
            ...(displayName === null ? {} : { displayName }),
            attachmentId: "attachment-fix-login",
            contextId: "workers",
            archived: false,
            lifecycle: "alive",
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    expect(view.getByRole("heading", { name: "Workers / fix-login" })).toBeTruthy()
    fireEvent.click(view.getByRole("button", { name: "Rename session fix-login" }))
    const displayNameInput = view.getByRole("textbox", {
      name: "Session display name",
    }) as HTMLInputElement
    fireEvent.input(displayNameInput, {
      target: { value: "Review session metadata" },
    })
    expect(displayNameInput.value).toBe("Review session metadata")
    fireEvent.click(view.getByRole("button", { name: "Save session display name" }))

    await waitFor(() =>
      expect(renames).toEqual([
        {
          sessionId: "fix-login",
          displayName: "Review session metadata",
        },
      ]),
    )
    expect(view.queryByText("Saved, syncing…")).toBeNull()
    act(() => {
      publishSnapshot({
        revision: 2,
        contexts: [
          {
            ...initialState.snapshot!.contexts[0]!,
            sessions: [
              {
                id: "fix-login",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      })
    })

    expect(view.queryByText("Saved, syncing…")).toBeNull()
    expect(view.getByRole("heading", { name: "Workers / fix-login" })).toBeTruthy()
    act(() => {
      publishSnapshot({
        revision: 3,
        contexts: [
          {
            ...initialState.snapshot!.contexts[0]!,
            sessions: [
              {
                id: "fix-login",
                displayName: "Agent-authored follow-up",
                attachmentId: "attachment-fix-login",
                lifecycle: "alive",
              },
            ],
          },
        ],
      })
    })

    expect(view.getAllByText("Agent-authored follow-up")).toHaveLength(2)
    // A named session no longer prints its raw id, so the stable identity is
    // asserted through the card's data attribute. A precise selector, not a
    // text match: card and ref-chip text collide and turn findByText into a
    // multi-minute retry.
    expect(
      view.container.querySelectorAll('.session-card[data-session-id="fix-login"]'),
    ).toHaveLength(1)
    expect(
      view.getByRole("heading", {
        name: "Workers / Agent-authored follow-up",
      }),
    ).toBeTruthy()
    expect(
      view.getByRole("dialog", {
        name: "Session Agent-authored follow-up",
      }),
    ).toBeTruthy()
  })

  test("maximizes locally and closes an attachment when its session leaves the canvas", async () => {
    const detaches: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 17,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
          ],
        },
      },
      {
        attachment: {
          attach: async () => undefined,
          write: async () => undefined,
          resize: async () => undefined,
          detach: async (attachmentId) => {
            detaches.push(attachmentId)
          },
        },
      },
    )
    const stylesheet = document.createElement("style")
    stylesheet.textContent = await readFile(
      new URL("./styles.css", import.meta.url),
      "utf8",
    )
    document.head.append(stylesheet)
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    const sessionWindow = view.getByRole("dialog", { name: "Session fix-login" })
    fireEvent.click(view.getByRole("button", { name: "Maximize fix-login" }))
    expect(sessionWindow.classList.contains("session-window--maximized")).toBe(true)
    const terminalPanel = sessionWindow.querySelector<HTMLElement>(".terminal-panel")!
    const terminalScreen = sessionWindow.querySelector<HTMLElement>(".terminal-panel__screen")!
    const xterm = document.createElement("div")
    xterm.className = "xterm"
    const viewport = document.createElement("div")
    viewport.className = "xterm-viewport"
    xterm.append(viewport)
    terminalScreen.append(xterm)
    const panelStyle = window.getComputedStyle(terminalPanel)
    const screenStyle = window.getComputedStyle(terminalScreen)
    const xtermStyle = window.getComputedStyle(xterm)
    const viewportStyle = window.getComputedStyle(viewport)
    expect(panelStyle.marginBottom).toBe("0px")
    expect(panelStyle.borderTopWidth).toBe("0px")
    expect(panelStyle.borderTopLeftRadius).toBe("0px")
    expect(screenStyle.paddingTop).toBe("0px")
    expect(screenStyle.paddingLeft).toBe("0px")
    expect(xtermStyle.paddingTop).toBe("8px")
    expect(xtermStyle.paddingLeft).toBe("8px")
    expect(xtermStyle.backgroundColor).toBe(screenStyle.backgroundColor)
    expect(viewportStyle.backgroundColor).toBe(screenStyle.backgroundColor)

    fireEvent.click(view.getByRole("button", { name: "Archive fix-login" }))
    await waitFor(() => expect(view.queryByRole("dialog", { name: "Session fix-login" })).toBeNull())
    await waitFor(() => expect(detaches).toEqual(["attachment-fix-login"]))
    stylesheet.remove()
  })

  test("closes and detaches a local window when its native attachment ends", async () => {
    let onEvent: ((event: import("./client").TendAttachmentEvent) => void) | undefined
    const detaches: string[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: {
          appearance: "light",
          contextsDirectory: "/Users/brian/.config/tend/contexts",
          repositoryPath: "/Users/brian/dev/project",
        },
        snapshot: {
          revision: 18,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [{ id: "fix-login", attachmentId: "attachment-fix-login", lifecycle: "alive" }],
            },
          ],
        },
      },
      {
        attachment: {
          attach: async (request) => {
            onEvent = request.onEvent
          },
          write: async () => undefined,
          resize: async () => undefined,
          detach: async (attachmentId) => {
            detaches.push(attachmentId)
          },
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session fix-login" }))
    expect(view.getByRole("dialog", { name: "Session fix-login" })).toBeTruthy()
    await act(async () => {
      onEvent?.({ kind: "closed" })
    })

    await waitFor(() => expect(view.queryByRole("dialog", { name: "Session fix-login" })).toBeNull())
    await waitFor(() => expect(detaches).toEqual(["attachment-fix-login"]))
    expect(view.getByText("fix-login")).toBeTruthy()
  })
})


const keyboardTestSettings = {
  appearance: "light" as const,
  contextsDirectory: "/Users/brian/.config/tend/contexts",
  repositoryPath: "/Users/brian/dev/project",
}

const keyboardTestSnapshot: TendCanvasSnapshot = {
  revision: 1,
  contexts: [
    {
      id: "workers",
      title: "Workers",
      availability: "active",
      sessions: [
        { id: "alpha", attachmentId: "attachment-alpha", lifecycle: "alive" },
      ],
    },
    {
      id: "reviewers",
      title: "Reviewers",
      availability: "active",
      sessions: [
        { id: "beta", attachmentId: "attachment-beta", lifecycle: "alive" },
      ],
    },
    {
      id: "broken",
      title: "Broken",
      availability: "unavailable",
      sessions: [],
    },
  ],
}

describe("Tend keyboard and focus layer", () => {
  test("closes Settings with Escape and returns focus to its trigger", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    const settingsButton = view.getByRole("button", { name: "Settings" })
    settingsButton.focus()
    fireEvent.click(settingsButton)
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()
    expect(
      document.activeElement instanceof HTMLInputElement &&
        document.activeElement.name === "appearance",
    ).toBe(true)

    // Escape reads as Done, so it flushes any uncommitted edit before closing.
    fireEvent.keyDown(window, { key: "Escape" })
    await act(async () => {})

    expect(view.queryByRole("dialog", { name: "Settings" })).toBeNull()
    expect(document.activeElement).toBe(settingsButton)
  })

  test("closes the archived sessions drawer with Escape", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Archived sessions" }))
    await waitFor(() =>
      expect(
        view.getByRole("dialog", { name: "Archived sessions" }),
      ).toBeTruthy(),
    )

    fireEvent.keyDown(window, { key: "Escape" })

    expect(
      view.queryByRole("dialog", { name: "Archived sessions" }),
    ).toBeNull()
  })


  // Drag-and-drop is the only way to move a session between contexts; the
  // redundant per-card move menu is gone.
  test("offers no move control on a session card", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    expect(
      view.queryByRole("button", { name: "Move alpha to another context" }),
    ).toBeNull()
    expect(view.queryByRole("menu", { name: "Move alpha to" })).toBeNull()
  })

  test("minimizes the topmost session window with Escape", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session alpha" }))
    expect(view.getByRole("dialog", { name: "Session alpha" })).toBeTruthy()

    fireEvent.keyDown(window, { key: "Escape" })

    await waitFor(() =>
      expect(view.queryByRole("dialog", { name: "Session alpha" })).toBeNull(),
    )
    // The session keeps running on the canvas; only the window minimizes.
    expect(
      view.getByRole("button", { name: "Open session alpha" }),
    ).toBeTruthy()
  })

  test("moves and resizes a focused session window with arrow keys", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session alpha" }))
    const windowSection = view.getByRole("dialog", { name: "Session alpha" })
    const frame = view.getByRole("group", { name: /Window frame for alpha/ })
    frame.focus()

    const startLeft = Number.parseInt(windowSection.style.left, 10)
    const startWidth = Number.parseInt(windowSection.style.width, 10)
    const startHeight = Number.parseInt(windowSection.style.height, 10)
    fireEvent.keyDown(frame, { key: "ArrowRight" })
    expect(Number.parseInt(windowSection.style.left, 10)).toBe(startLeft + 16)
    fireEvent.keyDown(frame, { key: "ArrowDown", shiftKey: true })
    expect(Number.parseInt(windowSection.style.height, 10)).toBe(
      startHeight + 16,
    )
    fireEvent.keyDown(frame, { key: "ArrowRight", shiftKey: true })
    // Growth clamps at the viewport edge once the moved window nears it.
    expect(Number.parseInt(windowSection.style.width, 10)).toBe(
      Math.min(startWidth + 16, window.innerWidth - (startLeft + 16) - 12),
    )
    fireEvent.keyDown(frame, { key: "ArrowLeft", shiftKey: true })
    expect(Number.parseInt(windowSection.style.width, 10)).toBe(
      Math.min(startWidth + 16, window.innerWidth - (startLeft + 16) - 12) - 16,
    )
  })

  test("focuses the canvas search with Cmd+K and opens Settings with Cmd+,", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: keyboardTestSettings,
      snapshot: keyboardTestSnapshot,
    })
    const view = render(<TendApp client={client} />)

    fireEvent.keyDown(window, { key: "k", metaKey: true })
    expect(document.activeElement).toBe(
      view.getByRole("searchbox", { name: "Search canvas" }),
    )

    fireEvent.keyDown(window, { key: ",", metaKey: true })
    expect(view.getByRole("dialog", { name: "Settings" })).toBeTruthy()
  })
})

describe("Tend context transport badge", () => {
  test("prints the ssh execution target beside the session count", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            execution: { kind: "ssh", host: "devbox" },
            sessions: [
              { id: "medic-1", attachmentId: "attachment-medic-1", lifecycle: "alive" },
              { id: "medic-2", attachmentId: "attachment-medic-2", lifecycle: "alive" },
            ],
          },
          {
            id: "local",
            title: "Local",
            availability: "active",
            sessions: [
              { id: "builder", attachmentId: "attachment-builder", lifecycle: "alive" },
            ],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByText("2 sessions · devbox over ssh")).toBeTruthy()
    expect(view.getByText("1 session").textContent).not.toContain("over ssh")
  })

  test("prints a remote home's host in the transport badge slot", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "pr-medics",
            title: "PR Medics",
            availability: "active",
            home: "ssh:devbox",
            // Both present: the load-bearing home wins over the cosmetic badge.
            execution: { kind: "ssh", host: "stale-host" },
            sessions: [
              { id: "medic-1", attachmentId: "attachment-medic-1", lifecycle: "alive" },
            ],
          },
        ],
      },
      homes: [{ id: "ssh:devbox", host: "devbox", status: "connected" }],
    })
    const view = render(<TendApp client={client} />)

    expect(view.getByText("1 session · devbox over ssh")).toBeTruthy()
  })

})

describe("Tend context margin notes", () => {
  test("handwrites the authored status as a tone-mapped margin note", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: {
        appearance: "light",
        contextsDirectory: "/Users/brian/.config/tend/contexts",
        repositoryPath: "/Users/brian/dev/project",
      },
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            sessions: [],
            presentation: {
              revision: 1,
              status: { text: "both waiting on CI", tone: "warning" },
              text: [],
              actions: [],
            },
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    const note = view.getByText("both waiting on CI")
    expect(note.className).toContain("context-region__margin-note")
    expect(note.className).toContain("context-region__margin-note--warning")
    expect(note.closest("header")).toBeTruthy()
  })
})

describe("Tend unreachable remote home", () => {
  const unreachableSettings = {
    appearance: "light" as const,
    contextsDirectory: "/Users/brian/.config/tend/contexts",
    repositoryPath: "/Users/brian/dev/project",
  }

  test("stamps an unreachable context and quiets its actions", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: unreachableSettings,
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "ci-medics",
            title: "CI Medics",
            availability: "active",
            home: "ssh:ci-box",
            unreachable: true,
            presentation: {
              revision: 1,
              text: [],
              actions: [{ id: "review-next", label: "Review next" }],
            },
            sessions: [
              {
                id: "medic-150",
                attachmentId: "ci-box-medic-150",
                lifecycle: "alive",
                activity: "requires-attention",
              },
            ],
          },
        ],
      },
      homes: [
        {
          id: "ssh:ci-box",
          host: "ci-box",
          status: "unreachable",
          issue: {
            code: "home-daemon-unreachable",
            message: "Tend could not reach this home’s daemon. Retry to reconnect.",
          },
        },
      ],
    })
    const view = render(<TendApp client={client} />)

    // The hand-voice stamp lives in the session-state stamp family.
    const stamp = view.getByText("unreachable")
    expect(stamp.className).toContain("session-card__state--unreachable")
    // Last-known session state still lists.
    expect(view.getByText("needs you")).toBeTruthy()
    // Every mutating action is disabled: session actions and presentation.
    expect(
      (view.getByRole("button", { name: "Rename session medic-150" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect(
      (view.getByRole("button", { name: "Archive medic-150" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect(
      (view.getByRole("button", { name: "Review next" }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  test("handwrites a while-you-were-away note for reconnect attention", () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: unreachableSettings,
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "ci-medics",
            title: "CI Medics",
            availability: "active",
            home: "ssh:ci-box",
            attentionWhileAway: ["medic-150"],
            sessions: [
              {
                id: "medic-150",
                attachmentId: "ci-box-medic-150",
                lifecycle: "alive",
                activity: "requires-attention",
              },
            ],
          },
        ],
      },
      homes: [{ id: "ssh:ci-box", host: "ci-box", status: "connected" }],
    })
    const view = render(<TendApp client={client} />)

    const note = view.getByText("while you were away")
    expect(note.className).toContain("context-region__margin-note")
    expect(note.closest("header")).toBeTruthy()
    // The existing attention affordance still renders on the session.
    expect(view.getByText("needs you")).toBeTruthy()
  })
})

describe("Tend session reply", () => {
  const replyState = (): TendClientState => ({
    status: "ready",
    settings: {
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
    },
    snapshot: {
      revision: 1,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            {
              id: "fix-login",
              attachmentId: "attachment-fix-login",
              lifecycle: "alive",
            },
          ],
        },
      ],
    },
  })

  test("sends one line into the session without opening its window", async () => {
    const sent: unknown[] = []
    const client = createFakeTendClient(replyState(), {
      sendSessionInput: async (sessionId, input) => {
        sent.push({ sessionId, input })
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Message agent in fix-login" }),
    )
    const input = view.getByRole("textbox", {
      name: "Message for fix-login",
    }) as HTMLInputElement
    fireEvent.input(input, { target: { value: "Please rerun the tests." } })
    expect(input.value).toBe("Please rerun the tests.")
    fireEvent.click(
      view.getByRole("button", { name: "Send message to fix-login" }),
    )

    await waitFor(() =>
      expect(sent).toEqual([
        { sessionId: "fix-login", input: "Please rerun the tests." },
      ]),
    )
    await waitFor(() =>
      expect(
        view.queryByRole("textbox", { name: "Message for fix-login" }),
      ).toBeNull(),
    )
    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("cancels composing with Escape and keeps the session row", () => {
    const client = createFakeTendClient(replyState())
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Message agent in fix-login" }),
    )
    const input = view.getByRole("textbox", {
      name: "Message for fix-login",
    }) as HTMLInputElement
    fireEvent.input(input, { target: { value: "half-typed" } })
    fireEvent.keyDown(input, { key: "Escape" })

    expect(
      view.queryByRole("textbox", { name: "Message for fix-login" }),
    ).toBeNull()
    expect(
      view.getByRole("button", { name: "Open session fix-login" }),
    ).toBeTruthy()
  })

  test("keeps the message and reports when the session cannot accept input", async () => {
    const client = createFakeTendClient(replyState(), {
      sendSessionInput: async () => {
        throw new TendMutationError(
          "program-input-failed",
          "The session could not receive this action. Retry to try again.",
        )
      },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(
      view.getByRole("button", { name: "Message agent in fix-login" }),
    )
    const input = view.getByRole("textbox", {
      name: "Message for fix-login",
    }) as HTMLInputElement
    fireEvent.input(input, { target: { value: "Please continue." } })
    fireEvent.click(
      view.getByRole("button", { name: "Send message to fix-login" }),
    )

    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "could not receive this action",
      ),
    )
    expect(
      (view.getByRole("textbox", {
        name: "Message for fix-login",
      }) as HTMLInputElement).value,
    ).toBe("Please continue.")
  })
})

// The board is experimental and opt-in, so every test that expects a board
// surface has to say the flag is on — an ordinary settings file has no board.
const boardChipSettings = {
  appearance: "light" as const,
  contextsDirectory: "/Users/brian/.config/tend/contexts",
  repositoryPath: "/Users/brian/dev/project",
  boardEnabled: true,
}

// A board is one canvas; its `label` is the only part of a drawing the DOM can
// be asked about, so that is what these tests read the board's identity from.
const boardView = (
  sessionId: string,
  revision: number,
): TendArtifactView => ({
  sessionId,
  artifactId: "board",
  title: "Board",
  lifecycle: "active",
  revision,
  updatedAt: "2026-07-17T09:00:00.000Z",
  document: {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "getting the suite green",
          elements: [
            { kind: "text", x: 20, y: 20, text: "bisect first", size: 18 },
          ],
        },
      },
    ],
    data: {},
  },
})

const boardSummaryFor = (
  revision: number,
  lifecycle: "active" | "archived" = "active",
) => ({
  artifactId: "board",
  title: "Board",
  lifecycle,
  revision,
  updatedAt: "2026-07-17T09:00:00.000Z",
})

describe("Tend session board chip", () => {
  test("shows the board chip only for sessions keeping an active board artifact", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "with-board",
                  attachmentId: "attachment-with",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(1)],
                },
                {
                  id: "archived-board",
                  attachmentId: "attachment-archived",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(1, "archived")],
                },
                {
                  id: "no-board",
                  attachmentId: "attachment-none",
                  lifecycle: "alive",
                },
              ],
            },
          ],
        },
      },
      { inspectArtifacts: async () => [boardView("with-board", 1)] },
    )
    const view = render(<TendApp client={client} />)

    expect(
      view.getByRole("button", { name: "Open board for with-board" }),
    ).toBeTruthy()
    expect(
      view.queryByRole("button", { name: /Open board for archived-board/ }),
    ).toBeNull()
    expect(
      view.queryByRole("button", { name: /Open board for no-board/ }),
    ).toBeNull()
    // Flush the lazy board fetch so its state update lands inside act().
    await act(async () => {})
  })

  test("opens the session's own window with the board already showing", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "agent-a",
                  attachmentId: "attachment-a",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(2)],
                },
              ],
            },
          ],
        },
      },
      { inspectArtifacts: async () => [boardView("agent-a", 2)] },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open board for agent-a" }))

    // No second surface: the board arrives beside its session, in a window wide
    // enough to hold it, with the document the chip's own fetch already paid for.
    expect(view.queryByRole("dialog", { name: /Artifacts for/ })).toBeNull()
    const sessionWindow = await view.findByRole("dialog", {
      name: "Session agent-a",
    })
    expect(
      Number.parseInt(sessionWindow.style.width, 10),
    ).toBeGreaterThanOrEqual(740)
    expect(await view.findByText("getting the suite green")).toBeTruthy()
  })

  /* The board no longer calls. A drawing has no `ask` for the UI to read, and
     an agent that needs the user says so through the agent-status channel it
     already has — so the chip is a quiet way in and nothing else, however fresh
     the board behind it is. */
  test("the board chip never calls, however recently the board was written", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "agent-a",
                  attachmentId: "attachment-a",
                  lifecycle: "alive",
                  activity: "requires-attention",
                  artifacts: [boardSummaryFor(6)],
                },
              ],
            },
          ],
        },
      },
      { inspectArtifacts: async () => [boardView("agent-a", 6)] },
    )
    const view = render(<TendApp client={client} />)

    // The lazy board fetch resolves; the chip stays exactly as it was.
    await act(async () => {})
    const chip = view.getByRole("button", { name: "Open board for agent-a" })
    expect(chip.className).not.toContain("board-chip--call")
    expect(
      view.queryByRole("button", { name: /Open board for agent-a, needs you/ }),
    ).toBeNull()
  })

  test("a board opened from the chip answers on the session's own rail", async () => {
    const interactions: { sessionId: string; actionId: string }[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "agent-a",
                  attachmentId: "attachment-a",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(6)],
                },
              ],
            },
          ],
        },
      },
      {
        inspectArtifacts: async () => [
          {
            ...boardView("agent-a", 6),
            document: {
              version: 1,
              rootComponentId: "root",
              components: [
                { id: "root", type: "stack", children: ["ship"] },
                {
                  id: "ship",
                  type: "button",
                  properties: { label: "Ship it", actionId: "ship" },
                },
              ],
              data: {},
            },
          },
        ],
        dispatchArtifactInteraction: async (sessionId, interaction) => {
          interactions.push({ sessionId, actionId: interaction.actionId })
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open board for agent-a" }))
    const sessionWindow = await view.findByRole("dialog", {
      name: "Session agent-a",
    })
    // Same document the chip's fetch already paid for — no second request.
    const board = await waitFor(() => {
      const found = sessionWindow.querySelector(".session-window__board")
      if (found === null) throw new Error("board sidebar not revealed")
      return found as HTMLElement
    })

    fireEvent.click(within(board).getByRole("button", { name: "Ship it" }))
    await waitFor(() =>
      expect(interactions).toEqual([{ sessionId: "agent-a", actionId: "ship" }]),
    )
  })
  test("fetches a board document once per revision and refetches only on change", async () => {
    const inspected: string[] = []
    const snapshotAt = (boardRevision: number): TendCanvasSnapshot => ({
      revision: boardRevision,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            {
              id: "agent-a",
              attachmentId: "attachment-a",
              lifecycle: "alive",
              artifacts: [boardSummaryFor(boardRevision)],
            },
          ],
        },
      ],
    })
    const { client, publishSnapshot } = createSnapshotPublishingClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: snapshotAt(1),
      },
      {
        inspectArtifacts: async (sessionId) => {
          inspected.push(sessionId)
          return [boardView("agent-a", 1)]
        },
      },
    )
    const view = render(<TendApp client={client} />)

    await waitFor(() => expect(inspected).toEqual(["agent-a"]))
    // Re-publishing the same board revision must not refetch the document.
    act(() => publishSnapshot(snapshotAt(1)))
    await waitFor(() =>
      expect(view.getByRole("region", { name: "Workers" })).toBeTruthy(),
    )
    expect(inspected).toEqual(["agent-a"])
    // A new board revision invalidates the cache and refetches exactly once.
    act(() => publishSnapshot(snapshotAt(2)))
    await waitFor(() => expect(inspected).toEqual(["agent-a", "agent-a"]))
  })
})

// A context board draws like any other; `withAction` adds the typed control it
// uses when it wants an answer code can read.
const contextBoardDocument = (withAction: boolean): TendArtifactDocument => ({
  version: 1 as const,
  rootComponentId: "root",
  components: [
    { id: "root", type: "stack", children: withAction ? ["c0", "c1"] : ["c0"] },
    {
      id: "c0",
      type: "canvas" as const,
      properties: {
        label: "triage the queue",
        elements: [{ kind: "text", x: 20, y: 20, text: "#141 first", size: 18 }],
      },
    },
    ...(withAction
      ? [
          {
            id: "c1",
            type: "button" as const,
            properties: { label: "Ship", actionId: "ship" },
          },
        ]
      : []),
  ],
  data: {},
})

describe("Tend context board chip", () => {
  test("shows the region chip only for contexts keeping a board and opens its document", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              board: { revision: 1, attention: false },
              sessions: [],
            },
            {
              id: "quiet",
              title: "Quiet",
              availability: "active",
              sessions: [],
            },
          ],
        },
      },
      {
        inspectContextBoard: async () => ({
          revision: 1,
          document: contextBoardDocument(false),
        }),
      },
    )
    const view = render(<TendApp client={client} />)

    expect(
      view.getByRole("button", { name: "Open board for Workers" }),
    ).toBeTruthy()
    expect(
      view.queryByRole("button", { name: /Open board for Quiet/ }),
    ).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Open board for Workers" }))
    await view.findByRole("dialog", { name: "Board · Workers" })
    expect(await view.findByText("triage the queue")).toBeTruthy()
  })

  test("pulses the region chip when the summary asks for attention and quiets it once engaged", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              board: { revision: 4, attention: true },
              sessions: [],
            },
          ],
        },
      },
      {
        inspectContextBoard: async () => ({
          revision: 4,
          document: contextBoardDocument(true),
        }),
      },
    )
    const view = render(<TendApp client={client} />)

    expect(
      view.getByRole("button", { name: /Open board for Workers/ }).className,
    ).toContain("board-chip--call")
    expect(
      view.getByRole("button", { name: "Open board for Workers, needs you" }),
    ).toBeTruthy()

    // Engaging with the context (opening its board surface) suppresses the call.
    fireEvent.click(view.getByRole("button", { name: /Open board for Workers/ }))
    await waitFor(() =>
      expect(
        view.getByRole("button", { name: /Open board for Workers/ }).className,
      ).not.toContain("board-chip--call"),
    )
  })

  test("routes a context board action through the context action rails, not the artifact path", async () => {
    const actions: Array<readonly [string, string]> = []
    const interactions: unknown[] = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardChipSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              board: { revision: 2, attention: true },
              sessions: [],
            },
          ],
        },
      },
      {
        inspectContextBoard: async () => ({
          revision: 2,
          document: contextBoardDocument(true),
        }),
        invokeContextAction: async (contextId, actionId) => {
          actions.push([contextId, actionId])
        },
        dispatchArtifactInteraction: async (_sessionId, interaction) => {
          interactions.push(interaction)
        },
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: /Open board for Workers/ }))
    const ship = await view.findByRole("button", { name: "Ship" })
    await act(async () => {
      fireEvent.click(ship)
    })

    expect(actions).toEqual([["workers", "ship"]])
    expect(interactions).toEqual([])
  })
})

describe("the question a context asks at its door", () => {
  const intakeDocument: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["c0", "c1"] },
      {
        id: "c0",
        type: "text-input",
        properties: {
          label: "which PR should this one review?",
          binding: "pr",
        },
      },
      {
        id: "c1",
        type: "button",
        properties: { label: "Ask the reviewers", actionId: "ask-reviewers" },
      },
    ],
    data: {},
  }

  const emptyIntakeDocument: TendArtifactDocument = {
    version: 1,
    rootComponentId: "root",
    components: [{ id: "root", type: "stack", children: [] }],
    data: {},
  }

  const stateWithIntake = (
    document: TendArtifactDocument | undefined,
  ): TendClientState => ({
    status: "ready",
    settings: {
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
    },
    snapshot: {
      revision: 21,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            {
              id: "fix-login",
              attachmentId: "attachment-fix-login",
              lifecycle: "alive",
            },
          ],
        },
        {
          id: "reviewers",
          title: "Reviewers",
          availability: "active",
          sessions: [],
          ...(document === undefined
            ? {}
            : { intake: { revision: 3, document } }),
        },
        {
          // Somewhere else entirely. This agent printing a line is what
          // republishes the canvas under an open door.
          id: "sweepers",
          title: "Sweepers",
          availability: "active",
          sessions: [
            {
              id: "clearing-branches",
              attachmentId: "attachment-sweeper",
              lifecycle: "alive",
              activity: "running",
            },
          ],
        },
      ],
    },
  })

  const dropOnReviewers = (view: ReturnType<typeof render>) => {
    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })
    fireEvent.pointerDown(card, {
      pointerId: 4,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 140, clientY: 140 })
    fireEvent.pointerEnter(destination, { pointerId: 4 })
    fireEvent.pointerUp(destination, {
      pointerId: 4,
      clientX: 150,
      clientY: 150,
    })
    fireEvent.pointerUp(window, { pointerId: 4 })
  }

  const clientAsking = (
    document: TendArtifactDocument | undefined,
    transfers: Array<{
      sessionId: string
      toContextId: string
      data?: Readonly<Record<string, unknown>>
    }>,
  ) =>
    createFakeTendClient(stateWithIntake(document), {
      transferSession: async (sessionId, toContextId, data) => {
        transfers.push({
          sessionId,
          toContextId,
          ...(data === undefined ? {} : { data }),
        })
        return {
          id: sessionId,
          attachmentId: "attachment-fix-login",
          contextId: toContextId,
          archived: false,
        }
      },
    })

  /**
   * The real canvas stream decodes every publish into a fresh object graph —
   * `decodeSnapshot` shares nothing with the snapshot before it — and the
   * canvas republishes whenever any agent anywhere prints a line, because
   * `activity` and `agentStatus` are part of the model's equality. The fake
   * client is *more* stable than the thing it stands in for: it reuses
   * untouched context objects by reference. So a panel that survives a fake
   * republish proves nothing. This harness round-trips through JSON, which is
   * what the decoder effectively does.
   */
  const republishing = (client: ReturnType<typeof clientAsking>) => {
    let published: TendCanvasSnapshot | undefined
    // useSyncExternalStore demands a stable reference, so the wrapped state is
    // rebuilt only when something it is derived from actually changed.
    let cachedFrom: unknown
    let cachedSnapshot: TendCanvasSnapshot | undefined
    let cached: TendClientState | undefined
    const listeners = new Set<() => void>()
    const port = {
      ...client,
      getState: () => {
        const base = client.getState()
        if (published === undefined) return base
        if (cached === undefined || cachedFrom !== base || cachedSnapshot !== published) {
          cachedFrom = base
          cachedSnapshot = published
          cached = { ...base, snapshot: published }
        }
        return cached
      },
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        const stop = client.subscribe(listener)
        return () => {
          listeners.delete(listener)
          stop()
        }
      },
    }
    return {
      port,
      // One unrelated agent goes quiet. Same canvas, same intake, new objects.
      tick: (edit?: (snapshot: TendCanvasSnapshot) => void) => {
        const current = published ?? client.getState().snapshot!
        // Same helper the fake and the publishing harness use, so all three
        // agree on what a publish costs. `edit` runs before the freeze, since a
        // test tailoring the next snapshot is standing in for the daemon.
        const edited = JSON.parse(
          JSON.stringify({
            ...current,
            revision: current.revision + 1,
            contexts: current.contexts.map((context) => ({
              ...context,
              sessions: context.sessions.map((session) =>
                session.id === "clearing-branches"
                  ? { ...session, activity: "idle" }
                  : session,
              ),
            })),
          }),
        ) as TendCanvasSnapshot
        edit?.(edited)
        const next = asProductionRepublishes(edited)
        published = next
        for (const listener of listeners) listener()
      },
    }
  }

  test("survives the canvas republishing under it while the user is typing", async () => {
    const transfers: Array<{
      sessionId: string
      toContextId: string
      data?: Readonly<Record<string, unknown>>
    }> = []
    const canvas = republishing(clientAsking(intakeDocument, transfers))
    const view = render(<TendApp client={canvas.port} />)

    dropOnReviewers(view)
    const panel = await view.findByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    fireEvent.input(within(panel).getByLabelText("which PR should this one review?"), {
      target: { value: "#479" },
    })

    // An agent in another context prints a line. Nothing about the door
    // changed, so the door must not move.
    await act(async () => canvas.tick())

    const standing = view.getByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    expect(
      (within(standing).getByLabelText("which PR should this one review?") as HTMLInputElement)
        .value,
    ).toBe("#479")

    fireEvent.click(
      within(standing).getByRole("button", {
        name: "Move fix-login to Reviewers",
      }),
    )
    await waitFor(() =>
      expect(transfers).toEqual([
        {
          sessionId: "fix-login",
          toContextId: "reviewers",
          data: { pr: "#479" },
        },
      ]),
    )
  })

  test("closes when the context genuinely replaces the question", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const canvas = republishing(clientAsking(intakeDocument, transfers))
    const view = render(<TendApp client={canvas.port} />)

    dropOnReviewers(view)
    await view.findByRole("dialog", { name: "Reviewers · on arrival" })

    // A new revision is a different question — the answers on screen were for
    // the old one, so the door closes rather than mislabelling them.
    await act(async () =>
      canvas.tick((snapshot) => {
        const reviewers = snapshot.contexts.find(
          (context) => context.id === "reviewers",
        ) as { intake?: { revision: number } }
        reviewers.intake = { ...reviewers.intake!, revision: 4 }
      }),
    )

    await waitFor(() =>
      expect(
        view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
      ).toBeNull(),
    )
    expect(transfers).toEqual([])
  })

  test("opens on the drop and issues no move until the user answers", async () => {
    const transfers: Array<{
      sessionId: string
      toContextId: string
      data?: Readonly<Record<string, unknown>>
    }> = []
    const view = render(<TendApp client={clientAsking(intakeDocument, transfers)} />)

    dropOnReviewers(view)

    const panel = await view.findByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    // Tend's print names the door; the context's own words ask the question.
    expect(within(panel).getByText("Reviewers · on arrival")).toBeTruthy()
    expect(
      within(panel).getByText("which PR should this one review?"),
    ).toBeTruthy()
    // Nothing moved: the card is still where the user picked it up.
    expect(transfers).toEqual([])
    expect(
      within(view.getByRole("region", { name: "Workers" })).getByText(
        "fix-login",
      ),
    ).toBeTruthy()

    fireEvent.input(
      within(panel).getByLabelText("which PR should this one review?"),
      { target: { value: "#479" } },
    )
    fireEvent.click(
      within(panel).getByRole("button", {
        name: "Move fix-login to Reviewers",
      }),
    )

    await waitFor(() =>
      expect(transfers).toEqual([
        {
          sessionId: "fix-login",
          toContextId: "reviewers",
          data: { pr: "#479" },
        },
      ]),
    )
    expect(
      view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
    ).toBeNull()
  })

  test("cancelling means nothing happened anywhere", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const view = render(<TendApp client={clientAsking(intakeDocument, transfers)} />)

    dropOnReviewers(view)
    const panel = await view.findByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    fireEvent.input(within(panel).getByLabelText("which PR should this one review?"), {
      target: { value: "#479" },
    })
    fireEvent.click(
      within(panel).getByRole("button", { name: "Cancel moving fix-login" }),
    )

    expect(
      view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
    ).toBeNull()
    expect(transfers).toEqual([])
    expect(
      within(view.getByRole("region", { name: "Workers" })).getByText(
        "fix-login",
      ),
    ).toBeTruthy()
  })

  test("escape closes the door the same way", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const view = render(<TendApp client={clientAsking(intakeDocument, transfers)} />)

    dropOnReviewers(view)
    await view.findByRole("dialog", { name: "Reviewers · on arrival" })
    fireEvent.keyDown(window, { key: "Escape" })

    expect(
      view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
    ).toBeNull()
    expect(transfers).toEqual([])
  })

  test("clicking away from the door is a cancel, not a move", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const view = render(<TendApp client={clientAsking(intakeDocument, transfers)} />)

    dropOnReviewers(view)
    const panel = await view.findByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    fireEvent.input(within(panel).getByLabelText("which PR should this one review?"), {
      target: { value: "#479" },
    })
    // The layer under the panel is what click-away lands on.
    fireEvent.pointerDown(view.container.querySelector(".intake-layer")!)

    expect(
      view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
    ).toBeNull()
    expect(transfers).toEqual([])
    expect(
      within(view.getByRole("region", { name: "Workers" })).getByText(
        "fix-login",
      ),
    ).toBeTruthy()
  })

  test("a context that asks nothing is moved into the way it always was", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const view = render(<TendApp client={clientAsking(undefined, transfers)} />)

    dropOnReviewers(view)

    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "fix-login", toContextId: "reviewers" },
      ]),
    )
    expect(
      view.queryByRole("dialog", { name: "Reviewers · on arrival" }),
    ).toBeNull()
  })

  test("an intake with no components asks nothing and never traps the move", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const view = render(
      <TendApp client={clientAsking(emptyIntakeDocument, transfers)} />,
    )

    dropOnReviewers(view)

    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "fix-login", toContextId: "reviewers" },
      ]),
    )
  })
})


/* The canvas has always said "Context update needs attention" and left the
   author to go looking. The detail is the sentence the failure itself produced,
   shown under Tend's own, so a broken context is fixable without opening a log.
   Tend's sentence stays first and stays Tend's — the detail is a quotation. */
test("a context failure shows the sentence that explains it, under Tend's own", () => {
  const client = createFakeTendClient({
    status: "ready",
    settings: {
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
    },
    snapshot: {
      revision: 3,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [],
          issue: {
            code: "context-reload-failed",
            message:
              "The latest context update could not be loaded. The last working version is still active.",
            detail: "commands[0].id is missing",
          },
        },
      ],
    },
  })

  const view = render(<TendApp client={client} />)

  expect(view.getByText("Context update needs attention")).toBeTruthy()
  expect(view.getByText("commands[0].id is missing")).toBeTruthy()
})

test("a context failure with nothing to add says only what Tend knows", () => {
  const client = createFakeTendClient({
    status: "ready",
    settings: {
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
    },
    snapshot: {
      revision: 3,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [],
          issue: {
            code: "context-reload-failed",
            message:
              "The latest context update could not be loaded. The last working version is still active.",
          },
        },
      ],
    },
  })

  const view = render(<TendApp client={client} />)

  expect(view.getByText("Context update needs attention")).toBeTruthy()
  expect(
    view.container.querySelector(".context-load-error__detail"),
  ).toBeNull()
})

/* Prop 2 behind its flag, and the flag rests off. A settings file that never
   mentions the board is the ordinary one, so these read the shell the way a
   fresh install leaves it: every board surface gone, every workflow surface
   untouched, and one checkbox that says what turning it on means. */
describe("Tend board flag", () => {
  const boardOffSettings = {
    appearance: "light" as const,
    contextsDirectory: "/Users/brian/.config/tend/contexts",
    repositoryPath: "/Users/brian/dev/project",
  }

  const runbookSummary = {
    artifactId: "runbook",
    title: "Runbook",
    lifecycle: "active" as const,
    revision: 3,
    updatedAt: "2026-07-17T09:00:00.000Z",
  }

  const runbookView: TendArtifactView = {
    sessionId: "agent-a",
    artifactId: "runbook",
    title: "Runbook",
    lifecycle: "active",
    revision: 3,
    updatedAt: "2026-07-17T09:00:00.000Z",
    document: {
      version: 1,
      rootComponentId: "root",
      components: [
        { id: "root", type: "stack", children: ["line"] },
        {
          id: "line",
          type: "button",
          properties: { label: "deploy after CI", actionId: "deploy" },
        },
      ],
      data: {},
    },
  }

  test("keeps the session card chip off, board summary or not", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardOffSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "with-board",
                  attachmentId: "attachment-with",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(1)],
                },
              ],
            },
          ],
        },
      },
      { inspectArtifacts: async () => [boardView("with-board", 1)] },
    )
    const view = render(<TendApp client={client} />)

    expect(
      view.queryByRole("button", { name: /Open board for with-board/ }),
    ).toBeNull()
    // The card itself is untouched: the session is still there to open.
    expect(view.getByText("with-board")).toBeTruthy()
    await act(async () => {})
  })

  test("shows a mixed session only what is not the board", async () => {
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardOffSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              sessions: [
                {
                  id: "agent-a",
                  attachmentId: "attachment-a",
                  lifecycle: "alive",
                  artifacts: [boardSummaryFor(2), runbookSummary],
                },
              ],
            },
          ],
        },
      },
      {
        inspectArtifacts: async () => [boardView("agent-a", 2), runbookView],
      },
    )
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Open session agent-a" }))
    const sessionWindow = await view.findByRole("dialog", {
      name: "Session agent-a",
    })
    fireEvent.click(
      within(sessionWindow).getByRole("button", {
        name: "Show the board for agent-a",
      }),
    )

    // The runbook still opens in the column; the board is not among the things
    // this session has written, so it gets no tab and no surface of its own.
    expect(await view.findByText("deploy after CI")).toBeTruthy()
    expect(view.queryByText("getting the suite green")).toBeNull()
    expect(
      within(sessionWindow).queryByRole("button", { name: "board" }),
    ).toBeNull()
  })

  test("hides the context region chip despite a context board", async () => {
    const client = createFakeTendClient({
      status: "ready",
      settings: boardOffSettings,
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "active",
            board: { revision: 4, attention: true },
            sessions: [],
          },
        ],
      },
    })
    const view = render(<TendApp client={client} />)

    expect(
      view.queryByRole("button", { name: /Open board for Workers/ }),
    ).toBeNull()
  })

  /* The flag has a control now, and it is the only place in the shell that
     admits the board exists while it is off — so the word the person reads
     there is part of the contract, not decoration. Load-bearing after it is
     ticked: the next autosave has to carry the choice back out again, or a
     stray blur writes the board off the moment it was turned on. */
  test("turns the board on from the dialog and carries it through the next autosave", async () => {
    const saves: NonNullable<TendClientState["settings"]>[] = []
    let state: TendClientState = {
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: boardOffSettings,
    }
    const listeners = new Set<() => void>()
    const client = {
      ...createFakeTendClient(state),
      getState: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      updateSettings: async (
        settings: NonNullable<TendClientState["settings"]>,
      ) => {
        saves.push(settings)
        state = { ...state, settings }
        for (const listener of listeners) listener()
      },
    }
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))
    const board = view.getByLabelText("Shared board (experimental)")
    // A settings file that never mentions the board opens the dialog unticked.
    expect((board as HTMLInputElement).checked).toBe(false)

    fireEvent.click(board)
    await act(async () => {})

    expect(saves).toHaveLength(1)
    expect(saves[0]).toEqual({
      appearance: "light",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
      boardEnabled: true,
    })
    expect(state.settings?.boardEnabled).toBe(true)

    // An unrelated autosave afterwards keeps the board on.
    fireEvent.click(view.getByRole("radio", { name: "Dark" }))
    await act(async () => {})

    expect(saves).toHaveLength(2)
    expect(saves[1]).toEqual({
      appearance: "dark",
      contextsDirectory: "/Users/brian/.config/tend/contexts",
      repositoryPath: "/Users/brian/dev/project",
      boardEnabled: true,
    })
  })

  /* The one settings file that already says `true` opens the dialog ticked —
     the control reports the flag rather than its own resting position. */
  test("shows the board's checkbox ticked when the board is on", async () => {
    const client = createFakeTendClient({
      status: "ready",
      snapshot: { revision: 1, contexts: [] },
      settings: { ...boardOffSettings, boardEnabled: true },
    })
    const view = render(<TendApp client={client} />)

    fireEvent.click(view.getByRole("button", { name: "Settings" }))

    expect(
      (view.getByLabelText("Shared board (experimental)") as HTMLInputElement)
        .checked,
    ).toBe(true)
  })

  test("leaves the door's question and the margin note alone", async () => {
    const transfers: Array<{ sessionId: string; toContextId: string }> = []
    const client = createFakeTendClient(
      {
        status: "ready",
        settings: boardOffSettings,
        snapshot: {
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              availability: "active",
              presentation: {
                revision: 1,
                status: { text: "both waiting on CI", tone: "warning" },
                text: [],
                actions: [],
              },
              sessions: [
                {
                  id: "fix-login",
                  attachmentId: "attachment-fix-login",
                  lifecycle: "alive",
                },
              ],
            },
            {
              id: "reviewers",
              title: "Reviewers",
              availability: "active",
              sessions: [],
              intake: {
                revision: 3,
                document: {
                  version: 1,
                  rootComponentId: "root",
                  components: [
                    { id: "root", type: "stack", children: ["c0"] },
                    {
                      id: "c0",
                      type: "button",
                      properties: {
                        label: "Ask the reviewers",
                        actionId: "ask-reviewers",
                      },
                    },
                  ],
                  data: {},
                },
              },
            },
          ],
        },
      },
      {
        transferSession: async (sessionId, toContextId) => {
          transfers.push({ sessionId, toContextId })
          return {
            id: sessionId,
            attachmentId: "attachment-fix-login",
            contextId: toContextId,
            archived: false,
          }
        },
      },
    )
    const view = render(<TendApp client={client} />)

    // The presentation strip is prop 1's, and stays.
    expect(view.getByText("both waiting on CI")).toBeTruthy()

    const card = view.getByText("fix-login").closest("article")!
    const destination = view.getByRole("region", { name: "Reviewers" })
    fireEvent.pointerDown(card, {
      pointerId: 4,
      button: 0,
      clientX: 100,
      clientY: 100,
    })
    fireEvent.pointerMove(window, { pointerId: 4, clientX: 140, clientY: 140 })
    fireEvent.pointerEnter(destination, { pointerId: 4 })
    fireEvent.pointerUp(destination, {
      pointerId: 4,
      clientX: 150,
      clientY: 150,
    })
    fireEvent.pointerUp(window, { pointerId: 4 })

    // The context still asks its question at the door, and nothing has moved
    // until it is answered.
    const door = await view.findByRole("dialog", {
      name: "Reviewers · on arrival",
    })
    expect(
      within(door).getByRole("button", { name: "Ask the reviewers" }),
    ).toBeTruthy()
    expect(transfers).toEqual([])

    fireEvent.click(
      within(door).getByRole("button", { name: "Move fix-login to Reviewers" }),
    )
    await waitFor(() =>
      expect(transfers).toEqual([
        { sessionId: "fix-login", toContextId: "reviewers" },
      ]),
    )
  })
})
