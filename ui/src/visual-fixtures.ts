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
  // The same rail, composed by the context itself: a handwritten line and the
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
            type: "note",
            properties: {
              text: "one at a time — it keeps its own checkout",
              size: "small",
            },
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
  // The full interactive set at the region mount: a handwritten ask, a bound
  // input + select + checkbox, and the CTA that carries them.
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
          { id: "root", type: "stack", children: ["q", "r", "ok"] },
          {
            id: "q",
            type: "note",
            properties: {
              text: "name the release and I'll cut it",
              size: "small",
            },
          },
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
        {
          id: "root",
          type: "stack",
          children: [
            "heading",
            "intro",
            "metrics",
            "callout",
            "form",
            "steps",
            "code",
            "table",
            "chart",
            "diagram",
          ],
        },
        {
          id: "heading",
          type: "heading",
          properties: { text: "A calm path to checkout", level: 1 },
        },
        {
          id: "intro",
          type: "prose",
          properties: {
            text: "Keep payment intent creation server-side, make retries idempotent, and let the client render one honest completion state.",
          },
        },
        {
          id: "metrics",
          type: "row",
          children: ["files", "tests", "risk"],
        },
        { id: "files", type: "metric", properties: { label: "Files", value: 6 } },
        { id: "tests", type: "metric", properties: { label: "Tests", value: 14 } },
        { id: "risk", type: "metric", properties: { label: "Risk", value: "Low" } },
        {
          id: "callout",
          type: "callout",
          properties: {
            tone: "warning",
            title: "Preserve idempotency",
            text: "Reuse the cart identity when retrying payment intent creation.",
          },
        },
        {
          id: "form",
          type: "stack",
          children: ["form-heading", "summary", "priority", "approved", "apply"],
        },
        {
          id: "form-heading",
          type: "heading",
          properties: { text: "Tune this plan", level: 2 },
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
        {
          id: "steps",
          type: "list",
          properties: {
            items: [
              "Add the typed payment boundary",
              "Persist the intent before redirect",
              "Reconcile success from the server",
            ],
          },
        },
        {
          id: "code",
          type: "code",
          properties: {
            language: "ts",
            code: "const intent = await payments.create({\n  cartId,\n  idempotencyKey: cartId,\n})",
          },
        },
        {
          id: "table",
          type: "table",
          properties: {
            columns: ["Layer", "Change", "Owner"],
            rows: [
              ["API", "Create intent", "api-agent"],
              ["UI", "Confirm payment", "checkout-agent"],
              ["Tests", "Retry + recovery", "checkout-agent"],
            ],
          },
        },
        {
          id: "chart",
          type: "chart",
          properties: {
            label: "Implementation confidence",
            items: [
              { label: "API", value: 82 },
              { label: "UI", value: 64 },
              { label: "Tests", value: 48 },
            ],
          },
        },
        {
          id: "diagram",
          type: "diagram",
          properties: {
            label: "Checkout sequence",
            nodes: ["Cart", "Payment intent", "Confirmation", "Receipt"],
          },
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

// Board vocabulary showcase — the step-1 acceptance set. Each document maps to
// a landing vignette (site/index.html) so browser QC can compare side by side.
const boardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  // The successor board: a document that IS one canvas. Agent and user marks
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
  "explain-a-diff": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "row", children: ["pin", "aside"] },
      {
        id: "pin",
        type: "pin",
        properties: {
          title: "the whole diff",
          text: "- retry(intent, delayMs)\n+ retry(intent, { key })",
          weight: 3,
        },
      },
      { id: "aside", type: "stack", children: ["note", "safe"], properties: { weight: 2 } },
      {
        id: "note",
        type: "note",
        properties: {
          text: "the rename is the whole PR — callers own the idempotency key now",
        },
      },
      {
        id: "safe",
        type: "note",
        properties: { text: "nothing else moved. safe.", tint: "green" },
      },
    ],
    data: {},
  },
  "plan-the-work": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["plan"] },
      {
        id: "plan",
        type: "plan",
        properties: {
          title: "flag rollout",
          items: [
            { text: "wire the flag", state: "done" },
            { text: "5% canary — clean", state: "done" },
            { text: "big-bang cutover", state: "crossed", why: "too risky — no fast rollback" },
            // Agent-declared interactivity: this is the one item the user is
            // asked to tick themselves, so the captures show both affordances
            // side by side — drawn state above, a real checkbox here.
            { text: "ramp 25% → 100%, watch p95", state: "open", actionId: "ramped" },
          ],
        },
      },
    ],
    data: {},
  },
  "review-a-pr": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["verdict", "worry", "checks", "ask"] },
      {
        id: "verdict",
        type: "note",
        properties: { text: "ship it — one worry:", size: "large", tint: "green" },
      },
      {
        id: "worry",
        type: "sketch",
        properties: { idiom: "ring", labels: ["no test on the retry path"] },
      },
      {
        id: "checks",
        type: "plan",
        properties: {
          items: [
            { text: "types line up", state: "done" },
            { text: "no public api change", state: "done" },
          ],
        },
      },
      {
        id: "ask",
        type: "ask",
        properties: {
          question: "merge now and add the test in a follow-up, or block on it?",
          actions: [
            { id: "merge-now", label: "Merge now" },
            { id: "block", label: "Block on test" },
          ],
        },
      },
    ],
    data: {},
  },
  "diagram-the-infra": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["title", "chain", "aside"] },
      { id: "title", type: "note", properties: { text: "request path", tint: "ink" } },
      {
        id: "chain",
        type: "sketch",
        properties: { idiom: "boxes-arrows", labels: ["lb", "api", "queue", "worker"] },
      },
      {
        id: "aside",
        type: "sketch",
        properties: { idiom: "margin-arrow", labels: ["queue absorbs the spikes"] },
      },
    ],
    data: {},
  },
  "sketch-the-schema": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["heading", "tables", "rel"] },
      {
        id: "heading",
        type: "sketch",
        properties: { idiom: "underline", labels: ["orders belong to users"] },
      },
      {
        id: "tables",
        type: "sketch",
        properties: { idiom: "boxes-arrows", labels: ["users", "orders"] },
      },
      { id: "rel", type: "sketch", properties: { idiom: "margin-arrow", labels: ["1 — n"] } },
    ],
    data: {},
  },
  "fleet-board": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["pair", "footer"] },
      // Layout by composition: the two PR groups sit side by side in a row
      // (wrapping on narrow widths) because the author composed them that way.
      { id: "pair", type: "row", children: ["g141", "g140"] },
      {
        id: "g141",
        type: "group",
        properties: { title: "PR #141 — stacked on #140" },
        children: ["ref141a", "ref141b", "note141"],
      },
      { id: "ref141a", type: "session-ref", properties: { sessionId: "medic-141", label: "fixing ci" } },
      { id: "ref141b", type: "session-ref", properties: { sessionId: "reviewer-141", label: "reviewing once ci is green" } },
      { id: "note141", type: "note", properties: { text: "rebase after #140 lands", tint: "brick" } },
      {
        id: "g140",
        type: "group",
        properties: { title: "PR #140 — lands first" },
        children: ["ref140", "refgone"],
      },
      { id: "ref140", type: "session-ref", properties: { sessionId: "medic-140", note: "needs a call on the fixture" } },
      { id: "refgone", type: "session-ref", properties: { sessionId: "medic-999", label: "archived reviewer", note: "kept for the thread" } },
      {
        id: "footer",
        type: "note",
        properties: { text: "boards link real sessions — click through", tint: "green" },
      },
    ],
    data: {},
  },
  "mixed-voice": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["lead", "pin", "read"] },
      { id: "lead", type: "note", properties: { text: "here's what the log actually says:" } },
      {
        id: "pin",
        type: "pin",
        properties: {
          title: "pinned · bun test payments · exit 1",
          text: "FAIL payments/retry.test.ts\n  expect(retryAt).toBe(now + 30_000)\n  received: now + 29_994  // 6ms drift",
        },
      },
      { id: "read", type: "note", properties: { text: "6ms drift — the timer fires late. freeze the clock.", tint: "brick" } },
    ],
    data: {},
  },
}

// Board vocabulary showcase — one artifact per landing vignette plus a fleet
// board and a mixed-voice board. The owning session carries every board as an
// artifact summary; the sibling sessions exist so the fleet board's
// session-refs resolve live (and one deliberately does not → ghost).
const boardSummaries: readonly TendArtifactSummary[] = [
  { artifactId: "explain-a-diff", title: "Explain a diff", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:00:00.000Z" },
  { artifactId: "plan-the-work", title: "Plan the work", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:01:00.000Z" },
  { artifactId: "review-a-pr", title: "Review a PR", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:02:00.000Z" },
  { artifactId: "diagram-the-infra", title: "Diagram the infra", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:03:00.000Z" },
  { artifactId: "sketch-the-schema", title: "Sketch the schema", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:04:00.000Z" },
  { artifactId: "fleet-board", title: "Fleet board", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:05:00.000Z" },
  { artifactId: "mixed-voice", title: "Mixed voices", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:06:00.000Z" },
  { artifactId: "shared-canvas", title: "Shared canvas", lifecycle: "active", revision: 4, updatedAt: "2026-07-17T09:07:00.000Z" },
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
      { id: "medic-141", displayName: "medic-141 · fixing ci", attachmentId: "medic-141", lifecycle: "alive", activity: "running" },
      { id: "reviewer-141", displayName: "reviewer-141", attachmentId: "reviewer-141", lifecycle: "alive", activity: "idle" },
      { id: "medic-140", displayName: "medic-140", attachmentId: "medic-140", lifecycle: "alive", activity: "requires-attention" },
    ],
  },
]

const boardArtifactViews: readonly TendArtifactView[] = boardSummaries.map(
  (summary) => ({ ...summary, sessionId: "board-demo", document: boardDocuments[summary.artifactId]! }),
)

// Board-placement (step 2) chip fixtures. A session shows the quiet mono `board`
// chip only when it keeps the reserved artifact (`artifactId: "board"`, active).
// The chip pulses in the call state when the board holds an unanswered `ask` —
// unless the user is engaged with that session (its artifact surface is open),
// which is reachable by clicking the chip.
const chipBoardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  "babysitter-479": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["title", "plan", "ask"] },
      { id: "title", type: "note", properties: { text: "getting #479 green", size: "large" } },
      {
        id: "plan",
        type: "plan",
        properties: {
          items: [
            { text: "bisect — it started at 9c41f2e", state: "done" },
            { text: "rerun CI until it passes", state: "crossed", why: "too flaky to trust" },
            { text: "fix the fixture — your call", state: "open" },
          ],
        },
      },
      {
        id: "ask",
        type: "ask",
        properties: {
          question: "fix the fixture now, or merge and follow up?",
          actions: [
            { id: "fix-now", label: "Fix now" },
            { id: "follow-up", label: "Follow up" },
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
      { id: "root", type: "stack", children: ["lead", "checks"] },
      { id: "lead", type: "note", properties: { text: "left two notes, nothing blocking", tint: "green" } },
      {
        id: "checks",
        type: "plan",
        properties: {
          items: [
            { text: "skim the diff", state: "done" },
            { text: "flag the naming", state: "done" },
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

// Context-board (step 3) fixtures. A context region shows the quiet mono
// `board` chip when its snapshot carries a board summary; the chip pulses in
// the call state when the board holds an `ask` (attention computed daemon-side,
// carried on the summary). Opening the chip fetches the document below and
// suppresses the call while the surface is open. Its session-refs resolve
// within the context's own home — the fleet board points at its own sessions.
const contextBoardDocuments: Readonly<Record<string, TendArtifactDocument>> = {
  "pr-medics": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["lede", "group", "note", "ask"] },
      {
        id: "lede",
        type: "note",
        properties: { text: "watching the stacked PRs land", size: "large" },
      },
      {
        id: "group",
        type: "group",
        properties: { title: "PR #141 — stacked on #140" },
        children: ["ref-140", "ref-141"],
      },
      {
        id: "ref-140",
        type: "session-ref",
        properties: {
          sessionId: "medic-140",
          label: "repairing the flaky suite",
        },
      },
      {
        id: "ref-141",
        type: "session-ref",
        properties: {
          sessionId: "medic-141",
          note: "rebase once #140 lands",
        },
      },
      {
        id: "note",
        type: "note",
        properties: { text: "both green before I merge the stack", tint: "green" },
      },
      {
        id: "ask",
        type: "ask",
        properties: {
          question: "land #140 now, or hold for #141?",
          actions: [
            { id: "land-140", label: "Land #140" },
            { id: "hold", label: "Hold the stack" },
          ],
        },
      },
    ],
    data: {},
  },
  "release-crew": {
    version: 1,
    rootComponentId: "root",
    components: [
      { id: "root", type: "stack", children: ["headline", "plan"] },
      {
        id: "headline",
        type: "note",
        properties: { text: "cutting 2.4 — nothing blocking", tint: "green" },
      },
      {
        id: "plan",
        type: "plan",
        properties: {
          items: [
            { text: "tag the release", state: "done" },
            { text: "write the changelog", state: "open" },
          ],
        },
      },
    ],
    data: {},
  },
}

const contextBoardContexts: readonly TendCanvasContext[] = [
  {
    // Call state: the board holds an unanswered `ask` → the chip pulses.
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
    // Quiet state: a board with no `ask` → the chip stays quiet.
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
   eyebrow and the Move/Cancel pair are Tend's print, the note and the fields
   between them are the context's own words. */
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
          { id: "root", type: "stack", children: ["c0", "c1", "c2"] },
          {
            id: "c0",
            type: "note",
            properties: { text: "which PR should this one review?" },
          },
          {
            id: "c1",
            type: "select",
            properties: {
              label: "pull request",
              binding: "pr",
              options: ["#479 payments retry", "#481 settle the flake", "#486 nav polish"],
            },
          },
          {
            id: "c2",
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
