import { Leaf } from "lucide-react"
import { createRoot } from "react-dom/client"
import type { ComponentType } from "react"

import PrBabysittersView from "../../examples/contexts/pr-babysitters/tend.view"
import PrReviewersView from "../../examples/contexts/pr-reviewers/tend.view"
import ShellsView from "../../examples/contexts/shells/tend.view"
import type { BoardRecord } from "../../src/board-geometry"
import { createFakeTendClient, type TendBoardContext } from "./client"
import { boardsFor } from "./DeskStage"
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

/* A desk's board: a context's own drawing (a PR's), addressed by
   `{ context }` and a board id — what `DeskProps.Boards` lends a view. */
const prBoard: BoardRecord = {
  name: "what #3075 is about",
  revision: 3,
  shapes: [
    { id: "registry", kind: "rect", x: 0, y: 0, w: 180, h: 56, text: "workspace document registry" },
    { id: "rls", kind: "rect", x: 260, y: 0, w: 140, h: 56, text: "RLS policies" },
    { id: "gc", kind: "rect", x: 260, y: 120, w: 140, h: 56, text: "GC importer" },
    { id: "a1", kind: "arrow", from: "registry", to: "rls", text: "guards" },
    { id: "a2", kind: "arrow", from: "gc", to: "registry", text: "writes" },
    { id: "q", kind: "text", x: 0, y: 140, text: "open: backfill of old GC rows?" },
  ],
}
/* The routing, drawn: an arrow between two boxes that goes AROUND the one
   standing between them, and a box grown to hold the prose it was given
   — both the daemon's own doing, here as the screenshot sees them. */
const routedBoard: BoardRecord = {
  name: "routed",
  revision: 4,
  shapes: [
    { id: "intake", kind: "rect", x: 0, y: 0, w: 120, h: 56, text: "intake" },
    { id: "gate", kind: "rect", x: 200, y: 0, w: 120, h: 56, text: "gate" },
    { id: "ship", kind: "rect", x: 400, y: 0, w: 120, h: 56, text: "ship" },
    {
      id: "around",
      kind: "arrow",
      from: "intake",
      to: "ship",
      route: "auto",
      points: [{ x: 160, y: -36 }, { x: 360, y: -36 }],
      text: "skips",
    },
    {
      id: "grown",
      kind: "rect",
      x: 0,
      y: 140,
      w: 240,
      h: 96,
      text: "a box grows to fit the words it was given, so a long note never crosses its stroke",
    },
  ],
}

const prsContext: TendBoardContext = {
  id: "prs",
  title: "Pull requests",
  updatedRevision: 1,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
  boards: { "pr:3075": prBoard, routing: routedBoard },
}
const Boards = boardsFor(createFakeTendClient({ status: "ready" } as never), () => [prsContext])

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
      <section
        className="stage stage--desk mx-2.5 mb-4 flex h-[420px] flex-col"
        aria-label="Pull requests · #3075 on stage — board"
        data-template="desk-board"
      >
        <Boards address={{ context: "prs" }} boardId="pr:3075" />
      </section>
      <section
        className="stage stage--desk mx-2.5 mb-4 flex h-[420px] flex-col"
        aria-label="A routed arrow and a box grown to its text — board"
        data-template="desk-board-routed"
      >
        <Boards address={{ context: "prs" }} boardId="routing" />
      </section>
    </main>
  </div>,
)
