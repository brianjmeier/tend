import { Leaf } from "lucide-react"
import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"

import PrBabysittersView from "../../examples/contexts/pr-babysitters/tend.view"
import PrReviewersView from "../../examples/contexts/pr-reviewers/tend.view"
import ShellsView from "../../examples/contexts/shells/tend.view"
import WorkersView from "../../examples/contexts/workers/tend.view"
import type { TendCanvasContext } from "./client"
import {
  DefaultContextView,
  RegionFrame,
  RegionTitle,
  TendViewProvider,
  type RegionProps,
  type SessionAffordances,
} from "./tend-ui"
import "./styles.css"

const parameters = new URLSearchParams(window.location.search)
const empty = parameters.get("mode") === "empty"
document.documentElement.dataset.appearance =
  parameters.get("theme") === "dark" ? "dark" : "light"

const session = (
  id: string,
  displayName: string,
  contextDraw: unknown,
): TendCanvasContext["sessions"][number] => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: contextDraw, agent: null },
})

const pullRequests = [
  {
    number: 40,
    title: "Canvas base",
    url: "https://github.com/brianjmeier/michiadas/pull/40",
    state: "OPEN",
    headRefName: "canvas-base",
    baseRefName: "main",
    isCrossRepository: false,
    checks: { state: "passing" as const, failing: [] },
  },
  {
    number: 42,
    title: "Template views",
    url: "https://github.com/brianjmeier/michiadas/pull/42",
    state: "OPEN",
    headRefName: "template-views",
    baseRefName: "canvas-base",
    isCrossRepository: false,
    checks: { state: "failing" as const, failing: ["test"] },
  },
]

const contexts: Array<{
  context: TendCanvasContext
  View: ComponentType<RegionProps<any, any>>
}> = [
  {
    context: {
      id: "shells",
      title: "Shells",
      updatedRevision: 1,
      draw: null,
      view: null,
      pendingVersion: null,
      sessions: empty ? [] : [session("shell-1", "Shell", null)],
      frame: null,
    },
    View: ShellsView,
  },
  {
    context: {
      id: "workers",
      title: "Workers",
      updatedRevision: 1,
      draw: null,
      view: null,
      pendingVersion: null,
      sessions: empty
        ? []
        : [
            session("worker-15", "TEN-15 · Ship workers", {
              title: "working",
              chips: ["TEN-15", "Canvas"],
              tone: "active",
            }),
            session("worker-16", "TEN-16 · Ship planner", {
              title: "working",
              chips: ["TEN-16", "Canvas"],
              tone: "active",
            }),
          ],
      frame: null,
    },
    View: WorkersView,
  },
  {
    context: {
      id: "planner",
      title: "Planner",
      updatedRevision: 1,
      /* The planner ships no view: its loop draws the default components'
         own region shape and the default view renders it whole. */
      draw: empty
        ? { note: "No assigned tickets.", sections: [] }
        : {
            sections: [
              {
                label: "Canvas",
                items: [
                  {
                    key: "TEN-15",
                    title: "Ship workers",
                    chips: ["TEN-15"],
                    href: "https://linear.app/tend/issue/TEN-15",
                    sessionId: "plan-15",
                  },
                  {
                    key: "TEN-16",
                    title: "Ship planner",
                    chips: ["TEN-16"],
                    href: "https://linear.app/tend/issue/TEN-16",
                    action: {
                      label: "Plan",
                      name: "plan",
                      input: { identifier: "TEN-16" },
                    },
                  },
                ],
              },
              {
                label: "No project",
                items: [
                  {
                    key: "TEN-17",
                    title: "Polish templates",
                    chips: ["TEN-17"],
                    href: "https://linear.app/tend/issue/TEN-17",
                    action: {
                      label: "Plan",
                      name: "plan",
                      input: { identifier: "TEN-17" },
                    },
                  },
                ],
              },
            ],
          },
      view: null,
      pendingVersion: null,
      sessions: empty
        ? []
        : [session("plan-15", "TEN-15 · Ship workers", null)],
      frame: null,
    },
    View: DefaultContextView,
  },
  {
    context: {
      id: "pr-babysitters",
      title: "PR Babysitters",
      updatedRevision: 1,
      draw: { pullRequests: empty ? [] : pullRequests },
      view: null,
      pendingVersion: null,
      sessions: empty
        ? []
        : [
            session("babysitter-40", "#40 · Canvas base", {
              chips: ["#40"],
            }),
            session("babysitter-42", "#42 · Template views", {
              chips: ["#42", "CI failing", "test"],
              tone: "critical",
            }),
          ],
      frame: null,
    },
    View: PrBabysittersView,
  },
  {
    context: {
      id: "pr-reviewers",
      title: "PR Reviewers",
      updatedRevision: 1,
      draw: { pullRequests: empty ? [] : pullRequests },
      view: null,
      pendingVersion: null,
      sessions: empty
        ? []
        : [
            session("reviewer-40", "#40 · Canvas base", {
              title: "reviewing",
              chips: ["#40"],
            }),
            session("reviewer-42", "#42 · Template views", {
              title: "waiting",
              chips: ["#42", "CI failing", "test"],
              tone: "critical",
            }),
          ],
      frame: null,
    },
    View: PrReviewersView,
  },
]

const affordances: SessionAffordances = {
  takeOver: () => {},
  kill: () => {},
  revive: () => {},
  move: () => {},
  archive: () => {},
  rename: async () => {},
  messages: async (_session, afterRevision) => ({
    messages: [],
    nextRevision: afterRevision,
  }),
  send: async () => {},
  onPointerDown: () => {},
  isDragging: () => false,
  failureFor: () => undefined,
}

function TemplateRegion({
  context,
  View,
  index,
}: {
  context: TendCanvasContext
  View: ComponentType<RegionProps<any, any>>
  index: number
}) {
  const titleId = `template-context-${index}`
  return (
    <TendViewProvider
      runtime={{
        context,
        titleId,
        affordances,
        dispatch: () => new Promise(() => {}),
      }}
    >
      <section
        className={`context-region${index === contexts.length - 1 ? " context-region--wide" : ""}`}
        aria-labelledby={titleId}
        data-context-id={context.id}
      >
        <header className="context-region__header">
          <RegionTitle />
        </header>
        <RegionFrame />
        <div className="context-region__interior">
          <View
            draw={context.draw}
            sessions={context.sessions as RegionProps["sessions"]}
            frame={context.frame}
            dispatch={() => new Promise(() => {})}
          />
        </div>
      </section>
    </TendViewProvider>
  )
}

const root = document.querySelector("#root")
if (root === null) throw new Error("Tend template visual root is missing")

createRoot(root).render(
  <div className="tend-app">
    <header className="app-bar">
      <div className="brand" aria-label="Tend">
        <Leaf className="brand__mark" aria-hidden="true" />
        <span className="brand__name">Tend</span>
      </div>
    </header>
    <main className="canvas-scroll" aria-label="Tend canvas">
      <div className="context-canvas">
        {contexts.map((entry, index) => (
          <TemplateRegion key={entry.context.id} {...entry} index={index} />
        ))}
      </div>
    </main>
  </div>,
)
