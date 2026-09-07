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
  readonly target: { readonly session: string } | { readonly desk: string }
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
  readonly subtitle?: string
  readonly menu?: readonly ContextMenuAction[]
  readonly relatedSessions?: readonly RelatedSession[]
  /** A board's context action prefills the author's own intake vocabulary. */
  readonly boardIntake?: (source: { readonly session: string; readonly board: string; readonly shape: BoardShape }) => Readonly<Record<string, unknown>>
}
