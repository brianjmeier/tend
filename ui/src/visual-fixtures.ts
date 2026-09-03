/**
 * The board states the visual harness can put on screen —
 * `visual.html?state=<name>` renders one without a daemon anywhere near.
 *
 * Fixtures speak the new wire exactly: facts, opaque draws, frames. Every
 * dark twin is the same world in the other appearance, so a state and its
 * `-dark` sibling can be compared like-for-like.
 */

import type { BoardRecord } from "../../src/board-geometry"
import { applyOpsLocally } from "./boards/apply-ops"
import type { BoardOp } from "../../src/tend/index"
import type {
  FakeTendClient,
  FakeTendClientOptions,
  TendBoardArchivePort,
  TendArchivedSession,
  TendBoardContext,
  TendBoardMachinePin,
  TendChatPort,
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

/* A planner conversation holding a whiteboard — the S0 experience: open
   its card and the stage splits, the drawing beside the chat. Labelled
   rects, two arrows, an ellipse, a freehand path, one shape linked to a
   worker on the snapshot, one selected. */
const conversationGlance = (
  status: "idle" | "running" | "waiting",
): NonNullable<TendBoardContext["sessions"][number]["conversation"]> => ({
  program: "pi",
  status,
  revision: 3,
  epoch: 1,
  pendingRequests: status === "waiting" ? 1 : 0,
  model: "litellm/gpt-5.6-sol",
})

const whiteboardContexts: readonly TendBoardContext[] = [
  context("planner", "Planner", [
    {
      ...session("sess-plan", "Notifications rollout"),
      conversation: {
        ...conversationGlance("idle"),
        boards: {
          plan: {
            name: "rollout",
            revision: 4,
            shapes: [
              { id: "intake", kind: "rect", x: 40, y: 60, w: 160, h: 56, text: "intake\nparse the feed" },
              { id: "rank", kind: "rect", x: 300, y: 60, w: 160, h: 56, text: "rank\nby project" },
              { id: "deliver", kind: "ellipse", x: 560, y: 48, w: 180, h: 80, text: "deliver\ntop bar" },
              { id: "a1", kind: "arrow", from: "intake", to: "rank", text: "then" },
              { id: "a2", kind: "arrow", from: "rank", to: "deliver" },
              { id: "worker", kind: "rect", x: 300, y: 200, w: 160, h: 56, text: "rank worker", link: { session: "sess-w1" } },
              { id: "a3", kind: "arrow", from: "rank", to: "worker" },
              { id: "note", kind: "text", x: 40, y: 220, text: "model: sol, thinking high" },
              { id: "gate", kind: "diamond", x: 40, y: 300, w: 160, h: 80, text: "green?" },
              { id: "gate-line", kind: "line", from: "gate", to: "worker" },
              {
                id: "scribble",
                kind: "path",
                points: [
                  { x: 560, y: 200 }, { x: 580, y: 180 }, { x: 610, y: 210 }, { x: 640, y: 176 },
                  { x: 670, y: 214 }, { x: 700, y: 184 },
                ],
              },
              /* An arrow to a shape the board no longer holds: draws nothing. */
              { id: "dangling", kind: "arrow", from: "deliver", to: "gone" },
              /* A link whose session left the snapshot: the last name seen
                 (here never seen — the id), greyed, and `gone`. */
              { id: "old", kind: "rect", x: 560, y: 300, w: 160, h: 56, text: "first reviewer", link: { session: "sess-r9" } },
            ],
            selection: ["rank"],
          },
          scratch: { revision: 1, shapes: [] },
        },
      },
    },
    /* No boards yet: the stage shows the one control that starts one. */
    { ...session("sess-fresh", "Metrics Q&A"), conversation: conversationGlance("idle") },
  ]),
  context("workers", "Workers", [
    {
      ...session("sess-w1", "TICKET-114 · rank worker"),
      conversation: {
        ...conversationGlance("running"),
        /* The agent's own hand line, long enough to be cut inside the box. */
        statusLine: "ranking 212 items by project — 40% through the feed, two duplicates folded",
      },
    },
    session("sess-w2", "TICKET-118 · journal export"),
  ]),
]

/* A running conversation with a queue: the agent is mid-answer, one steer
   waits for the next tool call, one follow-up for the settle — the rows
   below the live work say "sent, not read" without a daemon. */
const queuedContexts: readonly TendBoardContext[] = [
  context("planner", "Planner", [
    { ...session("sess-plan", "Notifications rollout"), conversation: conversationGlance("running") },
  ]),
]
const queuedChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: {
          epoch: 1,
          revision: 1,
          status: "running",
          messages: [
            { role: "user", content: "draw the rollout plan for notifications" },
            {
              role: "assistant",
              content: [{ type: "text", text: "Starting from the intake: the feed parser is the first box, ranking the second." }],
              stopReason: "toolUse",
            },
          ],
          queue: {
            steering: ["also check the tests before you rank"],
            followUp: ["then bump the version and install"],
          },
          model: "GPT-5.6 Sol",
          thinkingLevel: "high",
        },
      })
      handlers.onLine({
        kind: "progress",
        revision: 2,
        event: { type: "message_start", message: { role: "assistant", content: [] } },
      })
      handlers.onLine({
        kind: "progress",
        revision: 3,
        event: {
          type: "message_update",
          assistantMessageEvent: {
            type: "text_delta",
            contentIndex: 0,
            delta: "Reading the feed module now to size the parser box",
          },
        },
      })
    })
    return () => {}
  },
  transcript: () => Promise.resolve({}),
  prompt: () => Promise.resolve(),
  fork: () => Promise.resolve({ cancelled: false, text: "" }),
  abort: () => Promise.resolve(),
  respond: () => Promise.resolve(),
  configure: () => Promise.resolve(),
  agentInfo: () =>
    Promise.resolve({
      commands: { commands: [] },
      models: { models: [{ id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "litellm" }] },
      thinkingLevels: { levels: ["low", "high"] },
      stats: {},
    }),
}

/* A compacted conversation keeps the durable turns on the stream while the
   transcript folds everything before the summary behind its usual earlier
   control. This fixture exists for browser QA of both halves of that seam. */
const compactedContexts: readonly TendBoardContext[] = [
  context("planner", "Planner", [
    {
      ...session("sess-compact", "Cycle 26 priorities"),
      conversation: conversationGlance("idle"),
    },
  ]),
]
const compactedChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: {
          epoch: 1,
          revision: 1,
          status: "idle",
          messages: [
            {
              role: "user",
              content: "Keep the archive reversible and use the existing board controls.",
            },
            {
              role: "assistant",
              content: [
                {
                  type: "text",
                  text: "I mapped the board lifecycle and the existing stage affordances.",
                },
              ],
            },
            {
              role: "compactionSummary",
              summary:
                "The board lifecycle now distinguishes hiding a board from archiving it. The remaining task is to preserve conversation history across compaction.",
              tokensBefore: 42_000,
            },
            {
              role: "assistant",
              content: [
                {
                  type: "text",
                  text: "The compacted context is visible here, with the earlier turns still available above.",
                },
              ],
              stopReason: "stop",
            },
          ],
          model: "GPT-5.6 Sol",
          thinkingLevel: "high",
        },
      })
    })
    return () => {}
  },
  transcript: () => Promise.resolve({}),
  prompt: () => Promise.resolve(),
  fork: () => Promise.resolve({ cancelled: false, text: "" }),
  abort: () => Promise.resolve(),
  respond: () => Promise.resolve(),
  configure: () => Promise.resolve(),
  agentInfo: () =>
    Promise.resolve({
      commands: { commands: [] },
      models: { models: [{ id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "litellm" }] },
      thinkingLevels: { levels: ["low", "high"] },
      stats: {},
    }),
}

/* A conversation the harness can stage: the stream says hello and settles
   idle, so the chat prints beside the drawing without a daemon. */
const settledChat: TendChatPort = {
  subscribe: (_id, handlers) => {
    queueMicrotask(() => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({
        kind: "snapshot",
        state: { epoch: 1, revision: 1, status: "idle", messages: [], model: "GPT-5.6 Sol", thinkingLevel: "high" },
      })
    })
    return () => {}
  },
  transcript: () => Promise.resolve({}),
  prompt: () => Promise.resolve(),
  fork: () => Promise.resolve({ cancelled: false, text: "" }),
  abort: () => Promise.resolve(),
  respond: () => Promise.resolve(),
  configure: () => Promise.resolve(),
  agentInfo: () =>
    Promise.resolve({
      commands: { commands: [] },
      models: { models: [{ id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "litellm" }] },
      thinkingLevels: { levels: ["low", "high"] },
      stats: {},
    }),
}

/* The Stage 2 shell's world (page 1 Main / Contexts / Drag / Palette): the
   five contexts the drawings name, on dev-brian and local, with the
   sessions the sidebar lists — states as drawn — and a Pull requests
   region draw carrying twelve PRs, one with a fix lane on it. */
const s2Session = (
  id: string,
  displayName: string,
  status: "idle" | "running" | "waiting" | "exited",
  extra: Partial<TendBoardContext["sessions"][number]> = {},
): TendBoardContext["sessions"][number] => ({
  ...session(id, displayName, status !== "exited"),
  machine: "dev-brian",
  conversation: {
    ...conversationGlance(status === "exited" ? "idle" : status),
    model: "moonshot/Kimi K3",
    ...(status === "exited" ? { status: "exited" as const } : {}),
  },
  ...extra,
})

const s2Pr = (pr: number, title: string) => ({ pr, title })

const s2Contexts: readonly TendBoardContext[] = [
  context("workers", "Workers", [
    s2Session("w-demo", "Demo Deep-Link Comment Selection", "idle"),
    s2Session("w-simplify", "Simplify Deep-Linked Comment Selection", "idle"),
    s2Session("w-extract", "Extract Sprint Grooming Action Items", "idle", {
      conversation: {
        ...conversationGlance("idle"),
        model: "moonshot/Kimi K3",
        boards: { plan: { name: "Board 1", revision: 1, shapes: [] } },
      },
    }),
    s2Session("w-previews", "Previews V2 Prototyping Reuse", "running"),
    s2Session("w-assess", "Assess Deadline Notifications Scope", "waiting"),
    s2Session("w-invest", "Investigate Missing Tend Workers", "exited"),
  ]),
  {
    ...context("prs", "Pull requests", [s2Session("lane-3268", "fix lane · round 3", "running")]),
    /* The prs view-model's board, as the context publishes it. */
    draw: {
      yourCall: [s2Pr(3075, "workspace document registry")],
      reviewing: [],
      fixing: [s2Pr(3268, "select deep-linked comment card")],
      yours: [
        s2Pr(3119, "ADR-053 notification system"),
        s2Pr(3080, "canary OpenCode on sandbox Vertex"),
        s2Pr(3307, "harden mention composer selection"),
        s2Pr(3141, "pin bun 1.3 in CI"),
        s2Pr(3131, "registry migrations + RLS on top of #3075"),
        s2Pr(3129, "ADR approval gate"),
        s2Pr(3202, "fix lane launch"),
        s2Pr(3190, "docs: the six verbs"),
        s2Pr(3188, "prs: plates"),
        s2Pr(3187, "prs: lanes"),
      ],
      market: [s2Pr(3220, "add reset-email deliverability diagnostics"), s2Pr(3303, "least-privilege sandbox-secret access")],
      draftPrs: [s2Pr(3250, "draft one"), s2Pr(3251, "draft two"), s2Pr(3252, "draft three")],
      switches: { reviewing: false, fixing: true },
    },
  },
  context("planner", "Planner", []),
  context("shells", "Shells", []),
  context("toolwrights", "Toolwrights", []),
]

const s2Pins: readonly TendBoardMachinePin[] = [
  { contextId: "workers", pinned: "dev-brian", declared: "dev-brian" },
  { contextId: "prs", pinned: "dev-brian", declared: "dev-brian" },
  { contextId: "planner", pinned: "dev-brian", declared: "dev-brian" },
  { contextId: "shells", pinned: "dev-brian", declared: "dev-brian" },
  { contextId: "toolwrights", pinned: "local", declared: "local" },
]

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
  whiteboard: ready(whiteboardContexts),
  "whiteboard-dark": ready(whiteboardContexts, "dark"),
  "chat-queued": ready(queuedContexts),
  "chat-queued-dark": ready(queuedContexts, "dark"),
  "chat-compacted": ready(compactedContexts),
  "chat-compacted-dark": ready(compactedContexts, "dark"),
  machines: ready(machineContexts, "light", machinePins),
  "machines-dark": ready(machineContexts, "dark", machinePins),
  /* The Archive drawer's world: live conversations let it read closed
     boards while the other entries come from the fixture's client ports. */
  archived: ready(whiteboardContexts),
  "archived-dark": ready(whiteboardContexts, "dark"),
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
  /* The Stage 2 design-system sheet (kit/KitSheet.tsx): visual.tsx renders
     the sheet itself for these two names — the empty world is only so the
     harness lists them and their twin holds. */
  kit: ready([]),
  "kit-dark": ready([], "dark"),
  /* The Stage 2 shell (page 1): `layout=s2main` / `s2contexts`, `ui=…`. */
  shell: ready(s2Contexts, "light", s2Pins),
  "shell-dark": ready(s2Contexts, "dark", s2Pins),
  "shell-empty": ready([]),
  "shell-empty-dark": ready([], "dark"),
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

const archivedBoardEntries = [
  {
    sessionId: "sess-plan",
    boardId: "cycle-26-priorities",
    name: "Cycle 26 Priorities",
  },
]

const archivedBoardPort = (): TendBoardArchivePort => {
  const shelf = [...archivedBoardEntries]
  return {
    archived: (sessionId) =>
      Promise.resolve(
        shelf.filter((board) => board.sessionId === sessionId),
      ),
    restore: (sessionId, boardId) => {
      const index = shelf.findIndex(
        (board) =>
          board.sessionId === sessionId && board.boardId === boardId,
      )
      if (index !== -1) shelf.splice(index, 1)
      return Promise.resolve()
    },
  }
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

const fixtureMachineFiles: NonNullable<FakeTendClientOptions["machineFiles"]> = {
  upload: async (machine, input) => ({
    type: "file",
    machine,
    id: `fixture-${input.name}`,
    ...input,
  }),
  discard: async () => {},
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
  /* The whiteboard's daemon: a patch lands on the snapshot the way the
     real one would, so the pen can be tried without a daemon. */
  whiteboard: { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "whiteboard-dark": { chat: settledChat, machineFiles: fixtureMachineFiles, patchBoard: applyWhiteboardPatch },
  "chat-queued": { chat: queuedChat },
  "chat-queued-dark": { chat: queuedChat },
  "chat-compacted": { chat: compactedChat },
  "chat-compacted-dark": { chat: compactedChat },
  shell: { chat: settledChat },
  "shell-dark": { chat: settledChat },
}

/* The harness's stand-in for the daemon's board update: the ops the pen
   sends, applied to the fixture's snapshot and republished. Only the ops
   the pen uses; the daemon's own applier is the law. */
let whiteboardClient: FakeTendClient | undefined
export const wireVisualWhiteboard = (client: FakeTendClient): void => {
  whiteboardClient = client
}
async function applyWhiteboardPatch(input: {
  session?: string
  board: string
  ops: BoardOp[]
}): Promise<void> {
  const client = whiteboardClient
  if (client === undefined) return
  const state = client.getState()
  if (state.status !== "ready" || state.snapshot === undefined) return
  const apply = (board: BoardRecord | undefined) => applyOpsLocally(board, input.ops)
  client.publish({
    ...state,
    snapshot: {
      ...state.snapshot,
      contexts: state.snapshot.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) => {
          if (session.id !== input.session || session.conversation === undefined) return session
          const boards = { ...(session.conversation.boards ?? {}) }
          const next = apply(boards[input.board])
          if (next === undefined) delete boards[input.board]
          else boards[input.board] = next
          return {
            ...session,
            conversation: {
              ...session.conversation,
              ...(Object.keys(boards).length === 0 ? {} : { boards }),
            },
          }
        }),
      })),
    },
  })
}

/** The fake-client options a state needs beside its snapshot, when it does. */
export const getVisualClientOptions = (
  name: string,
): FakeTendClientOptions | undefined => {
  const options = visualClientOptions[name]
  return name === "archived" || name === "archived-dark"
    ? { ...options, boardArchive: archivedBoardPort() }
    : options
}
