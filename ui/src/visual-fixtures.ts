/**
 * The canvas states the visual harness can put on screen —
 * `visual.html?state=<name>` renders one without a daemon anywhere near.
 *
 * Fixtures speak the new wire exactly: facts, opaque draws, frames. Every
 * dark twin is the same world in the other appearance, so a state and its
 * `-dark` sibling can be compared like-for-like.
 */

import type {
  FakeTendClientOptions,
  TendArchivedSession,
  TendCanvasContext,
  TendClientState,
  TendSessionVerbsPort,
  TendSettings,
} from "./client"
import { LOCAL_BUILD_SKEW_ISSUE } from "./tauri-client"

const settings = (appearance: TendSettings["appearance"]): TendSettings => ({
  appearance,
  contextOrder: "recent",
  contextsDirectory: "/Users/sample/.config/tend/contexts",
  repositoryPath: "/Users/sample",
})

const session = (
  id: string,
  displayName: string,
  alive = true,
): TendCanvasContext["sessions"][number] => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  card: { context: null, agent: null },
})

const context = (
  id: string,
  title: string,
  sessions: TendCanvasContext["sessions"],
  frame: TendCanvasContext["frame"] = null,
): TendCanvasContext => ({
  id,
  title,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame,
})

const populatedContexts: readonly TendCanvasContext[] = [
  context("pr-babysitters", "PR Babysitters", [
    session("sess-15", "PR #15 · registro auth"),
    session("sess-16", "PR #16 · netlify move"),
    session("sess-18", "PR #18 · emotion picker", false),
  ]),
  context("workers", "Workers", [
    session("sess-w1", "TICKET-114 · wheel focus ring"),
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
  context("planner", "Planner", []),
]

const pendingContexts: readonly TendCanvasContext[] = populatedContexts.map(
  (entry, index) =>
    index === 0
      ? { ...entry, pendingVersion: { fingerprint: "pending-pair" } }
      : entry,
)

const framedContexts: readonly TendCanvasContext[] = [
  context(
    "pr-babysitters",
    "PR Babysitters",
    [session("sess-15", "PR #15 · registro auth")],
    { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
  ),
  context("shared", "shared", [], {
    kind: "duplicate-id",
    detail: 'Directories alpha and beta both declare "shared".',
  }),
  context("dir:fresh-typo", "fresh-typo", [], {
    kind: "reload-failing",
    detail:
      'The context could not be built: No matching export in "tend" for import "nope"',
  }),
  context(
    "workers",
    "Workers",
    [session("sess-w1", "TICKET-114 · wheel focus ring")],
    {
      kind: "context-unavailable",
      detail: 'No directory declares "workers" anymore.',
    },
  ),
  context("remote", "Remote", [], {
    kind: "provisioning",
    detail: "Uploading the Tend daemon to dev-brian…",
  }),
]

/* The default card with both slots speaking (§9): the context's draw in
   print, the agent's in the hand, chips in their tones — plus one foreign
   shape the default card must ignore rather than crash on, and a dead card
   whose revive affordance shows. */
const cardContexts: readonly TendCanvasContext[] = [
  context("pr-babysitters", "PR Babysitters", [
    {
      ...session("sess-15", "PR #15 · registro auth"),
      card: {
        context: {
          title: "babysitting: CI green, review pending",
          chips: ["ci passed", "2 threads open"],
          tone: "active",
        },
        agent: { title: "waiting on CodeRabbit — poking it again in 5m" },
      },
    },
    {
      ...session("sess-16", "PR #16 · netlify move"),
      card: {
        context: { chips: ["merge conflict"], tone: "warning" },
        agent: { title: "rebasing onto main, one conflict left" },
      },
    },
    {
      ...session("sess-18", "PR #18 · emotion picker", false),
      card: {
        context: { title: "the terminal lost this one", tone: "critical" },
        agent: null,
      },
    },
  ]),
  context("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · wheel focus ring"),
      card: {
        /* A shape some other card owns — the default card renders nothing
           for it. */
        context: { headline: "never printed", severity: 9 },
        agent: {
          title: "writing tests",
          chips: ["3 of 5 passing"],
          tone: "neutral",
        },
      },
    },
  ]),
]

const denseContexts: readonly TendCanvasContext[] = Array.from(
  { length: 6 },
  (_, contextIndex) =>
    context(
      `context-${contextIndex}`,
      `Context ${contextIndex + 1}`,
      Array.from({ length: 5 + (contextIndex % 3) }, (_, sessionIndex) =>
        session(
          `sess-${contextIndex}-${sessionIndex}`,
          `Session ${sessionIndex + 1} of a busy context`,
          sessionIndex % 4 !== 3,
        ),
      ),
    ),
)

const ready = (
  contexts: readonly TendCanvasContext[],
  appearance: TendSettings["appearance"] = "light",
): TendClientState => ({
  status: "ready",
  settings: settings(appearance),
  snapshot: { revision: 7, contexts },
})

const unavailable = (
  appearance: TendSettings["appearance"],
  snapshot?: TendClientState["snapshot"],
): TendClientState => ({
  status: "unavailable",
  issue: {
    code: "daemon-unavailable",
    message: "Tend lost its local service connection. Retry to reconnect.",
  },
  settings: settings(appearance),
  ...(snapshot === undefined ? {} : { snapshot }),
})

const visualStates: Readonly<Record<string, TendClientState>> = {
  empty: ready([]),
  "empty-dark": ready([], "dark"),
  populated: ready(populatedContexts),
  "populated-dark": ready(populatedContexts, "dark"),
  pending: ready(pendingContexts),
  "pending-dark": ready(pendingContexts, "dark"),
  frames: ready(framedContexts),
  "frames-dark": ready(framedContexts, "dark"),
  cards: ready(cardContexts),
  "cards-dark": ready(cardContexts, "dark"),
  dense: ready(denseContexts),
  "dense-dark": ready(denseContexts, "dark"),
  /* The Session-history drawer's world: open it from the app bar's box; the
     entries come from this fixture's client options, not the snapshot. */
  archived: ready(populatedContexts),
  "archived-dark": ready(populatedContexts, "dark"),
  connecting: { status: "connecting" },
  "build-skew": {
    status: "unavailable",
    issue: LOCAL_BUILD_SKEW_ISSUE,
    settings: settings("light"),
  },
  "build-skew-dark": {
    status: "unavailable",
    issue: LOCAL_BUILD_SKEW_ISSUE,
    settings: settings("dark"),
  },
  error: unavailable("light"),
  "error-dark": unavailable("dark"),
  /* The canvas survives an outage: the last snapshot stands behind the
     banner. */
  stale: unavailable("light", { revision: 7, contexts: populatedContexts }),
}

export const visualStateNames: readonly string[] = Object.keys(visualStates)

export const getVisualState = (name: string): TendClientState => {
  const state = visualStates[name]
  if (state === undefined) {
    throw new Error(`There is no visual state named "${name}".`)
  }
  return state
}

/* ————— client options for the states that need a verb answered ————— */

const archivedEntries: readonly TendArchivedSession[] = [
  {
    contextId: "pr-babysitters",
    id: "sess-04",
    displayName: "PR #4 · logging groundwork",
  },
  { contextId: "workers", id: "sess-w0", displayName: "" },
  {
    contextId: "planner",
    id: "sess-p2",
    displayName: "Q3 roadmap sketch",
  },
]

/* Honest like the fake's own default: what this harness state does not
   stage, it refuses the way a daemonless canvas would. */
const refuseSpeakably = () =>
  Promise.reject(new Error("There is no daemon behind this canvas."))

const archivedSessionVerbs: TendSessionVerbsPort = {
  kill: refuseSpeakably,
  revive: refuseSpeakably,
  move: refuseSpeakably,
  archive: refuseSpeakably,
  rename: refuseSpeakably,
  restore: () => Promise.resolve(),
  archived: () => Promise.resolve(archivedEntries),
}

const visualClientOptions: Readonly<Record<string, FakeTendClientOptions>> = {
  archived: { sessions: archivedSessionVerbs },
  "archived-dark": { sessions: archivedSessionVerbs },
  /* Held deliberately: browser QA can inspect the committed inert/loading
     state after clicking the global action without a daemon racing it away. */
  pending: { reloadContext: () => new Promise(() => {}) },
  "pending-dark": { reloadContext: () => new Promise(() => {}) },
}

/** The fake-client options a state needs beside its snapshot, when it does. */
export const getVisualClientOptions = (
  name: string,
): FakeTendClientOptions | undefined => visualClientOptions[name]
