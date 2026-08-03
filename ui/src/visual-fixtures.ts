/**
 * The canvas states the visual harness can put on screen —
 * `visual.html?state=<name>` renders one without a daemon anywhere near.
 *
 * Fixtures speak the new wire exactly: facts, opaque draws, frames. Every
 * dark twin is the same world in the other appearance, so a state and its
 * `-dark` sibling can be compared like-for-like.
 */

import type {
  TendCanvasContext,
  TendClientState,
  TendSettings,
} from "./client"
import { LOCAL_BUILD_SKEW_ISSUE } from "./tauri-client"

const settings = (appearance: TendSettings["appearance"]): TendSettings => ({
  appearance,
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
  draw: null,
  view: null,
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
  frames: ready(framedContexts),
  "frames-dark": ready(framedContexts, "dark"),
  dense: ready(denseContexts),
  "dense-dark": ready(denseContexts, "dark"),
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
