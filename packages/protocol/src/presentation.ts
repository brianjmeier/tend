import type { BoardShape } from "../../boards/src/board-geometry"
import type { TendBoardSession } from "./client"
import type { IconName } from "./wire-vocabulary"
export type LifeState =
  | "working"
  /** A stop was asked for and has not landed: quiet, never a refusal. */
  | "stopping"
  | "settled"
  | "queued"
  | "needs"
  | "returned"
  | "resting"
  | "gone"
  | "broken"
  /** A shell whose attachment failed (page 5 G8): red, the word 'lost'. */
  | "lost"

/** Every dot: the lifecycle plus `unread`, new activity not yet looked at (h1). */

/** Optional `present` export of a station view. Only the author reads draw. */
export type StationPresenter<Draw = unknown> = (props: {
  readonly draw: Draw
  readonly sessions: readonly TendBoardSession[]
  /** The stamp an age in the presentation is read against, in epoch
   *  milliseconds; it moves once a minute. */
  readonly now: number
}) => StationPresentation

export type StationNavigationRow = {
  readonly id: string
  readonly title: string
  readonly subtitle?: string
  readonly state?: LifeState
  /** Session represented by this row, independent of its destination. Desk keys remain opaque. */
  readonly sessionId?: string
  /** A station this row stands for — one a session owns. Placed by its
   *  author, the station's own row is not drawn again, and this row wears
   *  the station's state. */
  readonly stationId?: string
  /** The row this one nests under, by id; absent, a session row's lineage
   *  is the roster's and any other row stands at the top. */
  readonly parent?: string
  readonly target: { readonly session: string } | { readonly desk: string }
}

/** Renderer-local search facts, independent of what is pinned in navigation.
 * Targets are authored destinations; the shell never interprets their keys. */
export type StationSearchRow = StationNavigationRow & {
  readonly subtitle?: string
  readonly keywords?: readonly string[]
  readonly preview?: StationSearchPreview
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
  readonly verbs?: readonly StationSearchVerb[]
}

export type StationSearchVerb = {
  readonly id: string
  readonly label: string
  readonly action: string
  readonly input?: object
}

export type StationSearchPreview = {
  readonly summary?: string
  readonly fields: readonly { readonly label: string; readonly value: string }[]
}

export type StationSearchSection = {
  readonly label: string
  readonly rows: readonly StationSearchRow[]
}

/**
 * The groups a station files its own sidebar rows under — its page's
 * grouping, published for the column beside it.
 *
 * The shell draws the headers and puts each session under the group that
 * names it; sessions no group names keep their place after them, and an
 * empty group is not drawn. What a group MEANS is the station's business:
 * core never reads these ids, and nothing here is a folder as far as Tend
 * is concerned (D-01).
 */
export type StationSessionGroup = {
  readonly id: string
  readonly label: string
  /** Session ids, in the order this station keeps them. */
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

/** The longest reason a disabled ⋯ entry may give: one line, a tooltip's worth. */
export const MENU_REASON_MAX = 120

/** Entries sharing a `group` stand together in the ⋯, a rule between one
 *  group and the next; the key is the author's and core never reads it.
 *  A `disabled` entry stays in its place, shut, its reason shown (ruling 8)
 *  rather than disappearing. */
type ContextMenuGrouping = {
  readonly group?: string
  readonly disabled?: { readonly reason: string }
}

/** A row's verb (CK-04) with, for the ⋯ menu, an optional control. */
export type ContextMenuAction = StationSearchVerb & ContextMenuGrouping & {
  readonly control?: {
    readonly value: boolean | string
    readonly options?: readonly { readonly value: string; readonly label: string }[]
    readonly input: (value: boolean | string) => object
  }
}

/** A ⋯ entry that asks the station's own view to open something it owns —
 *  a sheet, a panel — rather than asking the daemon. `opens` is opaque: the
 *  shell hands it to the view as the stage's `openRequest` and never reads it. */
export type ContextMenuOpening = ContextMenuGrouping & {
  readonly id: string
  readonly label: string
  readonly opens: string
}

export type ContextMenuEntry = ContextMenuAction | ContextMenuOpening

export const isMenuOpening = (entry: ContextMenuEntry): entry is ContextMenuOpening => "opens" in entry

/** How many notices one presentation may stand, and how long a headline may
 *  run: one line, a toast's worth. Past either, the presentation is refused. */
export const NOTICES_MAX = 50
export const NOTICE_HEADLINE_MAX = 120
export const NOTICE_ID_MAX = 200

/** A standing fact a station wants seen even from another screen. It stands
 *  while it is in the list; the shell raises a new id once, and never reads
 *  the id or the headline. */
export type StationNotice = {
  readonly id: string
  readonly headline: string
  /** `needs` stands until the person clears it or the station drops it —
   *  opening the station or pressing the card does not; `info` fades by itself. */
  readonly severity: "info" | "needs"
  /** Pressing opens this session beside; absent, the station's page. */
  readonly opens?: { readonly sessionId: string }
}

export type StationPresentation = {
  /** Opaque active configuration identity for a station-owned view. */
  readonly configurationKey?: string
  readonly navigation?: { readonly label: string; readonly rows: readonly StationNavigationRow[] }
  /** When absent, search falls back to navigation. An empty catalog opts out. */
  readonly search?: readonly StationSearchSection[]
  /** How this station's sessions are filed in the sidebar. Absent = the one
   *  flat list the shell has always drawn. */
  readonly grouping?: readonly StationSessionGroup[]
  readonly subtitle?: string
  /** The station's icon while this presentation stands, over the one its
   *  definition declares — so an icon can follow the station's state. */
  readonly icon?: IconName
  readonly menu?: readonly ContextMenuEntry[]
  /** The station's own settings in its view, beyond its settings file (a
   *  picker, a connection): Settings › Stations › Configure offers them beside
   *  the file's form, opening the station's page and handing `opens` to its
   *  view as the stage's `openRequest`. Opaque: core never reads it. */
  readonly configure?: { readonly opens: string }
  /** The station's badge, over the count of its rows that say `needs`. */
  readonly count?: number
  readonly notices?: readonly StationNotice[]
  readonly relatedSessions?: readonly RelatedSession[]
  /** A board's station action prefills the author's own intake vocabulary. */
  readonly boardIntake?: (source: { readonly session: string; readonly board: string; readonly shape: BoardShape }) => Readonly<Record<string, unknown>>
}
