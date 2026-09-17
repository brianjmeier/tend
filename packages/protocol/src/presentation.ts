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
  readonly subtitle?: string
  readonly state?: LifeState
  /** Session represented by this row, independent of its destination. Desk keys remain opaque. */
  readonly sessionId?: string
  /** A context this row stands for — one a session owns. Placed by its
   *  author, the context's own row is not drawn again, and this row wears
   *  the context's state. */
  readonly contextId?: string
  /** The row this one nests under, by id; absent, a session row's lineage
   *  is the roster's and any other row stands at the top. */
  readonly parent?: string
  readonly target: { readonly session: string } | { readonly desk: string }
}

/** Renderer-local search facts, independent of what is pinned in navigation.
 * Targets are authored destinations; the shell never interprets their keys. */
export type ContextSearchRow = ContextNavigationRow & {
  readonly subtitle?: string
  readonly keywords?: readonly string[]
  readonly preview?: ContextSearchPreview
  /** The row's state in the author's own words (CK-03) — a PR's obligation
   *  ('needs volunteers'), a Worker's work ('needs you'). ⌘K prints it in
   *  the sub's state slot, where a session row prints STATE_WORD[state];
   *  absent, `state`'s word stands. Never a sentence: one fact. */
  readonly word?: string
  /** How long the row has stood, preformatted as session rows print ages
   *  ('41m' · '3h' · '2d'); ⌘K prints it last in the sub (CK-03). */
  readonly age?: string
  /** The presses the row offers right now — the same list its board row
   *  draws, decided by the author (CK-04): ⌘K lists them under Verbs for
   *  the row the focused pane holds, 'Stop fixing' over '#3467 …', and
   *  dispatches `action` with `input`. Absent or empty, the row is a
   *  destination only. */
  readonly verbs?: readonly ContextSearchVerb[]
}

export type ContextSearchVerb = {
  readonly id: string
  readonly label: string
  readonly action: string
  readonly input?: object
}

export type ContextSearchPreview = {
  readonly summary?: string
  readonly fields: readonly { readonly label: string; readonly value: string }[]
}

export type ContextSearchSection = {
  readonly label: string
  readonly rows: readonly ContextSearchRow[]
}

/**
 * The groups a context files its own sidebar rows under — its page's
 * grouping, published for the column beside it.
 *
 * The shell draws the headers and puts each session under the group that
 * names it; sessions no group names keep their place after them, and an
 * empty group is not drawn. What a group MEANS is the context's business:
 * core never reads these ids, and nothing here is a folder as far as Tend
 * is concerned (D-01).
 */
export type ContextSessionGroup = {
  readonly id: string
  readonly label: string
  /** Session ids, in the order this context keeps them. */
  readonly sessions: readonly string[]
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

/** A row's verb (CK-04) with, for the ⋯ menu, an optional control. */
export type ContextMenuAction = ContextSearchVerb & {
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
  /** How this context's sessions are filed in the sidebar. Absent = the one
   *  flat list the shell has always drawn. */
  readonly grouping?: readonly ContextSessionGroup[]
  readonly subtitle?: string
  readonly menu?: readonly ContextMenuAction[]
  readonly relatedSessions?: readonly RelatedSession[]
  /** A board's context action prefills the author's own intake vocabulary. */
  readonly boardIntake?: (source: { readonly session: string; readonly board: string; readonly shape: BoardShape }) => Readonly<Record<string, unknown>>
}
