/**
 * A region runtime for rendering an example's `tend.view.tsx` in a test —
 * the same shape the app's shell provides, with every write inert. A view
 * test hands it sessions and the data its paired context publishes, and
 * asserts structure: what groups, what indents, what stamps, in which order.
 */

import type { TendCanvasSession } from "../../ui/src/client"
import type { TendViewRuntime } from "tend/ui"

export const viewTestSession = (
  id: string,
  displayName?: string,
): TendCanvasSession => ({
  id,
  attachmentId: `attachment-${id}`,
  lifecycle: "alive",
  activity: "running",
  ...(displayName === undefined ? {} : { displayName }),
})

export const viewTestRuntime = (
  sessions: readonly TendCanvasSession[],
  data?: unknown,
): TendViewRuntime => ({
  view: {
    name: "Region",
    sessions,
    boardEnabled: false,
    ...(data === undefined
      ? {}
      : {
          presentation: { revision: 1, actions: [], data: data as never },
          data: data as never,
        }),
  },
  titleId: "context-title-0",
  availability: "active",
  unreachable: false,
  attentionWhileAway: [],
  dispatch: async () => undefined,
  hasBoard: false,
  boardCall: false,
  openBoard: () => undefined,
  retry: () => undefined,
  openSource: () => undefined,
  legacyActionMutation: () => undefined,
  invokeLegacyAction: () => undefined,
  session: {
    mutation: () => undefined,
    isDragging: () => false,
    actionsDisabled: false,
    onPointerDown: () => undefined,
    open: () => undefined,
    openBoard: () => undefined,
    archive: () => undefined,
    retryMutation: () => undefined,
    rename: async () => undefined,
    reply: async () => undefined,
    revive: async () => undefined,
  },
  artifact: () => undefined,
  interactWithArtifact: async () => undefined,
})
