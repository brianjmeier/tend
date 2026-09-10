import type { BoardShape } from "../../boards/src/board-geometry"
import type { TendBoardSession } from "./client"
export type LifeState =
  | "working"
  | "settled"
  | "queued"
  | "needs"
  | "returned"
  | "resting"
  | "gone"
  | "broken"
  /** A shell whose attachment failed (page 5 G8): red, the word 'lost'. */
  | "lost"

/** Every dot: the lifecycle plus `unread`, which only Inbox rows may wear (h1). */

/** Optional `present` export of a context view. Only the author reads draw. */
export type ContextPresenter<Draw = unknown> = (props: {
  readonly draw: Draw
  readonly sessions: readonly TendBoardSession[]
}) => ContextPresentation

export type ContextNavigationRow = {
  readonly id: string
  readonly title: string
  readonly state?: LifeState
  /** Session represented by this row, independent of its destination. Desk keys remain opaque. */
  readonly sessionId?: string
  readonly target: { readonly session: string } | { readonly desk: string }
}

/** Renderer-local search facts, independent of what is pinned in navigation.
 * Targets are authored destinations; the shell never interprets their keys. */
export type ContextSearchRow = ContextNavigationRow & {
  readonly subtitle?: string
  readonly keywords?: readonly string[]
  readonly preview?: ContextSearchPreview
}

export type ContextSearchPreview = {
  readonly summary?: string
  readonly fields: readonly { readonly label: string; readonly value: string }[]
}

export type ContextSearchSection = {
  readonly label: string
  readonly rows: readonly ContextSearchRow[]
}

export type RelatedSession = {
  readonly id: string
  readonly parent: string
  readonly sessionId: string | null
  readonly title: string
  readonly state: LifeState
  readonly live: boolean
  readonly at?: string
  readonly summary?: string
  readonly model?: string
}

export type ContextMenuAction = {
  readonly id: string
  readonly label: string
  readonly action: string
  readonly input?: object
  readonly control?: {
    readonly value: boolean | string
    readonly options?: readonly { readonly value: string; readonly label: string }[]
    readonly input: (value: boolean | string) => object
  }
}

export type ContextPresentation = {
  /** Opaque active configuration identity for a context-owned view. */
  readonly configurationKey?: string
  readonly navigation?: { readonly label: string; readonly rows: readonly ContextNavigationRow[] }
  /** When absent, search falls back to navigation. An empty catalog opts out. */
  readonly search?: readonly ContextSearchSection[]
  readonly subtitle?: string
  readonly menu?: readonly ContextMenuAction[]
  readonly relatedSessions?: readonly RelatedSession[]
  /** A board's context action prefills the author's own intake vocabulary. */
  readonly boardIntake?: (source: { readonly session: string; readonly board: string; readonly shape: BoardShape }) => Readonly<Record<string, unknown>>
}
