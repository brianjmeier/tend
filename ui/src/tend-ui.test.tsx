import "./test-dom"

import { cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, expect, test } from "bun:test"

import { CONTEXT_VIEW_MODULES } from "../../src/context-view-surface"
import type { TendCanvasSession } from "./client"
import * as TendUi from "./tend-ui"
import {
  AgentLine,
  Board,
  Chip,
  SessionCard,
  SessionList,
  TendViewProvider,
  useContextView,
  type TendViewRuntime,
} from "./tend-ui"

afterEach(cleanup)

const session = (
  overrides: Partial<TendCanvasSession> = {},
): TendCanvasSession => ({
  id: "s-1",
  attachmentId: "a-1",
  lifecycle: "alive",
  activity: "running",
  ...overrides,
})

const makeRuntime = (
  overrides: Partial<TendViewRuntime> = {},
): TendViewRuntime => ({
  view: {
    name: "Workers",
    sessions: [session()],
    boardEnabled: false,
  },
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
  ...overrides,
})

const inRegion = (runtime: TendViewRuntime, children: React.ReactNode) =>
  render(<TendViewProvider runtime={runtime}>{children}</TendViewProvider>)

test("the view surface names exactly the library's value exports", () => {
  // Exact, not a subset: a component added here and forgotten there is a
  // component no view can import, and the author meets that as a bundler error
  // in their own file rather than as anything Tend said.
  expect([...CONTEXT_VIEW_MODULES["tend/ui"]!].sort()).toEqual(
    Object.keys(TendUi).sort(),
  )
})

test("a custom view keeps the while-you-were-away note by placing AwayNote", () => {
  // Quiet while nothing flipped during an outage…
  const silent = inRegion(
    makeRuntime(),
    <header>
      <TendUi.AwayNote />
    </header>,
  )
  expect(silent.container.textContent).toBe("")
  cleanup()

  // …and the same critical margin note the default view prints once
  // something did. Without this export, replacing the default header would
  // silently lose the affordance.
  const speaking = inRegion(
    makeRuntime({ attentionWhileAway: ["s-1"] }),
    <header>
      <TendUi.AwayNote />
    </header>,
  )
  expect(speaking.getByText("while you were away").className).toContain(
    "context-region__margin-note--critical",
  )
})

test("a card the author arranged themselves still archives the session", () => {
  const archived: string[] = []
  const runtime = makeRuntime()
  const view = inRegion(
    { ...runtime, session: { ...runtime.session, archive: (s) => archived.push(s.id) } },
    <div className="author-layout">
      <SessionCard session={session()} trailing={<Chip tone="warning">ci</Chip>} />
    </div>,
  )

  // The author's own chip sits on the row beside what Tend says.
  expect(view.getByText("ci")).not.toBeNull()
  fireEvent.click(view.getByLabelText("Archive s-1"))
  expect(archived).toEqual(["s-1"])
})

test("the board renders nothing while the board is off", () => {
  const { container } = inRegion(
    makeRuntime({ hasBoard: true }),
    <Board />,
  )
  expect(container.querySelector(".board-chip")).toBeNull()
})

test("the board renders its chip once the board is on and the context drew one", () => {
  const runtime = makeRuntime({ hasBoard: true })
  const { container } = inRegion(
    { ...runtime, view: { ...runtime.view, boardEnabled: true } },
    <Board />,
  )
  expect(container.querySelector(".board-chip")).not.toBeNull()
})

test("the agent's line keeps the hand class wherever the author puts it", () => {
  const { container } = inRegion(
    makeRuntime(),
    <AgentLine session={session({ agentStatus: "rebasing onto main" })} />,
  )
  const line = container.querySelector(".session-card__agent-status")
  expect(line?.textContent).toBe("rebasing onto main")
})

test("a view that renders no card for a session simply does not show it", () => {
  const runtime = makeRuntime()
  const { container } = inRegion(
    {
      ...runtime,
      view: {
        ...runtime.view,
        sessions: [session(), session({ id: "s-2", attachmentId: "a-2" })],
      },
    },
    <SessionList>
      <SessionCard session={session()} />
    </SessionList>,
  )
  expect(container.querySelectorAll(".session-card").length).toBe(1)
})

test("the data a context published is what the view reads", () => {
  const runtime = makeRuntime()
  function Lanes() {
    const { data } = useContextView()
    const lanes = (data as { readonly lanes?: readonly string[] })?.lanes ?? []
    return <p>{lanes.join(" · ")}</p>
  }
  const view = inRegion(
    { ...runtime, view: { ...runtime.view, data: { lanes: ["one", "two"] } } },
    <Lanes />,
  )
  expect(view.getByText("one · two")).not.toBeNull()
})
