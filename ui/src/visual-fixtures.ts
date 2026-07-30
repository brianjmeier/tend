import type {
  TendArtifactDocument,
  TendArtifactSummary,
  TendArtifactView,
  TendCanvasContext,
  TendClientState,
  TendContextBoardView,
} from "./client"
import {
  HOME_BUILD_SKEW_ISSUE,
  LOCAL_BUILD_SKEW_ISSUE,
} from "./tauri-client"

const settings = {
  appearance: "light",
  contextsDirectory: "/Users/brian/.config/tend/contexts",
  repositoryPath: "/Users/brian/dev/project",
} as const

const populatedContexts: readonly TendCanvasContext[] = [
  {
    id: "pr-babysitters",
    title: "PR Babysitters",
    availability: "active",
    sessions: [
      { id: "PR #123 · Fix login button", attachmentId: "babysitters-login", lifecycle: "alive" },
      { id: "PR #124 · Add buy screen", attachmentId: "babysitters-buy", lifecycle: "alive" },
    ],
  },
  {
    id: "pr-reviewers",
    title: "PR Reviewers",
    availability: "active",
    sessions: [
      { id: "PR #123 · Fix login button", attachmentId: "reviewers-login", lifecycle: "alive" },
      { id: "PR #131 · Review checkout", attachmentId: "reviewers-checkout", lifecycle: "starting" },
    ],
  },
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      { id: "Add buy endpoint", attachmentId: "workers-buy-endpoint", lifecycle: "alive" },
      { id: "Add cancel button", attachmentId: "workers-cancel-button", lifecycle: "alive" },
      { id: "Add cancel endpoint", attachmentId: "workers-cancel-endpoint", lifecycle: "alive" },
      { id: "Add buy screen", attachmentId: "workers-buy-screen", lifecycle: "alive" },
    ],
  },
]

const denseContexts: readonly TendCanvasContext[] = [
  ...populatedContexts,
  {
    id: "release-notes",
    title: "Release notes",
    availability: "active",
    sessions: Array.from({ length: 5 }, (_, index) => ({
      id: `Prepare release note ${index + 1}`,
      attachmentId: `release-note-${index + 1}`,
      lifecycle: "alive" as const,
    })),
  },
  {
    id: "support",
    title: "Support queue with a deliberately long title",
    availability: "active",
    sessions: [],
  },
]

const errorContexts: readonly TendCanvasContext[] = populatedContexts.map(
  (context) =>
    context.id !== "pr-babysitters"
      ? context
      : {
          ...context,
          availability: "unavailable" as const,
          issue: {
            code: "context-reload-failed" as const,
            message:
              "The latest context update could not be loaded. The last working version is still active.",
            // The failure's own sentence, quoted under Tend's. This fixture
            // carries one so the two-voice layout is what gets reviewed.
            detail: "commands[0].id is missing",
          },
        },
)

const presentedContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      {
        id: "Add buy endpoint",
        attachmentId: "workers-buy-endpoint",
        lifecycle: "alive",
      },
      {
        id: "Add cancel button",
        attachmentId: "workers-cancel-button",
        lifecycle: "alive",
      },
    ],
    presentation: {
      revision: 1,
      status: { text: "Ready for review", tone: "positive" },
      text: ["Two implementation sessions are ready for review."],
      actions: [{ id: "review-next", label: "Review next" }],
    },
  },
  // The same rail, composed by the context itself: a bound field and the
  // affordance beside it, both rendered in Tend's voice.
  {
    id: "reviewers",
    title: "Reviewers",
    availability: "active",
    sessions: [],
    presentation: {
      revision: 2,
      status: { text: "Ready", tone: "positive" },
      text: [],
      actions: [{ id: "start-review" }],
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["c0"] },
          { id: "c0", type: "row", children: ["c0-0", "c0-1"] },
          {
            id: "c0-0",
            type: "text-input",
            properties: { label: "which PR?", binding: "pr" },
          },
          {
            id: "c0-1",
            type: "button",
            properties: { label: "Start a review", actionId: "start-review" },
          },
        ],
        data: {},
      },
    },
  },
  // The full interactive set at the region mount: a bound input + select +
  // checkbox, and the CTA that carries them.
  {
    id: "release-crew",
    title: "Release Crew",
    availability: "active",
    sessions: [],
    presentation: {
      revision: 3,
      status: { text: "cutting 2.4", tone: "warning" },
      text: [],
      actions: [{ id: "cut-release" }],
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["r", "ok"] },
          { id: "r", type: "row", children: ["tag", "log", "go"] },
          {
            id: "tag",
            type: "text-input",
            properties: { label: "tag", binding: "tag" },
          },
          {
            id: "log",
            type: "select",
            properties: {
              label: "changelog",
              binding: "changelog",
              // This one the author preselected; the door's select in the
              // `intake` state names no `value` and starts on nothing. Both
              // halves of the rule are on screen in one capture round.
              value: "full",
              options: ["draft", "full"],
            },
          },
          {
            id: "go",
            type: "button",
            properties: { label: "Cut it", actionId: "cut-release" },
          },
          {
            id: "ok",
            type: "checkbox",
            properties: { label: "tag as latest", binding: "latest" },
          },
        ],
        data: { tag: "v2.4.0", latest: true },
      },
    },
  },
  // The live strips compose their glance as a sole canvas holding text —
  // which must render as handwritten lines, never as a bitmap box. This is
  // the shape that shipped theme-blind once; the fixture keeps it reviewed.
  // (Appended last: an earlier test reads its neighbours by index.)
  {
    id: "pr-medics",
    title: "PR Medics",
    availability: "active",
    sessions: [],
    presentation: {
      revision: 4,
      status: { text: "on call", tone: "positive" },
      text: [],
      actions: [],
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["glance"] },
          {
            id: "glance",
            type: "canvas",
            properties: {
              elements: [
                {
                  kind: "text",
                  x: 20,
                  y: 20,
                  text: "two PRs green, one waiting on CI",
                  size: 16,
                  author: "agent",
                },
                {
                  kind: "text",
                  x: 20,
                  y: 48,
                  text: "bun test · 796 passing",
                  size: 12,
                  mono: true,
                  author: "agent",
                },
              ],
            },
          },
        ],
        data: {},
      },
    },
  },
]

const namedContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      {
        id: "review-login",
        displayName: "Review session metadata",
        attachmentId: "workers-review-login",
        lifecycle: "alive",
      },
      {
        id: "implement-checkout",
        attachmentId: "workers-implement-checkout",
        lifecycle: "alive",
      },
    ],
  },
]

const statusContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    execution: { kind: "ssh", host: "devbox" },
    sessions: [
      {
        id: "checkout-agent",
        displayName: "Checkout implementation",
        agentStatus: "Reconciling the payment retry path",
        attachmentId: "workers-checkout-agent",
        lifecycle: "alive",
        activity: "running",
      },
      {
        id: "api-agent",
        displayName: "API implementation",
        agentStatus: "Ready for review",
        attachmentId: "workers-api-agent",
        lifecycle: "alive",
        activity: "idle",
      },
      {
        id: "ci-agent",
        displayName: "CI babysitter",
        agentStatus: "stuck on a red check — come look",
        attachmentId: "workers-ci-agent",
        lifecycle: "alive",
        activity: "requires-attention",
      },
    ],
    presentation: {
      revision: 1,
      status: { text: "both waiting on CI", tone: "warning" },
      text: [],
      actions: [],
    },
  },
]

const artifactContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      {
        id: "checkout-agent",
        displayName: "Checkout implementation",
        attachmentId: "workers-checkout-agent",
        lifecycle: "alive",
        activity: "idle",
        artifacts: [
          {
            artifactId: "implementation-plan",
            title: "Checkout implementation plan",
            lifecycle: "active",
            revision: 3,
            updatedAt: "2026-07-15T12:03:00.000Z",
          },
          {
            artifactId: "future-surface",
            title: "Future component example",
            lifecycle: "active",
            revision: 1,
            updatedAt: "2026-07-15T12:01:00.000Z",
          },
        ],
      },
      {
        id: "api-agent",
        displayName: "API implementation",
        attachmentId: "workers-api-agent",
        lifecycle: "alive",
      },
    ],
  },
]

const artifactViews: readonly TendArtifactView[] = [
  {
    sessionId: "checkout-agent",
    artifactId: "implementation-plan",
    title: "Checkout implementation plan",
    lifecycle: "active",
    revision: 3,
    updatedAt: "2026-07-15T12:03:00.000Z",
    document: {
      version: 1,
      rootComponentId: "root",
      components: [
        { id: "root", type: "stack", children: ["surface", "form"] },
        // A drawing beside typed controls in one document: the canvas renders
        // as a still drawing among its neighbours, the controls stay typed
        // because code reads what they hold.
        {
          id: "surface",
          type: "canvas",
          properties: {
            label: "the retry path, as the agent drew it",
            width: 620,
            height: 300,
            elements: [
              { kind: "text", x: 24, y: 18, text: "a calm path to checkout", size: 22, author: "agent" },
              { kind: "rect", x: 40, y: 74, w: 150, h: 76, author: "agent" },
              { kind: "text", x: 66, y: 102, text: "cart", size: 16, author: "agent" },
              { kind: "arrow", x1: 190, y1: 112, x2: 300, y2: 112, author: "agent" },
              { kind: "rect", x: 300, y: 74, w: 170, h: 76, author: "agent" },
              { kind: "text", x: 318, y: 102, text: "payment intent", size: 16, author: "agent" },
              { kind: "text", x: 40, y: 200, text: "idempotencyKey: cartId", size: 14, mono: true, author: "agent" },
              { kind: "ellipse", x: 292, y: 62, w: 190, h: 100, color: "#b3372f", author: "user" },
              { kind: "text", x: 300, y: 176, text: "retries safe here?", size: 18, color: "#b3372f", author: "user" },
            ],
          },
        },
        {
          id: "form",
          type: "stack",
          children: ["summary", "priority", "approved", "apply"],
        },
        {
          id: "summary",
          type: "text-input",
          properties: { label: "Agent note", binding: "summary" },
        },
        {
          id: "priority",
          type: "select",
          properties: {
            label: "Priority",
            binding: "priority",
            options: ["Low", "Normal", "High"],
          },
        },
        {
          id: "approved",
          type: "checkbox",
          properties: { label: "Ready for implementation", binding: "approved" },
        },
        {
          id: "apply",
          type: "button",
          properties: { label: "Send plan response", actionId: "apply-plan" },
        },
      ],
      data: {
        summary: "Keep the retry path explicit.",
        priority: "Normal",
        approved: false,
      },
    },
  },
  {
    sessionId: "checkout-agent",
    artifactId: "future-surface",
    title: "Future component example",
    lifecycle: "active",
    revision: 1,
    updatedAt: "2026-07-15T12:01:00.000Z",
    document: {
      version: 1,
      rootComponentId: "root",
      components: [
        {
          id: "root",
          type: "future-widget",
          properties: { hidden: "untrusted properties stay hidden" },
        },
      ],
      data: {},
    },
  },
]

// Board showcase. The board is one shared drawing: three canvases that between
// them exercise every element kind, both ink voices, all four inks, and marks
// from both authors — plus one typed-controls document, because the strips and
// the door at a context still ask their questions with fields.
const boardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  // The board proper: a document that IS one canvas. Agent and user marks
  // render identically on purpose — provenance is data, not styling.
  "shared-canvas": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "sketching the retry flow together",
          width: 800,
          height: 500,
          elements: [
            { kind: "text", x: 40, y: 28, text: "retry queue — where does the backoff live?", size: 20, author: "agent" },
            { kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
            { kind: "text", x: 92, y: 122, text: "enqueue", size: 16, author: "agent" },
            { kind: "rect", x: 420, y: 90, w: 180, h: 90, author: "agent" },
            { kind: "text", x: 448, y: 122, text: "worker pool", size: 16, author: "agent" },
            { kind: "arrow", x1: 240, y1: 135, x2: 420, y2: 135, author: "agent" },
            { kind: "ellipse", x: 300, y: 250, w: 220, h: 110, color: "#b3372f", author: "user" },
            { kind: "text", x: 330, y: 290, text: "backoff here?", size: 18, color: "#b3372f", author: "user" },
            { kind: "stroke", points: [[410, 250], [390, 210], [360, 185]], color: "#b3372f", author: "user" },
          ],
        },
      },
    ],
    data: {},
  },
  // A review drawn rather than structured: the verdict in green, the worry
  // ringed by hand, and the machine's own receipt printed in mono beneath it.
  // What the ring means is the reader's to decide, which is the whole point.
  "review-a-pr": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "review of #488",
          width: 800,
          height: 460,
          elements: [
            { kind: "text", x: 40, y: 30, text: "ship it — one worry:", size: 24, color: "#2f7d44", author: "agent" },
            { kind: "text", x: 60, y: 96, text: "no test on the retry path", size: 20, author: "agent" },
            { kind: "ellipse", x: 46, y: 82, w: 320, h: 56, author: "agent" },
            { kind: "text", x: 60, y: 178, text: "types line up · no public api change", size: 16, author: "agent" },
            { kind: "text", x: 60, y: 240, text: "bun test payments · 41 pass / 0 fail", size: 14, mono: true, author: "agent" },
            { kind: "arrow", x1: 420, y1: 110, x2: 560, y2: 96, color: "#2a5aa8", author: "user" },
            { kind: "text", x: 570, y: 78, text: "follow-up is fine by me", size: 18, color: "#2a5aa8", author: "user" },
            { kind: "stroke", points: [[60, 262], [300, 258], [520, 264]], color: "#2a5aa8", author: "user" },
          ],
        },
      },
    ],
    data: {},
  },
  // Two voices on one surface: handwriting around a printed receipt. `mono` is
  // the only thing separating them — a typeface is an attribute, never a type.
  "mixed-voice": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "what the log actually says",
          width: 760,
          height: 420,
          elements: [
            { kind: "text", x: 36, y: 26, text: "here's what the log actually says:", size: 20, author: "agent" },
            { kind: "rect", x: 36, y: 74, w: 660, h: 130, author: "agent" },
            { kind: "text", x: 52, y: 90, text: "FAIL payments/retry.test.ts", size: 14, mono: true, author: "agent" },
            { kind: "text", x: 52, y: 118, text: "expect(retryAt).toBe(now + 30_000)", size: 14, mono: true, author: "agent" },
            { kind: "text", x: 52, y: 146, text: "received: now + 29_994", size: 14, mono: true, author: "agent" },
            { kind: "text", x: 36, y: 248, text: "6ms drift — the timer fires late.", size: 20, color: "#b3372f", author: "agent" },
            { kind: "text", x: 36, y: 292, text: "freeze the clock.", size: 20, color: "#b3372f", author: "agent" },
            { kind: "stroke", points: [[300, 152], [340, 168], [392, 176], [430, 168]], color: "#b3372f", author: "agent" },
            { kind: "arrow", x1: 430, y1: 250, x2: 340, y2: 200, color: "#2f7d44", author: "user" },
            { kind: "text", x: 440, y: 244, text: "agreed — fake timers", size: 18, color: "#2f7d44", author: "user" },
          ],
        },
      },
    ],
    data: {},
  },
  // The reduced vocabulary that survives the canvas: controls whose values code
  // reads, laid out by composition alone (a row inside a stack, weighted).
  "typed-controls": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["fields", "confirm", "go"] },
      { id: "fields", type: "row", children: ["tag", "channel"] },
      {
        id: "tag",
        type: "text-input",
        properties: { label: "tag", binding: "tag", weight: 2 },
      },
      {
        id: "channel",
        type: "select",
        properties: {
          label: "channel",
          binding: "channel",
          options: ["canary", "stable"],
          weight: 1,
        },
      },
      {
        id: "confirm",
        type: "checkbox",
        properties: { label: "tag as latest", binding: "latest" },
      },
      {
        id: "go",
        type: "button",
        properties: { label: "Cut it", actionId: "cut-release" },
      },
    ],
    data: { tag: "v2.4.0" },
  },
}

// One artifact per showcase document, all carried by the session that wrote
// them, so the window's board sidebar can page between them.
const boardSummaries: readonly TendArtifactSummary[] = [
  { artifactId: "shared-canvas", title: "Shared canvas", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:00:00.000Z" },
  { artifactId: "review-a-pr", title: "Review a PR", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:01:00.000Z" },
  { artifactId: "mixed-voice", title: "Mixed voices", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:02:00.000Z" },
  { artifactId: "typed-controls", title: "Typed controls", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:03:00.000Z" },
]

const boardContexts: readonly TendCanvasContext[] = [
  {
    id: "pr-medics",
    title: "PR Medics",
    availability: "active",
    sessions: [
      {
        id: "board-demo",
        displayName: "Board vocabulary",
        attachmentId: "board-demo-attachment",
        lifecycle: "alive",
        activity: "idle",
        artifacts: boardSummaries,
      },
    ],
  },
]

const boardArtifactViews: readonly TendArtifactView[] = boardSummaries.map(
  (summary) => ({ ...summary, sessionId: "board-demo", document: boardDocuments[summary.artifactId]! }),
)

// Board-placement chip fixtures. A session shows the quiet mono `board` chip
// only when it keeps the reserved artifact (`artifactId: "board"`, active);
// clicking it opens the session's window with the board already showing. The
// chip never pulses — a session asks for the user through agent status, and the
// question itself is drawn on the board.
const chipBoardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  "babysitter-479": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "getting #479 green",
          width: 700,
          height: 420,
          elements: [
            { kind: "text", x: 32, y: 24, text: "getting #479 green", size: 24, author: "agent" },
            { kind: "text", x: 48, y: 88, text: "bisect — it started at 9c41f2e", size: 18, author: "agent" },
            { kind: "stroke", points: [[40, 100], [280, 96], [330, 102]], color: "#2f7d44", author: "agent" },
            { kind: "text", x: 48, y: 142, text: "rerun CI until it passes", size: 18, author: "agent" },
            { kind: "stroke", points: [[44, 154], [200, 150], [300, 156]], color: "#b3372f", author: "agent" },
            { kind: "text", x: 48, y: 200, text: "fix the fixture — your call", size: 18, author: "agent" },
            { kind: "ellipse", x: 40, y: 186, w: 330, h: 46, color: "#b3372f", author: "agent" },
            { kind: "text", x: 48, y: 288, text: "CI #479 · 3 reds, same spec", size: 14, mono: true, author: "agent" },
          ],
        },
      },
    ],
    data: {},
  },
  "reviewer-488": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          actionId: "canvas.hand-back",
          label: "review of #488",
          width: 700,
          height: 360,
          elements: [
            { kind: "text", x: 32, y: 26, text: "left two notes, nothing blocking", size: 22, color: "#2f7d44", author: "agent" },
            { kind: "text", x: 48, y: 92, text: "skim the diff", size: 18, author: "agent" },
            { kind: "text", x: 48, y: 132, text: "flag the naming", size: 18, author: "agent" },
            { kind: "arrow", x1: 240, y1: 140, x2: 330, y2: 132, author: "agent" },
            { kind: "text", x: 340, y: 118, text: "searchIndex, not index", size: 16, author: "agent" },
          ],
        },
      },
    ],
    data: {},
  },
}

const chipBoardSummary = (revision: number, updatedAt: string): TendArtifactSummary => ({
  artifactId: "board",
  title: "Board",
  lifecycle: "active",
  revision,
  updatedAt,
})

const boardChipContexts: readonly TendCanvasContext[] = [
  {
    id: "pr-babysitters",
    title: "PR Babysitters",
    availability: "active",
    sessions: [
      {
        id: "babysitter-479",
        displayName: "PR #479 · payments retry",
        attachmentId: "chip-479",
        lifecycle: "alive",
        activity: "requires-attention",
        artifacts: [chipBoardSummary(6, "2026-07-17T09:10:00.000Z")],
      },
      {
        id: "reviewer-488",
        displayName: "PR #488 · review search index",
        attachmentId: "chip-488",
        lifecycle: "alive",
        activity: "idle",
        artifacts: [chipBoardSummary(3, "2026-07-17T09:11:00.000Z")],
      },
      {
        // No board artifact → no chip, the control case.
        id: "reviewer-491",
        displayName: "PR #491 · review checkout",
        attachmentId: "chip-491",
        lifecycle: "alive",
        activity: "running",
      },
    ],
  },
]

const boardChipArtifactViews: Readonly<
  Record<string, readonly TendArtifactView[]>
> = {
  "babysitter-479": [
    {
      ...chipBoardSummary(6, "2026-07-17T09:10:00.000Z"),
      sessionId: "babysitter-479",
      document: chipBoardDocuments["babysitter-479"]!,
    },
  ],
  "reviewer-488": [
    {
      ...chipBoardSummary(3, "2026-07-17T09:11:00.000Z"),
      sessionId: "reviewer-488",
      document: chipBoardDocuments["reviewer-488"]!,
    },
  ],
}

const remoteHomeContexts: readonly TendCanvasContext[] = [
  {
    id: "pr-medics",
    title: "PR Medics",
    availability: "active",
    home: "ssh:devbox",
    sessions: [
      {
        id: "PR #140 · Repair flaky suite",
        attachmentId: "devbox-medic-140",
        lifecycle: "alive",
        activity: "running",
      },
      {
        id: "PR #141 · Restore green CI",
        attachmentId: "devbox-medic-141",
        lifecycle: "alive",
        activity: "idle",
      },
    ],
  },
]

// A retained snapshot from an unreachable home: rows keep their last-known
// state (one flipped to requires-attention while away) behind the stamp.
const unreachableHomeContexts: readonly TendCanvasContext[] = [
  {
    id: "ci-medics",
    title: "CI Medics",
    availability: "active",
    home: "ssh:ci-box",
    unreachable: true,
    attentionWhileAway: ["PR #150 · Chase down the flake"],
    sessions: [
      {
        id: "PR #150 · Chase down the flake",
        attachmentId: "ci-box-medic-150",
        lifecycle: "alive",
        activity: "requires-attention",
      },
      {
        id: "PR #151 · Re-pin the toolchain",
        attachmentId: "ci-box-medic-151",
        lifecycle: "alive",
        activity: "idle",
      },
    ],
  },
]

// Context-board fixtures. A context region shows the quiet mono `board` chip
// when its snapshot carries a board summary; the chip pulses in the call state
// when the summary says the board wants attention (computed daemon-side).
// Opening the chip fetches the document below and suppresses the call while the
// surface is open. A context board draws like any other; where it wants an
// answer code can read, it says so with typed controls on the action rails.
const contextBoardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  "pr-medics": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["surface"] },
      {
        id: "surface",
        type: "canvas",
        properties: {
          label: "watching the stacked PRs land",
          width: 760,
          height: 440,
          elements: [
            { kind: "text", x: 36, y: 26, text: "watching the stacked PRs land", size: 24, author: "agent" },
            { kind: "rect", x: 48, y: 92, w: 210, h: 84, author: "agent" },
            { kind: "text", x: 66, y: 118, text: "#140 flaky suite", size: 16, author: "agent" },
            { kind: "arrow", x1: 258, y1: 134, x2: 400, y2: 134, author: "agent" },
            { kind: "rect", x: 400, y: 92, w: 210, h: 84, author: "agent" },
            { kind: "text", x: 418, y: 118, text: "#141 green CI", size: 16, author: "agent" },
            { kind: "text", x: 400, y: 200, text: "rebase once #140 lands", size: 18, author: "agent" },
            { kind: "text", x: 48, y: 276, text: "both green before I merge the stack", size: 20, color: "#2f7d44", author: "agent" },
            { kind: "stroke", points: [[44, 300], [300, 296], [430, 302]], color: "#2f7d44", author: "agent" },
          ],
        },
      },
    ],
    data: {},
  },
  // The other half of a context board: an answer code reads, riding the context
  // action rails rather than the artifact interaction path.
  "release-crew": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["row", "cut"] },
      { id: "row", type: "row", children: ["changelog", "latest"] },
      {
        id: "changelog",
        type: "select",
        properties: {
          label: "changelog",
          binding: "changelog",
          options: ["draft", "full"],
          value: "full",
        },
      },
      {
        id: "latest",
        type: "checkbox",
        properties: { label: "tag as latest", binding: "latest" },
      },
      {
        id: "cut",
        type: "button",
        properties: { label: "Cut 2.4", actionId: "cut-release" },
      },
    ],
    data: { latest: true },
  },
}

const contextBoardContexts: readonly TendCanvasContext[] = [
  {
    // Call state: the summary says this board wants attention → chip pulses.
    id: "pr-medics",
    title: "PR Medics",
    availability: "active",
    board: { revision: 5, attention: true },
    sessions: [
      {
        id: "medic-140",
        displayName: "PR #140 · repair flaky suite",
        attachmentId: "ctx-medic-140",
        lifecycle: "alive",
        activity: "running",
      },
      {
        id: "medic-141",
        displayName: "PR #141 · restore green CI",
        attachmentId: "ctx-medic-141",
        lifecycle: "alive",
        activity: "requires-attention",
      },
    ],
  },
  {
    // Quiet state: a board wanting nothing → the chip stays quiet.
    id: "release-crew",
    title: "Release Crew",
    availability: "active",
    board: { revision: 2, attention: false },
    sessions: [
      {
        id: "release-agent",
        displayName: "cutting 2.4",
        attachmentId: "ctx-release",
        lifecycle: "alive",
        activity: "idle",
      },
    ],
  },
  {
    // Control: no board summary → no chip.
    id: "sweepers",
    title: "Sweepers",
    availability: "active",
    sessions: [
      {
        id: "sweeper-1",
        displayName: "clearing stale branches",
        attachmentId: "ctx-sweeper",
        lifecycle: "alive",
        activity: "running",
      },
    ],
  },
]

/* The question a context asks at its door. Dragging "PR #479 · payments retry"
   from Workers onto Reviewers opens the intake panel instead of moving it: the
   eyebrow and the Move/Cancel pair are Tend's print, the fields between them
   are the context's own question. */
const intakeContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    presentation: {
      revision: 4,
      status: { text: "Ready", tone: "positive" },
      text: [],
      actions: [],
    },
    sessions: [
      {
        id: "PR #479 · payments retry",
        attachmentId: "intake-479",
        lifecycle: "alive",
        activity: "idle",
        agentStatus: "waiting on a review",
      },
      {
        id: "PR #481 · settle the flake",
        attachmentId: "intake-481",
        lifecycle: "alive",
        activity: "running",
      },
    ],
  },
  {
    id: "reviewers",
    title: "Reviewers",
    availability: "active",
    presentation: {
      revision: 2,
      status: { text: "Two reviews out", tone: "neutral" },
      text: [],
      actions: [],
    },
    intake: {
      revision: 5,
      document: {
        version: 1,
        rootComponentId: "root",
        components: [
          { id: "root", type: "stack", children: ["c0", "c1"] },
          {
            id: "c0",
            type: "select",
            properties: {
              label: "which PR should this one review?",
              binding: "pr",
              options: ["#479 payments retry", "#481 settle the flake", "#486 nav polish"],
            },
          },
          {
            id: "c1",
            type: "text-input",
            properties: { label: "anything to focus on?", binding: "instructions" },
          },
        ],
        data: {},
      },
    },
    sessions: [
      {
        id: "PR #474 · cart totals",
        attachmentId: "intake-474",
        lifecycle: "alive",
        activity: "running",
      },
    ],
  },
]

/* A companion is invisible until it fails. This is the whole of what a failure
   looks like: one line on the card of the session it accompanies, beside a
   session whose own companion is working and shows nothing. */
const companionContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      {
        id: "Add buy endpoint",
        attachmentId: "workers-buy-endpoint",
        lifecycle: "alive",
        agentStatus: "drafting the board",
        activity: "running",
      },
      {
        id: "Add cancel button",
        attachmentId: "workers-cancel-button",
        lifecycle: "alive",
        activity: "idle",
        issue: {
          code: "companion-unavailable",
          message:
            "A companion agent for this session could not answer. The next consult will try again.",
        },
      },
      {
        id: "Add cancel endpoint",
        attachmentId: "workers-cancel-endpoint",
        lifecycle: "alive",
        activity: "idle",
      },
    ],
  },
  {
    id: "pr-reviewers",
    title: "PR Reviewers",
    availability: "active",
    sessions: [
      {
        id: "PR #123 · Fix login button",
        attachmentId: "reviewers-login",
        lifecycle: "alive",
        activity: "running",
      },
    ],
  },
]

/* The precedence rule, illustrated: `Add buy endpoint` has BOTH a missing
   transport and a failing companion and shows only the transport line, beside
   a session whose companion alone has failed. A session view carries one issue
   and one only, so this is the whole of what "precedence" can mean here. */
const companionTransportContexts: readonly TendCanvasContext[] = [
  {
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [
      {
        id: "Add buy endpoint",
        attachmentId: "workers-buy-endpoint",
        lifecycle: "missing",
        issue: {
          code: "zellij-unavailable",
          message:
            "The local session engine could not be reached. Check that Tend’s session dependency is available, then retry.",
        },
      },
      {
        id: "Add cancel button",
        attachmentId: "workers-cancel-button",
        lifecycle: "alive",
        activity: "idle",
        issue: {
          code: "companion-unavailable",
          message:
            "A companion agent for this session could not answer. The next consult will try again.",
        },
      },
    ],
  },
]

const ready = (
  contexts: readonly TendCanvasContext[],
  appearance: "light" | "dark" = "light",
): TendClientState => ({
  status: "ready",
  settings: { ...settings, appearance },
  snapshot: { revision: 7, contexts },
})

const homesState: TendClientState = {
  status: "ready",
  settings: { ...settings, remoteHomes: ["devbox", "ci-box"] },
  snapshot: {
    revision: 9,
    contexts: [
      ...populatedContexts,
      ...remoteHomeContexts,
      ...unreachableHomeContexts,
    ],
  },
  homes: [
    { id: "ssh:devbox", host: "devbox", status: "connected" },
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
}

/* The eight-home maximum the settings validator allows — the tallest the
   dialog can ever be, and what proves it fits without scrolling. */
const maxHomesState: TendClientState = {
  status: "ready",
  settings: {
    ...settings,
    remoteHomes: [
      "devbox",
      "ci-box",
      "build-arm",
      "bench-01",
      "staging",
      "sandbox",
      "gpu-north",
      "spare-box",
    ],
  },
  snapshot: { revision: 9, contexts: populatedContexts },
  homes: [
    { id: "ssh:devbox", host: "devbox", status: "connected" },
    {
      id: "ssh:ci-box",
      host: "ci-box",
      status: "unreachable",
      issue: {
        code: "home-daemon-unreachable",
        message: "Tend could not reach this home’s daemon. Retry to reconnect.",
      },
    },
    { id: "ssh:build-arm", host: "build-arm", status: "connected" },
    { id: "ssh:bench-01", host: "bench-01", status: "connecting" },
    { id: "ssh:staging", host: "staging", status: "connected" },
    { id: "ssh:sandbox", host: "sandbox", status: "connected" },
    { id: "ssh:gpu-north", host: "gpu-north", status: "connected" },
    { id: "ssh:spare-box", host: "spare-box", status: "connected" },
  ],
}

/* Build skew, in both directions. The sentences come from `tauri-client.ts`
   rather than being retyped here: these captures exist to be read as the copy
   that ships, and a fixture that can drift from it would be showing Brian
   something nobody will ever see.

   The retained snapshot is the honest shape — the canvas the skewed daemon last
   served stays on screen, which is what makes the sentence in the app bar the
   only thing telling anyone why nothing is moving. */
const buildSkewState: TendClientState = {
  status: "unavailable",
  settings,
  snapshot: { revision: 7, contexts: populatedContexts },
  issue: LOCAL_BUILD_SKEW_ISSUE,
}

/* One home on a foreign build beside one that is genuinely unreachable, so the
   two can be compared at a glance. That comparison is the point of the capture:
   as of this commit they are indistinguishable on screen. */
const homeBuildSkewState: TendClientState = {
  status: "ready",
  settings: { ...settings, remoteHomes: ["devbox", "ci-box"] },
  snapshot: {
    revision: 9,
    contexts: [
      ...populatedContexts,
      ...remoteHomeContexts,
      ...unreachableHomeContexts,
    ],
  },
  homes: [
    {
      id: "ssh:devbox",
      host: "devbox",
      status: "unreachable",
      issue: HOME_BUILD_SKEW_ISSUE,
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
}

const visualStates: Readonly<Record<string, TendClientState>> = {
  empty: ready([]),
  populated: ready(populatedContexts),
  "archive-error": ready(populatedContexts),
  presented: ready(presentedContexts),
  "presented-dark": ready(presentedContexts, "dark"),
  named: ready(namedContexts),
  "named-dark": ready(namedContexts, "dark"),
  status: ready(statusContexts),
  "status-dark": ready(statusContexts, "dark"),
  artifacts: ready(artifactContexts),
  "artifacts-dark": ready(artifactContexts, "dark"),
  boards: ready(boardContexts),
  "boards-dark": ready(boardContexts, "dark"),
  "boards-chips": ready(boardChipContexts),
  "boards-chips-dark": ready(boardChipContexts, "dark"),
  intake: ready(intakeContexts),
  "intake-dark": ready(intakeContexts, "dark"),
  "context-boards": ready(contextBoardContexts),
  "context-boards-dark": ready(contextBoardContexts, "dark"),
  companion: ready(companionContexts),
  "companion-dark": ready(companionContexts, "dark"),
  "companion-transport": ready(companionTransportContexts),
  "companion-transport-dark": ready(companionTransportContexts, "dark"),
  dense: ready(denseContexts),
  homes: homesState,
  "homes-max": maxHomesState,
  "homes-max-dark": {
    ...maxHomesState,
    settings: { ...maxHomesState.settings!, appearance: "dark" },
  },
  "build-skew": buildSkewState,
  "build-skew-dark": {
    ...buildSkewState,
    settings: { ...buildSkewState.settings!, appearance: "dark" },
  },
  "home-build-skew": homeBuildSkewState,
  "home-build-skew-dark": {
    ...homeBuildSkewState,
    settings: { ...homeBuildSkewState.settings!, appearance: "dark" },
  },
  error: ready(errorContexts),
  "error-dark": ready(errorContexts, "dark"),
  stale: {
    status: "unavailable",
    settings,
    snapshot: { revision: 7, contexts: populatedContexts },
    issue: {
      code: "daemon-unavailable",
      message: "Tend lost its local service connection. Retry to reconnect.",
    },
  },
}

export const getVisualState = (name: string): TendClientState =>
  visualStates[name] ?? visualStates.populated!

export const getVisualContextBoard = (
  contextId: string,
): TendContextBoardView => {
  const document = contextBoardDocuments[contextId]
  if (document === undefined) {
    throw new Error(`no visual context board for ${contextId}`)
  }
  const summary = contextBoardContexts.find(
    (context) => context.id === contextId,
  )?.board
  return { revision: summary?.revision ?? 1, document }
}

export const getVisualArtifacts = (
  name: string,
  sessionId: string,
): readonly TendArtifactView[] =>
  name.startsWith("artifacts") && sessionId === "checkout-agent"
    ? artifactViews
    : name.startsWith("boards-chips")
      ? boardChipArtifactViews[sessionId] ?? []
      : name.startsWith("boards") && sessionId === "board-demo"
        ? boardArtifactViews
        : []
