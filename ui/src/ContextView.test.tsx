import "./test-dom"

import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import type { TendCanvasSession, TendContextViewModule } from "./client"
import { ContextView } from "./ContextView"
import { Chip, SessionCard, TendViewProvider, useContextView, type TendViewRuntime } from "./tend-ui"

afterEach(cleanup)

const session: TendCanvasSession = {
  id: "s-1",
  attachmentId: "a-1",
  lifecycle: "alive",
  activity: "running",
}

const runtime: TendViewRuntime = {
  view: { name: "Workers", sessions: [session], boardEnabled: false },
  titleId: "context-title-0",
  availability: "active",
  unreachable: false,
  attentionWhileAway: [],
  dispatch: async () => undefined,
  hasBoard: false,
  boardCall: false,
  openBoard: () => undefined,
  retry: () => undefined,
  openSource: () => undefined,
  legacyActionMutation: () => undefined,
  invokeLegacyAction: () => undefined,
  session: {
    mutation: () => undefined,
    isDragging: () => false,
    actionsDisabled: false,
    onPointerDown: () => undefined,
    open: () => undefined,
    openBoard: () => undefined,
    archive: () => undefined,
    retryMutation: () => undefined,
    rename: async () => undefined,
    reply: async () => undefined,
    revive: async () => undefined,
  },
  artifact: () => undefined,
  interactWithArtifact: async () => undefined,
}

/* What the daemon's bundler produces is JavaScript this environment has no
   loader for, so the last step — blob URL, dynamic import — is the seam, and
   these stand in for its result. Everything before and after it is real. */
const module = (source: string): TendContextViewModule => ({
  fingerprint: "fp-1",
  source,
})

const laneView = () => {
  const { name, sessions } = useContextView()
  return (
    <div className="lanes">
      <h3>{name} lanes</h3>
      {sessions.map((entry) => (
        <SessionCard
          key={entry.id}
          session={entry}
          trailing={<Chip tone="positive">ready</Chip>}
        />
      ))}
    </div>
  )
}

const region = (
  children: React.ReactNode,
) => render(<TendViewProvider runtime={runtime}>{children}</TendViewProvider>)

test("a context with no view of its own gets the default rendering", () => {
  // The absent case is the whole canvas today, so it is the App suite that
  // pins it; here the point is only that ContextView is never even reached.
  const view = region(<>{undefined}</>)
  expect(view.container.querySelector(".lanes")).toBeNull()
})

test("a view that loads owns the region's interior", async () => {
  const view = region(
    <ContextView
      contextId="workers"
      contextName="Workers"
      descriptor={{ fingerprint: "fp-1" }}
      load={async () => module("ignored")}
      onOpenSource={() => undefined}
      importModule={async () => ({ default: laneView })}
    />,
  )

  // Until it arrives, the region is the default view rather than a blank card.
  expect(view.container.querySelector(".session-grid")).not.toBeNull()
  await waitFor(() => expect(view.getByText("Workers lanes")).not.toBeNull())
  expect(view.getByText("ready")).not.toBeNull()
  expect(view.container.querySelector(".context-load-error")).toBeNull()
})

test("a view that throws falls back to the default and says which job failed", async () => {
  const view = region(
    <ContextView
      contextId="workers"
      contextName="Workers"
      descriptor={{ fingerprint: "fp-1" }}
      load={async () => module("ignored")}
      onOpenSource={() => undefined}
      importModule={async () => ({
        default: () => {
          throw new Error("Cannot read properties of undefined (reading 'map')")
        },
      })}
    />,
  )

  await waitFor(() =>
    expect(
      view.container.querySelector(".context-load-error__detail"),
    ).not.toBeNull(),
  )
  expect(view.getByText("Context view could not be rendered")).not.toBeNull()
  expect(
    view.container.querySelector(".context-load-error__detail")?.textContent,
  ).toBe(
    "render: Cannot read properties of undefined (reading 'map')",
  )
  // The default view is standing behind it, so the sessions are still there.
  expect(view.container.querySelector(".session-grid")).not.toBeNull()
})

test("a view that would not build says so without ever being fetched", async () => {
  let fetches = 0
  const view = region(
    <ContextView
      contextId="workers"
      contextName="Workers"
      descriptor={{
        fingerprint: "fp-1",
        issue: 'No matching export in "tend/ui" for import "Handwritten"',
      }}
      load={async () => {
        fetches += 1
        return module("ignored")
      }}
      onOpenSource={() => undefined}
      importModule={async () => ({ default: laneView })}
    />,
  )

  await waitFor(() =>
    expect(
      view.container.querySelector(".context-load-error__detail"),
    ).not.toBeNull(),
  )
  expect(
    view.container.querySelector(".context-load-error__detail")?.textContent,
  ).toBe(
    'build: No matching export in "tend/ui" for import "Handwritten"',
  )
  expect(fetches).toBe(0)
  expect(view.container.querySelector(".session-grid")).not.toBeNull()
})

test("a fingerprint change swaps the view live", async () => {
  const byFingerprint: Record<string, () => React.ReactNode> = {
    "fp-1": () => <p className="lanes">first build</p>,
    "fp-2": () => <p className="lanes">second build</p>,
  }
  const render1 = (
    <ContextView
      contextId="workers"
      contextName="Workers"
      descriptor={{ fingerprint: "fp-1" }}
      load={async () => module("ignored")}
      onOpenSource={() => undefined}
      importModule={async () => ({ default: byFingerprint["fp-1"] })}
    />
  )
  const view = region(render1)
  await waitFor(() => expect(view.getByText("first build")).not.toBeNull())

  await act(async () => {
    view.rerender(
      <TendViewProvider runtime={runtime}>
        <ContextView
          contextId="workers"
          contextName="Workers"
          descriptor={{ fingerprint: "fp-2" }}
          load={async () => module("ignored")}
          onOpenSource={() => undefined}
          importModule={async () => ({ default: byFingerprint["fp-2"] })}
        />
      </TendViewProvider>,
    )
  })

  await waitFor(() => expect(view.getByText("second build")).not.toBeNull())
})

test("a view that default-exports something else is refused by name", async () => {
  const view = region(
    <ContextView
      contextId="workers"
      contextName="Workers"
      descriptor={{ fingerprint: "fp-1" }}
      load={async () => module("ignored")}
      onOpenSource={() => undefined}
      importModule={async () => ({ default: { not: "a component" } })}
    />,
  )

  await waitFor(() =>
    expect(
      view.container.querySelector(".context-load-error__detail"),
    ).not.toBeNull(),
  )
  expect(
    view.container.querySelector(".context-load-error__detail")?.textContent,
  ).toBe("load: tend.view.tsx must default-export a React component.")
})
