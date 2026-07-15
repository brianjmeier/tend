import type {
  TendCanvasContext,
  TendClientState,
} from "./client"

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

const ready = (
  contexts: readonly TendCanvasContext[],
  appearance: "light" | "dark" = "light",
): TendClientState => ({
  status: "ready",
  settings: { ...settings, appearance },
  snapshot: { revision: 7, contexts },
})

const visualStates: Readonly<Record<string, TendClientState>> = {
  empty: ready([]),
  populated: ready(populatedContexts),
  "archive-error": ready(populatedContexts),
  presented: ready(presentedContexts),
  named: ready(namedContexts),
  "named-dark": ready(namedContexts, "dark"),
  dense: ready(denseContexts),
  error: ready(errorContexts),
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
