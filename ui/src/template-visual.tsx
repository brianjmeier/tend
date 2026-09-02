import { Leaf } from "lucide-react"
import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"

import PrBabysittersView from "../../examples/contexts/pr-babysitters/tend.view"
import PrReviewersView from "../../examples/contexts/pr-reviewers/tend.view"
import ShellsView from "../../examples/contexts/shells/tend.view"
import type { TendBoardContext } from "./client"
import { noStage } from "./RegionView"
import {
  DefaultContextView,
  Disclosure,
  RegionFrame,
  RegionTitle,
  Section,
  SessionCard,
  SessionList,
  SessionRow,
  Stack,
  TendViewProvider,
  type RegionProps,
  type SessionAffordances,
} from "./tend-ui"
import "./styles.css"
import { installScreenMark } from "./screen"

installScreenMark()

const parameters = new URLSearchParams(window.location.search)
const empty = parameters.get("mode") === "empty"
document.documentElement.dataset.appearance =
  parameters.get("theme") === "light" ? "light" : "dark"

const session = (
  id: string,
  displayName: string,
  contextDraw: unknown,
  agentDraw: unknown = null,
): TendBoardContext["sessions"][number] => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: contextDraw, agent: agentDraw },
})

/* The Workers region demonstrates the fold at both scales: projects are
   sections that fold to their headers, and inside one, the frontline
   session's card is a deck holding its delegated workers — the same mark
   on the section's eyebrow and the card's edge. */
function WorkersProjectsView({ sessions }: RegionProps) {
  const [head, ...rest] = sessions
  if (head === undefined) return <SessionList />
  const inside = rest.slice(0, -1)
  const loose = rest.slice(-1)
  return (
    <Stack>
      <Section label="Board" count={1}>
        <Disclosure
          label={`the ${inside.length} workers inside ${head.displayName}`}
          count={inside.length}
          live={inside.some((worker) => worker.alive)}
          summary={<SessionCard session={head} />}
        >
          {inside.map((worker) => (
            <SessionRow key={worker.id} session={worker} actions="quiet" />
          ))}
        </Disclosure>
      </Section>
      {loose.length === 0 ? null : (
        <Section label="No project" count={loose.length}>
          {loose.map((worker) => (
            <SessionCard key={worker.id} session={worker} />
          ))}
        </Section>
      )}
    </Stack>
  )
}

const pullRequests = [
  {
    number: 40,
    title: "Board base",
    url: "https://github.com/brianjmeier/michiadas/pull/40",
    state: "OPEN",
    headRefName: "board-base",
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
    baseRefName: "board-base",
    isCrossRepository: false,
    checks: { state: "failing" as const, failing: ["test"] },
  },
  /* The tree is not linear: #43 forks off #40 beside #42, and each branch
     grows on — two stacks that share a base. */
  {
    number: 43,
    title: "Board drag",
    url: "https://github.com/brianjmeier/michiadas/pull/43",
    state: "OPEN",
    headRefName: "board-drag",
    baseRefName: "board-base",
    isCrossRepository: false,
    checks: { state: "passing" as const, failing: [] },
  },
  {
    number: 44,
    title: "Board drop",
    url: "https://github.com/brianjmeier/michiadas/pull/44",
    state: "OPEN",
    headRefName: "board-drop",
    baseRefName: "board-drag",
    isCrossRepository: false,
    checks: { state: "running" as const, failing: [] },
  },
  {
    number: 45,
    title: "Template polish",
    url: "https://github.com/brianjmeier/michiadas/pull/45",
    state: "OPEN",
    headRefName: "template-polish",
    baseRefName: "template-views",
    isCrossRepository: false,
    checks: { state: "passing" as const, failing: [] },
  },
]

const contexts: Array<{
  context: TendBoardContext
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
            session(
              "worker-15",
              "Checkout implementation",
              { key: "TEN-15", chips: ["TEN-15"], tone: "active" },
              { title: "reconciling the payment retry path" },
            ),
            session(
              "worker-16",
              "checkout-tests",
              null,
              { title: "rebasing onto main — tests green so far" },
            ),
            session(
              "worker-18",
              "checkout-perf",
              { chips: ["TEN-15"], tone: "active" },
              { title: "profiling the hot path" },
            ),
            {
              ...session("worker-17", "api-docs", null, {
                title: "ready for review",
              }),
              alive: false,
            },
          ],
      frame: null,
    },
    View: WorkersProjectsView,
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
                label: "Board",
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
        : [
            session("plan-15", "TEN-15 · Ship workers", null, {
              title: "drafting the plan",
            }),
          ],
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
            session(
              "babysitter-40",
              "#40 · Board base",
              { chips: ["#40"] },
              { title: "rebasing onto main — tests green so far" },
            ),
            session(
              "babysitter-42",
              "#42 · Template views",
              { chips: ["#42", "CI failing", "test"], tone: "critical" },
              { title: "CI went red — I need a call on the fixture." },
            ),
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
            session(
              "reviewer-40",
              "#40 · Board base",
              { title: "reviewing", chips: ["#40"] },
              { title: "reading the diff now" },
            ),
            session(
              "reviewer-42",
              "#42 · Template views",
              {
                title: "waiting",
                chips: ["#42", "CI failing", "test"],
                tone: "critical",
              },
              { title: "left two notes, nothing blocking" },
            ),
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
  context: TendBoardContext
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
            stage={noStage}
            rail={false}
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
    <main className="board-scroll" aria-label="Tend board">
      <div className="context-board">
        {contexts.map((entry, index) => (
          <TemplateRegion key={entry.context.id} {...entry} index={index} />
        ))}
      </div>
    </main>
  </div>,
)
