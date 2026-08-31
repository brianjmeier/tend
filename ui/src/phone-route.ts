/**
 * The phone's one column, three depths (mobile §2, the responsive pass).
 *
 * Nothing new is remembered for it: depth 2 is the stage's focus exactly as
 * the desktop keeps it, depth 1 is the workspace's current context — the
 * same `workspace.active` a desktop tab writes — and depth 0 is neither.
 * This module only reads those two facts back as a depth, and plans the
 * browser-history moves that let the hardware back button walk up.
 */

export type PhoneRoute =
  | { readonly depth: 0 }
  | { readonly depth: 1; readonly contextId: string }
  | { readonly depth: 2; readonly contextId: string }
  /** The board companion: one of the staged session's whiteboards, alone. */
  | { readonly depth: 3; readonly contextId: string; readonly boardId: string }

/** The deepest the phone goes. */
export const PHONE_MAX_DEPTH = 3

export const phoneRouteOf = ({
  focusContextId,
  openedContextId,
  contextIds,
  boardId = null,
}: {
  /** The staged focus's context, or null for none. A stage whose context
   *  left the board still stands (it prints its own empty state). */
  readonly focusContextId: string | null
  /** `workspace.active` — the row last tapped on Home. */
  readonly openedContextId: string | null
  /** The contexts the board holds right now. */
  readonly contextIds: { readonly has: (id: string) => boolean }
  /** The whiteboard opened on the phone — meaningful only with a focus. */
  readonly boardId?: string | null
}): PhoneRoute => {
  if (focusContextId !== null) {
    return boardId !== null
      ? { depth: 3, contextId: focusContextId, boardId }
      : { depth: 2, contextId: focusContextId }
  }
  if (openedContextId !== null && contextIds.has(openedContextId)) {
    return { depth: 1, contextId: openedContextId }
  }
  return { depth: 0 }
}

/**
 * One history entry per depth. The plan for a depth change, given how deep
 * the history stack already stands (`historyDepth` = the `depth` stamped on
 * the current entry, 0 for the page's own entry):
 * - deeper → push the missing entries, one per step;
 * - shallower while the stack still holds the deeper entries → go back
 *   that many, so the OS back button and the app's own back agree;
 * - already in step → nothing.
 */
export type HistoryPlan =
  | { readonly kind: "push"; readonly depths: readonly number[] }
  | { readonly kind: "go"; readonly delta: number }
  | { readonly kind: "stay" }

export const historyPlanFor = (
  nextDepth: number,
  historyDepth: number,
): HistoryPlan => {
  if (nextDepth > historyDepth) {
    const depths: number[] = []
    for (let depth = historyDepth + 1; depth <= nextDepth; depth += 1) {
      depths.push(depth)
    }
    return { kind: "push", depths }
  }
  if (nextDepth < historyDepth) {
    return { kind: "go", delta: nextDepth - historyDepth }
  }
  return { kind: "stay" }
}

/** The depth a popped history entry names: absent state is the page's own
 *  entry, depth 0. Anything malformed reads as 0 — the safe landing. */
export const depthOfHistoryState = (state: unknown): number => {
  if (
    typeof state === "object" &&
    state !== null &&
    "tendDepth" in state &&
    typeof (state as { tendDepth: unknown }).tendDepth === "number"
  ) {
    const depth = (state as { tendDepth: number }).tendDepth
    return depth >= 0 && depth <= PHONE_MAX_DEPTH && Number.isInteger(depth) ? depth : 0
  }
  return 0
}

/** What the browser's history is asked for, behind a port so the route
 *  hook is testable without a window. */
export interface PhoneHistoryPort {
  /** The depth the current entry carries. */
  readonly depth: () => number
  readonly push: (depth: number) => void
  readonly go: (delta: number) => void
  /** Popped entries arrive as the depth they carry. */
  readonly onPop: (listener: (depth: number) => void) => () => void
}

export const createBrowserPhoneHistory = (
  history: History = window.history,
  target: Window = window,
): PhoneHistoryPort => ({
  depth: () => depthOfHistoryState(history.state),
  push: (depth) => history.pushState({ tendDepth: depth }, ""),
  go: (delta) => history.go(delta),
  onPop: (listener) => {
    const onPopState = (event: PopStateEvent) =>
      listener(depthOfHistoryState(event.state))
    target.addEventListener("popstate", onPopState)
    return () => target.removeEventListener("popstate", onPopState)
  },
})
