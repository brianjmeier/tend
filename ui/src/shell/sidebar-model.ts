/**
 * The sidebar, read off the snapshot (h2): one section per context —
 * chevron · icon · name · machine · count · + — and rows that are
 * sessions (dot · name · age) or, for Pull requests, the PRs themselves.
 * Pure: a snapshot and this person's folds go in, sections come out.
 *
 * Row order is the page's (needs you, then live, then resting); a section
 * shows up to `budget` top-level rows and counts the rest as '+ N more'.
 */

import type { IconName, LifeState } from "../kit"
import type {
  TendBoardContext,
  TendBoardMachinePin,
  TendBoardSession,
} from "../client"
import { goalOfName } from "../session/names"
import { rosterChildrenOf } from "../session/subagents"
import { deskTab, sessionTab } from "./tab-id"

export const SIDEBAR_ROW_BUDGET = 6

export type SidebarRowModel = {
  /** The tab the row opens. */
  readonly tab: string
  readonly name: string
  readonly state: LifeState
  /** The session behind a session row; absent on a PR row. */
  readonly sessionId?: string
  /** shapes while the session has a board; external while it is detached. */
  readonly glyph?: "shapes" | "external"
  /** Background workers under this session, folded as indented rows (h2). */
  readonly children?: readonly SidebarRowModel[]
}

export type SidebarSectionModel = {
  readonly contextId: string
  readonly title: string
  readonly icon: IconName
  readonly machine?: string
  readonly count: number
  readonly rows: readonly SidebarRowModel[]
  /** Top-level rows past the budget, folded behind '+ N more'. */
  readonly hidden: number
  /** Pull requests has no +: PRs come from GitHub. */
  readonly add: boolean
  readonly pending: boolean
  readonly frame: TendBoardContext["frame"]
  readonly open: boolean
  readonly expanded: boolean
}

/** One state language (h1) from the snapshot's facts. */
export const sessionState = (session: TendBoardSession): LifeState => {
  if (!session.alive) return "resting"
  const conversation = session.conversation
  if (conversation === undefined) return "settled"
  if (conversation.pendingRequests > 0 || conversation.status === "waiting") return "needs"
  if (conversation.status === "running" || conversation.status === "compacting") return "working"
  if (conversation.status === "exited") return "resting"
  return "settled"
}

/** The words a state prints beside its dot. */
export const stateWord = (state: LifeState): string =>
  state === "needs" ? "needs you" : state

const STATE_RANK: Readonly<Record<LifeState, number>> = {
  needs: 0,
  working: 1,
  settled: 1,
  queued: 1,
  returned: 1,
  broken: 1,
  resting: 2,
  gone: 2,
}

/** The icon a context wears, read from its id and title — the wire
 *  carries none (ledger). */
export const contextIcon = (context: Pick<TendBoardContext, "id" | "title">): IconName => {
  const name = `${context.id} ${context.title}`.toLowerCase()
  if (/\bpr\b|pull|prs|review|medic|babysit/.test(name)) return "git"
  if (/plan/.test(name)) return "list"
  if (/shell|terminal/.test(name)) return "terminal"
  if (/tool|wright|bench/.test(name)) return "wrench"
  if (/worker|builder/.test(name)) return "users"
  return "leaf"
}

/* ——— the Pull requests context: rows are PRs, read off its region draw ——— */

/** One line of the prs context's board (its view-model's PrsBoard, which
 *  the context publishes as its draw): every plate's rows carry the PR
 *  number and, bar a draft your-call, its title. */
type PrsBoardRow = { readonly pr: number; readonly title?: string }

type PrsBoardDraw = {
  readonly yourCall?: readonly PrsBoardRow[]
  readonly reviewing?: readonly PrsBoardRow[]
  readonly fixing?: readonly PrsBoardRow[]
  readonly yours?: readonly PrsBoardRow[]
  readonly market?: readonly PrsBoardRow[]
  readonly draftPrs?: readonly PrsBoardRow[]
  readonly switches?: { readonly reviewing: boolean; readonly fixing: boolean }
  /** owner/name and the publication policy (h5's subtitle and ⋯). */
  readonly repository?: string
  readonly reviewPublication?: string
}

export type PrRowFacts = {
  readonly number: number
  readonly title: string
  readonly state: LifeState
}

const isRows = (value: unknown): value is readonly PrsBoardRow[] =>
  Array.isArray(value) &&
  value.every((row) => typeof row === "object" && row !== null && typeof (row as PrsBoardRow).pr === "number")

/** Whether a context's draw is the prs board. */
export const prsBoardOf = (draw: unknown): PrsBoardDraw | null =>
  typeof draw === "object" &&
  draw !== null &&
  ["yourCall", "reviewing", "fixing", "yours"].every((plate) => isRows((draw as Record<string, unknown>)[plate]))
    ? (draw as PrsBoardDraw)
    : null

const prLine = (row: PrsBoardRow, state: LifeState): PrRowFacts => ({
  number: row.pr,
  title: row.title ?? "",
  state,
})

/** '#id title' — a title-less draft your-call prints its number alone. */
export const prName = (row: PrRowFacts): string =>
  row.title.length === 0 ? `#${row.number}` : `#${row.number} ${row.title}`

/** The sidebar's PRs (h2): the Needs you · Working · Yours plates in page
 *  order — amber · green · faint hollow. Market and Drafts stay on the page. */
export const prRowsOf = (draw: unknown): readonly PrRowFacts[] | null => {
  const board = prsBoardOf(draw)
  if (board === null) return null
  const seen = new Set<number>()
  const take = (rows: readonly PrsBoardRow[] | undefined, state: LifeState): PrRowFacts[] =>
    (rows ?? []).flatMap((row) => {
      if (seen.has(row.pr)) return []
      seen.add(row.pr)
      return [prLine(row, state)]
    })
  return [
    ...take(board.yourCall, "needs"),
    ...take(board.reviewing, "working"),
    ...take(board.fixing, "working"),
    ...take(board.yours, "resting"),
  ]
}

/** Every open PR the board lists, Drafts included (h5's subtitle). */
export const prOpenCount = (draw: unknown): number => {
  const board = prsBoardOf(draw)
  if (board === null) return 0
  return new Set(
    [board.yourCall, board.reviewing, board.fixing, board.yours, board.market, board.draftPrs].flatMap((rows) =>
      (rows ?? []).map((row) => row.pr),
    ),
  ).size
}

/* ——— sections ——— */

export const sidebarSections = ({
  contexts,
  machinePins,
  folded,
  expanded,
  detachedSessionIds = new Set(),
  budget = SIDEBAR_ROW_BUDGET,
}: {
  readonly contexts: readonly TendBoardContext[]
  readonly machinePins: ReadonlyMap<string, TendBoardMachinePin>
  /** Sections folded shut. */
  readonly folded: ReadonlySet<string>
  /** Sections whose '+ N more' is open. */
  readonly expanded: ReadonlySet<string>
  readonly detachedSessionIds?: ReadonlySet<string>
  readonly budget?: number
}): readonly SidebarSectionModel[] =>
  contexts.map((context) => {
    const prs = prRowsOf(context.draw)
    /* The roster names each child's parent: a live child rides under it
       and does not count (h2); a returned one leaves the tree (page 1). */
    const roster = rosterChildrenOf(context.draw)
    const known = new Set(context.sessions.map((session) => session.id))
    const rowOf = (session: TendBoardSession): SidebarRowModel => ({
      tab: sessionTab(session.id),
      name: session.displayName.length > 0 ? goalOfName(session.displayName) : session.id,
      state: sessionState(session),
      sessionId: session.id,
      ...(session.conversation?.boards !== undefined && Object.keys(session.conversation.boards).length > 0
        ? { glyph: detachedSessionIds.has(session.id) ? "external" : "shapes" }
        : {}),
    })
    const isChild = (session: TendBoardSession): boolean => {
      const parent = roster.get(session.id)?.parent
      return parent !== undefined && parent !== session.id && known.has(parent)
    }
    const rows: SidebarRowModel[] =
      prs === null
        ? context.sessions
            .filter((session) => !isChild(session))
            .map((session) => {
              const children = context.sessions
                .filter((child) => isChild(child) && roster.get(child.id)?.parent === session.id && roster.get(child.id)?.live === true)
                .map(rowOf)
              return children.length === 0 ? rowOf(session) : { ...rowOf(session), children }
            })
        : prs.map((row) => ({
            tab: deskTab(context.id, String(row.number)),
            name: prName(row),
            state: row.state,
          }))
    const ordered = [...rows].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])
    const isExpanded = expanded.has(context.id)
    const shown = isExpanded ? ordered : ordered.slice(0, budget)
    const pin = machinePins.get(context.id)
    return {
      contextId: context.id,
      title: context.title,
      icon: contextIcon(context),
      ...(pin === undefined ? {} : { machine: pin.pinned }),
      count: rows.length,
      rows: shown,
      hidden: ordered.length - shown.length,
      add: prs === null,
      pending: context.pendingVersion !== null,
      frame: context.frame,
      /* An empty section draws folded (page 1): there is nothing under it. */
      open: !folded.has(context.id) && rows.length > 0,
      expanded: isExpanded,
    }
  })
