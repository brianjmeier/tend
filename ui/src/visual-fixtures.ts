/**
 * The board states the visual harness can put on screen —
 * `visual.html?state=<name>` renders one without a daemon anywhere near.
 *
 * Fixtures speak the new wire exactly: facts, opaque draws, frames. Every
 * dark twin is the same world in the other appearance, so a state and its
 * `-dark` sibling can be compared like-for-like.
 */

import type {
  FakeTendClientOptions,
  TendArchivedSession,
  TendBoardContext,
  TendBoardMachinePin,
  TendClientState,
  TendSessionMessage,
  TendSessionVerbsPort,
  TendSettings,
} from "./client"
import { LOCAL_BUILD_SKEW_ISSUE } from "./tauri-client"

const settings = (appearance: TendSettings["appearance"]): TendSettings => ({
  appearance,
  contextsDirectory: "/Users/sample/.config/tend/contexts",
})

const session = (
  id: string,
  displayName: string,
  alive = true,
): TendBoardContext["sessions"][number] => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const context = (
  id: string,
  title: string,
  sessions: TendBoardContext["sessions"],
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

const populatedContexts: readonly TendBoardContext[] = [
  context("pr-babysitters", "PR Babysitters", [
    session("sess-15", "PR #15 · registro auth"),
    session("sess-16", "PR #16 · netlify move"),
    session("sess-18", "PR #18 · emotion picker", false),
  ]),
  context("workers", "Workers", [
    session("sess-w1", "TICKET-114 · wheel focus ring"),
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
  {
    ...context("planner", "Planner", []),
    /* A sectioned draw, so the rail and the columns both show the default
       view's project plates — the fold the sections carry is part of what
       the harness must let a browser pass press. */
    draw: {
      sections: [
        {
          label: "Notification system",
          items: [
            { key: "N-1", title: "[1] Notification architecture" },
            { key: "N-2", title: "[5C] Notification top bar" },
          ],
        },
        {
          label: "Metrics Q&A",
          items: [{ key: "M-1", title: "One-time data pull" }],
        },
      ],
    },
  },
]

const pendingContexts: readonly TendBoardContext[] = populatedContexts.map(
  (entry, index) =>
    index === 0
      ? { ...entry, pendingVersion: { fingerprint: "pending-pair" } }
      : entry,
)

const framedContexts: readonly TendBoardContext[] = [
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
const cardContexts: readonly TendBoardContext[] = [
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

/* The default card's mail affordances (§9): one card carrying unread mail
   whose drawer holds all three author voices, one card with a single unread
   line, and one whose mailbox has never been spoken to. Open the drawer from
   the card's mail button — the bodies come from this fixture's client
   options, never from the snapshot. */
const mailContexts: readonly TendBoardContext[] = [
  context("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · wheel focus ring"),
      mail: { revision: 4, count: 4 },
      card: {
        context: { title: "review requested", chips: ["4 messages"] },
        agent: { title: "waiting on your call about the ring offset" },
      },
    },
    {
      ...session("sess-w2", "TICKET-118 · journal export"),
      mail: { revision: 1, count: 1 },
      card: { context: null, agent: { title: "exporting the last month" } },
    },
    session("sess-w3", "TICKET-121 · idle since Tuesday", false),
  ]),
]

const mailbox: readonly TendSessionMessage[] = [
  {
    id: "msg-1",
    revision: 1,
    from: { kind: "user" },
    body: "Use the 3px ring — the 2px one disappears on the dark theme.",
    createdAt: "2026-08-12T09:14:00.000Z",
  },
  {
    id: "msg-2",
    revision: 2,
    from: { kind: "agent", sessionId: "sess-w1" },
    body: "Got it. Bumping the ring and re-running the focus tests.",
    createdAt: "2026-08-12T09:15:20.000Z",
  },
  {
    id: "msg-3",
    revision: 3,
    from: { kind: "context", contextId: "workers" },
    body: "Reviewer sess-w4 finished; its notes are on the board.",
    createdAt: "2026-08-12T09:31:02.000Z",
  },
  {
    id: "msg-4",
    revision: 4,
    from: { kind: "agent", sessionId: "sess-w1" },
    body: "Tests are green — want me to open the PR, or hold?",
    createdAt: "2026-08-12T09:44:47.000Z",
  },
]

/* A crowded board, and the width rule running down it: every third context
   is a resting history — no session alive in it — so the wide columns and
   the ordinary ones stand side by side to be compared. */
const denseContexts: readonly TendBoardContext[] = Array.from(
  { length: 6 },
  (_, contextIndex) => {
    const resting = contextIndex % 3 === 2
    return context(
      `context-${contextIndex}`,
      resting
        ? `Context ${contextIndex + 1}, resting`
        : `Context ${contextIndex + 1}`,
      Array.from({ length: 5 + (contextIndex % 3) }, (_, sessionIndex) =>
        session(
          `sess-${contextIndex}-${sessionIndex}`,
          `Session ${sessionIndex + 1} of a busy context`,
          !resting && sessionIndex % 4 !== 3,
        ),
      ),
    )
  },
)

const ready = (
  contexts: readonly TendBoardContext[],
  appearance: TendSettings["appearance"] = "light",
  machinePins: readonly TendBoardMachinePin[] = [],
): TendClientState => ({
  status: "ready",
  settings: settings(appearance),
  snapshot: { revision: 7, contexts, machinePins },
})

/* Every shape a machine pin takes at once — held here, held away and agreed
   on, held away while the definition says otherwise — and every reach: two
   contexts on a machine that has dropped, one of them still running work
   and one of them not. */
const unreachableFrame = (machineId: string): TendBoardContext["frame"] => ({
  kind: "reconnecting",
  detail: `The machine "${machineId}" is unreachable.`,
})

const machineContexts: readonly TendBoardContext[] = [
  ...populatedContexts,
  /* Out of reach, work still standing on it: a full column, and the pin
     dimmed. */
  context(
    "builders",
    "Builders",
    [
      session("sess-b1", "TICKET-131 · sidecar bundle"),
      session("sess-b2", "TICKET-129 · flake pin", false),
    ],
    unreachableFrame("dev-cloud"),
  ),
  /* Out of reach with nothing running: stubs. Before this each of them
     spent a whole column printing the same unreachable sentence. */
  context(
    "toolwrights",
    "Toolwrights",
    [session("sess-t1", "Yesterday's shell", false)],
    unreachableFrame("dev-cloud"),
  ),
  context("pr-medics", "PR Medics", [], unreachableFrame("dev-cloud")),
  context("reviewers", "Reviewers", [], unreachableFrame("dev-cloud")),
]

const machinePins: readonly TendBoardMachinePin[] = [
  { contextId: "pr-babysitters", pinned: "local", declared: "local" },
  { contextId: "workers", pinned: "dev-brian", declared: "dev-brian" },
  { contextId: "planner", pinned: "dev-brian", declared: "local" },
  { contextId: "builders", pinned: "dev-cloud", declared: "dev-cloud" },
  { contextId: "toolwrights", pinned: "dev-cloud", declared: "dev-cloud" },
  { contextId: "pr-medics", pinned: "dev-cloud", declared: "local" },
  { contextId: "reviewers", pinned: "dev-cloud", declared: "dev-cloud" },
]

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
  mail: ready(mailContexts),
  "mail-dark": ready(mailContexts, "dark"),
  dense: ready(denseContexts),
  "dense-dark": ready(denseContexts, "dark"),
  machines: ready(machineContexts, "light", machinePins),
  "machines-dark": ready(machineContexts, "dark", machinePins),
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
  /* The board survives an outage: the last snapshot stands behind the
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
   stage, it refuses the way a daemonless board would. */
const refuseSpeakably = () =>
  Promise.reject(new Error("There is no daemon behind this board."))

const unstagedVerbs = {
  kill: refuseSpeakably,
  revive: refuseSpeakably,
  move: refuseSpeakably,
  archive: refuseSpeakably,
  rename: refuseSpeakably,
  restore: refuseSpeakably,
  send: refuseSpeakably,
  messages: (_id: string, afterRevision: number) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  archived: () => Promise.resolve([]),
} satisfies TendSessionVerbsPort

const archivedSessionVerbs: TendSessionVerbsPort = {
  ...unstagedVerbs,
  restore: () => Promise.resolve(),
  archived: () => Promise.resolve(archivedEntries),
}

/* The mail state's daemon: one session's mailbox answered a page at a time,
   ascending, exactly as `sessions.messages` does — every other mailbox is
   empty, and sending resolves so the drawer's form can be exercised. */
const mailSessionVerbs: TendSessionVerbsPort = {
  ...unstagedVerbs,
  send: () => Promise.resolve(),
  messages: (id, afterRevision) => {
    const held =
      id === "sess-w1" ? mailbox : id === "sess-w2" ? mailbox.slice(0, 1) : []
    const page = held.filter((message) => message.revision > afterRevision)
    return Promise.resolve({
      messages: page,
      nextRevision: page[page.length - 1]?.revision ?? afterRevision,
    })
  },
}

const visualClientOptions: Readonly<Record<string, FakeTendClientOptions>> = {
  archived: { sessions: archivedSessionVerbs },
  "archived-dark": { sessions: archivedSessionVerbs },
  mail: { sessions: mailSessionVerbs },
  "mail-dark": { sessions: mailSessionVerbs },
  /* Held deliberately: browser QA can inspect the committed inert/loading
     state after clicking the global action without a daemon racing it away. */
  pending: { reloadContext: () => new Promise(() => {}) },
  "pending-dark": { reloadContext: () => new Promise(() => {}) },
}

/** The fake-client options a state needs beside its snapshot, when it does. */
export const getVisualClientOptions = (
  name: string,
): FakeTendClientOptions | undefined => visualClientOptions[name]
